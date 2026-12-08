"""SQLite + FTS5 persistent session and message store (~/.openagent/sessions.db)."""

from __future__ import annotations

import json
import re
import sqlite3
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from openagent.config import get_home
from openagent.safety import redact_secrets


def _utc_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def _safe_fts_query(raw: str) -> str:
    tokens = re.findall(r"[A-Za-z0-9_]+", raw)
    if not tokens:
        return ""
    return " OR ".join(f'"{t}"' for t in tokens[:12])


class SessionStore:
    """Thread-safe SQLite + FTS5 storage for conversations and full-text recall."""

    def __init__(self, db_path: Path | None = None) -> None:
        self.db_path = db_path or (get_home() / "sessions.db")
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        self._conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._init_schema()

    def _init_schema(self) -> None:
        with self._lock, self._conn:
            self._conn.execute("PRAGMA journal_mode=WAL")
            self._conn.execute("PRAGMA foreign_keys=ON")
            self._conn.execute(
                """
                CREATE TABLE IF NOT EXISTS sessions (
                    id TEXT PRIMARY KEY,
                    project_hash TEXT NOT NULL,
                    project_path TEXT NOT NULL,
                    title TEXT DEFAULT '',
                    model TEXT DEFAULT '',
                    started_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    summary TEXT DEFAULT ''
                )
                """
            )
            self._conn.execute(
                """
                CREATE TABLE IF NOT EXISTS messages (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    session_id TEXT NOT NULL,
                    role TEXT NOT NULL,
                    content TEXT NOT NULL,
                    tool_calls_json TEXT DEFAULT '',
                    timestamp TEXT NOT NULL,
                    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
                )
                """
            )
            self._conn.execute(
                """
                CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
                    session_id UNINDEXED,
                    role UNINDEXED,
                    content,
                    tokenize='porter unicode61'
                )
                """
            )

    def close(self) -> None:
        with self._lock:
            self._conn.close()

    def create_session(self, project_hash: str, project_path: str, model: str = "", title: str = "") -> str:
        now = _utc_now()
        stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
        sid = f"{stamp}-{uuid.uuid4().hex[:6]}"
        with self._lock, self._conn:
            self._conn.execute(
                """
                INSERT INTO sessions (id, project_hash, project_path, title, model, started_at, updated_at, summary)
                VALUES (?, ?, ?, ?, ?, ?, ?, '')
                """,
                (sid, project_hash, project_path, redact_secrets(title)[:120], model, now, now),
            )
        return sid

    def add_message(
        self,
        session_id: str,
        role: str,
        content: str,
        tool_calls: list[dict[str, Any]] | None = None,
    ) -> int:
        now = _utc_now()
        clean_content = redact_secrets(content or "")
        tc_json = redact_secrets(json.dumps(tool_calls)) if tool_calls else ""
        with self._lock, self._conn:
            cur = self._conn.execute(
                """
                INSERT INTO messages (session_id, role, content, tool_calls_json, timestamp)
                VALUES (?, ?, ?, ?, ?)
                """,
                (session_id, role, clean_content, tc_json, now),
            )
            msg_id = int(cur.lastrowid)
            if clean_content.strip():
                self._conn.execute(
                    "INSERT INTO messages_fts (rowid, session_id, role, content) VALUES (?, ?, ?, ?)",
                    (msg_id, session_id, role, clean_content),
                )
            self._conn.execute(
                "UPDATE sessions SET updated_at = ? WHERE id = ?",
                (now, session_id),
            )
            # Set initial title from first user message if blank.
            if role == "user" and clean_content.strip():
                first_line = clean_content.strip().splitlines()[0][:80]
                self._conn.execute(
                    "UPDATE sessions SET title = ? WHERE id = ? AND (title IS NULL OR title = '')",
                    (first_line, session_id),
                )
        return msg_id

    def update_session_summary(self, session_id: str, summary: str) -> None:
        clean = redact_secrets(summary.strip())[:600]
        with self._lock, self._conn:
            self._conn.execute(
                "UPDATE sessions SET summary = ?, updated_at = ? WHERE id = ?",
                (clean, _utc_now(), session_id),
            )

    def get_session(self, session_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM sessions WHERE id = ? OR id LIKE ?",
                (session_id, f"{session_id}%"),
            ).fetchone()
            return dict(row) if row else None

    def latest_session(self, project_hash: str | None = None) -> dict[str, Any] | None:
        with self._lock:
            if project_hash:
                row = self._conn.execute(
                    "SELECT * FROM sessions WHERE project_hash = ? ORDER BY updated_at DESC, rowid DESC LIMIT 1",
                    (project_hash,),
                ).fetchone()
            else:
                row = self._conn.execute(
                    "SELECT * FROM sessions ORDER BY updated_at DESC, rowid DESC LIMIT 1"
                ).fetchone()
            return dict(row) if row else None

    def list_sessions(self, project_hash: str | None = None, limit: int = 20) -> list[dict[str, Any]]:
        with self._lock:
            if project_hash:
                rows = self._conn.execute(
                    """
                    SELECT s.*, COUNT(m.id) AS message_count
                    FROM sessions s LEFT JOIN messages m ON s.id = m.session_id
                    WHERE s.project_hash = ?
                    GROUP BY s.id
                    ORDER BY s.updated_at DESC, s.rowid DESC
                    LIMIT ?
                    """,
                    (project_hash, limit),
                ).fetchall()
            else:
                rows = self._conn.execute(
                    """
                    SELECT s.*, COUNT(m.id) AS message_count
                    FROM sessions s LEFT JOIN messages m ON s.id = m.session_id
                    GROUP BY s.id
                    ORDER BY s.updated_at DESC, s.rowid DESC
                    LIMIT ?
                    """,
                    (limit,),
                ).fetchall()
            return [dict(r) for r in rows]

    def get_messages(self, session_id: str, limit: int = 200) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM messages WHERE session_id = ? ORDER BY id ASC LIMIT ?",
                (session_id, limit),
            ).fetchall()
            out = []
            for r in rows:
                d = dict(r)
                d["tool_calls"] = json.loads(d["tool_calls_json"]) if d["tool_calls_json"] else []
                out.append(d)
            return out

    def search_sessions(
        self,
        query: str,
        project_hash: str | None = None,
        limit: int = 10,
    ) -> list[dict[str, Any]]:
        """Full-text search across past session messages using FTS5 BM25."""
        fts_query = _safe_fts_query(query)
        if not fts_query:
            return self.list_sessions(project_hash=project_hash, limit=limit)

        with self._lock:
            sql = """
                SELECT
                    m.session_id,
                    s.title,
                    s.project_path,
                    s.updated_at,
                    s.summary,
                    m.role,
                    snippet(messages_fts, 2, '[', ']', '...', 24) AS snippet,
                    bm25(messages_fts) AS rank
                FROM messages_fts
                JOIN messages m ON m.id = messages_fts.rowid
                JOIN sessions s ON s.id = m.session_id
                WHERE messages_fts MATCH ?
            """
            params: list[Any] = [fts_query]
            if project_hash:
                sql += " AND s.project_hash = ?"
                params.append(project_hash)
            sql += " ORDER BY rank LIMIT ?"
            params.append(limit)
            rows = self._conn.execute(sql, params).fetchall()
            return [dict(r) for r in rows]
