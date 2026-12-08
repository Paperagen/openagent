"""Interactive composer: command/mention completers, paste chips, prompt variants, and status bar."""

from __future__ import annotations

import html
import os
import re
import sys
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

from prompt_toolkit import PromptSession
from prompt_toolkit.completion import Completer, Completion
from prompt_toolkit.filters import Condition
from prompt_toolkit.formatted_text import HTML
from prompt_toolkit.history import FileHistory, InMemoryHistory
from prompt_toolkit.key_binding import KeyBindings
from prompt_toolkit.keys import Keys
from prompt_toolkit.output.defaults import create_output
from prompt_toolkit.styles import DynamicStyle

from openagent.config import get_home
from openagent.ui.primitives import UIState
from openagent.ui.tokens import _ptk_style_for_theme, get_glyphs, middle_truncate, resolve_theme, terminal_width

IGNORE_WALK = {".git", ".venv", "venv", "node_modules", "__pycache__", ".pytest_cache", ".mypy_cache", "dist", "build"}

COMMAND_DESCRIPTIONS: list[tuple[str, str]] = [
    ("/help", "Show all commands and keyboard shortcuts"),
    ("/mode", "Switch between BUILD and PLAN mode (or Tab)"),
    ("/model", "Pick or switch the active AI model"),
    ("/theme", "Switch color theme (dark, light, nord)"),
    ("/agents", "List primary, built-in, and custom subagents"),
    ("/permissions", "View or edit per-tool allow/ask/deny rules"),
    ("/thinking", "Toggle collapsible reasoning summary expansion"),
    ("/expand", "Show full output from recent collapsed tool calls"),
    ("/clear", "Clear context and start a fresh session"),
    ("/compact", "Summarize older turns to free context"),
    ("/timeline", "View or jump to conversation & snapshot timeline"),
    ("/fork", "Branch current conversation into a new session"),
    ("/export", "Export current session transcript to Markdown"),
    ("/memory", "View, save, edit, or delete memory"),
    ("/forget", "Remove entries matching a topic from memory"),
    ("/sessions", "List or search saved sessions (FTS5)"),
    ("/resume", "Resume a saved session by ID"),
    ("/undo", "Revert the last file edit snapshot"),
    ("/redo", "Re-apply an undone file edit snapshot"),
    ("/init", "Scan repo and generate AGENTS.md"),
    ("/skills", "List auto-discovered SKILL.md skills"),
    ("/mcp", "Show connected MCP servers and tools"),
    ("/cost", "Show session tokens and estimated cost"),
    ("/usage", "Show detailed token and context usage breakdown"),
    ("/exit", "Save session summary and quit"),
]

SLASH_COMMANDS = [cmd for cmd, _ in COMMAND_DESCRIPTIONS]


@dataclass(frozen=True)
class PromptVariant:
    style_tag: str
    border_hex_field: str
    mode_badge: str
    badge_color: str
    full_label: str
    compact_label: str


MODE_VARIANTS: dict[str, PromptVariant] = {
    "BUILD": PromptVariant(
        style_tag="border",
        border_hex_field="ptk_border",
        mode_badge="BUILD",
        badge_color="ansigreen",
        full_label=" OpenAgent (Enter: send | Alt+Enter: newline) ",
        compact_label=" OpenAgent ",
    ),
    "PLAN": PromptVariant(
        style_tag="border-plan",
        border_hex_field="ptk_plan",
        mode_badge="PLAN",
        badge_color="ansiyellow",
        full_label=" OpenAgent PLAN (read-only | Alt+Enter: newline) ",
        compact_label=" OpenAgent PLAN ",
    ),
    "SHELL": PromptVariant(
        style_tag="border-shell",
        border_hex_field="ptk_shell",
        mode_badge="SHELL",
        badge_color="ansired",
        full_label=" Shell (!cmd | Esc: chat mode) ",
        compact_label=" Shell ",
    ),
}


def _fuzzy_score(query: str, text: str) -> int | None:
    """Case-insensitive subsequence fuzzy scorer (higher is better, None = no match)."""
    q = query.lower()
    t = text.lower()
    if not q:
        return 0
    if q in t:
        idx = t.index(q)
        return 1000 - idx - len(t) // 4
    qi = 0
    score = 0
    last = -1
    for ti, ch in enumerate(t):
        if ch == q[qi]:
            score += 20 if ti == last + 1 else 5
            if ti == 0 or t[ti - 1] in "/\\_-.":
                score += 15
            last = ti
            qi += 1
            if qi == len(q):
                return score - len(t) // 8
    return None


def _scan_project_files(project_dir: Path, max_files: int = 400) -> list[str]:
    files: list[str] = []
    try:
        for dp, dns, fns in os.walk(project_dir):
            dns[:] = sorted(d for d in dns if d not in IGNORE_WALK and not d.startswith("."))
            for fn in sorted(fns):
                fp = Path(dp) / fn
                try:
                    rel = fp.relative_to(project_dir).as_posix()
                except ValueError:
                    rel = fp.name
                files.append(rel)
                if len(files) >= max_files:
                    return files
    except OSError:
        pass
    return files


class SlashCompleter(Completer):
    """Combined completer for `/` slash commands and `@` file/agent mentions."""

    def __init__(
        self,
        extra_commands: list[tuple[str, str]] | None = None,
        project_dir: Path | None = None,
        agent_names: list[tuple[str, str]] | None = None,
    ) -> None:
        self.items = list(COMMAND_DESCRIPTIONS) + list(extra_commands or [])
        self.project_dir = project_dir
        self.agent_names = agent_names or [
            ("@explore", "Read-only fast search subagent"),
            ("@plan", "Read-only planning subagent"),
            ("@general", "Full multi-step subagent"),
        ]
        self._file_cache: tuple[float, list[str]] = (0.0, [])

    def _get_files(self) -> list[str]:
        if not self.project_dir:
            return []
        now = time.monotonic()
        if now - self._file_cache[0] > 8.0 or not self._file_cache[1]:
            self._file_cache = (now, _scan_project_files(self.project_dir))
        return self._file_cache[1]

    def get_completions(self, document, complete_event):  # type: ignore[no-untyped-def]
        before = document.text_before_cursor
        stripped = before.lstrip()

        if stripped.startswith("/") and " " not in stripped:
            head = stripped.lower()
            for cmd, desc in self.items:
                if cmd.lower().startswith(head) or head.lstrip("/") in cmd.lower():
                    yield Completion(cmd, start_position=-len(stripped), display=cmd, display_meta=desc)
            return

        m = re.search(r"(?:^|\s)@([^\s@]*)$", before)
        if m:
            query = m.group(1)
            replace_len = len(query) + 1
            scored: list[tuple[int, str, str]] = []
            for aname, adesc in self.agent_names:
                s = _fuzzy_score(query, aname.lstrip("@"))
                if s is not None:
                    scored.append((s + 50, aname, f"agent: {adesc}"))
            for rel in self._get_files():
                s = _fuzzy_score(query, rel)
                if s is not None:
                    scored.append((s, f"@{rel}", "file"))
            scored.sort(key=lambda x: (-x[0], x[1]))
            for _, tok, meta in scored[:20]:
                yield Completion(tok, start_position=-replace_len, display=tok, display_meta=meta)


def expand_prompt_references(
    raw: str,
    pasted_chunks: dict[str, str],
    project_dir: Path,
) -> str:
    """Expand collapsed `[Pasted ...]` chips and `@file[#a-b]` references safely."""
    text = raw
    for chip, body in pasted_chunks.items():
        if chip in text:
            text = text.replace(chip, body)

    attachments: list[str] = []
    seen: set[str] = set()
    for m in re.finditer(r"(?:^|\s)@([A-Za-z0-9_./\\-]+)(?:#(\d+)(?:-(\d+))?)?", text):
        token = m.group(1).replace("\\", "/")
        start_s, end_s = m.group(2), m.group(3)
        if token in seen:
            continue
        candidate = (project_dir / token).resolve()
        try:
            candidate.relative_to(project_dir.resolve())
        except ValueError:
            continue
        if not candidate.is_file() or candidate.stat().st_size > 200_000:
            continue
        seen.add(token)
        try:
            lines = candidate.read_text(encoding="utf-8", errors="replace").splitlines()
        except OSError:
            continue
        if start_s:
            a = max(1, int(start_s))
            b = max(a, int(end_s or start_s))
            slice_lines = lines[a - 1 : b]
            label = f"{token}#L{a}-L{b}"
        else:
            slice_lines = lines[:250]
            label = token + (" (first 250 lines)" if len(lines) > 250 else "")
        numbered = "\n".join(slice_lines)
        attachments.append(f'<attached_file path="{label}">\n{numbered}\n</attached_file>')

    if attachments:
        return text + "\n\n" + "\n\n".join(attachments)
    return text


def build_prompt_session(
    state: UIState,
    get_status: Callable[[], dict[str, str]],
    on_toggle_mode: Callable[[], str],
    extra_commands: list[tuple[str, str]] | None = None,
    project_dir: Path | None = None,
    agent_names: list[tuple[str, str]] | None = None,
) -> tuple[PromptSession[str], dict[str, str]]:
    """Build the interactive prompt_toolkit composer session with all bindings and variants."""
    kb = KeyBindings()
    pasted_chunks: dict[str, str] = {}
    paste_counter = [0]

    @kb.add("tab")
    def _toggle_mode(event) -> None:  # type: ignore[no-untyped-def]
        buf = event.app.current_buffer
        text = buf.text
        if text.startswith("/") or "@" in text.split()[-1:] or (text and "@" in text.splitlines()[-1].split(" ")[-1]):
            buf.start_completion(select_first=False)
        else:
            on_toggle_mode()
            event.app.invalidate()

    shell_cond = Condition(lambda: state.shell_mode)

    @kb.add("!")
    def _toggle_shell(event) -> None:  # type: ignore[no-untyped-def]
        buf = event.app.current_buffer
        if not buf.text and not state.shell_mode:
            state.shell_mode = True
            event.app.invalidate()
        else:
            buf.insert_text("!")

    @kb.add("escape", filter=shell_cond)
    def _escape(event) -> None:  # type: ignore[no-untyped-def]
        state.shell_mode = False
        event.app.invalidate()

    @kb.add("backspace", filter=shell_cond)
    def _backspace(event) -> None:  # type: ignore[no-untyped-def]
        buf = event.app.current_buffer
        if not buf.text:
            state.shell_mode = False
            event.app.invalidate()
        else:
            buf.delete_before_cursor(count=1)

    @kb.add("escape", "c-m")
    @kb.add("c-j")
    def _newline(event) -> None:  # type: ignore[no-untyped-def]
        event.current_buffer.insert_text("\n")

    @kb.add("c-p")
    def _palette(event) -> None:  # type: ignore[no-untyped-def]
        event.app.exit(result="/palette")

    leader_map = {
        "m": "/model",
        "t": "/theme",
        "u": "/undo",
        "r": "/redo",
        "c": "/compact",
        "n": "/clear",
        "l": "/sessions",
        "p": "/permissions",
        "o": "/expand",
        "h": "/help",
    }
    for key_char, slash_cmd in leader_map.items():
        @kb.add("c-x", key_char)
        def _leader(event, cmd=slash_cmd) -> None:  # type: ignore[no-untyped-def]
            event.app.exit(result=cmd)

    @kb.add(Keys.BracketedPaste)
    def _paste(event) -> None:  # type: ignore[no-untyped-def]
        raw = event.data.replace("\r\n", "\n").replace("\r", "\n")
        lines = raw.splitlines()
        if len(lines) >= 3 or len(raw) > 150:
            paste_counter[0] += 1
            chip = f"[Pasted ~{len(lines)} lines #{paste_counter[0]}]"
            pasted_chunks[chip] = raw
            event.current_buffer.insert_text(chip)
        else:
            event.current_buffer.insert_text(raw)

    def _active_variant(status: dict[str, str]) -> PromptVariant:
        if state.shell_mode:
            return MODE_VARIANTS["SHELL"]
        return MODE_VARIANTS.get(status.get("mode", "BUILD").upper(), MODE_VARIANTS["BUILD"])

    def _box_width() -> int:
        return max(36, min(110, terminal_width() - 2))

    def _prompt_message() -> HTML:
        s = get_status()
        v = _active_variant(s)
        g = get_glyphs()
        w = _box_width()
        label = v.full_label if w >= 64 else v.compact_label
        fill = max(2, w - 2 - len(label))
        top = f"{g.box_tl}{g.box_hz}<prompt-title>{html.escape(label)}</prompt-title>{g.box_hz * fill}{g.box_tr}"
        return HTML(
            f"<{v.style_tag}>{top}</{v.style_tag}>\n"
            f"<{v.style_tag}>{g.box_vt}</{v.style_tag}> <prompt-glyph>{g.prompt_arrow}</prompt-glyph> "
        )

    def _prompt_continuation(_width, _line_number, _is_soft_wrap):  # type: ignore[no-untyped-def]
        g = get_glyphs()
        v = _active_variant(get_status())
        return HTML(f"<{v.style_tag}>{g.box_vt}</{v.style_tag}>   ")

    def bottom_toolbar() -> HTML:
        s = get_status()
        v = _active_variant(s)
        g = get_glyphs()
        cols = terminal_width()
        w = _box_width()
        bottom = f"{g.box_bl}{g.box_hz * max(10, w - 2)}{g.box_br}"
        tokens = resolve_theme(state.theme_name)
        border_hex = getattr(tokens, v.border_hex_field)
        mode_esc = html.escape(v.mode_badge)
        model_esc = html.escape(middle_truncate(s["model"], 24))
        tok_esc = html.escape(s["tokens"])
        cost_esc = html.escape(s.get("cost", "$0.00"))
        proj_esc = html.escape(middle_truncate(s["project"], 18))
        app_esc = html.escape(s["approval"])
        sep = g.box_vt

        # Responsive toolbar density prevents mid-word clipping on narrow terminals
        if cols < 76:
            bar = f" <b><style fg='{v.badge_color}'>[{mode_esc}]</style></b> {sep} <b>{model_esc}</b> {sep} {tok_esc} "
        elif cols < 104:
            bar = (
                f" <b><style fg='{v.badge_color}'>[{mode_esc}]</style></b> "
                f"{sep} <b>{model_esc}</b> "
                f"{sep} {tok_esc} ({cost_esc}) "
                f"{sep} {proj_esc} "
                f"{sep} <i>Tab · ^P · !</i> "
            )
        else:
            bar = (
                f" <b><style fg='{v.badge_color}'>[{mode_esc}]</style></b> "
                f"{sep} <b>{model_esc}</b> "
                f"{sep} {tok_esc} ({cost_esc}) "
                f"{sep} {proj_esc} "
                f"{sep} {app_esc} "
                f"{sep} <i>Tab:mode · ^P:cmd · !:sh</i> "
            )
        if state.no_color:
            return HTML(f"{bottom}\n{bar}")
        return HTML(f"<style fg='{border_hex}'>{bottom}</style>\n{bar}")

    hist_path = get_home() / "history.txt"
    try:
        hist_path.parent.mkdir(parents=True, exist_ok=True)
        history = FileHistory(str(hist_path))
    except OSError:
        history = InMemoryHistory()

    ptk_output = None
    if sys.platform == "win32":
        try:
            from prompt_toolkit.output.windows10 import is_win_vt100_enabled

            if is_win_vt100_enabled():
                ptk_output = create_output()
        except Exception:
            ptk_output = None

    session: PromptSession[str] = PromptSession(
        message=_prompt_message,
        prompt_continuation=_prompt_continuation,
        key_bindings=kb,
        completer=SlashCompleter(
            extra_commands=extra_commands,
            project_dir=project_dir,
            agent_names=agent_names,
        ),
        complete_while_typing=True,
        reserve_space_for_menu=4,
        bottom_toolbar=bottom_toolbar,
        history=history,
        output=ptk_output,
        style=DynamicStyle(lambda: _ptk_style_for_theme(state.theme_name)),
    )
    return session, pasted_chunks
