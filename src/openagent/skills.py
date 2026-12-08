"""Skill discovery and loading from ~/.openagent/skills and ./.openagent/skills."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

from openagent.config import get_home


@dataclass
class Skill:
    name: str
    description: str
    path: Path
    body: str


def _parse_skill_md(path: Path, default_name: str) -> Skill:
    raw = path.read_text(encoding="utf-8", errors="replace")
    name = default_name
    description = ""
    body = raw

    if raw.startswith("---"):
        parts = raw.split("---", 2)
        if len(parts) == 3:
            fm, body = parts[1], parts[2].lstrip()
            for line in fm.splitlines():
                if ":" in line:
                    k, v = line.split(":", 1)
                    k, v = k.strip().lower(), v.strip().strip('"').strip("'")
                    if k == "name" and v:
                        name = v
                    elif k == "description" and v:
                        description = v

    if not description:
        for line in body.splitlines():
            s = line.strip().lstrip("#").strip()
            if s:
                description = s[:120]
                break
    return Skill(name=name, description=description or "Custom skill", path=path, body=body.strip())


def discover_skills(project_dir: Path) -> dict[str, Skill]:
    """Discover SKILL.md folders; project skills override global skills of the same name."""
    skills: dict[str, Skill] = {}
    roots = [get_home() / "skills", project_dir.resolve() / ".openagent" / "skills"]
    for root in roots:
        if not root.is_dir():
            continue
        for entry in sorted(root.iterdir()):
            skill_file = entry / "SKILL.md" if entry.is_dir() else None
            if skill_file and skill_file.is_file():
                skill = _parse_skill_md(skill_file, entry.name)
                skills[skill.name.lower()] = skill
    return skills


def render_skills_index(skills: dict[str, Skill]) -> str:
    if not skills:
        return ""
    lines = ["=== AVAILABLE SKILLS (invoke via /<skill-name>) ==="]
    for s in skills.values():
        lines.append(f"- /{s.name}: {s.description}")
    return "\n".join(lines)
