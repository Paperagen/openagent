"""AGENTS.md layered instruction discovery and /init repository scanner."""

from __future__ import annotations

import json
import tomllib
from pathlib import Path

from openagent.config import get_home

MAX_INSTRUCTIONS_CHARS = 24_000


def load_agents_md(project_dir: Path, cwd: Path | None = None) -> str:
    """Load and merge AGENTS.md from ~/.openagent, project root, down to cwd."""
    proj = project_dir.resolve()
    cur = (cwd or proj).resolve()
    home_agents = get_home() / "AGENTS.md"

    candidates: list[Path] = [home_agents]

    # Collect directories from project root down to cwd.
    try:
        rel = cur.relative_to(proj)
        walk = proj
        candidates.append(walk / "AGENTS.md")
        for part in rel.parts:
            walk = walk / part
            candidates.append(walk / "AGENTS.md")
    except ValueError:
        candidates.append(proj / "AGENTS.md")
        if cur != proj:
            candidates.append(cur / "AGENTS.md")

    seen: set[Path] = set()
    sections: list[str] = []
    total = 0
    for path in candidates:
        resolved = path.resolve()
        if resolved in seen or not path.is_file():
            continue
        seen.add(resolved)
        try:
            text = path.read_text(encoding="utf-8", errors="replace").strip()
        except OSError:
            continue
        if not text:
            continue
        chunk = f"<!-- Instructions from {path} -->\n{text}"
        if total + len(chunk) > MAX_INSTRUCTIONS_CHARS:
            remaining = MAX_INSTRUCTIONS_CHARS - total
            if remaining > 100:
                sections.append(chunk[:remaining] + "\n...[truncated]")
            break
        sections.append(chunk)
        total += len(chunk)

    return "\n\n".join(sections)


def scan_repo_summary(project_dir: Path) -> str:
    """Gather lightweight metadata about a repository for /init."""
    proj = project_dir.resolve()
    top_entries = sorted(
        [p.name + ("/" if p.is_dir() else "") for p in proj.iterdir() if not p.name.startswith(".")],
        key=str.lower,
    )[:40]

    details: list[str] = [f"Project root: {proj.name}", f"Top-level files/dirs: {', '.join(top_entries) or '(empty)'}"]

    pyproject = proj / "pyproject.toml"
    if pyproject.is_file():
        try:
            data = tomllib.loads(pyproject.read_text(encoding="utf-8"))
            p = data.get("project", {})
            deps = p.get("dependencies", [])
            details.append(f"Python project: {p.get('name', proj.name)}; deps: {', '.join(deps[:12])}")
        except Exception:
            pass

    pkg_json = proj / "package.json"
    if pkg_json.is_file():
        try:
            data = json.loads(pkg_json.read_text(encoding="utf-8"))
            scripts = list((data.get("scripts") or {}).keys())
            details.append(f"Node project: {data.get('name', proj.name)}; scripts: {', '.join(scripts[:10])}")
        except Exception:
            pass

    if (proj / "tests").is_dir() or (proj / "test").is_dir():
        details.append("Tests directory detected.")
    return "\n".join(details)


def generate_fallback_agents_md(project_dir: Path) -> str:
    """Generate a sensible AGENTS.md without requiring an LLM call."""
    summary = scan_repo_summary(project_dir)
    lines = [
        "# Repository Guidelines",
        "",
        "## Overview",
        summary,
        "",
        "## Working Conventions",
        "- Read existing files and tests before editing.",
        "- Keep changes minimal, clean, and well-tested.",
        "- Run the project's test suite after making changes.",
        "",
    ]
    return "\n".join(lines)
