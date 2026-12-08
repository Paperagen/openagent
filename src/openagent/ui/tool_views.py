"""Tool call views: exploration grouping, collapsed results, thinking summary, todo panel, and turn footer."""

from __future__ import annotations

import time
from pathlib import Path
from typing import Any

from rich.console import Console
from rich.panel import Panel
from rich.text import Text

from openagent.ui.primitives import UIState
from openagent.ui.tokens import ThemeTokens, format_tok, get_glyphs, short_arg


def _tool_display(
    name: str,
    args: dict[str, Any],
    diff: tuple[str, str] | None = None,
    *,
    tokens: ThemeTokens | None = None,
    no_color: bool = False,
) -> Text:
    """Build a safe Rich Text line for a tool invocation (never misparses `[...]` as markup)."""
    label_map = {
        "read_file": ("Read", "path"),
        "write_file": ("Write", "path"),
        "edit_file": ("Edit", "path"),
        "list_dir": ("List", "path"),
        "glob": ("Glob", "pattern"),
        "grep": ("Grep", "pattern"),
        "bash": ("Bash", "command"),
        "web_fetch": ("Fetch", "url"),
        "todo_list": ("Todos", "todos"),
        "task": ("Task", "agent_type"),
        "memory_save": ("MemorySave", "target"),
        "memory_update": ("MemoryUpdate", "target"),
        "memory_delete": ("MemoryDelete", "target"),
        "session_search": ("Recall", "query"),
    }
    label, key = label_map.get(name, (name, ""))
    if name == "todo_list":
        arg_preview = f"{len(args.get('todos', []))} items"
    elif name == "list_dir":
        arg_preview = short_arg(args.get("path", "."))
    elif key and key in args:
        arg_preview = short_arg(args[key])
    else:
        arg_preview = short_arg(next(iter(args.values()), "")) if args else ""

    t = Text(f"{label}({arg_preview})")
    if diff:
        added = sum(1 for ln in diff[1].splitlines() if ln.startswith("+") and not ln.startswith("+++"))
        removed = sum(1 for ln in diff[1].splitlines() if ln.startswith("-") and not ln.startswith("---"))
        add_style = "" if no_color else (tokens.success if tokens else "green")
        del_style = "" if no_color else (tokens.error if tokens else "red")
        t.append(f" +{added}", style=add_style)
        t.append(f" -{removed}", style=del_style)
    return t


def _verb_for_tool(name: str, args: dict[str, Any]) -> str:
    if name == "read_file":
        return f"Reading {short_arg(args.get('path', 'file'), 32)}..."
    if name in ("write_file", "edit_file"):
        return f"Editing {short_arg(args.get('path', 'file'), 32)}..."
    if name == "bash":
        cmd = short_arg(args.get("command", ""), 28)
        return "Running tests..." if "pytest" in cmd or "test" in cmd else f"Running {cmd}..."
    if name in ("grep", "glob", "list_dir"):
        return "Searching files..."
    if name == "web_fetch":
        return "Fetching web page..."
    if name == "task":
        return f"Running {args.get('agent_type', 'subagent')} subagent..."
    if name.startswith("memory_") or name == "session_search":
        return "Accessing memory..."
    return f"Running {name}..."


def _collapse_result(name: str, result: str) -> tuple[bool, list[str], bool]:
    """Return (is_error, short_preview_lines, was_truncated)."""
    low = result.lower()
    is_err = low.startswith(("error", "permission denied", "blocked by", "mcp error", "user declined", "rejected:"))
    lines = [ln.rstrip() for ln in result.splitlines() if ln.strip()]

    if name == "bash" and lines and lines[0].startswith("Exit code:"):
        code = lines[0].split(":", 1)[1].strip()
        is_err = is_err or code != "0"
        body = lines[1:]
        if not body:
            return is_err, [f"exit {code}"], False
        shown = body[:3]
        trunc = len(body) > 3
        if trunc:
            shown.append(f"... (+{len(body) - 3} more lines)")
        shown[0] = f"exit {code} - {shown[0]}"
        return is_err, shown, trunc

    if name == "read_file" and lines:
        head = lines[0]
        if "(lines " in head:
            return is_err, ["lines " + head.split("(lines ", 1)[1].rstrip(")")], len(lines) > 4
        return is_err, [head], len(lines) > 4

    if name in ("write_file", "edit_file") and lines:
        summary = lines[0]
        if " to " in summary:
            prefix, p = summary.rsplit(" to ", 1)
            summary = f"{prefix} to {Path(p.rstrip('.')).name}."
        elif summary.startswith("Edited "):
            rest = summary[len("Edited ") :]
            if " (" in rest:
                p, tail = rest.split(" (", 1)
                summary = f"Edited {Path(p).name} ({tail}"
        extra = [ln for ln in lines[1:4] if "LSP diagnostics" in ln or ":" in ln]
        return is_err, [summary, *extra], len(lines) > 4

    if len(lines) <= 3:
        return is_err, lines or ["done"], False
    return is_err, [*lines[:3], f"... (+{len(lines) - 3} more lines)"], True


def flush_thinking(console: Console, state: UIState, tokens: ThemeTokens) -> None:
    if not state.thinking_chunks:
        return
    full = "".join(state.thinking_chunks).strip()
    state.thinking_chunks.clear()
    if not full:
        return
    first_ln = short_arg(full.splitlines()[0], 80)
    elapsed = max(0.0, time.monotonic() - state.turn_start)
    g = get_glyphs()
    if state.show_thinking:
        console.print(
            Panel(
                Text(full),
                title=f"Thought ({elapsed:.1f}s)",
                border_style="" if state.no_color else tokens.warning,
                box=g.box_style,
            )
        )
    else:
        row = Text(f"  + Thought: {first_ln} ({elapsed:.1f}s - /thinking to expand)")
        if not state.no_color:
            row.stylize(tokens.muted)
        console.print(row)


def flush_explore_group(console: Console, state: UIState, tokens: ThemeTokens) -> None:
    if state.explore.is_empty():
        return
    parts: list[str] = []
    if state.explore.files:
        parts.append(f"{len(state.explore.files)} file" + ("s" if len(state.explore.files) != 1 else ""))
    if state.explore.searches:
        parts.append(f"{state.explore.searches} search" + ("es" if state.explore.searches != 1 else ""))
    if state.explore.lists:
        parts.append(f"{state.explore.lists} list" + ("s" if state.explore.lists != 1 else ""))

    g = get_glyphs()
    preview = ", ".join(Path(p).name for p in state.explore.files[:4])
    if len(state.explore.files) > 4:
        preview += f", +{len(state.explore.files) - 4} more"

    line = Text()
    line.append(f"{g.dot} ", style="" if state.no_color else f"bold {tokens.primary}")
    line.append(f"Explored {', '.join(parts)}")
    if preview:
        line.append(f" ({preview})", style="" if state.no_color else tokens.muted)
    console.print(line)
    state.explore.files.clear()
    state.explore.searches = 0
    state.explore.lists = 0


def render_tool_row(
    console: Console,
    state: UIState,
    tokens: ThemeTokens,
    name: str,
    args: dict[str, Any],
    result: str,
    diff: tuple[str, str] | None,
) -> None:
    header_text = _tool_display(name, args, diff=diff, tokens=tokens, no_color=state.no_color)
    state.recent_outputs.append((header_text.plain, result))
    if len(state.recent_outputs) > 20:
        state.recent_outputs.pop(0)

    is_err, preview_lines, was_trunc = _collapse_result(name, result)
    if name in ("read_file", "glob", "grep", "list_dir") and not is_err:
        if name == "read_file" and args.get("path"):
            state.explore.files.append(str(args["path"]))
        elif name in ("glob", "grep"):
            state.explore.searches += 1
        else:
            state.explore.lists += 1
        return

    flush_explore_group(console, state, tokens)
    g = get_glyphs()
    mark = g.cross if is_err else g.check
    mark_color = "" if state.no_color else (tokens.error if is_err else tokens.success)

    hdr = Text()
    hdr.append(f"{g.dot} ", style="" if state.no_color else f"bold {tokens.primary}")
    hdr.append_text(header_text)
    console.print(hdr)

    for i, ln in enumerate(preview_lines):
        row = Text()
        if i == 0:
            row.append(f"  {g.branch} ", style="" if state.no_color else tokens.muted)
            row.append(f"{mark} ", style=mark_color)
            row.append(ln)
        else:
            row.append("      " + ln, style="" if state.no_color else tokens.muted)
        console.print(row)
    if was_trunc:
        hint = Text("      (use /expand or Ctrl+X o for full output)")
        if not state.no_color:
            hint.stylize(tokens.muted)
        console.print(hint)


def render_todo_panel(console: Console, todos: list[dict[str, str]], tokens: ThemeTokens, *, no_color: bool) -> None:
    if not todos:
        return
    g = get_glyphs()
    done = sum(1 for x in todos if x.get("status") == "completed")
    t = Text()
    for idx, item in enumerate(todos):
        st = item.get("status", "pending")
        if st == "completed":
            icon, icon_style = g.todo_done, tokens.success
            text_style = f"strike {tokens.muted}" if not no_color else ""
        elif st == "in_progress":
            icon, icon_style = g.todo_doing, tokens.warning
            text_style = ""
        else:
            icon, icon_style = g.todo_todo, tokens.muted
            text_style = ""
        suffix = "\n" if idx < len(todos) - 1 else ""
        t.append(f" {icon} ", style="" if no_color else icon_style)
        t.append(item.get("content", "") + suffix, style=text_style)

    console.print(
        Panel(
            t,
            title=f"Tasks ({done}/{len(todos)})",
            border_style="" if no_color else tokens.primary,
            box=g.box_style,
        )
    )


def render_turn_footer(
    console: Console,
    tokens: ThemeTokens,
    *,
    mode: str,
    model: str,
    duration: float,
    total_tokens: int,
    cost_usd: float,
    no_color: bool,
) -> None:
    g = get_glyphs()
    mode_style = tokens.build if mode == "BUILD" else tokens.plan
    cost_s = f"${cost_usd:.4f}" if cost_usd >= 0.0001 else "$0.00"
    line = Text()
    line.append(f"{g.footer_mark} {mode}", style="" if no_color else f"bold {mode_style}")
    line.append(
        f" · {model} · {duration:.1f}s · {format_tok(total_tokens)} tok · {cost_s}",
        style="" if no_color else tokens.muted,
    )
    console.print(line)


def render_expanded_output(console: Console, state: UIState, tokens: ThemeTokens) -> None:
    if not state.recent_outputs:
        msg = Text("No recent tool outputs to expand.")
        if not state.no_color:
            msg.stylize(tokens.muted)
        console.print(msg)
        return
    label, body = state.recent_outputs[-1]
    console.print(
        Panel(
            Text(body or "(empty)"),
            title=f"Full Output: {label}",
            border_style="" if state.no_color else tokens.primary,
            box=get_glyphs().box_style,
        )
    )
