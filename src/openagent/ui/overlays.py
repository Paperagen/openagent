"""Interactive overlays: approval confirmation with diff preview, arrow pickers, and sessions table."""

from __future__ import annotations

import html
import sys
from typing import Any

from prompt_toolkit.application import Application
from prompt_toolkit.key_binding import KeyBindings
from prompt_toolkit.layout import Layout
from prompt_toolkit.layout.containers import HSplit, Window
from prompt_toolkit.layout.controls import FormattedTextControl
from rich.console import Console
from rich.panel import Panel
from rich.table import Table
from rich.text import Text

from openagent.ui.diff_view import build_diff_panel
from openagent.ui.tokens import ThemeTokens, _ptk_style_for_theme, get_glyphs, short_arg, terminal_width


def run_approval_prompt(
    console: Console,
    tokens: ThemeTokens,
    tool_name: str,
    detail: str,
    diff_preview: tuple[str, str] | None = None,
    *,
    no_color: bool = False,
) -> Any:
    """Render optional inline preview diff followed by boxed approval gate."""
    g = get_glyphs()
    cols = terminal_width()
    if diff_preview:
        console.print(
            build_diff_panel(
                diff_preview[0],
                diff_preview[1],
                tokens,
                no_color=no_color,
                title_prefix="Preview Diff",
                console_width=cols,
            )
        )

    short = short_arg(detail, max(36, min(84, cols - 18)))
    body = Text()
    body.append("Allow ", style="bold" if not no_color else "")
    body.append(tool_name, style="" if no_color else f"bold {tokens.primary}")
    body.append(f" ({short})?\n", style="bold" if not no_color else "")

    choices = [
        ("[y]", "es", tokens.success),
        ("  [n]", "o", tokens.error),
        ("  [a]", "lways this session", tokens.warning),
        ("  [p]", "roject always", tokens.primary),
        ("  [r]", "eject with feedback", "magenta"),
    ]
    body.append("  ")
    for idx, (key_lbl, rest, style) in enumerate(choices):
        if cols < 72 and idx == 3:
            body.append("\n  ")
            key_lbl = key_lbl.lstrip()
        body.append(key_lbl, style="" if no_color else f"bold {style}")
        body.append(rest)

    console.print(
        Panel(
            body,
            title="Approval Required",
            border_style="" if no_color else tokens.warning,
            box=g.box_style,
        )
    )
    try:
        prompt_str = "Choice [y/n/a/p/r]: " if no_color else "[bold yellow]Choice \\[y/n/a/p/r]: [/bold yellow]"
        ans = console.input(prompt_str).strip().lower()
    except (EOFError, KeyboardInterrupt):
        return False
    if ans in ("a", "always"):
        return "always"
    if ans in ("p", "project"):
        return "project"
    if ans in ("r", "reject"):
        try:
            fb_prompt = (
                "Tell OpenAgent what to do differently: "
                if no_color
                else "[bold magenta]Tell OpenAgent what to do differently: [/bold magenta]"
            )
            fb = console.input(fb_prompt).strip()
        except (EOFError, KeyboardInterrupt):
            return False
        return ("reject", fb or "User rejected this action.")
    return ans in ("y", "yes")


def run_option_picker(
    console: Console,
    theme_name: str,
    title: str,
    options: list[tuple[str, str]],
    *,
    no_color: bool = False,
) -> str | None:
    """Interactive arrow-key picker in TTY (numbered fallback in non-TTY)."""
    if not options:
        return None
    if not (sys.stdin.isatty() and sys.stdout.isatty()):
        console.print(
            Panel(
                Text("\n".join(f"  {i + 1}. {label}" for i, (_, label) in enumerate(options))),
                title=title,
                box=get_glyphs().box_style,
            )
        )
        return None

    idx = 0
    kb = KeyBindings()
    chosen: list[str | None] = [None]

    @kb.add("up")
    @kb.add("k")
    def _up(_e) -> None:  # type: ignore[no-untyped-def]
        nonlocal idx
        idx = (idx - 1) % len(options)

    @kb.add("down")
    @kb.add("j")
    def _down(_e) -> None:  # type: ignore[no-untyped-def]
        nonlocal idx
        idx = (idx + 1) % len(options)

    @kb.add("enter")
    def _ok(e) -> None:  # type: ignore[no-untyped-def]
        chosen[0] = options[idx][0]
        e.app.exit()

    @kb.add("escape")
    @kb.add("c-c")
    @kb.add("q")
    def _cancel(e) -> None:  # type: ignore[no-untyped-def]
        chosen[0] = None
        e.app.exit()

    max_label = max(32, terminal_width() - 10)

    def _render() -> HTML:
        lines = [f"<b>{html.escape(title)}</b> (Up/Down, Enter to pick, Esc to cancel)\n"]
        for i, (_, label) in enumerate(options[:18]):
            esc = html.escape(label[:max_label])
            if i == idx:
                lines.append(f"<reverse> &gt; {esc} </reverse>")
            else:
                lines.append(f"   {esc}")
        return HTML("\n".join(lines))

    app = Application(
        layout=Layout(HSplit([Window(FormattedTextControl(_render), height=min(20, len(options) + 2))])),
        key_bindings=kb,
        style=_ptk_style_for_theme(theme_name),
        full_screen=False,
    )
    try:
        app.run()
    except Exception:
        return None
    return chosen[0]


def render_sessions_table(console: Console, rows: list[dict], tokens: ThemeTokens, *, no_color: bool = False) -> None:
    table = Table(
        title="Saved Sessions",
        box=get_glyphs().box_style,
        border_style="" if no_color else tokens.primary,
    )
    table.add_column("ID", style="" if no_color else tokens.primary, no_wrap=True)
    table.add_column("Updated")
    table.add_column("Msgs", justify="right")
    table.add_column("Title / Summary")
    for r in rows:
        title = r.get("title") or r.get("summary") or "(untitled)"
        table.add_row(
            str(r.get("id") or r.get("session_id")),
            str(r.get("updated_at", "")),
            str(r.get("message_count", "-")),
            str(title)[:70],
        )
    console.print(table)
