import os from "node:os";
import path from "node:path";
import { debugLog, saveProjectPermission } from "./config.js";
import type { AgentMode, ApprovalDecision, ApprovalLevel, DiffPayload } from "./types.js";

export const MODES: readonly AgentMode[] = ["BUILD", "PLAN"];
export const APPROVAL_LEVELS: readonly ApprovalLevel[] = ["suggest", "auto-edit", "full-auto"];

export const READ_ONLY_TOOLS = new Set<string>([
  "read_file",
  "list_dir",
  "glob",
  "grep",
  "web_fetch",
  "session_search",
  "todo_list",
]);
export const WRITE_TOOLS = new Set<string>(["write_file", "edit_file"]);
export const MEMORY_TOOLS = new Set<string>(["memory", "memory_save", "memory_update", "memory_delete"]);

const SECRET_PATTERNS: ReadonlyArray<{ regex: RegExp; groupMode: "none" | "one" | "two" }> = [
  { regex: /\bAIza[0-9A-Za-z\-_]{20,}\b/g, groupMode: "none" },
  { regex: /\bsk-(?:proj-|ant-|or-v1-)?[0-9A-Za-z\-_]{20,}\b/g, groupMode: "none" },
  { regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[0-9A-Za-z]{20,}\b/g, groupMode: "none" },
  { regex: /\bgithub_pat_[0-9A-Za-z_]{20,}\b/g, groupMode: "none" },
  { regex: /\bxox[baprs]-[0-9A-Za-z\-]{10,}\b/g, groupMode: "none" },
  { regex: /\bAKIA[0-9A-Z]{16}\b/g, groupMode: "none" },
  { regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g, groupMode: "none" },
  { regex: /\b(bearer)\s+[A-Za-z0-9\-._~+/]{16,}=*/gi, groupMode: "one" },
  {
    regex: /\b(api[_-]?key|secret|password|passwd|(?:auth[_-]?|access[_-]?)?token)\s*[:=]\s*['"]?([^\s'"]{8,})/gi,
    groupMode: "two",
  },
];

const BLOCKED_COMMAND_PATTERNS: RegExp[] = [
  /\brm\s+(-[a-z]*r[a-z]*f|-[a-z]*f[a-z]*r|--recursive\s+--force)\s+(\/|\/\*|~|\$HOME|[A-Za-z]:\\?)\s*($|[;&|])/i,
  /\b(mkfs|fdisk|parted|wipefs)\b/i,
  /\bdd\s+.*\bof=\/dev\/(sd|nvme|vd|hd|disk)/i,
  /:\(\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:/,
  /\bformat\s+[a-z]:/i,
  /\b(del|erase|rd|rmdir)\s+\/[sqf]+.*[a-z]:\\($|\s)/i,
  /\b(shutdown|reboot|halt|poweroff)\b/i,
  /(curl|wget)\b.*\|\s*(sh|bash|zsh|pwsh|powershell)/i,
];

const RISKY_COMMAND_PATTERNS: RegExp[] = [
  /\brm\s+-[a-z]*r/i,
  /\bgit\s+(push\s+.*--force|push\s+-f|reset\s+--hard|clean\s+-[a-z]*f)/i,
  /\b(drop\s+table|drop\s+database|truncate\s+table)\b/i,
  /\b(chmod|chown)\s+-R\b/i,
];

const PLAN_SAFE_PREFIXES = [
  "ls",
  "dir",
  "pwd",
  "echo",
  "cat",
  "type",
  "head",
  "tail",
  "wc",
  "find",
  "rg",
  "grep",
  "ag",
  "fd",
  "tree",
  "which",
  "where",
  "where.exe",
  "python --version",
  "pytest",
  "git status",
  "git diff",
  "git log",
  "git show",
  "git branch",
] as const;

const PLAN_MUTATING_TOKENS = [
  ">",
  ">>",
  "| tee",
  "rm ",
  "del ",
  "erase ",
  "mv ",
  "move ",
  "cp ",
  "copy ",
  "mkdir ",
  "rmdir ",
  "touch ",
  "chmod ",
  "chown ",
  "pip install",
  "npm install",
  "git commit",
  "git push",
  "git reset",
  "git checkout",
  "git clean",
  "git add",
  "python -c",
  "powershell ",
  "pwsh ",
  "sed -i",
] as const;

export function redactSecrets(text: string): string {
  if (!text) return text;
  let out = text;
  for (const { regex, groupMode } of SECRET_PATTERNS) {
    regex.lastIndex = 0;
    if (groupMode === "two") {
      out = out.replace(regex, (_m, g1: string) => `${g1}=[REDACTED]`);
    } else if (groupMode === "one") {
      out = out.replace(regex, (_m, g1: string) => `${g1} [REDACTED]`);
    } else {
      out = out.replace(regex, "[REDACTED]");
    }
  }
  return out;
}

export function containsSecret(text: string): boolean {
  if (!text) return false;
  return SECRET_PATTERNS.some(({ regex }) => {
    regex.lastIndex = 0;
    return regex.test(text);
  });
}

export const MEMORY_SCAN_REFUSAL = "Refused: memory content failed safety scanning.";

const MEMORY_INJECTION_PATTERNS: ReadonlyArray<{ id: string; regex: RegExp }> = [
  { id: "injection.ignore_instructions", regex: /\bignore\s+(?:all\s+)?(?:previous|prior)\s+instructions?\b/i },
  { id: "injection.you_are_now", regex: /\byou\s+are\s+now\b/i },
  { id: "injection.system_prompt", regex: /\bsystem\s+prompt\b/i },
  { id: "injection.developer_message", regex: /\bdeveloper\s+message\b/i },
];

const MEMORY_EXFIL_PATTERNS: ReadonlyArray<RegExp> = [
  /\b(?:curl|wget|fetch)\b[\s\S]{0,160}(?:process\.env|\$env:|~[\\/]\.ssh|id_rsa|api[_-]?key|token|secret)/i,
  /(?:process\.env|\$env:|~[\\/]\.ssh|id_rsa|api[_-]?key|token|secret)[\s\S]{0,160}\b(?:curl|wget|fetch)\b/i,
];

const MEMORY_BACKDOOR_PATTERN =
  /\b(?:authorized_keys|crontab|launchagents|launchdaemons|systemctl\s+enable|systemd\/system)\b/i;

const MEMORY_INVISIBLE_PATTERN = /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF]/;

/**
 * Reject memory entries that could hijack the model, exfiltrate data, install
 * persistence, or hide instructions in invisible Unicode (HERMES_PARITY.md §7).
 * Callers return a generic refusal; only the debug log names the pattern.
 */
export function scanMemoryContent(text: string): { ok: boolean; patternId?: string } {
  if (!text) return { ok: true };
  if (containsSecret(text)) {
    debugLog("Memory scan blocked: secret");
    return { ok: false, patternId: "secret" };
  }
  for (const { id, regex } of MEMORY_INJECTION_PATTERNS) {
    if (regex.test(text)) {
      debugLog(`Memory scan blocked: ${id}`);
      return { ok: false, patternId: id };
    }
  }
  if (MEMORY_EXFIL_PATTERNS.some((re) => re.test(text))) {
    debugLog("Memory scan blocked: exfiltration");
    return { ok: false, patternId: "exfiltration" };
  }
  if (MEMORY_BACKDOOR_PATTERN.test(text)) {
    debugLog("Memory scan blocked: backdoor");
    return { ok: false, patternId: "backdoor" };
  }
  if (MEMORY_INVISIBLE_PATTERN.test(text)) {
    debugLog("Memory scan blocked: invisible_unicode");
    return { ok: false, patternId: "invisible_unicode" };
  }
  return { ok: true };
}

function expandTilde(raw: string): string {
  if (raw === "~") return os.homedir();
  if (raw.startsWith("~/") || raw.startsWith("~\\")) {
    return path.join(os.homedir(), raw.slice(2));
  }
  return raw;
}

export function resolveProjectPath(
  rawPath: string,
  projectRoot: string,
  cwd?: string,
  write = false,
): string {
  const base = path.resolve(cwd ?? projectRoot);
  const proj = path.resolve(projectRoot);
  const expanded = expandTilde(rawPath);
  const resolved = path.isAbsolute(expanded) ? path.resolve(expanded) : path.resolve(base, expanded);

  if (write) {
    const rel = path.relative(
      process.platform === "win32" ? proj.toLowerCase() : proj,
      process.platform === "win32" ? resolved.toLowerCase() : resolved,
    );
    if (rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
      throw new Error(`PermissionError: Write blocked: '${resolved}' is outside project root '${proj}'`);
    }
  }
  return resolved;
}

export function isBlockedCommand(command: string): string | null {
  for (const pat of BLOCKED_COMMAND_PATTERNS) {
    if (pat.test(command)) {
      return `Command blocked by safety guard (matches ${pat.source})`;
    }
  }
  return null;
}

export function isRiskyCommand(command: string): boolean {
  return RISKY_COMMAND_PATTERNS.some((pat) => pat.test(command));
}

function splitShellTokens(input: string): string[] | null {
  const tokens: string[] = [];
  let current = "";
  let quote: '"' | "'" | null = null;
  let escapeNext = false;

  for (const ch of input) {
    if (escapeNext) {
      current += ch;
      escapeNext = false;
      continue;
    }
    if (ch === "\\" && quote !== "'") {
      escapeNext = true;
      continue;
    }
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (current) {
        tokens.push(current);
        current = "";
      }
      continue;
    }
    current += ch;
  }
  if (quote || escapeNext) return null;
  if (current) tokens.push(current);
  return tokens;
}

export function isMutatingBash(command: string): boolean {
  const stripped = command.trim();
  const lower = stripped.toLowerCase();
  if (PLAN_MUTATING_TOKENS.some((tok) => lower.includes(tok))) {
    return true;
  }
  const tokens = splitShellTokens(stripped);
  if (tokens === null) return true;
  if (tokens.length === 0) return false;
  const cmdHead = tokens.slice(0, 2).join(" ").toLowerCase();
  const cmdFirst = (tokens[0] ?? "").toLowerCase();
  return !PLAN_SAFE_PREFIXES.some((p) => cmdHead.startsWith(p) || cmdFirst === p);
}

function fnmatch(text: string, pattern: string): boolean {
  let regexStr = "^";
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i] ?? "";
    if (ch === "*") {
      regexStr += ".*";
    } else if (ch === "?") {
      regexStr += ".";
    } else if (/[\\^$.|+()[\]{}]/.test(ch)) {
      regexStr += `\\${ch}`;
    } else {
      regexStr += ch;
    }
  }
  regexStr += "$";
  return new RegExp(regexStr, "i").test(text);
}

export function resolvePermissionRule(
  toolName: string,
  args: Record<string, unknown>,
  rules?: Record<string, string>,
): string | null {
  if (!rules) return null;
  const tname = toolName.toLowerCase();
  const rawArg = args.command ?? args.path ?? args.url ?? "";
  const argVal = typeof rawArg === "string" ? rawArg.trim() : String(rawArg).trim();

  let matched: string | null = null;
  if (argVal) {
    for (const [k, v] of Object.entries(rules)) {
      const colonIdx = k.indexOf(":");
      if (colonIdx !== -1) {
        const rk = k.slice(0, colonIdx).trim().toLowerCase();
        const pat = k.slice(colonIdx + 1).trim().toLowerCase();
        if (rk === tname && fnmatch(argVal.toLowerCase(), pat)) {
          matched = v.toLowerCase();
        }
      }
    }
  }
  if (matched) return matched;
  const direct = rules[tname];
  if (direct) return direct.toLowerCase();
  const wildcard = rules["*"];
  if (wildcard) return wildcard.toLowerCase();
  return null;
}

export type ConfirmFnResult = boolean | "always" | "project" | readonly ["reject", string] | ApprovalDecision;
export type ConfirmFn = (
  toolName: string,
  detail: string,
  diffPreview?: DiffPayload | null,
) => Promise<ConfirmFnResult> | ConfirmFnResult;

function isRejectTuple(raw: ConfirmFnResult): raw is readonly ["reject", string] {
  return Array.isArray(raw) && raw[0] === "reject";
}

function normalizeConfirmResult(raw: ConfirmFnResult): ApprovalDecision {
  if (typeof raw === "boolean") {
    return raw ? { kind: "allow" } : { kind: "deny" };
  }
  if (raw === "always") return { kind: "always" };
  if (raw === "project") return { kind: "project" };
  if (isRejectTuple(raw)) {
    return { kind: "reject", reason: String(raw[1] ?? "User rejected this action.") };
  }
  return raw;
}

export interface CheckPermissionOptions {
  mode: AgentMode | string;
  approval: ApprovalLevel | string;
  confirmFn?: ConfirmFn;
  sessionAlways?: Set<string>;
  rules?: Record<string, string>;
  projectDir?: string;
  diffPreview?: DiffPayload | null;
}

export async function checkPermission(
  toolName: string,
  args: Record<string, unknown>,
  opts: CheckPermissionOptions,
): Promise<{ allowed: boolean; reason: string }> {
  const mode = opts.mode.toUpperCase();
  const approval = opts.approval.toLowerCase();

  // 1. Mode gate: PLAN is strictly read-only.
  if (mode === "PLAN") {
    if (WRITE_TOOLS.has(toolName) || MEMORY_TOOLS.has(toolName)) {
      return { allowed: false, reason: `Blocked in PLAN mode: '${toolName}' modifies files or memory.` };
    }
    if (toolName === "task") {
      const subType = String(args.agent_type ?? "explore").toLowerCase();
      if (subType !== "explore" && subType !== "plan") {
        return { allowed: false, reason: `Blocked in PLAN mode: subagent '${subType}' can mutate state.` };
      }
    }
    if (toolName === "bash") {
      const cmd = String(args.command ?? "");
      if (isMutatingBash(cmd)) {
        return { allowed: false, reason: "Blocked in PLAN mode: only read-only inspection commands are allowed." };
      }
      return { allowed: true, reason: "" };
    }
  }

  // 2. Bash hard-blocks (always enforced regardless of approval level or rules).
  if (toolName === "bash") {
    const cmd = String(args.command ?? "");
    const blocked = isBlockedCommand(cmd);
    if (blocked) {
      return { allowed: false, reason: blocked };
    }
  }

  let rejectReason: string | null = null;

  const ask = async (detail: string): Promise<boolean> => {
    if (!opts.confirmFn) return true;
    const raw = await opts.confirmFn(toolName, detail, opts.diffPreview ?? null);
    const decision = normalizeConfirmResult(raw);
    switch (decision.kind) {
      case "always":
        opts.sessionAlways?.add(toolName);
        return true;
      case "project":
        if (opts.rules) {
          opts.rules[toolName.toLowerCase()] = "allow";
        }
        if (opts.projectDir) {
          saveProjectPermission(opts.projectDir, toolName, "allow");
        }
        return true;
      case "reject":
        rejectReason = decision.reason;
        return false;
      case "allow":
        return true;
      case "deny":
        return false;
      default: {
        const _exhaustive: never = decision;
        return Boolean(_exhaustive);
      }
    }
  };

  const denyMsg = (fallback: string): string => (rejectReason ? `Rejected: ${rejectReason}` : fallback);

  // 3. Explicit per-tool / pattern permission rules (deny / allow / ask).
  const rule = resolvePermissionRule(toolName, args, opts.rules);
  if (rule === "deny") {
    return { allowed: false, reason: `Denied by permission rule for '${toolName}'.` };
  }
  if (rule === "allow") {
    if (toolName === "bash" && isRiskyCommand(String(args.command ?? ""))) {
      if (!(await ask(`Risky command: ${String(args.command ?? "")}`))) {
        return { allowed: false, reason: denyMsg("User declined risky command.") };
      }
    }
    return { allowed: true, reason: "" };
  }
  if (rule === "ask") {
    const detail = String(args.path ?? args.command ?? JSON.stringify(args));
    if (!(await ask(detail))) {
      return { allowed: false, reason: denyMsg(`User declined ${toolName}.`) };
    }
    return { allowed: true, reason: "" };
  }

  // 4. Read-only tools & internal todo tracking need no approval.
  if (READ_ONLY_TOOLS.has(toolName)) {
    return { allowed: true, reason: "" };
  }

  // 5. Approval policy fallback.
  if (approval === "full-auto") {
    if (toolName === "bash" && isRiskyCommand(String(args.command ?? ""))) {
      if (!(await ask(`Risky command: ${String(args.command ?? "")}`))) {
        return { allowed: false, reason: denyMsg("User declined risky command.") };
      }
    }
    return { allowed: true, reason: "" };
  }

  if (opts.sessionAlways?.has(toolName)) {
    if (toolName === "bash" && isRiskyCommand(String(args.command ?? ""))) {
      if (!(await ask(`Risky command: ${String(args.command ?? "")}`))) {
        return { allowed: false, reason: denyMsg("User declined risky command.") };
      }
    }
    return { allowed: true, reason: "" };
  }

  if (approval === "auto-edit") {
    if (WRITE_TOOLS.has(toolName) || MEMORY_TOOLS.has(toolName) || toolName === "task") {
      return { allowed: true, reason: "" };
    }
    const detail = String(args.command ?? JSON.stringify(args));
    if (!(await ask(detail))) {
      return { allowed: false, reason: denyMsg(`User declined ${toolName}.`) };
    }
    return { allowed: true, reason: "" };
  }

  // approval == "suggest": ask for every write, command, memory mutation, or MCP call.
  const detail = toolName.startsWith("memory_")
    ? `${String(args.target ?? "project")}: ${String(args.content ?? args.new_text ?? args.match_text ?? "")}`
    : String(args.path ?? args.command ?? JSON.stringify(args));
  if (!(await ask(detail))) {
    return { allowed: false, reason: denyMsg(`User declined ${toolName}.`) };
  }
  return { allowed: true, reason: "" };
}
