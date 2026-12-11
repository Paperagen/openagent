import crypto from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import Database from "better-sqlite3";
import { z } from "zod";
import { getHome } from "./config.js";
import { redactSecrets } from "./safety.js";
import { parseSessionId, type SessionId, type ToolCall } from "./types.js";

function utcNow(): string {
  const d = new Date();
  const pad = (n: number): string => String(n).padStart(2, "0");
  return (
    `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ` +
    `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`
  );
}

function safeFtsQuery(raw: string): string {
  const tokens = raw.match(/[A-Za-z0-9_]+/g) ?? [];
  if (tokens.length === 0) return "";
  return tokens
    .slice(0, 12)
    .map((t) => `"${t}"`)
    .join(" OR ");
}

const SessionRowSchema = z.object({
  id: z.string(),
  project_hash: z.string(),
  project_path: z.string(),
  title: z.string().nullable().default(""),
  model: z.string().nullable().default(""),
  started_at: z.string(),
  updated_at: z.string(),
  summary: z.string().nullable().default(""),
  message_count: z.number().optional(),
});
export type SessionRecord = z.infer<typeof SessionRowSchema>;

const MessageRowSchema = z.object({
  id: z.number(),
  session_id: z.string(),
  role: z.string(),
  content: z.string(),
  tool_calls_json: z.string().nullable().default(""),
  timestamp: z.string(),
});

const ToolCallArraySchema = z.array(
  z.object({
    id: z.string(),
    name: z.string(),
    args: z.record(z.string(), z.unknown()).default({}),
  }),
);

export interface StoredMessage {
  readonly id: number;
  readonly session_id: string;
  readonly role: string;
  readonly content: string;
  readonly tool_calls: ToolCall[];
  readonly timestamp: string;
}

const SearchHitRowSchema = z.object({
  session_id: z.string(),
  title: z.string().nullable().default(""),
  project_path: z.string(),
  updated_at: z.string(),
  summary: z.string().nullable().default(""),
  role: z.string(),
  snippet: z.string().nullable().default(""),
  rank: z.number(),
});
export type SessionSearchHit = z.infer<typeof SearchHitRowSchema>;

interface SqliteStatement {
  run(...params: unknown[]): { lastInsertRowid: number | bigint };
  get(...params: unknown[]): unknown;
  all(...params: unknown[]): unknown[];
}

interface SqliteDB {
  exec(sql: string): unknown;
  close(): void;
  prepare(sql: string): SqliteStatement;
  transaction<T>(fn: () => T): () => T;
}

const BunSqliteModuleSchema = z.object({
  Database: z.custom<new (path: string) => SqliteDB>((val) => typeof val === "function"),
});

function openSqlite(dbPath: string): SqliteDB {
  if (typeof process.versions.bun === "string") {
    const req = createRequire(import.meta.url);
    const mod = BunSqliteModuleSchema.parse(req("bun:sqlite"));
    return new mod.Database(dbPath);
  }
  return new Database(dbPath);
}

export class SessionStore {
  readonly dbPath: string;
  private readonly db: SqliteDB;
  private closed = false;

  constructor(dbPath?: string) {
    this.dbPath = dbPath ?? path.join(getHome(), "sessions.db");
    fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
    this.db = openSqlite(this.dbPath);
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        project_hash TEXT NOT NULL,
        project_path TEXT NOT NULL,
        title TEXT DEFAULT '',
        model TEXT DEFAULT '',
        started_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        summary TEXT DEFAULT ''
      );
      CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        tool_calls_json TEXT DEFAULT '',
        timestamp TEXT NOT NULL,
        FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
      );
      CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
        session_id UNINDEXED,
        role UNINDEXED,
        content,
        tokenize='porter unicode61'
      );
    `);
  }

  close(): void {
    if (!this.closed) {
      this.closed = true;
      this.db.close();
    }
  }

  createSession(projectHash: string, projectPath: string, model = "", title = ""): SessionId {
    const now = utcNow();
    const d = new Date();
    const pad = (n: number): string => String(n).padStart(2, "0");
    const stamp =
      `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}-` +
      `${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`;
    const sid = parseSessionId(`${stamp}-${crypto.randomBytes(3).toString("hex")}`);
    this.db
      .prepare(
        `INSERT INTO sessions (id, project_hash, project_path, title, model, started_at, updated_at, summary)
         VALUES (?, ?, ?, ?, ?, ?, ?, '')`,
      )
      .run(sid, projectHash, projectPath, redactSecrets(title).slice(0, 120), model, now, now);
    return sid;
  }

  addMessage(sessionId: string, role: string, content: string, toolCalls?: ToolCall[]): number {
    const now = utcNow();
    const cleanContent = redactSecrets(content || "");
    const tcJson = toolCalls && toolCalls.length > 0 ? redactSecrets(JSON.stringify(toolCalls)) : "";

    const insertTx = this.db.transaction((): number => {
      const info = this.db
        .prepare(
          `INSERT INTO messages (session_id, role, content, tool_calls_json, timestamp)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(sessionId, role, cleanContent, tcJson, now);
      const msgId = Number(info.lastInsertRowid);
      if (cleanContent.trim()) {
        this.db
          .prepare("INSERT INTO messages_fts (rowid, session_id, role, content) VALUES (?, ?, ?, ?)")
          .run(msgId, sessionId, role, cleanContent);
      }
      this.db.prepare("UPDATE sessions SET updated_at = ? WHERE id = ?").run(now, sessionId);
      if (role === "user" && cleanContent.trim()) {
        const firstLine = (cleanContent.trim().split(/\r?\n/)[0] ?? "").slice(0, 80);
        this.db
          .prepare("UPDATE sessions SET title = ? WHERE id = ? AND (title IS NULL OR title = '')")
          .run(firstLine, sessionId);
      }
      return msgId;
    });
    return insertTx();
  }

  updateSessionSummary(sessionId: string, summary: string): void {
    const clean = redactSecrets(summary.trim()).slice(0, 600);
    this.db
      .prepare("UPDATE sessions SET summary = ?, updated_at = ? WHERE id = ?")
      .run(clean, utcNow(), sessionId);
  }

  getSession(sessionId: string): SessionRecord | null {
    const row = this.db
      .prepare("SELECT * FROM sessions WHERE id = ? OR id LIKE ?")
      .get(sessionId, `${sessionId}%`);
    if (!row) return null;
    return SessionRowSchema.parse(row);
  }

  latestSession(projectHash?: string): SessionRecord | null {
    const row = projectHash
      ? this.db
          .prepare("SELECT * FROM sessions WHERE project_hash = ? ORDER BY updated_at DESC, rowid DESC LIMIT 1")
          .get(projectHash)
      : this.db.prepare("SELECT * FROM sessions ORDER BY updated_at DESC, rowid DESC LIMIT 1").get();
    if (!row) return null;
    return SessionRowSchema.parse(row);
  }

  listSessions(projectHash?: string, limit = 20): SessionRecord[] {
    const rows = projectHash
      ? this.db
          .prepare(
            `SELECT s.*, COUNT(m.id) AS message_count
             FROM sessions s LEFT JOIN messages m ON s.id = m.session_id
             WHERE s.project_hash = ?
             GROUP BY s.id
             ORDER BY s.updated_at DESC, s.rowid DESC
             LIMIT ?`,
          )
          .all(projectHash, limit)
      : this.db
          .prepare(
            `SELECT s.*, COUNT(m.id) AS message_count
             FROM sessions s LEFT JOIN messages m ON s.id = m.session_id
             GROUP BY s.id
             ORDER BY s.updated_at DESC, s.rowid DESC
             LIMIT ?`,
          )
          .all(limit);
    return rows.map((r) => SessionRowSchema.parse(r));
  }

  getMessages(sessionId: string, limit = 200): StoredMessage[] {
    const rows = this.db
      .prepare("SELECT * FROM messages WHERE session_id = ? ORDER BY id ASC LIMIT ?")
      .all(sessionId, limit);
    return rows.map((r) => {
      const parsed = MessageRowSchema.parse(r);
      let toolCalls: ToolCall[] = [];
      if (parsed.tool_calls_json) {
        try {
          toolCalls = ToolCallArraySchema.parse(JSON.parse(parsed.tool_calls_json));
        } catch {
          toolCalls = [];
        }
      }
      return {
        id: parsed.id,
        session_id: parsed.session_id,
        role: parsed.role,
        content: parsed.content,
        tool_calls: toolCalls,
        timestamp: parsed.timestamp,
      };
    });
  }

  private latestMessageId(sessionId: string): number | null {
    const row = this.db
      .prepare("SELECT id FROM messages WHERE session_id = ? ORDER BY id DESC LIMIT 1")
      .get(sessionId);
    if (!row || typeof row !== "object" || !("id" in row)) return null;
    const parsed = z.object({ id: z.number() }).safeParse(row);
    return parsed.success ? parsed.data.id : null;
  }

  private parseMessages(rows: unknown[]): StoredMessage[] {
    return rows.map((r) => {
      const parsed = MessageRowSchema.parse(r);
      let toolCalls: ToolCall[] = [];
      if (parsed.tool_calls_json) {
        try {
          toolCalls = ToolCallArraySchema.parse(JSON.parse(parsed.tool_calls_json));
        } catch {
          toolCalls = [];
        }
      }
      return {
        id: parsed.id,
        session_id: parsed.session_id,
        role: parsed.role,
        content: parsed.content,
        tool_calls: toolCalls,
        timestamp: parsed.timestamp,
      };
    });
  }

  /** Contiguous messages around a hit, no summarization (HERMES_PARITY.md §9). */
  scrollSession(
    sessionId: string,
    opts: { aroundMessageId?: number; direction?: "before" | "after"; limit?: number } = {},
  ): StoredMessage[] {
    const limit = Math.max(1, Math.min(100, opts.limit ?? 20));
    const direction = opts.direction ?? "after";
    const anchor = opts.aroundMessageId ?? this.latestMessageId(sessionId);
    if (anchor === null) return [];
    const rows =
      direction === "before"
        ? this.db
            .prepare("SELECT * FROM messages WHERE session_id = ? AND id <= ? ORDER BY id DESC LIMIT ?")
            .all(sessionId, anchor, limit)
            .reverse()
        : this.db
            .prepare("SELECT * FROM messages WHERE session_id = ? AND id >= ? ORDER BY id ASC LIMIT ?")
            .all(sessionId, anchor, limit);
    return this.parseMessages(rows);
  }

  /** Paginate a session oldest → newest. */
  browseSession(sessionId: string, opts: { offset?: number; limit?: number } = {}): StoredMessage[] {
    const limit = Math.max(1, Math.min(100, opts.limit ?? 20));
    const offset = Math.max(0, opts.offset ?? 0);
    const rows = this.db
      .prepare("SELECT * FROM messages WHERE session_id = ? ORDER BY id ASC LIMIT ? OFFSET ?")
      .all(sessionId, limit, offset);
    return this.parseMessages(rows);
  }

  searchSessions(query: string, projectHash?: string, limit = 10): Array<SessionSearchHit | SessionRecord> {
    const ftsQuery = safeFtsQuery(query);
    if (!ftsQuery) {
      return this.listSessions(projectHash, limit);
    }

    let sql = `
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
    `;
    const params: Array<string | number> = [ftsQuery];
    if (projectHash) {
      sql += " AND s.project_hash = ?";
      params.push(projectHash);
    }
    sql += " ORDER BY rank LIMIT ?";
    params.push(limit);

    const rows = this.db.prepare(sql).all(...params);
    return rows.map((r) => SearchHitRowSchema.parse(r));
  }
}
