"""Tests for modes, approval levels, path sandboxing, bash blocks, and secret redaction."""

from __future__ import annotations

from pathlib import Path

import pytest

from openagent.safety import check_permission, contains_secret, redact_secrets, resolve_project_path


def test_plan_mode_blocks_writes_and_mutating_bash():
    ok, reason = check_permission("write_file", {"path": "a.py", "content": "x"}, mode="PLAN", approval="full-auto")
    assert not ok and "PLAN mode" in reason

    ok, _ = check_permission("bash", {"command": "rm -rf build"}, mode="PLAN", approval="full-auto")
    assert not ok

    ok, _ = check_permission("bash", {"command": "git status"}, mode="PLAN", approval="full-auto")
    assert ok

    ok, _ = check_permission("task", {"agent_type": "explore", "prompt": "find main"}, mode="PLAN", approval="full-auto")
    assert ok

    ok, _ = check_permission("task", {"agent_type": "general", "prompt": "edit"}, mode="PLAN", approval="full-auto")
    assert not ok


def test_approval_levels():
    asked: list[str] = []

    def deny_confirm(tool: str, detail: str) -> bool:
        asked.append(tool)
        return False

    # suggest asks for writes and bash
    ok, _ = check_permission("write_file", {"path": "a.py"}, mode="BUILD", approval="suggest", confirm_fn=deny_confirm)
    assert not ok and asked == ["write_file"]

    # auto-edit allows writes, asks for bash
    asked.clear()
    ok, _ = check_permission("write_file", {"path": "a.py"}, mode="BUILD", approval="auto-edit", confirm_fn=deny_confirm)
    assert ok and asked == []
    ok, _ = check_permission("bash", {"command": "pytest"}, mode="BUILD", approval="auto-edit", confirm_fn=deny_confirm)
    assert not ok and asked == ["bash"]

    # full-auto allows normal bash, asks on risky
    asked.clear()
    ok, _ = check_permission("bash", {"command": "pytest"}, mode="BUILD", approval="full-auto", confirm_fn=deny_confirm)
    assert ok and asked == []
    ok, _ = check_permission("bash", {"command": "git reset --hard HEAD~1"}, mode="BUILD", approval="full-auto", confirm_fn=deny_confirm)
    assert not ok and asked == ["bash"]


def test_dangerous_command_blocked_even_full_auto():
    ok, reason = check_permission("bash", {"command": "rm -rf /"}, mode="BUILD", approval="full-auto")
    assert not ok and "blocked" in reason.lower()


def test_write_path_containment(tmp_path: Path):
    proj = tmp_path / "proj"
    proj.mkdir()
    inside = resolve_project_path("sub/file.py", proj, proj, write=True)
    assert inside == (proj / "sub" / "file.py").resolve()

    with pytest.raises(PermissionError):
        resolve_project_path("../outside.txt", proj, proj, write=True)


def test_secret_detection_and_redaction():
    sample = "my key is AIzaSyDummyKeyValue123456789012345 and token=supersecret12345"
    assert contains_secret(sample)
    cleaned = redact_secrets(sample)
    assert "AIzaSyDummyKeyValue" not in cleaned
    assert "supersecret12345" not in cleaned
    assert "[REDACTED]" in cleaned
