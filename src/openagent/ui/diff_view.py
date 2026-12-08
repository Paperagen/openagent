"""Syntax-highlighted unified and side-by-side split diff renderers."""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

from pygments import lex
from pygments.lexers import TextLexer, get_lexer_for_filename
from pygments.token import Token
from rich.panel import Panel
from rich.table import Table
from rich.text import Text

from openagent.ui.tokens import ThemeTokens, get_glyphs, terminal_width


def _parse_diff_rows(diff_text: str) -> list[tuple[str, int | None, int | None, str]]:
    """Parse unified diff lines into (kind, old_no, new_no, body)."""
    rows: list[tuple[str, int | None, int | None, str]] = []
    old_n = 0
    new_n = 0
    hunk_re = re.compile(r"^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@")
    for raw in diff_text.splitlines():
        if raw.startswith(("+++", "---")):
            rows.append(("hdr", None, None, raw))
        elif raw.startswith("@@"):
            m = hunk_re.match(raw)
            if m:
                old_n = int(m.group(1))
                new_n = int(m.group(2))
            rows.append(("hunk", None, None, raw))
        elif raw.startswith("+"):
            rows.append(("+", None, new_n, raw[1:]))
            new_n += 1
        elif raw.startswith("-"):
            rows.append(("-", old_n, None, raw[1:]))
            old_n += 1
        else:
            body = raw[1:] if raw.startswith(" ") else raw
            rows.append((" ", old_n, new_n, body))
            old_n += 1
            new_n += 1
    return rows


def _token_fg_style(tok_type: Any, tokens: ThemeTokens) -> str:
    if tok_type in Token.Keyword:
        return tokens.syntax_keyword
    if tok_type in Token.Name.Function or tok_type in Token.Name.Class:
        return tokens.syntax_func
    if tok_type in Token.Literal.String:
        return tokens.syntax_string
    if tok_type in Token.Comment:
        return tokens.syntax_comment
    if tok_type in Token.Literal.Number:
        return tokens.syntax_number
    return ""


def _append_highlighted_code(
    dst: Text,
    code: str,
    lexer: Any,
    tokens: ThemeTokens,
    base_style: str,
    no_color: bool,
) -> None:
    """Append syntax-highlighted code without emitting Pygments' synthetic trailing newline."""
    clean = code.rstrip("\r\n")
    if no_color or lexer is None:
        dst.append(clean, style="" if no_color else base_style)
        return
    lexed = list(lex(clean, lexer))
    # Pygments' lexer ensures a trailing `\n` token even on single lines; strip it to prevent double-spacing.
    if lexed and lexed[-1][1].endswith("\n"):
        t, v = lexed[-1]
        trimmed = v.rstrip("\n")
        if trimmed:
            lexed[-1] = (t, trimmed)
        else:
            lexed.pop()
    for tok_type, val in lexed:
        fg = _token_fg_style(tok_type, tokens)
        combined = f"{fg} {base_style}".strip() if fg else base_style
        dst.append(val, style=combined)


def build_split_diff(
    rows: list[tuple[str, int | None, int | None, str]],
    lexer: Any,
    tokens: ThemeTokens,
    no_color: bool,
) -> Table:
    """Side-by-side split diff view for wide (>120 col) terminals."""
    grid = Table.grid(expand=True, padding=(0, 1))
    grid.add_column("old", ratio=1)
    grid.add_column("new", ratio=1)
    add_bg = f"on {tokens.diff_add_bg}" if not no_color else ""
    del_bg = f"on {tokens.diff_del_bg}" if not no_color else ""

    for k, old_n, new_n, body in rows:
        if k in ("hdr", "hunk"):
            grid.add_row(Text(body, style=tokens.diff_hunk if k == "hunk" else tokens.muted), Text(""))
        elif k == " ":
            left = Text(f"{str(old_n or ''):>4}   ", style=tokens.muted)
            _append_highlighted_code(left, body, lexer, tokens, tokens.muted, no_color)
            right = Text(f"{str(new_n or ''):>4}   ", style=tokens.muted)
            _append_highlighted_code(right, body, lexer, tokens, tokens.muted, no_color)
            grid.add_row(left, right)
        elif k == "-":
            left = Text(f"{str(old_n or ''):>4} - ", style=f"{tokens.diff_del_fg} {del_bg}".strip())
            _append_highlighted_code(left, body, lexer, tokens, del_bg, no_color)
            grid.add_row(left, Text("", style=tokens.muted))
        elif k == "+":
            right = Text(f"{str(new_n or ''):>4} + ", style=f"{tokens.diff_add_fg} {add_bg}".strip())
            _append_highlighted_code(right, body, lexer, tokens, add_bg, no_color)
            grid.add_row(Text("", style=tokens.muted), right)
    return grid


def build_unified_diff(
    rows: list[tuple[str, int | None, int | None, str]],
    lexer: Any,
    tokens: ThemeTokens,
    no_color: bool,
) -> Text:
    """Line-numbered unified diff view for <=120 col terminals and NO_COLOR."""
    rendered = Text()
    add_bg = f"on {tokens.diff_add_bg}" if not no_color else ""
    del_bg = f"on {tokens.diff_del_bg}" if not no_color else ""

    for idx, (k, old_n, new_n, body) in enumerate(rows):
        if idx > 0:
            rendered.append("\n")
        if k == "hdr":
            rendered.append(body, style=f"bold {tokens.muted}" if not no_color else "")
        elif k == "hunk":
            rendered.append(body, style=tokens.diff_hunk if not no_color else "")
        elif k == "+":
            ln = str(new_n or "").rjust(4)
            rendered.append(f"{ln} + ", style=f"{tokens.diff_add_fg} {add_bg}".strip() if not no_color else "")
            _append_highlighted_code(rendered, body, lexer, tokens, add_bg, no_color)
        elif k == "-":
            ln = str(old_n or "").rjust(4)
            rendered.append(f"{ln} - ", style=f"{tokens.diff_del_fg} {del_bg}".strip() if not no_color else "")
            _append_highlighted_code(rendered, body, lexer, tokens, del_bg, no_color)
        else:
            ln = str(new_n or old_n or "").rjust(4)
            rendered.append(f"{ln}   ", style=tokens.muted if not no_color else "")
            _append_highlighted_code(rendered, body, lexer, tokens, tokens.muted, no_color)
    return rendered


def build_diff_panel(
    path: str,
    diff: str,
    tokens: ThemeTokens,
    *,
    no_color: bool = False,
    title_prefix: str = "Diff",
    split_threshold: int = 120,
    console_width: int | None = None,
) -> Panel:
    """Build explicit split or unified diff panel according to terminal width and NO_COLOR."""
    rows = _parse_diff_rows(diff)
    added = sum(1 for k, _, _, _ in rows if k == "+")
    removed = sum(1 for k, _, _, _ in rows if k == "-")
    try:
        lexer = get_lexer_for_filename(path, stripall=False)
    except Exception:
        lexer = TextLexer()

    cols = console_width or terminal_width()
    glyphs = get_glyphs()
    add_tag = f"+{added}" if no_color else f"[{tokens.success}]+{added}[/{tokens.success}]"
    del_tag = f"-{removed}" if no_color else f"[{tokens.error}]-{removed}[/{tokens.error}]"
    title = f"{title_prefix}: {Path(path).name} {add_tag} {del_tag}"

    body_renderable: Any = (
        build_split_diff(rows, lexer, tokens, no_color)
        if cols > split_threshold and not no_color
        else build_unified_diff(rows, lexer, tokens, no_color)
    )
    return Panel(
        body_renderable,
        title=title,
        border_style="" if no_color else tokens.warning,
        box=glyphs.box_style,
    )
