"""Tests for shadow-git /undo and /redo snapshots."""

from __future__ import annotations

import subprocess
from pathlib import Path

from openagent.undo import UndoManager


def test_undo_and_redo_on_non_git_project(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("OPENAGENT_HOME", str(tmp_path / "home"))
    proj = tmp_path / "nongit"
    proj.mkdir()
    f = proj / "hello.py"
    f.write_text("v1\n", encoding="utf-8")

    mgr = UndoManager(proj)
    mgr.before_edit("before edit 1")
    f.write_text("v2\n", encoding="utf-8")
    mgr.after_edit("edit hello.py to v2")

    new_file = proj / "extra.py"
    mgr.before_edit("before create extra")
    new_file.write_text("created\n", encoding="utf-8")
    mgr.after_edit("create extra.py")

    assert f.read_text(encoding="utf-8") == "v2\n"
    assert new_file.exists()

    ok, _ = mgr.undo()
    assert ok and not new_file.exists()

    ok, _ = mgr.undo()
    assert ok and f.read_text(encoding="utf-8") == "v1\n"

    ok, _ = mgr.redo()
    assert ok and f.read_text(encoding="utf-8") == "v2\n"

    ok, _ = mgr.redo()
    assert ok and new_file.exists()
    # Ensure user project wasn't turned into a git repo
    assert not (proj / ".git").exists()


def test_undo_does_not_touch_existing_git_repo(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("OPENAGENT_HOME", str(tmp_path / "home"))
    proj = tmp_path / "gitproj"
    proj.mkdir()
    subprocess.run(["git", "init"], cwd=proj, capture_output=True, check=True)
    subprocess.run(["git", "config", "user.email", "u@test"], cwd=proj, capture_output=True, check=True)
    subprocess.run(["git", "config", "user.name", "User"], cwd=proj, capture_output=True, check=True)
    (proj / "main.py").write_text("orig\n", encoding="utf-8")
    subprocess.run(["git", "add", "."], cwd=proj, capture_output=True, check=True)
    subprocess.run(["git", "commit", "-m", "user commit"], cwd=proj, capture_output=True, check=True)
    before_head = subprocess.run(["git", "rev-parse", "HEAD"], cwd=proj, capture_output=True, text=True, check=True).stdout

    mgr = UndoManager(proj)
    mgr.before_edit("before")
    (proj / "main.py").write_text("edited\n", encoding="utf-8")
    mgr.after_edit("edit main.py")

    ok, _ = mgr.undo()
    assert ok and (proj / "main.py").read_text(encoding="utf-8") == "orig\n"
    after_head = subprocess.run(["git", "rev-parse", "HEAD"], cwd=proj, capture_output=True, text=True, check=True).stdout
    assert before_head == after_head
