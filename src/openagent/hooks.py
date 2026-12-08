"""Simple pre/post tool shell hooks."""

from __future__ import annotations

import json
import os
import subprocess
from pathlib import Path
from typing import Any


def run_hooks(
    commands: list[str],
    *,
    event: str,
    tool_name: str,
    tool_args: dict[str, Any],
    project_dir: Path,
    tool_result: str = "",
) -> tuple[bool, str]:
    """Run configured shell hooks for pre_tool or post_tool.

    Returns (ok, message). Non-zero exit in pre_tool blocks execution.
    """
    if not commands:
        return True, ""

    payload = json.dumps({
        "event": event,
        "tool": tool_name,
        "args": tool_args,
        "result": tool_result[:2000] if tool_result else "",
        "project_dir": str(project_dir),
    })
    env = os.environ.copy()
    env["OPENAGENT_HOOK_EVENT"] = event
    env["OPENAGENT_TOOL_NAME"] = tool_name
    env["OPENAGENT_PROJECT_DIR"] = str(project_dir)

    messages: list[str] = []
    for cmd in commands:
        try:
            proc = subprocess.run(
                cmd,
                shell=True,
                cwd=str(project_dir),
                input=payload,
                env=env,
                capture_output=True,
                text=True,
                timeout=15,
            )
            out = (proc.stderr or proc.stdout or "").strip()
            if proc.returncode != 0:
                reason = out or f"Hook '{cmd}' exited with status {proc.returncode}"
                return False, reason
            if out:
                messages.append(out)
        except Exception as exc:
            return False, f"Hook '{cmd}' failed: {exc}"
    return True, "\n".join(messages)
