"""Decoupled UI state store, thread-safe spinner, markdown streamer, and toast helpers."""

from __future__ import annotations

import sys
import threading
import time
from dataclasses import dataclass, field
from typing import Callable

from rich.console import Console
from rich.live import Live
from rich.markdown import Markdown
from rich.text import Text

from openagent.ui.tokens import ThemeTokens, format_tok, get_glyphs


@dataclass
class ExploreBucket:
    files: list[str] = field(default_factory=list)
    searches: int = 0
    lists: int = 0

    def is_empty(self) -> bool:
        return not self.files and self.searches == 0 and self.lists == 0


@dataclass
class UIState:
    theme_name: str = "dark"
    no_color: bool = False
    show_thinking: bool = False
    shell_mode: bool = False
    turn_start: float = 0.0
    verb_idx: int = 0
    status_verb: str = "Thinking..."
    get_tokens: Callable[[], int] = lambda: 0
    thinking_chunks: list[str] = field(default_factory=list)
    explore: ExploreBucket = field(default_factory=ExploreBucket)
    recent_outputs: list[tuple[str, str]] = field(default_factory=list)


class SpinnerController:
    """Thread-safe animated status line showing changing verbs, elapsed time, and token count."""

    def __init__(self, console: Console, state: UIState) -> None:
        self._console = console
        self._state = state
        self._live: Live | None = None
        self._stop: threading.Event | None = None
        self._thread: threading.Thread | None = None

    def start(self, tokens: ThemeTokens) -> None:
        if not self._console.is_terminal or self._live is not None:
            return
        frames = get_glyphs().spinner
        stop_evt = threading.Event()
        self._stop = stop_evt
        pri = "" if self._state.no_color else tokens.primary
        live = Live(Text("", style=pri), console=self._console, refresh_per_second=10, transient=True)
        live.start()
        self._live = live

        def _tick() -> None:
            i = 0
            while not stop_evt.is_set():
                elapsed = max(0.0, time.monotonic() - self._state.turn_start)
                tok = self._state.get_tokens()
                frame = frames[i % len(frames)]
                verb = self._state.status_verb
                t = Text()
                t.append(f"{frame} ", style=f"bold {pri}" if pri else "")
                t.append(verb, style=pri)
                t.append(f"  ({elapsed:.1f}s", style="dim" if not self._state.no_color else "")
                if tok > 0:
                    t.append(f" · {format_tok(tok)} tok", style="dim" if not self._state.no_color else "")
                t.append(")", style="dim" if not self._state.no_color else "")
                try:
                    live.update(t)
                except Exception:
                    break
                i += 1
                stop_evt.wait(0.12)

        th = threading.Thread(target=_tick, daemon=True)
        self._thread = th
        th.start()

    def stop(self) -> None:
        if self._stop is not None:
            self._stop.set()
            self._stop = None
        if self._thread is not None:
            self._thread.join(timeout=0.4)
            self._thread = None
        if self._live is not None:
            try:
                self._live.stop()
            except Exception:
                pass
            self._live = None


class MarkdownStreamer:
    """Streams Rich Markdown live in TTY or raw UTF-8 stdout when piped/headless."""

    def __init__(self, console: Console) -> None:
        self._console = console
        self._live: Live | None = None
        self._buffer: str = ""
        self._plain_open: bool = False

    def push(self, text: str, code_theme: str) -> None:
        if self._console.is_terminal:
            if self._live is None:
                self._console.print()
                self._buffer = ""
                self._live = Live(
                    Markdown("", code_theme=code_theme),
                    console=self._console,
                    refresh_per_second=12,
                    vertical_overflow="visible",
                )
                self._live.start()
            self._buffer += text
            self._live.update(Markdown(self._buffer, code_theme=code_theme))
        else:
            if not self._plain_open:
                self._console.print()
                self._plain_open = True
            sys.stdout.write(text)
            sys.stdout.flush()

    def finish(self, code_theme: str) -> None:
        if self._live is not None:
            try:
                self._live.update(Markdown(self._buffer, code_theme=code_theme))
                self._live.stop()
            except Exception:
                pass
            self._live = None
            self._buffer = ""
        if self._plain_open:
            sys.stdout.write("\n")
            sys.stdout.flush()
            self._plain_open = False


def set_terminal_title(console: Console, title: str, no_color: bool) -> None:
    if console.is_terminal and not no_color:
        try:
            sys.stdout.write(f"\x1b]0;{title}\x07")
            sys.stdout.flush()
        except OSError:
            pass


def print_toast(console: Console, message: str, tokens: ThemeTokens, *, kind: str = "info", no_color: bool = False) -> None:
    g = get_glyphs()
    icon = g.check if kind == "success" else (g.cross if kind == "error" else g.dot)
    if no_color:
        console.print(f"{icon} {message}")
        return
    style = tokens.success if kind == "success" else (tokens.error if kind == "error" else tokens.primary)
    console.print(f"[{style}]{icon}[/{style}] {message}")
