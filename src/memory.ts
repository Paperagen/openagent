import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { debugLog, getHome, projectHash } from "./config.js";
import {
  DEFAULT_MEMORY_LIMITS,
  MemoryInternalOperationSchema,
  type MemoryApplyResult,
  type MemoryInternalOperation,
  type MemoryLimits,
  type MemoryOpResult,
  type MemoryOrigin,
  type MemoryTarget,
  type PendingMemoryItem,
} from "./memoryTypes.js";
import { PendingMemoryStore } from "./memoryPending.js";
import { MEMORY_SCAN_REFUSAL, containsSecret, redactSecrets, scanMemoryContent } from "./safety.js";
import type { SessionStore } from "./sessions.js";
import type { ChatMessage, LLMResponse, ProjectHash } from "./types.js";

/** Kept as exported defaults for compatibility; stores now read caps from config. */
export const USER_CAP = DEFAULT_MEMORY_LIMITS.user;
export const GLOBAL_CAP = DEFAULT_MEMORY_LIMITS.memory;
export const PROJECT_CAP = DEFAULT_MEMORY_LIMITS.project;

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

function normalizeTarget(raw: string): MemoryTarget {
  const t = raw.trim().toLowerCase();
  if (t === "user") return "user";
  if (t === "global" || t === "memory") return "global";
  if (t === "project") return "project";
  throw new Error(`Unknown memory target '${raw}'. Use 'user', 'memory' (global), or 'project'.`);
}

function sanitizeEntry(text: string): { ok: true; clean: string } | { ok: false; reason: string } {
  const clean = text.trim().replace(/\s*\r?\n\s*/g, " ");
  if (!clean) return { ok: false, reason: "Cannot save empty memory entry." };
  const scan = scanMemoryContent(clean);
  if (!scan.ok) {
    return { ok: false, reason: MEMORY_SCAN_REFUSAL };
  }
  return { ok: true, clean };
}

/** Entry payload size: bullets only, excluding Markdown headers and summaries. */
function payloadLength(entries: readonly string[]): number {
  return entries.reduce((total, entry) => total + entry.length + 3, 0);
}

interface TargetInfo {
  readonly filePath: string;
  readonly cap: number;
  readonly header: string;
  readonly target: MemoryTarget;
}

export interface MemoryApplyOptions {
  readonly origin?: MemoryOrigin;
  readonly writeApproval?: boolean;
  readonly stage?: boolean;
  /** Used by explicit `/memory approve`; never re-stages. */
  readonly bypassApproval?: boolean;
}

export interface LegacyMemoryWriteOptions {
  readonly origin?: MemoryOrigin;
  readonly writeApproval?: boolean;
}

export interface PendingApprovalResult {
  readonly id: string;
  readonly ok: boolean;
  readonly message: string;
}

export class MemoryStore {
  readonly projectDir: string;
  readonly home: string;
  readonly projHash: ProjectHash;
  readonly userPath: string;
  readonly globalPath: string;
  readonly projectPath: string;
  readonly limits: MemoryLimits;
  readonly pending: PendingMemoryStore;

  constructor(projectDir: string, home?: string, limits?: Partial<MemoryLimits>) {
    this.projectDir = path.resolve(projectDir);
    this.home = home ?? getHome();
    this.projHash = projectHash(this.projectDir);
    this.userPath = path.join(this.home, "memory", "USER.md");
    this.globalPath = path.join(this.home, "memory", "MEMORY.md");
    this.projectPath = path.join(this.home, "projects", this.projHash, "MEMORY.md");
    this.limits = {
      user: limits?.user ?? DEFAULT_MEMORY_LIMITS.user,
      memory: limits?.memory ?? DEFAULT_MEMORY_LIMITS.memory,
      project: limits?.project ?? DEFAULT_MEMORY_LIMITS.project,
    };
    this.pending = new PendingMemoryStore(this.home);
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

  private targetInfo(target: string): TargetInfo {
    const normalized = normalizeTarget(target);
    if (normalized === "user") {
      return { filePath: this.userPath, cap: this.limits.user, header: "# User Profile", target: normalized };
    }
    if (normalized === "global") {
      return {
        filePath: this.globalPath,
        cap: this.limits.memory,
        header: "# Global Memory",
        target: normalized,
      };
    }
    return {
      filePath: this.projectPath,
      cap: this.limits.project,
      header: `# Project Memory (${path.basename(this.projectDir)})`,
      target: normalized,
    };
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

  private readEntries(info: TargetInfo): string[] {
    if (info.target === "project") return this.readProjectParts().entries;
    return parseBullets(fs.readFileSync(info.filePath, "utf8"));
  }

  private writeFileAtomic(filePath: string, body: string): void {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.tmp-${process.pid}-${crypto.randomBytes(4).toString("hex")}`;
    fs.writeFileSync(tmp, body, "utf8");
    try {
      fs.renameSync(tmp, filePath);
    } catch {
      fs.rmSync(tmp, { force: true });
      fs.writeFileSync(filePath, body, "utf8");
    }
  }

  private writeEntries(info: TargetInfo, entries: readonly string[], summary?: string): void {
    if (info.target === "project") {
      const currentSummary = summary ?? this.readProjectParts().summary;
      this.writeProjectParts(currentSummary, entries);
      return;
    }
    const body = `${info.header}\n${entries.map((e) => `- ${e}`).join("\n")}\n`;
    this.writeFileAtomic(info.filePath, body);
  }

  private writeProjectParts(summary: string, entries: readonly string[]): void {
    const cleanSummary = redactSecrets(summary.trim()).slice(0, 500) || "(none yet)";
    const header =
      `# Project Memory (${path.basename(this.projectDir)})\n\n` +
      `## Last Session Summary\n${cleanSummary}\n\n` +
      "## Facts & Decisions";
    const body = entries.length > 0 ? `${header}\n${entries.map((e) => `- ${e}`).join("\n")}\n` : `${header}\n`;
    this.writeFileAtomic(this.projectPath, body);
  }

  private usageString(info: TargetInfo, entries: readonly string[]): string {
    return `${payloadLength(entries)}/${info.cap}`;
  }

  private closest(entries: readonly string[], needle: string, limit = 3): string[] {
    return entries
      .map((entry) => ({ entry, score: tokenOverlap(entry, needle) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map((x) => x.entry);
  }

  private resolveEntry(
    entries: readonly string[],
    oldText: string,
  ): { ok: true; index: number } | { ok: false; message: string; candidates: string[] } {
    const needle = oldText.trim().toLowerCase();
    if (!needle) {
      return { ok: false, message: "old_text cannot be empty.", candidates: [] };
    }
    const exact = entries.findIndex((entry) => norm(entry) === norm(needle));
    if (exact >= 0) return { ok: true, index: exact };

    const matches: number[] = [];
    entries.forEach((entry, index) => {
      if (entry.toLowerCase().includes(needle)) matches.push(index);
    });
    if (matches.length === 0) {
      return {
        ok: false,
        message: `No entry matching '${oldText}'.`,
        candidates: this.closest(entries, oldText),
      };
    }
    if (matches.length > 1) {
      return {
        ok: false,
        message: `Ambiguous: '${oldText}' matched ${matches.length} entries. Be more specific.`,
        candidates: matches.map((i) => entries[i] ?? "").filter(Boolean),
      };
    }
    return { ok: true, index: matches[0]! };
  }

  private replaceSpan(
    entry: string,
    oldText: string,
    newText: string,
  ): { ok: true; value: string } | { ok: false; message: string } {
    if (!oldText) return { ok: false, message: "patch.old_text cannot be empty." };
    const lower = entry.toLowerCase();
    const needle = oldText.toLowerCase();
    const first = lower.indexOf(needle);
    if (first < 0) {
      return { ok: false, message: `patch.old_text '${oldText}' does not occur in the matched entry.` };
    }
    if (lower.indexOf(needle, first + needle.length) >= 0) {
      return { ok: false, message: `patch.old_text '${oldText}' occurs more than once in the matched entry.` };
    }
    return { ok: true, value: entry.slice(0, first) + newText + entry.slice(first + oldText.length) };
  }

  private failure(
    info: TargetInfo,
    message: string,
    results: MemoryOpResult[],
    currentEntries: readonly string[],
    closestEntries: readonly string[] = [],
  ): MemoryApplyResult {
    return {
      success: false,
      message,
      error: message,
      usage: this.usageString(info, currentEntries),
      results,
      currentEntries: [...currentEntries],
      closestEntries: [...closestEntries],
      staged: false,
    };
  }

  /**
   * Apply a batch atomically (HERMES_PARITY.md §3–§4). The cap is validated on
   * the final result, never by evicting older entries.
   */
  applyOperations(
    target: string,
    operations: readonly MemoryInternalOperation[],
    opts: MemoryApplyOptions = {},
  ): MemoryApplyResult {
    const info = this.targetInfo(target);
    const parsedOps = z.array(MemoryInternalOperationSchema).min(1).max(20).safeParse(operations);
    if (!parsedOps.success) {
      return this.failure(info, `Invalid memory operations: ${parsedOps.error.message}`, [], this.readEntries(info));
    }
    const ops = parsedOps.data;
    const origin: MemoryOrigin = opts.origin ?? "tool";

    const projectSummary = info.target === "project" ? this.readProjectParts().summary : undefined;
    const current = this.readEntries(info);
    const entries = [...current];
    const results: MemoryOpResult[] = [];
    const previews: string[] = [];
    let changed = false;
    let failed: { message: string; candidates: string[] } | null = null;

    for (const op of ops) {
      if (op.action === "add") {
        const clean = sanitizeEntry(op.content);
        if (!clean.ok) {
          results.push({ action: "add", status: "error", message: clean.reason });
          failed = { message: clean.reason, candidates: [] };
          break;
        }
        const duplicate = entries.some(
          (entry) => norm(entry) === norm(clean.clean) || tokenOverlap(entry, clean.clean) >= 0.85,
        );
        if (duplicate) {
          results.push({ action: "add", status: "duplicate", message: "no duplicate added" });
          continue;
        }
        entries.push(clean.clean);
        changed = true;
        previews.push(`add: ${clean.clean}`.slice(0, 240));
        results.push({ action: "add", status: "ok", message: "added" });
        continue;
      }

      if (op.action === "patch" || op.action === "replace") {
        const clean = sanitizeEntry(op.content);
        if (!clean.ok) {
          results.push({ action: op.action, status: "error", message: clean.reason });
          failed = { message: clean.reason, candidates: [] };
          break;
        }
        const resolved = this.resolveEntry(entries, op.old_text);
        if (!resolved.ok) {
          results.push({ action: op.action, status: "error", message: resolved.message });
          failed = { message: resolved.message, candidates: resolved.candidates };
          break;
        }
        const before = entries[resolved.index] ?? "";
        if (op.action === "replace") {
          entries[resolved.index] = clean.clean;
          previews.push(`replace: ${before}`.slice(0, 240));
          results.push({ action: "replace", status: "ok", message: "replaced entry" });
        } else {
          const span = this.replaceSpan(before, op.old_text, clean.clean);
          if (!span.ok) {
            results.push({ action: "patch", status: "error", message: span.message });
            failed = { message: span.message, candidates: [before] };
            break;
          }
          entries[resolved.index] = span.value;
          previews.push(`patch: ${before}`.slice(0, 240));
          results.push({ action: "patch", status: "ok", message: "patched span" });
        }
        changed = true;
        continue;
      }

      // remove
      const resolved = this.resolveEntry(entries, op.old_text);
      if (!resolved.ok) {
        results.push({ action: "remove", status: "error", message: resolved.message });
        failed = { message: resolved.message, candidates: resolved.candidates };
        break;
      }
      const removed = entries.splice(resolved.index, 1)[0] ?? "";
      previews.push(`remove: ${removed}`.slice(0, 240));
      results.push({ action: "remove", status: "ok", message: `removed '${removed}'` });
      changed = true;
    }

    if (failed) {
      return this.failure(info, failed.message, results, current, failed.candidates);
    }

    const used = payloadLength(entries);
    if (changed && used > info.cap) {
      const excess = used - info.cap;
      const currentUsed = payloadLength(current);
      const message =
        `Memory at ${currentUsed}/${info.cap} chars; this batch would exceed the limit by ${excess} chars. ` +
        `Reissue ONE batch that removes or shortens stale entries to free at least ${excess} chars and adds this entry.`;
      return this.failure(
        info,
        message,
        results,
        current,
        this.closest(current, ops.map((o) => ("content" in o ? o.content : o.old_text)).join(" ")),
      );
    }

    if (!changed) {
      return {
        success: true,
        message: "no duplicate added",
        usage: this.usageString(info, entries),
        results,
        entries: [...entries],
        staged: false,
      };
    }

    const stage =
      !opts.bypassApproval &&
      (opts.stage === true || opts.writeApproval === true || origin === "background");
    if (stage) {
      const item = this.pending.stage({
        target: info.target,
        operations: ops,
        origin,
        targetHash: this.fileHash(info.target),
        previews,
      });
      debugLog(`Memory write staged: ${item.id} target=${info.target} origin=${origin}`);
      return {
        success: true,
        message: `Staged memory write ${item.id} for ${info.target} (approve with /memory approve ${item.id}).`,
        usage: this.usageString(info, entries),
        results,
        entries: [...entries],
        staged: true,
        stagedId: item.id,
      };
    }

    this.writeEntries(info, entries, projectSummary);
    debugLog(`Memory write applied: target=${info.target} origin=${origin} used=${used}/${info.cap}`);
    return {
      success: true,
      message: `Updated ${info.target} memory (${used}/${info.cap} chars).`,
      usage: this.usageString(info, entries),
      results,
      entries: [...entries],
      staged: false,
    };
  }

  fileHash(target: string): string {
    const info = this.targetInfo(target);
    if (!fs.existsSync(info.filePath)) return "";
    return crypto.createHash("sha256").update(fs.readFileSync(info.filePath)).digest("hex");
  }

  listPending(): PendingMemoryItem[] {
    return this.pending.list();
  }

  approvePending(idOrAll: string): PendingApprovalResult[] {
    const id = idOrAll.trim();
    let items: PendingMemoryItem[];
    if (id.toLowerCase() === "all") {
      items = this.pending.list();
      if (items.length === 0) return [{ id, ok: false, message: "No pending memory writes." }];
    } else {
      const item = this.pending.read(id);
      if (!item) return [{ id, ok: false, message: `No pending memory write '${id}'.` }];
      items = [item];
    }

    const out: PendingApprovalResult[] = [];
    // Track our own successful writes per target so `/memory approve all` can
    // apply several items staged against the same pre-approval hash, while
    // still refusing if something else changed the file.
    const chainStart = new Map<string, string>();
    const lastAppliedHash = new Map<string, string>();
    for (const item of items) {
      const currentHash = this.fileHash(item.target);
      const start = chainStart.get(item.target);
      const after = lastAppliedHash.get(item.target);
      const hashMatches =
        currentHash === item.targetHash ||
        (start !== undefined && after !== undefined && item.targetHash === start && currentHash === after);
      if (!hashMatches) {
        out.push({
          id: item.id,
          ok: false,
          message: "Target changed since staging; item left pending. Review and reject or re-approve later.",
        });
        continue;
      }
      const result = this.applyOperations(item.target, item.operations, {
        origin: item.origin,
        bypassApproval: true,
      });
      if (result.success) {
        this.pending.remove(item.id);
        if (start === undefined) chainStart.set(item.target, item.targetHash);
        lastAppliedHash.set(item.target, this.fileHash(item.target));
        out.push({ id: item.id, ok: true, message: result.message });
      } else {
        out.push({ id: item.id, ok: false, message: result.error ?? result.message });
      }
    }
    return out;
  }

  rejectPending(idOrAll: string): number {
    const id = idOrAll.trim();
    if (id.toLowerCase() === "all") {
      return this.pending.clear();
    }
    return this.pending.remove(id) ? 1 : 0;
  }

  listEntries(target: string): string[] {
    return this.readEntries(this.targetInfo(target));
  }

  setLastSessionSummary(summary: string): void {
    const { entries } = this.readProjectParts();
    this.writeProjectParts(summary, entries);
  }

  save(target: string, content: string, opts: LegacyMemoryWriteOptions = {}): [boolean, string] {
    const result = this.applyOperations(target, [{ action: "add", content }], {
      origin: opts.origin ?? "cli",
      writeApproval: opts.writeApproval ?? false,
    });
    return [result.success, result.message];
  }

  /** Deprecated whole-entry replacement (kept for `memory_update` compatibility). */
  update(target: string, oldText: string, newText: string, opts: LegacyMemoryWriteOptions = {}): [boolean, string] {
    const result = this.applyOperations(target, [{ action: "replace", old_text: oldText, content: newText }], {
      origin: opts.origin ?? "cli",
      writeApproval: opts.writeApproval ?? false,
    });
    return [result.success, result.message];
  }

  /** Replace only the unique `oldText` span inside one entry (HERMES_PARITY.md §5). */
  patch(target: string, oldText: string, newText: string, opts: LegacyMemoryWriteOptions = {}): [boolean, string] {
    const result = this.applyOperations(target, [{ action: "patch", old_text: oldText, content: newText }], {
      origin: opts.origin ?? "cli",
      writeApproval: opts.writeApproval ?? false,
    });
    return [result.success, result.message];
  }

  delete(target: string, matchText: string, opts: LegacyMemoryWriteOptions = {}): [boolean, string] {
    const result = this.applyOperations(target, [{ action: "remove", old_text: matchText }], {
      origin: opts.origin ?? "cli",
      writeApproval: opts.writeApproval ?? false,
    });
    return [result.success, result.message];
  }

  forget(topic: string): number {
    const q = topic.trim().toLowerCase();
    if (!q) return 0;
    let removedCount = 0;
    for (const target of ["user", "global", "project"] as const) {
      const info = this.targetInfo(target);
      const entries = this.readEntries(info);
      const kept = entries.filter((entry) => !entry.toLowerCase().includes(q));
      const diff = entries.length - kept.length;
      if (diff > 0) {
        removedCount += diff;
        const summary = target === "project" ? this.readProjectParts().summary : undefined;
        this.writeEntries(info, kept, summary);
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

    const usageLine = (label: string, entries: readonly string[], cap: number): string => {
      const used = payloadLength(entries);
      const percent = cap > 0 ? Math.round((used / cap) * 100) : 0;
      return `[${label}] ${percent}% — ${used}/${cap} chars`;
    };

    const parts: string[] = [
      "=== PERSISTENT MEMORY (Session-Start Snapshot) ===",
      `[Project: ${path.basename(this.projectDir)}]`,
      `Last Session Summary: ${projSummary}`,
    ];
    if (userEntries.length > 0) {
      parts.push(
        `${usageLine("USER PROFILE", userEntries, this.limits.user)}\n` +
          userEntries.map((e) => `- ${e}`).join("\n"),
      );
    }
    if (globalEntries.length > 0) {
      parts.push(
        `${usageLine("GLOBAL MEMORY", globalEntries, this.limits.memory)}\n` +
          globalEntries.map((e) => `- ${e}`).join("\n"),
      );
    }
    if (rankedProj.length > 0) {
      parts.push(
        `${usageLine("PROJECT MEMORY", rankedProj, this.limits.project)}\n` +
          rankedProj.map((e) => `- ${e}`).join("\n"),
      );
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

export interface MemoryReviewResult {
  saved: number;
  dropped: number;
  staged: number;
  previews: string[];
}

function emptyReviewResult(): MemoryReviewResult {
  return { saved: 0, dropped: 0, staged: 0, previews: [] };
}

export function applyReviewPayload(
  store: MemoryStore,
  rawPayload: unknown,
  sessionStore?: SessionStore,
  sessionId?: string,
): MemoryReviewResult {
  const parsed = MemoryReviewPayloadSchema.safeParse(rawPayload);
  if (!parsed.success) return emptyReviewResult();
  const payload = parsed.data;
  const result: MemoryReviewResult = { saved: 0, dropped: 0, staged: 0, previews: [] };

  const mapping: ReadonlyArray<readonly [string[], MemoryTarget]> = [
    [payload.user_facts, "user"],
    [payload.global_facts, "global"],
    [payload.project_facts, "project"],
  ];

  // Apply drops and the summary before staging facts so a project summary write
  // does not invalidate the targetHash captured for staged project entries.
  // Drops go through the same background queue as facts so review never writes
  // directly (HERMES_PARITY.md §6).
  const dropped = new Set<string>();
  for (const topic of payload.drop_facts) {
    const q = topic.trim().toLowerCase();
    if (!q) continue;
    for (const target of ["user", "global", "project"] as const) {
      for (const entry of store.listEntries(target)) {
        if (!entry.toLowerCase().includes(q)) continue;
        const key = `${target}\u0000${entry}`;
        if (dropped.has(key)) continue;
        dropped.add(key);
        const applied = store.applyOperations(target, [{ action: "remove", old_text: entry }], {
          origin: "background",
        });
        if (applied.staged) {
          result.staged += 1;
          result.previews.push(`drop: ${entry}`.slice(0, 120));
        } else if (applied.success) {
          result.dropped += 1;
          result.previews.push(`drop: ${entry}`.slice(0, 120));
        }
      }
    }
  }
  const summary = payload.last_session_summary.trim();
  if (summary && !containsSecret(summary)) {
    store.setLastSessionSummary(summary);
    if (sessionStore && sessionId) {
      sessionStore.updateSessionSummary(sessionId, summary);
    }
  }

  for (const [facts, target] of mapping) {
    for (const fact of facts) {
      if (!fact.trim()) continue;
      const applied = store.applyOperations(target, [{ action: "add", content: fact.trim() }], {
        origin: "background",
      });
      if (applied.staged) {
        result.staged += 1;
        result.previews.push(fact.trim().slice(0, 120));
      } else if (applied.success) {
        const duplicate = applied.results.every((r) => r.status === "duplicate");
        if (!duplicate) result.saved += 1;
      }
    }
  }
  return result;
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

export interface MemoryReviewOptions {
  /** When the review model differs from the chat model, replay a compact digest. */
  readonly digest?: boolean;
  /** 0 = unlimited; otherwise truncate the review prompt. */
  readonly maxInputTokens?: number;
}

function buildReviewExcerpt(messages: readonly ChatMessage[], digest: boolean): string[] {
  const recent = digest ? messages.slice(-8) : messages.slice(-16);
  const older = digest ? messages.slice(0, Math.max(0, messages.length - 8)) : [];
  const lines: string[] = [];
  if (older.length > 0) {
    const digestLine = older
      .slice(-12)
      .map((m) => redactSecrets(m.content || "").replace(/\s+/g, " ").slice(0, 160))
      .filter(Boolean)
      .join(" / ");
    if (digestLine) lines.push(`EARLIER DIGEST (${older.length} messages): ${digestLine}`);
  }
  for (const m of recent) {
    const content = redactSecrets(m.content || "");
    if (content) {
      lines.push(`${m.role.toUpperCase()}: ${content.slice(0, 600)}`);
    }
  }
  return lines;
}

export async function runMemoryReview(
  llm: MemoryReviewLLM | null,
  model: string,
  messages: ChatMessage[],
  store: MemoryStore,
  sessionStore?: SessionStore,
  sessionId?: string,
  opts: MemoryReviewOptions = {},
): Promise<MemoryReviewResult> {
  if (!messages.length || !llm) return emptyReviewResult();

  const excerptLines = buildReviewExcerpt(messages, opts.digest === true);
  if (excerptLines.length === 0) return emptyReviewResult();

  const currentMem = store.renderPromptSnapshot();
  let prompt =
    "Review this coding session excerpt and current memory. Decide if any NEW durable facts " +
    "should be saved (user preferences, project stack/commands/decisions, open TODOs, or reusable " +
    "lessons) or if any stale facts should be dropped. NEVER include API keys, tokens, or passwords.\n\n" +
    `CURRENT MEMORY:\n${currentMem}\n\n` +
    `RECENT CONVERSATION:\n${excerptLines.join("\n")}\n\n` +
    "Respond ONLY with valid JSON matching:\n" +
    '{"user_facts": [], "global_facts": [], "project_facts": [], "drop_facts": [], ' +
    '"last_session_summary": "1-2 sentence summary of what was done and any open TODOs"}';

  if (opts.maxInputTokens && opts.maxInputTokens > 0) {
    prompt = prompt.slice(0, opts.maxInputTokens * 4);
  }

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
    if (!m) return emptyReviewResult();
    const parsedJson: unknown = JSON.parse(m[0]);
    return applyReviewPayload(store, parsedJson, sessionStore, sessionId);
  } catch {
    return emptyReviewResult();
  }
}
