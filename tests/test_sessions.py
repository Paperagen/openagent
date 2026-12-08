"""Tests for SQLite + FTS5 session storage, search, and resume."""

from __future__ import annotations

from pathlib import Path

from openagent.sessions import SessionStore


def test_session_create_fts_search_and_resume(tmp_path: Path):
    db_path = tmp_path / "sessions.db"
    store = SessionStore(db_path)
    try:
        s1 = store.create_session("proj1", "/tmp/proj1", model="gemini-4-hydrogen")
        store.add_message(s1, "user", "Fix the authentication middleware JWT bug and api_key=sk-1234567890abcdefghijklmnop")
        store.add_message(s1, "assistant", "Updated verify_token in auth.py to check expiration.")
        store.update_session_summary(s1, "Fixed JWT expiration check in auth.py.")

        s2 = store.create_session("proj2", "/tmp/proj2", model="gemini-4-hydrogen")
        store.add_message(s2, "user", "Add dark mode toggle to CSS.")

        # FTS5 recall finds s1 for JWT
        hits = store.search_sessions("JWT expiration", project_hash="proj1")
        assert len(hits) >= 1
        assert hits[0]["session_id"] == s1

        # Secret was redacted before storing
        msgs = store.get_messages(s1)
        assert "sk-1234567890" not in msgs[0]["content"]
        assert "[REDACTED]" in msgs[0]["content"]

        # latest_session & prefix get_session work
        latest = store.latest_session("proj1")
        assert latest is not None and latest["id"] == s1
        assert store.get_session(s1[:12])["id"] == s1
    finally:
        store.close()
