import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { getHome, projectHash } from "./config.js";
import { containsSecret, redactSecrets } from "./safety.js";
import type { SessionStore } from "./sessions.js";
import type { ChatMessage, LLMResponse, ProjectHash } from "./types.js";

export const USER_CAP = 1_500;
export const GLOBAL_CAP = 2_500;
export const PROJECT_CAP = 3_000;

function norm(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, " ");
}

function tokenOverlap(a: string, b: string): number {
  const ta = new Set(a.toLowerCase().match(/[a-z0-9_]+/g) ?? []);
  const tb = new Set(b.toLowerCase().match(/[a-z0-9_]+/g) ?? []);
  if (ta.size === 0 || tb.size === 0) return 0;
  let shared = 0;
  for (const t of ta) {
    if (tb.has(t)) shared += 1;
  }
  return shared / Math.min(ta.size, tb.size);
}

function parseBullets(text: string): string[] {
  const entries: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const s = line.trim();
    if (s.startsWith("- ")) {
      const item = s.slice(2).trim();
      if (item) entries.push(item);
    }
  }
  return entries;
}

function dedupeAndCap(entries: string[], cap: number, header: string): string {
  const kept: string[] = [];
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    const raw = entries[i] ?? "";
    const cleaned = redactSecrets(raw.trim().replace(/\n/g, " "));
    if (!cleaned) continue;
    if (kept.some((k) => norm(cleaned) === norm(k) || tokenOverlap(cleaned, k) >= 0.85)) {
      continue;
    }
    kept.push(cleaned);
  }
  kept.reverse();

  while (kept.length > 0) {
    const body = `${header}\n${kept.map((e) => `- ${e}`).join("\n")}\n`;
    if (body.length <= cap) return body;
    kept.shift();
  }
  return `${header}\n`;
}

export class MemoryStore {
  readonly projectDir: string;
  readonly home: string;
  readonly projHash: ProjectHash;
  readonly userPath: string;
  readonly globalPath: string;
  readonly projectPath: string;

  constructor(projectDir: string, home?: string) {
    this.projectDir = path.resolve(projectDir);
    this.home = home ?? getHome();
    this.projHash = projectHash(this.projectDir);
    this.userPath = path.join(this.home, "memory", "USER.md");
    this.globalPath = path.join(this.home, "memory", "MEMORY.md");
    this.projectPath = path.join(this.home, "projects", this.projHash, "MEMORY.md");
    this.ensureFiles();
  }

  private ensureFiles(): void {
    fs.mkdirSync(path.dirname(this.userPath), { recursive: true });
    fs.mkdirSync(path.dirname(this.projectPath), { recursive: true });
    if (!fs.existsSync(this.userPath)) {
      fs.writeFileSync(this.userPath, "# User Profile\n", "utf8");
    }
    if (!fs.existsSync(this.globalPath)) {
      fs.writeFileSync(this.globalPath, "# Global Memory\n", "utf8");
    }
    if (!fs.existsSync(this.projectPath)) {
      fs.writeFileSync(
        this.projectPath,
        `# Project Memory (${path.basename(this.projectDir)})\n\n` +
          "## Last Session Summary\n(none yet)\n\n" +
          "## Facts & Decisions\n",
        "utf8",
      );
    }
  }

  private pathAndCap(target: string): { filePath: string; cap: number; header: string; normalized: string } {
    const t = target.toLowerCase().trim();
    if (t === "user") return { filePath: this.userPath, cap: USER_CAP, header: "# User Profile", normalized: "user" };
    if (t === "global" || t === "memory") {
      return { filePath: this.globalPath, cap: GLOBAL_CAP, header: "# Global Memory", normalized: "global" };
    }
    if (t === "project") {
      return {
        filePath: this.projectPath,
        cap: PROJECT_CAP,
        header: `# Project Memory (${path.basename(this.projectDir)})`,
        normalized: "project",
      };
    }
    throw new Error(`Unknown memory target '${target}'. Use 'user', 'global', or 'project'.`);
  }

  private readProjectParts(): { summary: string; entries: string[] } {
    const raw = fs.readFileSync(this.projectPath, "utf8");
    let summary = "(none yet)";
    const m = raw.match(/## Last Session Summary\s*\n([\s\S]*?)(?=\n## |$)/);
    if (m && m[1]) {
      summary = m[1].trim() || "(none yet)";
    }
    const factsMatch = raw.match(/## Facts & Decisions\s*\n([\s\S]*)/);
    const entries = parseBullets(factsMatch && factsMatch[1] !== undefined ? factsMatch[1] : raw);
    return { summary, entries };
  }

  private writeProjectParts(summary: string, entries: string[]): void {
    const cleanSummary = redactSecrets(summary.trim()).slice(0, 500) || "(none yet)";
    const header =
      `# Project Memory (${path.basename(this.projectDir)})\n\n` +
      `## Last Session Summary\n${cleanSummary}\n\n` +
      "## Facts & Decisions";
    const kept: string[] = [];
    for (let i = entries.length - 1; i >= 0; i -= 1) {
      const c = redactSecrets((entries[i] ?? "").trim().replace(/\n/g, " "));
      if (c && !kept.some((k) => norm(c) === norm(k) || tokenOverlap(c, k) >= 0.85)) {
        kept.push(c);
      }
    }
    kept.reverse();
    while (kept.length > 0) {
      const body = `${header}\n${kept.map((e) => `- ${e}`).join("\n")}\n`;
      if (body.length <= PROJECT_CAP) {
        fs.writeFileSync(this.projectPath, body, "utf8");
        return;
      }
      kept.shift();
    }
    fs.writeFileSync(this.projectPath, `${header}\n`, "utf8");
  }

  listEntries(target: string): string[] {
    const { filePath, normalized } = this.pathAndCap(target);
    if (normalized === "project") {
      return this.readProjectParts().entries;
    }
    return parseBullets(fs.readFileSync(filePath, "utf8"));
  }

  setLastSessionSummary(summary: string): void {
    const { entries } = this.readProjectParts();
    this.writeProjectParts(summary, entries);
  }

  save(target: string, content: string): [boolean, string] {
    if (containsSecret(content)) {
      return [false, "Refused: memory cannot store API keys, passwords, or tokens."];
    }
    const clean = content.trim();
    if (!clean) {
      return [false, "Cannot save empty memory entry."];
    }

    const { filePath, cap, header, normalized } = this.pathAndCap(target);
    if (normalized === "project") {
      const { summary, entries } = this.readProjectParts();
      entries.push(clean);
      this.writeProjectParts(summary, entries);
      return [true, `Saved to project memory (${this.listEntries("project").length} entries).`];
    }
    const entries = parseBullets(fs.readFileSync(filePath, "utf8"));
    entries.push(clean);
    fs.writeFileSync(filePath, dedupeAndCap(entries, cap, header), "utf8");
    return [true, `Saved to ${normalized} memory.`];
  }

  update(target: string, oldText: string, newText: string): [boolean, string] {
    if (containsSecret(newText)) {
      return [false, "Refused: memory cannot store API keys, passwords, or tokens."];
    }
    const entries = this.listEntries(target);
    const needle = oldText.toLowerCase();
    const matches: number[] = [];
    entries.forEach((e, i) => {
      if (e.toLowerCase().includes(needle)) matches.push(i);
    });
    if (matches.length === 0) {
      return [false, `No entry matching '${oldText}' in ${target} memory.`];
    }
    if (matches.length > 1) {
      return [false, `Ambiguous: '${oldText}' matched ${matches.length} entries. Be more specific.`];
    }
    const idx = matches[0]!;
    entries[idx] = newText.trim();
    const { filePath, cap, header, normalized } = this.pathAndCap(target);
    if (normalized === "project") {
      const { summary } = this.readProjectParts();
      this.writeProjectParts(summary, entries);
    } else {
      fs.writeFileSync(filePath, dedupeAndCap(entries, cap, header), "utf8");
    }
    return [true, `Updated entry in ${normalized} memory.`];
  }

  delete(target: string, matchText: string): [boolean, string] {
    const entries = this.listEntries(target);
    const needle = matchText.toLowerCase();
    const matches: number[] = [];
    entries.forEach((e, i) => {
      if (e.toLowerCase().includes(needle)) matches.push(i);
    });
    if (matches.length === 0) {
      return [false, `No entry matching '${matchText}' in ${target} memory.`];
    }
    if (matches.length > 1) {
      return [false, `Ambiguous: '${matchText}' matched ${matches.length} entries. Be more specific.`];
    }
    const idx = matches[0]!;
    const removed = entries.splice(idx, 1)[0] ?? "";
    const { filePath, cap, header, normalized } = this.pathAndCap(target);
    if (normalized === "project") {
      const { summary } = this.readProjectParts();
      this.writeProjectParts(summary, entries);
    } else {
      fs.writeFileSync(filePath, dedupeAndCap(entries, cap, header), "utf8");
    }
    return [true, `Deleted '${removed}' from ${normalized} memory.`];
  }

  forget(topic: string): number {
    const q = topic.trim().toLowerCase();
    if (!q) return 0;
    let removedCount = 0;
    for (const t of ["user", "global", "project"] as const) {
      const entries = this.listEntries(t);
      const kept = entries.filter((e) => !e.toLowerCase().includes(q));
      const diff = entries.length - kept.length;
      if (diff > 0) {
        removedCount += diff;
        if (t === "project") {
          const { summary } = this.readProjectParts();
          this.writeProjectParts(summary, kept);
        } else {
          const { filePath, cap, header } = this.pathAndCap(t);
          fs.writeFileSync(filePath, dedupeAndCap(kept, cap, header), "utf8");
        }
      }
    }
    return removedCount;
  }

  readAllRaw(): { user: string; global: string; project: string } {
    return {
      user: fs.readFileSync(this.userPath, "utf8"),
      global: fs.readFileSync(this.globalPath, "utf8"),
      project: fs.readFileSync(this.projectPath, "utf8"),
    };
  }

  renderPromptSnapshot(relevanceHint = ""): string {
    const hintTokens = new Set(relevanceHint.toLowerCase().match(/[a-z0-9_]+/g) ?? []);
    const rank = (entries: string[]): string[] => {
      if (hintTokens.size === 0) return entries;
      return entries
        .map((e, idx) => {
          const etoks = new Set(e.toLowerCase().match(/[a-z0-9_]+/g) ?? []);
          let overlap = 0;
          for (const t of hintTokens) {
            if (etoks.has(t)) overlap += 1;
          }
          return { overlap, idx, e };
        })
        .sort((a, b) => (b.overlap !== a.overlap ? b.overlap - a.overlap : b.idx - a.idx))
        .map((x) => x.e);
    };

    const { summary: projSummary, entries: projEntries } = this.readProjectParts();
    const userEntries = rank(this.listEntries("user"));
    const globalEntries = rank(this.listEntries("global"));
    const rankedProj = rank(projEntries);

    const parts: string[] = [
      "=== PERSISTENT MEMORY (Session-Start Snapshot) ===",
      `[Project: ${path.basename(this.projectDir)}]`,
      `Last Session Summary: ${projSummary}`,
    ];
    if (rankedProj.length > 0) {
      parts.push("Project Facts:\n" + rankedProj.map((e) => `- ${e}`).join("\n"));
    }
    if (userEntries.length > 0) {
      parts.push("[User Profile]\n" + userEntries.map((e) => `- ${e}`).join("\n"));
    }
    if (globalEntries.length > 0) {
      parts.push("[Global Memory]\n" + globalEntries.map((e) => `- ${e}`).join("\n"));
    }
    return parts.join("\n\n").slice(0, 6_500);
  }
}

export const MemoryReviewPayloadSchema = z.object({
  user_facts: z.array(z.string()).default([]),
  global_facts: z.array(z.string()).default([]),
  project_facts: z.array(z.string()).default([]),
  drop_facts: z.array(z.string()).default([]),
  last_session_summary: z.string().default(""),
});
export type MemoryReviewPayload = z.infer<typeof MemoryReviewPayloadSchema>;

export function applyReviewPayload(
  store: MemoryStore,
  rawPayload: unknown,
  sessionStore?: SessionStore,
  sessionId?: string,
): { saved: number; dropped: number } {
  const parsed = MemoryReviewPayloadSchema.safeParse(rawPayload);
  if (!parsed.success) return { saved: 0, dropped: 0 };
  const payload = parsed.data;
  const counts = { saved: 0, dropped: 0 };

  const mapping: ReadonlyArray<readonly [string[], "user" | "global" | "project"]> = [
    [payload.user_facts, "user"],
    [payload.global_facts, "global"],
    [payload.project_facts, "project"],
  ];
  for (const [facts, target] of mapping) {
    for (const fact of facts) {
      if (fact.trim()) {
        const [ok] = store.save(target, fact.trim());
        if (ok) counts.saved += 1;
      }
    }
  }
  for (const stale of payload.drop_facts) {
    if (stale.trim()) {
      counts.dropped += store.forget(stale.trim());
    }
  }
  const summary = payload.last_session_summary.trim();
  if (summary && !containsSecret(summary)) {
    store.setLastSessionSummary(summary);
    if (sessionStore && sessionId) {
      sessionStore.updateSessionSummary(sessionId, summary);
    }
  }
  return counts;
}

export interface MemoryReviewLLM {
  chat(opts: {
    model: string;
    system: string;
    messages: ChatMessage[];
    tools: [];
    stream: false;
  }): Promise<LLMResponse>;
}

export async function runMemoryReview(
  llm: MemoryReviewLLM | null,
  model: string,
  messages: ChatMessage[],
  store: MemoryStore,
  sessionStore?: SessionStore,
  sessionId?: string,
): Promise<{ saved: number; dropped: number }> {
  if (!messages.length || !llm) return { saved: 0, dropped: 0 };

  const excerptLines: string[] = [];
  for (const m of messages.slice(-16)) {
    const content = redactSecrets(m.content || "");
    if (content) {
      excerptLines.push(`${m.role.toUpperCase()}: ${content.slice(0, 600)}`);
    }
  }
  if (excerptLines.length === 0) return { saved: 0, dropped: 0 };

  const currentMem = store.renderPromptSnapshot();
  const prompt =
    "Review this coding session excerpt and current memory. Decide if any NEW durable facts " +
    "should be saved (user preferences, project stack/commands/decisions, open TODOs, or reusable " +
    "lessons) or if any stale facts should be dropped. NEVER include API keys, tokens, or passwords.\n\n" +
    `CURRENT MEMORY:\n${currentMem}\n\n` +
    `RECENT CONVERSATION:\n${excerptLines.join("\n")}\n\n` +
    "Respond ONLY with valid JSON matching:\n" +
    '{"user_facts": [], "global_facts": [], "project_facts": [], "drop_facts": [], ' +
    '"last_session_summary": "1-2 sentence summary of what was done and any open TODOs"}';

  try {
    const resp = await llm.chat({
      model,
      system: "You are a concise memory curator. Output strict JSON only.",
      messages: [{ role: "user", content: prompt }],
      tools: [],
      stream: false,
    });
    const raw = (resp.text || "").trim();
    const m = raw.match(/\{[\s\S]*\}/);
    if (!m) return { saved: 0, dropped: 0 };
    const parsedJson: unknown = JSON.parse(m[0]);
    return applyReviewPayload(store, parsedJson, sessionStore, sessionId);
  } catch {
    return { saved: 0, dropped: 0 };
  }
}
