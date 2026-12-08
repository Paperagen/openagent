"""Modular OpenAgent terminal UI package (Rich + prompt_toolkit)."""

from __future__ import annotations

import threading
import time
from pathlib import Path
from typing import Any, Callable

from prompt_toolkit import PromptSession
from rich.console import Console
from rich.panel import Panel
from rich.text import Text

from openagent import __version__
from openagent.config import Config
from openagent.ui.composer import (
    COMMAND_DESCRIPTIONS,
    SLASH_COMMANDS,
    SlashCompleter,
    build_prompt_session,
    expand_prompt_references,
)
from openagent.ui.diff_view import build_diff_panel
from openagent.ui.overlays import render_sessions_table, run_approval_prompt, run_option_picker
from openagent.ui.primitives import MarkdownStreamer, SpinnerController, UIState, print_toast, set_terminal_title
from openagent.ui.tokens import (
    THEMES,
    ThemeTokens,
    _box_style,
    get_glyphs,
    middle_truncate,
    no_color_enabled,
    resolve_theme,
    short_arg,
    terminal_width,
)
from openagent.ui.tool_views import (
    _collapse_result,
    _tool_display,
    _verb_for_tool,
    flush_explore_group,
    flush_thinking,
    render_expanded_output,
    render_todo_panel,
    render_tool_row,
    render_turn_footer,
)

__all__ = [
    "COMMAND_DESCRIPTIONS",
    "SLASH_COMMANDS",
    "THEMES",
    "SlashCompleter",
    "TerminalUI",
    "ThemeTokens",
    "_box_style",
    "_collapse_result",
    "_tool_display",
    "_verb_for_tool",
    "expand_prompt_references",
    "no_color_enabled",
    "resolve_theme",
]

_BANNER_WIDE = r"""  ___                   _                    _
 / _ \ _ __   ___ _ __ / \   __ _  ___ _ __ | |_
| | | | '_ \ / _ \ '_ / _ \ / _` |/ _ \ '_ \| __|
| |_| | |_) |  __/ | / ___ \ (_| |  __/ | | | |_
 \___/| .__/ \___|_|/_/   \_\__, |\___|_| |_|\__|
      |_|                   |___/"""

_BANNER_COMPACT = "OpenAgent"


class TerminalUI:
    """Facade coordinating UIState, tokens, primitives, tool views, overlays, and composer."""

    def __init__(self, console: Console | None = None, theme: str = "dark") -> None:
        no_color = no_color_enabled()
        resolved = theme if theme in THEMES else "dark"
        self.console = console or Console(no_color=no_color)
        self.state = UIState(theme_name=resolved, no_color=no_color)
        self._lock = threading.Lock()
        self._spinner = SpinnerController(self.console, self.state)
        self._markdown = MarkdownStreamer(self.console)

    # Compatibility properties mapped onto state container
    @property
    def no_color(self) -> bool:
        return self.state.no_color

    @property
    def theme_name(self) -> str:
        return self.state.theme_name

    @property
    def show_thinking(self) -> bool:
        return self.state.show_thinking

    @show_thinking.setter
    def show_thinking(self, value: bool) -> None:
        self.state.show_thinking = bool(value)

    @property
    def tokens(self) -> ThemeTokens:
        return resolve_theme(self.state.theme_name)

    def _t(self, key: str) -> str:
        if self.state.no_color:
            return ""
        return THEMES.get(self.state.theme_name, THEMES["dark"]).get(key, "")

    def consume_shell_mode(self) -> bool:
        was = self.state.shell_mode
        self.state.shell_mode = False
        return was

    def set_theme(self, theme_name: str) -> bool:
        t = theme_name.lower().strip()
        if t not in THEMES:
            return False
        self.state.theme_name = t
        return True

    def set_title(self, title: str) -> None:
        set_terminal_title(self.console, title, self.state.no_color)

    def toast(self, message: str, *, kind: str = "info") -> None:
        with self._lock:
            print_toast(self.console, message, self.tokens, kind=kind, no_color=self.state.no_color)

    def print_banner(self, cfg: Config, session_id: str, skill_names: list[str], mcp_count: int) -> None:
        cols = self.console.width or terminal_width()
        art = _BANNER_WIDE if cols >= 64 else _BANNER_COMPACT
        tok = self.tokens
        g = get_glyphs()
        nc = self.state.no_color
        mode_style = "" if nc else (f"bold {tok.build}" if cfg.mode == "BUILD" else f"bold {tok.plan}")
        pri_style = "" if nc else f"bold {tok.primary}"
        muted = "" if nc else tok.muted
        folder_disp = middle_truncate(str(cfg.project_dir), max(24, cols - 20))

        body = Text()
        body.append(art, style=pri_style)
        body.append(f"  v{__version__}\n\n", style="bold" if not nc else "")

        body.append("  Folder   ", style=muted)
        body.append(f"{folder_disp}\n")
        body.append("  Model    ", style=muted)
        body.append(f"{cfg.model}    ", style="bold" if not nc else "")
        body.append("Mode ", style=muted)
        body.append(f"{cfg.mode}    ", style=mode_style)
        body.append("Approval ", style=muted)
        body.append(f"{cfg.approval}\n", style="bold" if not nc else "")

        body.append("  Session  ", style=muted)
        body.append(f"{session_id}    ")
        body.append("Theme ", style=muted)
        body.append(f"{self.state.theme_name}    ")
        body.append("Skills ", style=muted)
        body.append(f"{len(skill_names)}    ")
        body.append("MCP ", style=muted)
        body.append(f"{mcp_count}\n\n")

        tips = [
            ("/help / Ctrl+P", "commands & shortcuts palette"),
            ("/init", "scan repo & generate AGENTS.md   @ files   ! shell"),
            ("Tab", "toggle BUILD / PLAN mode anytime"),
        ]
        for idx, (key, desc) in enumerate(tips):
            body.append(f"  {g.bullet} ", style="" if nc else tok.primary)
            body.append(key, style="bold" if not nc else "")
            body.append(f" - {desc}" + ("\n" if idx < len(tips) - 1 else ""), style=muted if cols < 72 else "")

        self.console.print(Panel.fit(body, border_style="" if nc else tok.primary, box=g.box_style, padding=(1, 2)))
        self.set_title(f"OpenAgent - {cfg.project_dir.name}")

    def start_turn(self, get_tokens: Callable[[], int]) -> None:
        with self._lock:
            self.state.turn_start = time.monotonic()
            self.state.get_tokens = get_tokens
            self.state.verb_idx = 0
            self.state.status_verb = "Thinking..."
            self.state.thinking_chunks.clear()
            self.state.explore.files.clear()
            self.state.explore.searches = 0
            self.state.explore.lists = 0

    def on_thinking(self, text: str) -> None:
        with self._lock:
            self.state.thinking_chunks.append(text)
            first_line = "".join(self.state.thinking_chunks).strip().splitlines()[0] if self.state.thinking_chunks else ""
            self.state.status_verb = f"Thinking: {short_arg(first_line, 40)}" if first_line else "Reasoning..."

    def on_llm_wait(self) -> None:
        verbs = ("Thinking...", "Reasoning...", "Analyzing...")
        with self._lock:
            self._spinner.stop()
            flush_thinking(self.console, self.state, self.tokens)
            self.state.status_verb = verbs[self.state.verb_idx % len(verbs)]
            self.state.verb_idx += 1
            self._spinner.start(self.tokens)

    def stream_chunk(self, text: str) -> None:
        with self._lock:
            self._spinner.stop()
            flush_thinking(self.console, self.state, self.tokens)
            flush_explore_group(self.console, self.state, self.tokens)
            self._markdown.push(text, self.tokens.code_theme)

    def end_stream(self) -> None:
        with self._lock:
            self._spinner.stop()
            flush_thinking(self.console, self.state, self.tokens)
            flush_explore_group(self.console, self.state, self.tokens)
            self._markdown.finish(self.tokens.code_theme)

    def finish_turn_footer(self, mode: str, model: str, duration: float, tokens: int, cost_usd: float) -> None:
        with self._lock:
            render_turn_footer(
                self.console,
                self.tokens,
                mode=mode,
                model=model,
                duration=duration,
                total_tokens=tokens,
                cost_usd=cost_usd,
                no_color=self.state.no_color,
            )

    def show_diff(self, path: str, diff: str) -> None:
        self.end_stream()
        with self._lock:
            self.console.print(
                build_diff_panel(
                    path,
                    diff,
                    self.tokens,
                    no_color=self.state.no_color,
                    console_width=self.console.width or terminal_width(),
                )
            )

    def show_todos(self, todos: list[dict[str, str]]) -> None:
        self.end_stream()
        with self._lock:
            render_todo_panel(self.console, todos, self.tokens, no_color=self.state.no_color)

    def show_expanded_outputs(self) -> None:
        with self._lock:
            render_expanded_output(self.console, self.state, self.tokens)

    def show_tool_event(
        self,
        phase: str,
        name: str,
        args: dict[str, Any],
        result: str = "",
        diff: tuple[str, str] | None = None,
    ) -> None:
        if phase == "start":
            self.end_stream()
            with self._lock:
                self.state.status_verb = _verb_for_tool(name, args)
                self._spinner.start(self.tokens)
            return

        if phase == "end":
            with self._lock:
                self._spinner.stop()
                flush_thinking(self.console, self.state, self.tokens)
                render_tool_row(self.console, self.state, self.tokens, name, args, result, diff)

    def confirm(self, tool_name: str, detail: str, diff_preview: tuple[str, str] | None = None) -> Any:
        self.end_stream()
        with self._lock:
            return run_approval_prompt(
                self.console,
                self.tokens,
                tool_name,
                detail,
                diff_preview,
                no_color=self.state.no_color,
            )

    def pick_option(self, title: str, options: list[tuple[str, str]]) -> str | None:
        return run_option_picker(
            self.console,
            self.state.theme_name,
            title,
            options,
            no_color=self.state.no_color,
        )

    def create_prompt_session(
        self,
        get_status: Callable[[], dict[str, str]],
        on_toggle_mode: Callable[[], str],
        extra_commands: list[tuple[str, str]] | None = None,
        project_dir: Path | None = None,
        agent_names: list[tuple[str, str]] | None = None,
    ) -> tuple[PromptSession[str], dict[str, str]]:
        return build_prompt_session(
            self.state,
            get_status,
            on_toggle_mode,
            extra_commands=extra_commands,
            project_dir=project_dir,
            agent_names=agent_names,
        )

    def print_sessions_table(self, rows: list[dict]) -> None:
        render_sessions_table(self.console, rows, self.tokens, no_color=self.state.no_color)
