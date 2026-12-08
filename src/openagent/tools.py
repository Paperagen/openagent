"""Built-in tools, schemas, and parallel-read / serial-write dispatcher."""

from __future__ import annotations

import difflib
import html
import json
import os
import re
import subprocess
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable

import httpx

from openagent.config import Config, debug_log
from openagent.hooks import run_hooks
from openagent.lsp import collect_diagnostics
from openagent.mcp_client import MCPManager
from openagent.memory import MemoryStore
from openagent.safety import READ_ONLY_TOOLS, check_permission, redact_secrets, resolve_project_path
from openagent.sessions import SessionStore
from openagent.undo import UndoManager

IGNORE_DIRS = {".git", ".venv", "venv", "node_modules", "__pycache__", ".pytest_cache", ".mypy_cache"}
MAX_TOOL_OUTPUT = 12_000


def _truncate(text: str, limit: int = MAX_TOOL_OUTPUT) -> str:
    if len(text) <= limit:
        return text
    half = limit // 2
    return text[:half] + f"\n\n... [truncated {len(text) - limit} chars] ...\n\n" + text[-half:]


def _unified_diff(path: Path, old_text: str, new_text: str, root: Path) -> str:
    try:
        rel = str(path.relative_to(root))
    except ValueError:
        rel = str(path)
    lines = list(
        difflib.unified_diff(
            old_text.splitlines(keepends=True),
            new_text.splitlines(keepends=True),
            fromfile=f"a/{rel}",
            tofile=f"b/{rel}",
        )
    )
    return "".join(lines[:160]) + ("\n... [diff truncated]" if len(lines) > 160 else "")


BUILTIN_SCHEMAS: list[dict[str, Any]] = [
    {
        "name": "read_file",
        "description": "Read a file with line numbers. Use offset and limit for large files.",
        "parameters": {
            "type": "object",
            "properties": {
                "path": {"type": "string", "description": "File path (relative to cwd or absolute)."},
                "offset": {"type": "integer", "description": "1-based starting line number (default 1)."},
                "limit": {"type": "integer", "description": "Max lines to read (default 250)."},
            },
            "required": ["path"],
        },
    },
    {
        "name": "write_file",
        "description": "Create or overwrite a file inside the project directory.",
        "parameters": {
            "type": "object",
            "properties": {
                "path": {"type": "string", "description": "Target file path within project."},
                "content": {"type": "string", "description": "Full file content to write."},
            },
            "required": ["path", "content"],
        },
    },
    {
        "name": "edit_file",
        "description": "Replace an exact string in an existing file inside the project.",
        "parameters": {
            "type": "object",
            "properties": {
                "path": {"type": "string", "description": "Target file path within project."},
                "old_string": {"type": "string", "description": "Exact existing text to replace."},
                "new_string": {"type": "string", "description": "Replacement text."},
                "replace_all": {"type": "boolean", "description": "Replace all occurrences (default false)."},
            },
            "required": ["path", "old_string", "new_string"],
        },
    },
    {
        "name": "list_dir",
        "description": "List files and subdirectories in a directory.",
        "parameters": {
            "type": "object",
            "properties": {
                "path": {"type": "string", "description": "Directory path (default '.')."},
            },
        },
    },
    {
        "name": "glob",
        "description": "Find files matching a glob pattern (e.g. '**/*.py').",
        "parameters": {
            "type": "object",
            "properties": {
                "pattern": {"type": "string", "description": "Glob pattern."},
                "path": {"type": "string", "description": "Root directory (default '.')."},
            },
            "required": ["pattern"],
        },
    },
    {
        "name": "grep",
        "description": "Search file contents using a regular expression.",
        "parameters": {
            "type": "object",
            "properties": {
                "pattern": {"type": "string", "description": "Regex pattern to search for."},
                "path": {"type": "string", "description": "File or directory to search (default '.')."},
                "include": {"type": "string", "description": "Optional filename glob filter (e.g. '*.py')."},
            },
            "required": ["pattern"],
        },
    },
    {
        "name": "bash",
        "description": "Run a shell command in the project workspace with timeout and output truncation.",
        "parameters": {
            "type": "object",
            "properties": {
                "command": {"type": "string", "description": "Shell command to execute."},
                "timeout": {"type": "integer", "description": "Timeout in seconds (default 60)."},
            },
            "required": ["command"],
        },
    },
    {
        "name": "web_fetch",
        "description": "Fetch a web URL and return readable text content.",
        "parameters": {
            "type": "object",
            "properties": {
                "url": {"type": "string", "description": "HTTP or HTTPS URL to fetch."},
                "max_chars": {"type": "integer", "description": "Max characters to return (default 10000)."},
            },
            "required": ["url"],
        },
    },
    {
        "name": "todo_list",
        "description": "Update the current session task checklist.",
        "parameters": {
            "type": "object",
            "properties": {
                "todos": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {
                            "id": {"type": "string"},
                            "content": {"type": "string"},
                            "status": {"type": "string", "enum": ["pending", "in_progress", "completed"]},
                        },
                        "required": ["content", "status"],
                    },
                }
            },
            "required": ["todos"],
        },
    },
    {
        "name": "task",
        "description": "Spawn a subagent in an isolated context ('explore', 'plan', or 'general').",
        "parameters": {
            "type": "object",
            "properties": {
                "agent_type": {"type": "string", "enum": ["explore", "plan", "general"]},
                "prompt": {"type": "string", "description": "Self-contained task prompt for the subagent."},
            },
            "required": ["agent_type", "prompt"],
        },
    },
    {
        "name": "memory_save",
        "description": "Save a durable fact to persistent memory ('user', 'global', or 'project'). Never store secrets.",
        "parameters": {
            "type": "object",
            "properties": {
                "target": {"type": "string", "enum": ["user", "global", "project"]},
                "content": {"type": "string", "description": "Concise fact, preference, decision, or TODO."},
            },
            "required": ["target", "content"],
        },
    },
    {
        "name": "memory_update",
        "description": "Update an existing memory entry matched by unique substring.",
        "parameters": {
            "type": "object",
            "properties": {
                "target": {"type": "string", "enum": ["user", "global", "project"]},
                "old_text": {"type": "string", "description": "Unique substring identifying the entry."},
                "new_text": {"type": "string", "description": "Updated entry text."},
            },
            "required": ["target", "old_text", "new_text"],
        },
    },
    {
        "name": "memory_delete",
        "description": "Delete an outdated memory entry matched by unique substring.",
        "parameters": {
            "type": "object",
            "properties": {
                "target": {"type": "string", "enum": ["user", "global", "project"]},
                "match_text": {"type": "string", "description": "Unique substring identifying the entry."},
            },
            "required": ["target", "match_text"],
        },
    },
    {
        "name": "session_search",
        "description": "Search past session transcripts in SQLite FTS5 by keywords.",
        "parameters": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "Keywords to search for."},
                "current_project_only": {"type": "boolean", "description": "Limit to current project (default true)."},
                "limit": {"type": "integer", "description": "Max results (default 6)."},
            },
            "required": ["query"],
        },
    },
]


@dataclass
class ToolContext:
    config: Config
    memory: MemoryStore
    sessions: SessionStore
    undo: UndoManager
    mcp: MCPManager = field(default_factory=MCPManager)
    todos: list[dict[str, str]] = field(default_factory=list)
    session_always: set[str] = field(default_factory=set)
    confirm_fn: Callable[..., Any] | None = None
    on_diff: Callable[[str, str], None] | None = None
    on_todos: Callable[[list[dict[str, str]]], None] | None = None
    on_tool_event: Callable[..., None] | None = None
    subagent_runner: Callable[[str, str], str] | None = None
    allow_subagents: bool = True
    _pending_diff: tuple[str, str] | None = None


def get_tool_schemas(ctx: ToolContext, read_only: bool = False) -> list[dict[str, Any]]:
    """Return tool schemas visible to the model."""
    schemas: list[dict[str, Any]] = []
    for s in BUILTIN_SCHEMAS:
        name = s["name"]
        if not ctx.allow_subagents and name == "task":
            continue
        if read_only and name not in READ_ONLY_TOOLS:
            continue
        if name == "task" and ctx.config.agents:
            custom_copy = json.loads(json.dumps(s))
            agents_enum = ["explore", "plan", "general", *sorted(ctx.config.agents.keys())]
            custom_copy["parameters"]["properties"]["agent_type"]["enum"] = list(dict.fromkeys(agents_enum))
            schemas.append(custom_copy)
        else:
            schemas.append(s)

    if not read_only:
        for t in ctx.mcp.tools.values():
            schemas.append({"name": t.full_name, "description": t.description, "parameters": t.parameters})
    return schemas


def _run_read_file(args: dict[str, Any], ctx: ToolContext) -> str:
    path = resolve_project_path(str(args["path"]), ctx.config.project_dir, ctx.config.cwd, write=False)
    if not path.is_file():
        return f"Error: file not found: {path}"
    offset = max(1, int(args.get("offset", 1)))
    limit = max(1, min(1000, int(args.get("limit", 250))))
    lines = path.read_text(encoding="utf-8", errors="replace").splitlines()
    selected = lines[offset - 1 : offset - 1 + limit]
    numbered = "\n".join(f"{idx}: {line}" for idx, line in enumerate(selected, start=offset))
    header = f"File: {path} (lines {offset}-{offset + len(selected) - 1 if selected else offset} of {len(lines)})\n"
    return _truncate(header + numbered)


def _run_write_file(args: dict[str, Any], ctx: ToolContext) -> str:
    path = resolve_project_path(str(args["path"]), ctx.config.project_dir, ctx.config.cwd, write=True)
    content = str(args["content"])
    old_text = path.read_text(encoding="utf-8", errors="replace") if path.is_file() else ""
    ctx.undo.before_edit(f"before write {path.name}")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")
    ctx.undo.after_edit(f"write_file {path.name}")
    diff = _unified_diff(path, old_text, content, ctx.config.project_dir)
    if diff:
        ctx._pending_diff = (str(path), diff)
    diags = collect_diagnostics(path, ctx.config)
    return f"Wrote {len(content)} chars to {path}.{diags}"


def _run_edit_file(args: dict[str, Any], ctx: ToolContext) -> str:
    path = resolve_project_path(str(args["path"]), ctx.config.project_dir, ctx.config.cwd, write=True)
    if not path.is_file():
        return f"Error: file not found: {path}"
    old_text = path.read_text(encoding="utf-8", errors="replace")
    old_str = str(args["old_string"])
    new_str = str(args["new_string"])
    replace_all = bool(args.get("replace_all", False))

    count = old_text.count(old_str)
    if count == 0:
        return f"Error: old_string not found in {path}."
    if count > 1 and not replace_all:
        return f"Error: old_string matched {count} times in {path}. Provide more context or set replace_all=true."

    updated = old_text.replace(old_str, new_str) if replace_all else old_text.replace(old_str, new_str, 1)
    ctx.undo.before_edit(f"before edit {path.name}")
    path.write_text(updated, encoding="utf-8")
    ctx.undo.after_edit(f"edit_file {path.name}")
    diff = _unified_diff(path, old_text, updated, ctx.config.project_dir)
    if diff:
        ctx._pending_diff = (str(path), diff)
    diags = collect_diagnostics(path, ctx.config)
    return f"Edited {path} ({count if replace_all else 1} replacement).{diags}"


def _run_list_dir(args: dict[str, Any], ctx: ToolContext) -> str:
    path = resolve_project_path(str(args.get("path", ".")), ctx.config.project_dir, ctx.config.cwd, write=False)
    if not path.is_dir():
        return f"Error: not a directory: {path}"
    items = sorted(path.iterdir(), key=lambda p: (not p.is_dir(), p.name.lower()))
    lines = []
    for item in items[:200]:
        if item.is_dir():
            lines.append(f"[DIR]  {item.name}/")
        else:
            lines.append(f"[FILE] {item.name} ({item.stat().st_size} B)")
    if len(items) > 200:
        lines.append(f"... ({len(items) - 200} more entries)")
    return "\n".join(lines) or "(empty directory)"


def _run_glob(args: dict[str, Any], ctx: ToolContext) -> str:
    root = resolve_project_path(str(args.get("path", ".")), ctx.config.project_dir, ctx.config.cwd, write=False)
    pattern = str(args["pattern"])
    if not root.is_dir():
        return f"Error: directory not found: {root}"
    matches: list[str] = []
    for p in root.glob(pattern):
        if any(part in IGNORE_DIRS for part in p.parts):
            continue
        try:
            matches.append(str(p.relative_to(root)))
        except ValueError:
            matches.append(str(p))
        if len(matches) >= 200:
            break
    return "\n".join(sorted(matches)) or "(no matches)"


def _run_grep(args: dict[str, Any], ctx: ToolContext) -> str:
    root = resolve_project_path(str(args.get("path", ".")), ctx.config.project_dir, ctx.config.cwd, write=False)
    pattern = str(args["pattern"])
    include = str(args.get("include", "")).strip()
    try:
        regex = re.compile(pattern)
    except re.error as exc:
        return f"Error: invalid regex '{pattern}': {exc}"

    files: list[Path] = [root] if root.is_file() else []
    if root.is_dir():
        for dirpath, dirnames, filenames in os.walk(root):
            dirnames[:] = [d for d in dirnames if d not in IGNORE_DIRS]
            for fn in filenames:
                fp = Path(dirpath) / fn
                if include and not fp.match(include):
                    continue
                files.append(fp)

    hits: list[str] = []
    for fp in files:
        if fp.stat().st_size > 1_000_000:
            continue
        try:
            text = fp.read_text(encoding="utf-8", errors="strict")
        except (OSError, UnicodeDecodeError):
            continue
        for lineno, line in enumerate(text.splitlines(), start=1):
            if regex.search(line):
                try:
                    rel = fp.relative_to(ctx.config.project_dir)
                except ValueError:
                    rel = fp
                hits.append(f"{rel}:{lineno}: {line[:200]}")
                if len(hits) >= 100:
                    return "\n".join(hits) + "\n... [capped at 100 matches]"
    return "\n".join(hits) or "(no matches)"


def _run_bash(args: dict[str, Any], ctx: ToolContext) -> str:
    cmd = str(args["command"])
    timeout = max(1, min(300, int(args.get("timeout", 60))))
    try:
        proc = subprocess.run(
            cmd,
            shell=True,
            cwd=str(ctx.config.cwd),
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=timeout,
        )
        out = ""
        if proc.stdout:
            out += proc.stdout
        if proc.stderr:
            out += ("\n[stderr]\n" if out else "[stderr]\n") + proc.stderr
        out = redact_secrets(out.strip() or "(no output)")
        return _truncate(f"Exit code: {proc.returncode}\n{out}")
    except subprocess.TimeoutExpired:
        return f"Error: command timed out after {timeout}s."


def _run_web_fetch(args: dict[str, Any], ctx: ToolContext) -> str:
    url = str(args["url"])
    if not url.startswith(("http://", "https://")):
        return "Error: URL must start with http:// or https://"
    max_chars = max(500, min(30_000, int(args.get("max_chars", 10_000))))
    try:
        resp = httpx.get(url, follow_redirects=True, timeout=15.0, headers={"User-Agent": "OpenAgent/0.1"})
        resp.raise_for_status()
        text = resp.text
        if "html" in resp.headers.get("content-type", "").lower() or "<html" in text[:400].lower():
            text = re.sub(r"(?is)<(script|style).*?>.*?</\1>", " ", text)
            text = re.sub(r"(?s)<[^>]+>", " ", text)
            text = html.unescape(re.sub(r"\s+", " ", text)).strip()
        return _truncate(redact_secrets(text), limit=max_chars)
    except Exception as exc:
        return f"Error fetching {url}: {exc}"


def _run_todo_list(args: dict[str, Any], ctx: ToolContext) -> str:
    todos = args.get("todos", [])
    ctx.todos = [
        {"id": str(t.get("id", i + 1)), "content": str(t.get("content", "")), "status": str(t.get("status", "pending"))}
        for i, t in enumerate(todos)
    ]
    lines = [f"[{t['status']}] {t['id']}: {t['content']}" for t in ctx.todos]
    return "Updated todo list:\n" + ("\n".join(lines) or "(empty)")


def _run_task(args: dict[str, Any], ctx: ToolContext) -> str:
    if not ctx.allow_subagents or not ctx.subagent_runner:
        return "Error: subagent execution is not available in this context."
    agent_type = str(args.get("agent_type", "explore")).lower()
    prompt = str(args["prompt"])
    return ctx.subagent_runner(agent_type, prompt)


def _run_memory_save(args: dict[str, Any], ctx: ToolContext) -> str:
    _, msg = ctx.memory.save(str(args["target"]), str(args["content"]))
    return msg


def _run_memory_update(args: dict[str, Any], ctx: ToolContext) -> str:
    _, msg = ctx.memory.update(str(args["target"]), str(args["old_text"]), str(args["new_text"]))
    return msg


def _run_memory_delete(args: dict[str, Any], ctx: ToolContext) -> str:
    _, msg = ctx.memory.delete(str(args["target"]), str(args["match_text"]))
    return msg


def _run_session_search(args: dict[str, Any], ctx: ToolContext) -> str:
    query = str(args["query"])
    proj_only = bool(args.get("current_project_only", True))
    limit = max(1, min(20, int(args.get("limit", 6))))
    hits = ctx.sessions.search_sessions(
        query,
        project_hash=ctx.config.proj_hash if proj_only else None,
        limit=limit,
    )
    if not hits:
        return "No matching past sessions found."
    lines = []
    for h in hits:
        sid = h.get("session_id") or h.get("id")
        title = h.get("title") or "(untitled)"
        when = h.get("updated_at", "")
        snippet = h.get("snippet") or h.get("summary") or ""
        lines.append(f"- [{sid}] ({when}) {title}: {snippet}")
    return "\n".join(lines)


_HANDLERS: dict[str, Callable[[dict[str, Any], ToolContext], str]] = {
    "read_file": _run_read_file,
    "write_file": _run_write_file,
    "edit_file": _run_edit_file,
    "list_dir": _run_list_dir,
    "glob": _run_glob,
    "grep": _run_grep,
    "bash": _run_bash,
    "web_fetch": _run_web_fetch,
    "todo_list": _run_todo_list,
    "task": _run_task,
    "memory_save": _run_memory_save,
    "memory_update": _run_memory_update,
    "memory_delete": _run_memory_delete,
    "session_search": _run_session_search,
}


def _preview_diff_for_approval(name: str, args: dict[str, Any], ctx: ToolContext) -> tuple[str, str] | None:
    """Pre-compute unified diff cleanly before asking permission for write/edit."""
    if not ctx.confirm_fn or name not in ("write_file", "edit_file"):
        return None
    try:
        path = resolve_project_path(str(args["path"]), ctx.config.project_dir, ctx.config.cwd, write=True)
    except Exception:
        return None
    if name == "write_file":
        old_text = path.read_text(encoding="utf-8", errors="replace") if path.is_file() else ""
        diff = _unified_diff(path, old_text, str(args.get("content", "")), ctx.config.project_dir)
        return (str(path), diff) if diff else None
    if not path.is_file():
        return None
    old_text = path.read_text(encoding="utf-8", errors="replace")
    old_str = str(args.get("old_string", ""))
    new_str = str(args.get("new_string", ""))
    if not old_str or old_str not in old_text:
        return None
    replace_all = bool(args.get("replace_all", False))
    updated = old_text.replace(old_str, new_str) if replace_all else old_text.replace(old_str, new_str, 1)
    diff = _unified_diff(path, old_text, updated, ctx.config.project_dir)
    return (str(path), diff) if diff else None


def execute_single_tool(name: str, args: dict[str, Any], ctx: ToolContext) -> str:
    """Validate permissions, run hooks, execute one tool, and return text result."""
    debug_log(f"Tool start: {name} args_keys={list(args.keys())}")
    ctx._pending_diff = None
    if ctx.on_tool_event:
        ctx.on_tool_event("start", name, args)

    diff_preview = _preview_diff_for_approval(name, args, ctx)
    allowed, reason = check_permission(
        name,
        args,
        mode=ctx.config.mode,
        approval=ctx.config.approval,
        confirm_fn=ctx.confirm_fn,
        session_always=ctx.session_always,
        rules=ctx.config.permissions,
        project_dir=ctx.config.project_dir,
        diff_preview=diff_preview,
    )
    if not allowed:
        debug_log(f"Tool denied: {name} -> {reason}")
        res = f"Permission denied: {reason}"
        if ctx.on_tool_event:
            ctx.on_tool_event("end", name, args, res, None)
        return res

    ok, hook_msg = run_hooks(
        ctx.config.hooks.get("pre_tool", []),
        event="pre_tool",
        tool_name=name,
        tool_args=args,
        project_dir=ctx.config.project_dir,
    )
    if not ok:
        debug_log(f"Tool blocked by hook: {name} -> {hook_msg}")
        res = f"Blocked by pre_tool hook: {hook_msg}"
        if ctx.on_tool_event:
            ctx.on_tool_event("end", name, args, res, None)
        return res

    try:
        if name.startswith("mcp__"):
            result = ctx.mcp.call(name, args)
        elif name in _HANDLERS:
            result = _HANDLERS[name](args, ctx)
        else:
            result = f"Error: unknown tool '{name}'"
    except Exception as exc:
        debug_log(f"Tool exception: {name} -> {type(exc).__name__}: {exc}")
        result = f"Error executing {name}: {exc}"

    run_hooks(
        ctx.config.hooks.get("post_tool", []),
        event="post_tool",
        tool_name=name,
        tool_args=args,
        project_dir=ctx.config.project_dir,
        tool_result=result,
    )
    clean_result = redact_secrets(result)
    pending_diff = ctx._pending_diff
    ctx._pending_diff = None
    if ctx.on_tool_event:
        ctx.on_tool_event("end", name, args, clean_result, pending_diff)
    if pending_diff and ctx.on_diff:
        ctx.on_diff(pending_diff[0], pending_diff[1])
    if name == "todo_list" and ctx.on_todos:
        ctx.on_todos(ctx.todos)
    debug_log(f"Tool end: {name} ({len(clean_result)} chars)")
    return clean_result


def dispatch_tool_calls(calls: list[tuple[str, dict[str, Any]]], ctx: ToolContext) -> list[str]:
    """Run independent read-only calls in parallel and mutating calls sequentially."""
    if len(calls) <= 1:
        return [execute_single_tool(name, args, ctx) for name, args in calls]

    all_read_only = all(name in READ_ONLY_TOOLS for name, _ in calls)
    if all_read_only:
        with ThreadPoolExecutor(max_workers=min(6, len(calls))) as pool:
            futures = [pool.submit(execute_single_tool, name, args, ctx) for name, args in calls]
            return [f.result() for f in futures]

    # Mixed batch: run contiguous read-only runs in parallel, mutations serially in order.
    results: list[str] = [""] * len(calls)
    i = 0
    while i < len(calls):
        if calls[i][0] in READ_ONLY_TOOLS:
            j = i
            while j < len(calls) and calls[j][0] in READ_ONLY_TOOLS:
                j += 1
            if j - i > 1:
                with ThreadPoolExecutor(max_workers=min(6, j - i)) as pool:
                    futs = [pool.submit(execute_single_tool, calls[k][0], calls[k][1], ctx) for k in range(i, j)]
                    for idx, fut in enumerate(futs, start=i):
                        results[idx] = fut.result()
            else:
                results[i] = execute_single_tool(calls[i][0], calls[i][1], ctx)
            i = j
        else:
            results[i] = execute_single_tool(calls[i][0], calls[i][1], ctx)
            i += 1
    return results
