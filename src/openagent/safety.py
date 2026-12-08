"""Modes, approval policies, path/command sandboxing, and secret redaction."""

from __future__ import annotations

import fnmatch
import inspect
import re
import shlex
from pathlib import Path
from typing import Any, Callable

from openagent.config import save_project_permission

MODES = ("BUILD", "PLAN")
APPROVAL_LEVELS = ("suggest", "auto-edit", "full-auto")

READ_ONLY_TOOLS = frozenset({
    "read_file",
    "list_dir",
    "glob",
    "grep",
    "web_fetch",
    "session_search",
    "todo_list",
})
WRITE_TOOLS = frozenset({"write_file", "edit_file"})
MEMORY_TOOLS = frozenset({"memory_save", "memory_update", "memory_delete"})

# Patterns that look like API keys, tokens, or credentials.
_SECRET_PATTERNS = [
    re.compile(r"\bAIza[0-9A-Za-z\-_]{20,}\b"),
    re.compile(r"\bsk-(?:proj-|ant-|or-v1-)?[0-9A-Za-z\-_]{20,}\b"),
    re.compile(r"\b(?:ghp|gho|ghu|ghs|ghr)_[0-9A-Za-z]{20,}\b"),
    re.compile(r"\bgithub_pat_[0-9A-Za-z_]{20,}\b"),
    re.compile(r"\bxox[baprs]-[0-9A-Za-z\-]{10,}\b"),
    re.compile(r"\bAKIA[0-9A-Z]{16}\b"),
    re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----"),
    re.compile(r"(?i)\b(bearer)\s+[A-Za-z0-9\-._~+/]{16,}=*"),
    re.compile(r"(?i)\b(api[_-]?key|secret|password|passwd|(?:auth[_-]?|access[_-]?)?token)\s*[:=]\s*['\"]?([^\s'\"]{8,})"),
]

# Unconditionally blocked catastrophic command patterns.
_BLOCKED_COMMAND_PATTERNS = [
    re.compile(r"(?i)\brm\s+(-[a-z]*r[a-z]*f|-[a-z]*f[a-z]*r|--recursive\s+--force)\s+(/|/\*|~|\$HOME|[A-Za-z]:\\?)\s*($|[;&|])"),
    re.compile(r"(?i)\b(mkfs|fdisk|parted|wipefs)\b"),
    re.compile(r"(?i)\bdd\s+.*\bof=/dev/(sd|nvme|vd|hd|disk)"),
    re.compile(r":\(\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:"),
    re.compile(r"(?i)\bformat\s+[a-z]:"),
    re.compile(r"(?i)\b(del|erase|rd|rmdir)\s+/[sqf]+.*[a-z]:\\($|\s)"),
    re.compile(r"(?i)\b(shutdown|reboot|halt|poweroff)\b"),
    re.compile(r"(?i)(curl|wget)\b.*\|\s*(sh|bash|zsh|pwsh|powershell)"),
]

# Risky commands that still trigger confirmation even in full-auto.
_RISKY_COMMAND_PATTERNS = [
    re.compile(r"(?i)\brm\s+-[a-z]*r"),
    re.compile(r"(?i)\bgit\s+(push\s+.*--force|push\s+-f|reset\s+--hard|clean\s+-[a-z]*f)"),
    re.compile(r"(?i)\b(drop\s+table|drop\s+database|truncate\s+table)\b"),
    re.compile(r"(?i)\b(chmod|chown)\s+-R\b"),
]

# Safe read-only commands allowed in PLAN mode.
_PLAN_SAFE_PREFIXES = (
    "ls", "dir", "pwd", "echo", "cat", "type", "head", "tail", "wc",
    "find", "rg", "grep", "ag", "fd", "tree", "which", "where", "where.exe",
    "python --version", "pytest", "git status", "git diff", "git log", "git show", "git branch",
)

_PLAN_MUTATING_TOKENS = (
    ">", ">>", "| tee", "rm ", "del ", "erase ", "mv ", "move ", "cp ", "copy ",
    "mkdir ", "rmdir ", "touch ", "chmod ", "chown ", "pip install", "npm install",
    "git commit", "git push", "git reset", "git checkout", "git clean", "git add",
    "python -c", "powershell ", "pwsh ", "sed -i",
)


def redact_secrets(text: str) -> str:
    """Replace detected credentials/tokens with [REDACTED]."""
    if not text:
        return text
    out = text
    for pat in _SECRET_PATTERNS:
        if pat.groups >= 2:
            out = pat.sub(lambda m: f"{m.group(1)}=[REDACTED]", out)
        elif pat.groups == 1:
            out = pat.sub(lambda m: f"{m.group(1)} [REDACTED]", out)
        else:
            out = pat.sub("[REDACTED]", out)
    return out


def contains_secret(text: str) -> bool:
    """Return True if text appears to contain an API key, password, or token."""
    return any(pat.search(text) for pat in _SECRET_PATTERNS)


def resolve_project_path(raw_path: str, project_root: Path, cwd: Path | None = None, write: bool = False) -> Path:
    """Resolve a path relative to cwd/project_root and enforce project containment on writes."""
    base = (cwd or project_root).resolve()
    proj = project_root.resolve()
    candidate = Path(raw_path).expanduser()
    resolved = (candidate if candidate.is_absolute() else base / candidate).resolve()

    if write:
        try:
            resolved.relative_to(proj)
        except ValueError as exc:
            raise PermissionError(
                f"Write blocked: '{resolved}' is outside project root '{proj}'"
            ) from exc
    return resolved


def is_blocked_command(command: str) -> str | None:
    """Return reason string if command is catastrophically destructive, else None."""
    for pat in _BLOCKED_COMMAND_PATTERNS:
        if pat.search(command):
            return f"Command blocked by safety guard (matches {pat.pattern})"
    return None


def is_risky_command(command: str) -> bool:
    return any(pat.search(command) for pat in _RISKY_COMMAND_PATTERNS)


def is_mutating_bash(command: str) -> bool:
    """Conservative check for whether a shell command may mutate state (for PLAN mode)."""
    stripped = command.strip()
    lower = stripped.lower()
    if any(tok in lower for tok in _PLAN_MUTATING_TOKENS):
        return True
    try:
        tokens = shlex.split(stripped, posix=True)
    except ValueError:
        return True
    if not tokens:
        return False
    cmd_head = " ".join(tokens[:2]).lower()
    cmd_first = tokens[0].lower()
    return not (
        any(cmd_head.startswith(p) or cmd_first == p for p in _PLAN_SAFE_PREFIXES)
    )


ConfirmFn = Callable[..., Any]


def resolve_permission_rule(tool_name: str, args: dict[str, Any], rules: dict[str, str] | None) -> str | None:
    """Resolve optional allow/ask/deny rule by pattern (`tool:glob`), tool name, or `*`."""
    if not rules:
        return None
    tname = tool_name.lower()
    arg_val = str(args.get("command") or args.get("path") or args.get("url") or "").strip()
    # Pattern rules (`bash:git *`, `edit_file:*.md`, etc.) take highest specificity (last match wins).
    matched: str | None = None
    if arg_val:
        for k, v in rules.items():
            if ":" in k:
                rk, pat = k.split(":", 1)
                if rk.strip().lower() == tname and fnmatch.fnmatch(arg_val.lower(), pat.strip().lower()):
                    matched = v.lower()
    if matched:
        return matched
    if tname in rules:
        return rules[tname].lower()
    if "*" in rules:
        return rules["*"].lower()
    return None


def _invoke_confirm(confirm_fn: ConfirmFn, tool_name: str, detail: str, diff_preview: tuple[str, str] | None) -> Any:
    try:
        sig = inspect.signature(confirm_fn)
        params = list(sig.parameters.values())
        has_var = any(p.kind in (inspect.Parameter.VAR_POSITIONAL, inspect.Parameter.VAR_KEYWORD) for p in params)
        if has_var or "diff_preview" in sig.parameters or len(params) >= 3:
            return confirm_fn(tool_name, detail, diff_preview)
    except (TypeError, ValueError):
        pass
    return confirm_fn(tool_name, detail)


def check_permission(
    tool_name: str,
    args: dict,
    *,
    mode: str,
    approval: str,
    confirm_fn: ConfirmFn | None = None,
    session_always: set[str] | None = None,
    rules: dict[str, str] | None = None,
    project_dir: Path | None = None,
    diff_preview: tuple[str, str] | None = None,
) -> tuple[bool, str]:
    """Check mode, explicit rules, and approval level before executing a tool.

    Returns (allowed, reason_if_denied).
    """
    mode = mode.upper()
    approval = approval.lower()

    # 1. Mode gate: PLAN is strictly read-only.
    if mode == "PLAN":
        if tool_name in WRITE_TOOLS or tool_name in MEMORY_TOOLS:
            return False, f"Blocked in PLAN mode: '{tool_name}' modifies files or memory."
        if tool_name == "task":
            sub_type = str(args.get("agent_type", "explore")).lower()
            if sub_type not in ("explore", "plan"):
                return False, f"Blocked in PLAN mode: subagent '{sub_type}' can mutate state."
        if tool_name == "bash":
            cmd = str(args.get("command", ""))
            if is_mutating_bash(cmd):
                return False, "Blocked in PLAN mode: only read-only inspection commands are allowed."
            return True, ""

    # 2. Bash hard-blocks (always enforced regardless of approval level or rules).
    if tool_name == "bash":
        cmd = str(args.get("command", ""))
        blocked = is_blocked_command(cmd)
        if blocked:
            return False, blocked

    reject_reason: list[str] = []

    def _ask(detail: str) -> bool:
        if not confirm_fn:
            return True
        ans = _invoke_confirm(confirm_fn, tool_name, detail, diff_preview)
        if ans == "always":
            if session_always is not None:
                session_always.add(tool_name)
            return True
        if ans == "project":
            if rules is not None:
                rules[tool_name.lower()] = "allow"
            if project_dir is not None:
                save_project_permission(project_dir, tool_name, "allow")
            return True
        if isinstance(ans, tuple) and len(ans) >= 2 and ans[0] == "reject":
            reject_reason.append(str(ans[1]))
            return False
        return bool(ans)

    def _deny_msg(default_msg: str) -> str:
        return f"Rejected: {reject_reason[0]}" if reject_reason else default_msg

    # 3. Explicit per-tool / pattern permission rules (deny / allow / ask).
    rule = resolve_permission_rule(tool_name, args, rules)
    if rule == "deny":
        return False, f"Denied by permission rule for '{tool_name}'."
    if rule == "allow":
        if tool_name == "bash" and is_risky_command(str(args.get("command", ""))):
            if not _ask(f"Risky command: {args.get('command', '')}"):
                return False, _deny_msg("User declined risky command.")
        return True, ""
    if rule == "ask":
        detail = args.get("path") or args.get("command") or str(args)
        if not _ask(str(detail)):
            return False, _deny_msg(f"User declined {tool_name}.")
        return True, ""

    # 4. Read-only tools & internal todo tracking need no approval.
    if tool_name in READ_ONLY_TOOLS:
        return True, ""

    # 5. Approval policy fallback.
    if approval == "full-auto":
        if tool_name == "bash" and is_risky_command(str(args.get("command", ""))):
            if not _ask(f"Risky command: {args.get('command', '')}"):
                return False, _deny_msg("User declined risky command.")
        return True, ""

    if session_always is not None and tool_name in session_always:
        if tool_name == "bash" and is_risky_command(str(args.get("command", ""))):
            if not _ask(f"Risky command: {args.get('command', '')}"):
                return False, _deny_msg("User declined risky command.")
        return True, ""

    if approval == "auto-edit":
        if tool_name in WRITE_TOOLS or tool_name in MEMORY_TOOLS or tool_name == "task":
            return True, ""
        detail = args.get("command") or str(args)
        if not _ask(str(detail)):
            return False, _deny_msg(f"User declined {tool_name}.")
        return True, ""

    # approval == "suggest": ask for every write, command, memory mutation, or MCP call.
    if tool_name.startswith("memory_"):
        detail = f"{args.get('target', 'project')}: {args.get('content') or args.get('new_text') or args.get('match_text') or ''}"
    else:
        detail = args.get("path") or args.get("command") or str(args)
    if not _ask(str(detail)):
        return False, _deny_msg(f"User declined {tool_name}.")
    return True, ""
