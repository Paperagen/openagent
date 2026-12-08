"""Hermes-style persistent cross-session and per-project curated memory."""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

from openagent.config import get_home, project_hash
from openagent.safety import contains_secret, redact_secrets

USER_CAP = 1_500
GLOBAL_CAP = 2_500
PROJECT_CAP = 3_000


def _norm(text: str) -> str:
    return re.sub(r"\s+", " ", text.strip().lower())


def _token_overlap(a: str, b: str) -> float:
    ta = set(re.findall(r"[a-z0-9_]+", a.lower()))
    tb = set(re.findall(r"[a-z0-9_]+", b.lower()))
    if not ta or not tb:
        return 0.0
    return len(ta & tb) / min(len(ta), len(tb))


def _parse_bullets(text: str) -> list[str]:
    entries: list[str] = []
    for line in text.splitlines():
        s = line.strip()
        if s.startswith("- "):
            item = s[2:].strip()
            if item:
                entries.append(item)
    return entries


def _dedupe_and_cap(entries: list[str], cap: int, header: str) -> str:
    """Keep unique, non-redundant entries within char cap (preserving newest)."""
    kept: list[str] = []
    for item in reversed(entries):
        cleaned = redact_secrets(item.strip().replace("\n", " "))
        if not cleaned:
            continue
        if any(_norm(cleaned) == _norm(k) or _token_overlap(cleaned, k) >= 0.85 for k in kept):
            continue
        kept.append(cleaned)
    kept.reverse()

    # Trim oldest entries if over budget.
    while kept:
        body = header + "\n" + "\n".join(f"- {e}" for e in kept) + "\n"
        if len(body) <= cap:
            return body
        kept.pop(0)
    return header + "\n"


class MemoryStore:
    """Manages USER.md, global MEMORY.md, and per-project MEMORY.md."""

    def __init__(self, project_dir: Path, home: Path | None = None) -> None:
        self.project_dir = project_dir.resolve()
        self.home = home or get_home()
        self.proj_hash = project_hash(self.project_dir)

        self.user_path = self.home / "memory" / "USER.md"
        self.global_path = self.home / "memory" / "MEMORY.md"
        self.project_path = self.home / "projects" / self.proj_hash / "MEMORY.md"
        self._ensure_files()

    def _ensure_files(self) -> None:
        self.user_path.parent.mkdir(parents=True, exist_ok=True)
        self.project_path.parent.mkdir(parents=True, exist_ok=True)
        if not self.user_path.exists():
            self.user_path.write_text("# User Profile\n", encoding="utf-8")
        if not self.global_path.exists():
            self.global_path.write_text("# Global Memory\n", encoding="utf-8")
        if not self.project_path.exists():
            self.project_path.write_text(
                f"# Project Memory ({self.project_dir.name})\n\n"
                "## Last Session Summary\n(none yet)\n\n"
                "## Facts & Decisions\n",
                encoding="utf-8",
            )

    def _path_and_cap(self, target: str) -> tuple[Path, int, str]:
        t = target.lower().strip()
        if t == "user":
            return self.user_path, USER_CAP, "# User Profile"
        if t in ("global", "memory"):
            return self.global_path, GLOBAL_CAP, "# Global Memory"
        if t == "project":
            return self.project_path, PROJECT_CAP, f"# Project Memory ({self.project_dir.name})"
        raise ValueError(f"Unknown memory target '{target}'. Use 'user', 'global', or 'project'.")

    def _read_project_parts(self) -> tuple[str, list[str]]:
        raw = self.project_path.read_text(encoding="utf-8")
        summary = "(none yet)"
        m = re.search(r"## Last Session Summary\s*\n(.*?)(?=\n## |\Z)", raw, re.DOTALL)
        if m:
            summary = m.group(1).strip() or "(none yet)"
        facts_match = re.search(r"## Facts & Decisions\s*\n(.*)", raw, re.DOTALL)
        entries = _parse_bullets(facts_match.group(1) if facts_match else raw)
        return summary, entries

    def _write_project_parts(self, summary: str, entries: list[str]) -> None:
        clean_summary = redact_secrets(summary.strip())[:500] or "(none yet)"
        header = (
            f"# Project Memory ({self.project_dir.name})\n\n"
            f"## Last Session Summary\n{clean_summary}\n\n"
            "## Facts & Decisions"
        )
        # Dedup & fit within PROJECT_CAP.
        kept: list[str] = []
        for item in reversed(entries):
            c = redact_secrets(item.strip().replace("\n", " "))
            if c and not any(_norm(c) == _norm(k) or _token_overlap(c, k) >= 0.85 for k in kept):
                kept.append(c)
        kept.reverse()
        while kept:
            body = header + "\n" + "\n".join(f"- {e}" for e in kept) + "\n"
            if len(body) <= PROJECT_CAP:
                self.project_path.write_text(body, encoding="utf-8")
                return
            kept.pop(0)
        self.project_path.write_text(header + "\n", encoding="utf-8")

    def list_entries(self, target: str) -> list[str]:
        path, _, _ = self._path_and_cap(target)
        if target.lower().strip() == "project":
            _, entries = self._read_project_parts()
            return entries
        return _parse_bullets(path.read_text(encoding="utf-8"))

    def set_last_session_summary(self, summary: str) -> None:
        _, entries = self._read_project_parts()
        self._write_project_parts(summary, entries)

    def save(self, target: str, content: str) -> tuple[bool, str]:
        if contains_secret(content):
            return False, "Refused: memory cannot store API keys, passwords, or tokens."
        clean = content.strip()
        if not clean:
            return False, "Cannot save empty memory entry."

        t = target.lower().strip()
        if t == "project":
            summary, entries = self._read_project_parts()
            entries.append(clean)
            self._write_project_parts(summary, entries)
            return True, f"Saved to project memory ({len(self.list_entries('project'))} entries)."

        path, cap, header = self._path_and_cap(t)
        entries = _parse_bullets(path.read_text(encoding="utf-8"))
        entries.append(clean)
        path.write_text(_dedupe_and_cap(entries, cap, header), encoding="utf-8")
        return True, f"Saved to {t} memory."

    def update(self, target: str, old_text: str, new_text: str) -> tuple[bool, str]:
        if contains_secret(new_text):
            return False, "Refused: memory cannot store API keys, passwords, or tokens."
        entries = self.list_entries(target)
        matches = [i for i, e in enumerate(entries) if old_text.lower() in e.lower()]
        if not matches:
            return False, f"No entry matching '{old_text}' in {target} memory."
        if len(matches) > 1:
            return False, f"Ambiguous: '{old_text}' matched {len(matches)} entries. Be more specific."

        idx = matches[0]
        entries[idx] = new_text.strip()
        t = target.lower().strip()
        if t == "project":
            summary, _ = self._read_project_parts()
            self._write_project_parts(summary, entries)
        else:
            path, cap, header = self._path_and_cap(t)
            path.write_text(_dedupe_and_cap(entries, cap, header), encoding="utf-8")
        return True, f"Updated entry in {t} memory."

    def delete(self, target: str, match_text: str) -> tuple[bool, str]:
        entries = self.list_entries(target)
        matches = [i for i, e in enumerate(entries) if match_text.lower() in e.lower()]
        if not matches:
            return False, f"No entry matching '{match_text}' in {target} memory."
        if len(matches) > 1:
            return False, f"Ambiguous: '{match_text}' matched {len(matches)} entries. Be more specific."

        removed = entries.pop(matches[0])
        t = target.lower().strip()
        if t == "project":
            summary, _ = self._read_project_parts()
            self._write_project_parts(summary, entries)
        else:
            path, cap, header = self._path_and_cap(t)
            path.write_text(_dedupe_and_cap(entries, cap, header), encoding="utf-8")
        return True, f"Deleted '{removed}' from {t} memory."

    def forget(self, topic: str) -> int:
        """Delete all entries matching topic substring across all memory files."""
        q = topic.strip().lower()
        if not q:
            return 0
        removed_count = 0
        for t in ("user", "global", "project"):
            entries = self.list_entries(t)
            kept = [e for e in entries if q not in e.lower()]
            diff = len(entries) - len(kept)
            if diff:
                removed_count += diff
                if t == "project":
                    summary, _ = self._read_project_parts()
                    self._write_project_parts(summary, kept)
                else:
                    path, cap, header = self._path_and_cap(t)
                    path.write_text(_dedupe_and_cap(kept, cap, header), encoding="utf-8")
        return removed_count

    def read_all_raw(self) -> dict[str, str]:
        return {
            "user": self.user_path.read_text(encoding="utf-8"),
            "global": self.global_path.read_text(encoding="utf-8"),
            "project": self.project_path.read_text(encoding="utf-8"),
        }

    def render_prompt_snapshot(self, relevance_hint: str = "") -> str:
        """Render frozen session-start memory snapshot (most relevant & project-first)."""
        hint_tokens = set(re.findall(r"[a-z0-9_]+", relevance_hint.lower()))

        def _rank(entries: list[str]) -> list[str]:
            if not hint_tokens:
                return entries
            scored = []
            for idx, e in enumerate(entries):
                etoks = set(re.findall(r"[a-z0-9_]+", e.lower()))
                overlap = len(hint_tokens & etoks)
                scored.append((overlap, idx, e))
            scored.sort(key=lambda x: (x[0], x[1]), reverse=True)
            return [x[2] for x in scored]

        proj_summary, proj_entries = self._read_project_parts()
        user_entries = _rank(self.list_entries("user"))
        global_entries = _rank(self.list_entries("global"))
        ranked_proj = _rank(proj_entries)

        parts: list[str] = ["=== PERSISTENT MEMORY (Session-Start Snapshot) ==="]
        parts.append(f"[Project: {self.project_dir.name}]")
        parts.append(f"Last Session Summary: {proj_summary}")
        if ranked_proj:
            parts.append("Project Facts:\n" + "\n".join(f"- {e}" for e in ranked_proj))
        if user_entries:
            parts.append("[User Profile]\n" + "\n".join(f"- {e}" for e in user_entries))
        if global_entries:
            parts.append("[Global Memory]\n" + "\n".join(f"- {e}" for e in global_entries))

        rendered = "\n\n".join(parts)
        return rendered[:6_500]


def apply_review_payload(
    store: MemoryStore,
    payload: dict[str, Any],
    session_store: Any = None,
    session_id: str | None = None,
) -> dict[str, int]:
    """Apply extracted facts & session summary from background review safely."""
    counts = {"saved": 0, "dropped": 0}
    for key, target in (("user_facts", "user"), ("global_facts", "global"), ("project_facts", "project")):
        for fact in payload.get(key, []) or []:
            if isinstance(fact, str) and fact.strip():
                ok, _ = store.save(target, fact.strip())
                if ok:
                    counts["saved"] += 1

    for stale in payload.get("drop_facts", []) or []:
        if isinstance(stale, str) and stale.strip():
            counts["dropped"] += store.forget(stale.strip())

    summary = str(payload.get("last_session_summary", "") or "").strip()
    if summary and not contains_secret(summary):
        store.set_last_session_summary(summary)
        if session_store and session_id:
            session_store.update_session_summary(session_id, summary)
    return counts


def run_memory_review(
    llm: Any,
    model: str,
    messages: list[dict[str, Any]],
    store: MemoryStore,
    session_store: Any = None,
    session_id: str | None = None,
) -> dict[str, int]:
    """Ask the LLM if anything from recent turns is worth persisting to memory."""
    if not messages or llm is None:
        return {"saved": 0, "dropped": 0}

    excerpt_lines: list[str] = []
    for m in messages[-16:]:
        role = m.get("role", "user")
        content = redact_secrets(str(m.get("content", "")))
        if content:
            excerpt_lines.append(f"{role.upper()}: {content[:600]}")
    if not excerpt_lines:
        return {"saved": 0, "dropped": 0}

    current_mem = store.render_prompt_snapshot()
    prompt = (
        "Review this coding session excerpt and current memory. Decide if any NEW durable facts "
        "should be saved (user preferences, project stack/commands/decisions, open TODOs, or reusable "
        "lessons) or if any stale facts should be dropped. NEVER include API keys, tokens, or passwords.\n\n"
        f"CURRENT MEMORY:\n{current_mem}\n\n"
        f"RECENT CONVERSATION:\n" + "\n".join(excerpt_lines) + "\n\n"
        "Respond ONLY with valid JSON matching:\n"
        '{"user_facts": [], "global_facts": [], "project_facts": [], "drop_facts": [], '
        '"last_session_summary": "1-2 sentence summary of what was done and any open TODOs"}'
    )
    try:
        resp = llm.chat(
            model=model,
            system="You are a concise memory curator. Output strict JSON only.",
            messages=[{"role": "user", "content": prompt}],
            tools=[],
            stream=False,
        )
        raw = (resp.text or "").strip()
        m = re.search(r"\{.*\}", raw, re.DOTALL)
        if not m:
            return {"saved": 0, "dropped": 0}
        payload = json.loads(m.group(0))
        return apply_review_payload(store, payload, session_store=session_store, session_id=session_id)
    except Exception:
        return {"saved": 0, "dropped": 0}
