"""Shadow-git snapshot manager for /undo and /redo without touching user git history."""

from __future__ import annotations

import os
import subprocess
from pathlib import Path

from openagent.config import get_home, project_hash

_EXCLUDES = """
.git/
.venv/
venv/
node_modules/
__pycache__/
*.pyc
.pytest_cache/
dist/
build/
.openagent/
"""


class UndoManager:
    """Tracks file edit snapshots in ~/.openagent/snapshots/<project-hash>.git."""

    def __init__(self, project_dir: Path) -> None:
        self.project_dir = project_dir.resolve()
        self.git_dir = get_home() / "snapshots" / f"{project_hash(self.project_dir)}.git"
        self.timeline: list[tuple[str, str]] = []  # [(commit_hash, label), ...]
        self.cursor: int = -1
        self._initialized = False

    def _env(self) -> dict[str, str]:
        env = os.environ.copy()
        env["GIT_DIR"] = str(self.git_dir)
        env["GIT_WORK_TREE"] = str(self.project_dir)
        env["GIT_AUTHOR_NAME"] = "OpenAgent"
        env["GIT_AUTHOR_EMAIL"] = "openagent@local"
        env["GIT_COMMITTER_NAME"] = "OpenAgent"
        env["GIT_COMMITTER_EMAIL"] = "openagent@local"
        return env

    def _git(self, *args: str, check: bool = True) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            ["git", *args],
            cwd=str(self.project_dir),
            env=self._env(),
            capture_output=True,
            text=True,
            check=check,
        )

    def ensure_init(self) -> None:
        if self._initialized:
            return
        if not self.git_dir.exists():
            self.git_dir.mkdir(parents=True, exist_ok=True)
            subprocess.run(["git", "init", "--bare", str(self.git_dir)], capture_output=True, check=True)
            info_dir = self.git_dir / "info"
            info_dir.mkdir(exist_ok=True)
            (info_dir / "exclude").write_text(_EXCLUDES.strip() + "\n", encoding="utf-8")

        head = self._git("rev-parse", "--verify", "HEAD", check=False)
        if head.returncode != 0:
            sha = self._commit("initial snapshot")
        else:
            sha = head.stdout.strip()
        if not self.timeline:
            self.timeline.append((sha, "initial snapshot"))
            self.cursor = 0
        self._initialized = True

    def _commit(self, label: str) -> str:
        self._git("add", "-A", "--", ".")
        res = self._git("commit", "-m", label, "--allow-empty")
        _ = res
        sha = self._git("rev-parse", "HEAD").stdout.strip()
        return sha

    def _is_dirty(self) -> bool:
        self._git("add", "-A", "--", ".")
        diff = self._git("diff", "--cached", "--quiet", check=False)
        return diff.returncode != 0

    def before_edit(self, label: str = "before edit") -> None:
        """Capture any manual working-tree changes before an agent edit."""
        self.ensure_init()
        if self._is_dirty():
            sha = self._commit(label)
            self.timeline = self.timeline[: self.cursor + 1]
            self.timeline.append((sha, label))
            self.cursor = len(self.timeline) - 1

    def after_edit(self, label: str) -> str:
        """Record a post-edit snapshot onto the undo timeline."""
        self.ensure_init()
        sha = self._commit(label)
        self.timeline = self.timeline[: self.cursor + 1]
        self.timeline.append((sha, label))
        self.cursor = len(self.timeline) - 1
        return sha

    def _apply_delta(self, from_sha: str, to_sha: str) -> list[str]:
        """Restore working tree from from_sha to to_sha without deleting unrelated untracked files."""
        diff = self._git("diff", "--name-status", "-z", from_sha, to_sha)
        tokens = [t for t in diff.stdout.split("\0") if t]
        changed: list[str] = []
        i = 0
        to_checkout: list[str] = []
        while i < len(tokens):
            status = tokens[i]
            if status.startswith("R") or status.startswith("C"):
                old_p, new_p = tokens[i + 1], tokens[i + 2]
                i += 3
                old_full = self.project_dir / old_p
                if old_full.exists():
                    old_full.unlink()
                to_checkout.append(new_p)
                changed.append(f"{status}: {old_p} -> {new_p}")
            else:
                path = tokens[i + 1]
                i += 2
                if status == "D":
                    target = self.project_dir / path
                    if target.exists():
                        target.unlink()
                    changed.append(f"removed {path}")
                else:
                    to_checkout.append(path)
                    changed.append(f"restored {path}")

        if to_checkout:
            self._git("checkout", to_sha, "--", *to_checkout)
        self._git("reset", "--soft", to_sha, check=False)
        return changed

    def undo(self) -> tuple[bool, str]:
        """Revert the last agent edit snapshot."""
        self.ensure_init()
        if self.cursor <= 0:
            return False, "Nothing to undo."
        from_sha, undone_label = self.timeline[self.cursor]
        to_sha, _ = self.timeline[self.cursor - 1]
        changes = self._apply_delta(from_sha, to_sha)
        self.cursor -= 1
        summary = ", ".join(changes[:5]) if changes else "no file changes"
        if len(changes) > 5:
            summary += f" (+{len(changes) - 5} more)"
        return True, f"Undid '{undone_label}' ({summary})."

    def redo(self) -> tuple[bool, str]:
        """Re-apply a previously undone snapshot."""
        self.ensure_init()
        if self.cursor >= len(self.timeline) - 1:
            return False, "Nothing to redo."
        from_sha, _ = self.timeline[self.cursor]
        to_sha, redone_label = self.timeline[self.cursor + 1]
        changes = self._apply_delta(from_sha, to_sha)
        self.cursor += 1
        summary = ", ".join(changes[:5]) if changes else "no file changes"
        return True, f"Redid '{redone_label}' ({summary})."
