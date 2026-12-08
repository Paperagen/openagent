import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SessionStore } from "../src/sessions.js";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("sessions SQLite + FTS5", () => {
  it("creates sessions, runs FTS5 search, redacts secrets, and supports prefix resume", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oa-sess-"));
    tempDirs.push(tmp);
    const store = new SessionStore(path.join(tmp, "sessions.db"));
    try {
      const s1 = store.createSession("proj1", "/tmp/proj1", "gemini-4-hydrogen");
      store.addMessage(s1, "user", "Fix the authentication middleware JWT bug and api_key=sk-1234567890abcdefghijklmnop");
      store.addMessage(s1, "assistant", "Updated verify_token in auth.py to check expiration.");
      store.updateSessionSummary(s1, "Fixed JWT expiration check in auth.py.");

      const s2 = store.createSession("proj2", "/tmp/proj2", "gemini-4-hydrogen");
      store.addMessage(s2, "user", "Add dark mode toggle to CSS.");

      const hits = store.searchSessions("JWT expiration", "proj1");
      expect(hits.length).toBeGreaterThanOrEqual(1);
      const first = hits[0]!;
      expect("session_id" in first ? first.session_id : first.id).toBe(s1);

      const msgs = store.getMessages(s1);
      expect(msgs[0]?.content).not.toContain("sk-1234567890");
      expect(msgs[0]?.content).toContain("[REDACTED]");

      const latest = store.latestSession("proj1");
      expect(latest?.id).toBe(s1);
      expect(store.getSession(s1.slice(0, 12))?.id).toBe(s1);
    } finally {
      store.close();
    }
  });
});
