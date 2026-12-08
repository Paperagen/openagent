"""Semantic design tokens, theme palettes, glyph fallbacks, and breakpoint helpers."""

from __future__ import annotations

import os
import shutil
import sys
from dataclasses import dataclass
from typing import Any

from prompt_toolkit.styles import Style
from rich import box


@dataclass(frozen=True)
class ThemeTokens:
    name: str
    primary: str
    accent: str
    build: str
    plan: str
    shell: str
    muted: str
    success: str
    warning: str
    error: str
    code_theme: str
    ptk_border: str
    ptk_plan: str
    ptk_shell: str
    ptk_toolbar: str
    ptk_menu: str
    ptk_menu_cur: str
    ptk_meta: str
    ptk_meta_cur: str
    diff_add_fg: str
    diff_add_bg: str
    diff_del_fg: str
    diff_del_bg: str
    diff_hunk: str
    syntax_keyword: str
    syntax_func: str
    syntax_string: str
    syntax_comment: str
    syntax_number: str


THEME_TOKENS: dict[str, ThemeTokens] = {
    "dark": ThemeTokens(
        name="dark",
        primary="#38bdf8",
        accent="#0284c7",
        build="#22c55e",
        plan="#eab308",
        shell="#f97316",
        muted="dim",
        success="green",
        warning="yellow",
        error="bold #ef4444",
        code_theme="monokai",
        ptk_border="#38bdf8",
        ptk_plan="#eab308",
        ptk_shell="#f59e0b",
        ptk_toolbar="bg:#0f172a #cbd5e1",
        ptk_menu="bg:#1e293b #e2e8f0",
        ptk_menu_cur="bg:#0284c7 #ffffff bold",
        ptk_meta="bg:#1e293b #94a3b8",
        ptk_meta_cur="bg:#0369a1 #e0f2fe",
        diff_add_fg="bold #4ade80",
        diff_add_bg="#052e16",
        diff_del_fg="bold #f87171",
        diff_del_bg="#450a0a",
        diff_hunk="bold #38bdf8",
        syntax_keyword="#c084fc",
        syntax_func="bold #38bdf8",
        syntax_string="#facc15",
        syntax_comment="dim italic",
        syntax_number="#60a5fa",
    ),
    "light": ThemeTokens(
        name="light",
        primary="#0369a1",
        accent="#0284c7",
        build="#15803d",
        plan="#a16207",
        shell="#c2410c",
        muted="#475569",
        success="#15803d",
        warning="#a16207",
        error="bold #dc2626",
        code_theme="friendly",
        ptk_border="#0369a1",
        ptk_plan="#ca8a04",
        ptk_shell="#ea580c",
        ptk_toolbar="bg:#e2e8f0 #0f172a",
        ptk_menu="bg:#f1f5f9 #0f172a",
        ptk_menu_cur="bg:#0284c7 #ffffff bold",
        ptk_meta="bg:#f1f5f9 #475569",
        ptk_meta_cur="bg:#0369a1 #f8fafc",
        diff_add_fg="bold #15803d",
        diff_add_bg="#dcfce7",
        diff_del_fg="bold #b91c1c",
        diff_del_bg="#fee2e2",
        diff_hunk="bold #0369a1",
        syntax_keyword="#7e22ce",
        syntax_func="bold #0369a1",
        syntax_string="#9a3412",
        syntax_comment="#64748b italic",
        syntax_number="#1d4ed8",
    ),
    "nord": ThemeTokens(
        name="nord",
        primary="#88c0d0",
        accent="#5e81ac",
        build="#a3be8c",
        plan="#ebcb8b",
        shell="#d08770",
        muted="#616e88",
        success="#a3be8c",
        warning="#ebcb8b",
        error="bold #bf616a",
        code_theme="nord",
        ptk_border="#88c0d0",
        ptk_plan="#ebcb8b",
        ptk_shell="#d08770",
        ptk_toolbar="bg:#2e3440 #d8dee9",
        ptk_menu="bg:#3b4252 #eceff4",
        ptk_menu_cur="bg:#5e81ac #ffffff bold",
        ptk_meta="bg:#3b4252 #9aa7bd",
        ptk_meta_cur="bg:#4c566a #eceff4",
        diff_add_fg="bold #a3be8c",
        diff_add_bg="#24382c",
        diff_del_fg="bold #bf616a",
        diff_del_bg="#3f2226",
        diff_hunk="bold #88c0d0",
        syntax_keyword="#b48ead",
        syntax_func="bold #88c0d0",
        syntax_string="#ebcb8b",
        syntax_comment="#616e88 italic",
        syntax_number="#b48ead",
    ),
}

# Dict compatibility view preserved for existing callers
THEMES: dict[str, dict[str, str]] = {
    name: {
        "primary": tok.primary,
        "accent": tok.accent,
        "build": tok.build,
        "plan": tok.plan,
        "shell": tok.shell,
        "muted": tok.muted,
        "error": tok.error,
        "code_theme": tok.code_theme,
        "ptk_border": tok.ptk_border,
        "ptk_plan": tok.ptk_plan,
        "ptk_shell": tok.ptk_shell,
        "ptk_toolbar": tok.ptk_toolbar,
        "ptk_menu": tok.ptk_menu,
        "ptk_menu_cur": tok.ptk_menu_cur,
        "ptk_meta": tok.ptk_meta,
        "ptk_meta_cur": tok.ptk_meta_cur,
        "diff_add_bg": f" on {tok.diff_add_bg}",
        "diff_del_bg": f" on {tok.diff_del_bg}",
    }
    for name, tok in THEME_TOKENS.items()
}


@dataclass(frozen=True)
class GlyphSet:
    bullet: str
    dot: str
    check: str
    cross: str
    branch: str
    todo_done: str
    todo_doing: str
    todo_todo: str
    footer_mark: str
    spinner: str
    box_tl: str
    box_tr: str
    box_bl: str
    box_br: str
    box_hz: str
    box_vt: str
    prompt_arrow: str
    box_style: box.Box


UTF8_GLYPHS = GlyphSet(
    bullet="•",
    dot="●",
    check="✓",
    cross="✗",
    branch="└",
    todo_done="☑",
    todo_doing="▶",
    todo_todo="☐",
    footer_mark="■",
    spinner="⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏",
    box_tl="╭",
    box_tr="╮",
    box_bl="╰",
    box_br="╯",
    box_hz="─",
    box_vt="│",
    prompt_arrow="❯",
    box_style=box.ROUNDED,
)

ASCII_GLYPHS = GlyphSet(
    bullet="*",
    dot="*",
    check="+",
    cross="x",
    branch="\\_",
    todo_done="[x]",
    todo_doing="[>]",
    todo_todo="[ ]",
    footer_mark="#",
    spinner="|/-\\",
    box_tl="+",
    box_tr="+",
    box_bl="+",
    box_br="+",
    box_hz="-",
    box_vt="|",
    prompt_arrow=">",
    box_style=box.ASCII,
)


def no_color_enabled() -> bool:
    return bool(os.environ.get("NO_COLOR", "").strip())


def _is_utf8() -> bool:
    enc = (getattr(sys.stdout, "encoding", None) or "").lower()
    return "utf" in enc


def _sym(utf: str, ascii_fb: str) -> str:
    return utf if _is_utf8() else ascii_fb


def _box_style() -> box.Box:
    return box.ROUNDED if _is_utf8() else box.ASCII


def get_glyphs() -> GlyphSet:
    return UTF8_GLYPHS if _is_utf8() else ASCII_GLYPHS


def resolve_theme(theme_name: str) -> ThemeTokens:
    return THEME_TOKENS.get(theme_name.lower().strip(), THEME_TOKENS["dark"])


def terminal_width(fallback: int = 80) -> int:
    return shutil.get_terminal_size((fallback, 24)).columns


def format_tok(n: int) -> str:
    return f"{n / 1000:.1f}k" if n >= 1000 else str(n)


def short_arg(value: Any, max_len: int = 48) -> str:
    s = str(value).replace("\n", " ").strip()
    return s if len(s) <= max_len else s[: max(4, max_len - 3)] + "..."


def middle_truncate(text: str, max_len: int) -> str:
    """Truncate long file paths or strings in the middle so start and basename stay readable."""
    if max_len < 12 or len(text) <= max_len:
        return text
    keep = (max_len - 3) // 2
    return text[:keep] + "..." + text[-(max_len - 3 - keep) :]


def _ptk_style_for_theme(theme_name: str) -> Style:
    if no_color_enabled():
        return Style.from_dict({"bottom-toolbar": "reverse"})
    t = resolve_theme(theme_name)
    return Style.from_dict(
        {
            "border": t.ptk_border,
            "border-plan": t.ptk_plan,
            "border-shell": t.ptk_shell,
            "prompt-title": f"bold {t.ptk_border}",
            "prompt-glyph": f"bold {t.ptk_border}",
            "bottom-toolbar": t.ptk_toolbar,
            "completion-menu.completion": t.ptk_menu,
            "completion-menu.completion.current": t.ptk_menu_cur,
            "completion-menu.meta.completion": t.ptk_meta,
            "completion-menu.meta.completion.current": t.ptk_meta_cur,
            "scrollbar.background": t.ptk_toolbar.split()[0],
            "scrollbar.button": t.ptk_border,
        }
    )
