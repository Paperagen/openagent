import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createTwoFilesPatch } from "diff";
import { z } from "zod";
import { type Config, debugLog } from "./config.js";
import { runHooks } from "./hooks.js";
import { collectDiagnostics } from "./lsp.js";
import { MCPManager } from "./mcpClient.js";
import type { MemoryStore } from "./memory.js";
import { MemoryToolArgsSchema, normalizeMemoryTarget } from "./memoryTypes.js";
import {
  READ_ONLY_TOOLS,
  checkPermission,
  redactSecrets,
  resolveProjectPath,
  type ConfirmFn,
} from "./safety.js";
import type { SessionStore } from "./sessions.js";
import {
  TodoItemSchema,
  type DiffPayload,
  type TodoItem,
  type ToolEvent,
  type ToolSchema,
} from "./types.js";
import type { UndoManager } from "./undo.js";

export const IGNORE_DIRS = new Set([
  ".git",
  ".venv",
  "venv",
  "node_modules",
  "__pycache__",
  ".pytest_cache",
  ".mypy_cache",
]);

export const MAX_TOOL_OUTPUT = 12_000;

export function truncateOutput(text: string, limit = MAX_TOOL_OUTPUT): string {
  if (text.length <= limit) return text;
  const half = Math.floor(limit / 2);
  return `${text.slice(0, half)}\n\n... [truncated ${text.length - limit} chars] ...\n\n${text.slice(-half)}`;
}

export function unifiedDiff(filePath: string, oldText: string, newText: string, root: string): string {
  let rel = path.relative(root, filePath);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) {
    rel = filePath;
  }
  const posixRel = rel.replace(/\\/g, "/");
  const patch = createTwoFilesPatch(`a/${posixRel}`, `b/${posixRel}`, oldText, newText, "", "", {
    context: 3,
  });
  const lines = patch.split(/\r?\n/);
  // Skip the first "===================================================================" header line from `diff`
  const bodyLines = lines.filter((ln, idx) => !(idx === 0 && ln.startsWith("===")));
  // Check if there are actual hunks (diff lines starting with @@)
  if (!bodyLines.some((ln) => ln.startsWith("@@"))) {
    return "";
  }
  const head = bodyLines.slice(0, 160).join("\n");
  return bodyLines.length > 160 ? `${head}\n... [diff truncated]` : head;
}

export const BUILTIN_SCHEMAS: readonly ToolSchema[] = [
  {
    name: "read_file",
    description: "Read a file with line numbers. Use offset and limit for large files.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "File path (relative to cwd or absolute)." },
        offset: { type: "integer", description: "1-based starting line number (default 1)." },
        limit: { type: "integer", description: "Max lines to read (default 250)." },
      },
      required: ["path"],
    },
  },
  {
    name: "write_file",
    description: "Create or overwrite a file inside the project directory.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Target file path within project." },
        content: { type: "string", description: "Full file content to write." },
      },
      required: ["path", "content"],
    },
  },
  {
    name: "edit_file",
    description: "Replace an exact string in an existing file inside the project.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Target file path within project." },
        old_string: { type: "string", description: "Exact existing text to replace." },
        new_string: { type: "string", description: "Replacement text." },
        replace_all: { type: "boolean", description: "Replace all occurrences (default false)." },
      },
      required: ["path", "old_string", "new_string"],
    },
  },
  {
    name: "list_dir",
    description: "List files and subdirectories in a directory.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Directory path (default '.')." },
      },
    },
  },
  {
    name: "glob",
    description: "Find files matching a glob pattern (e.g. '**/*.py').",
    parameters: {
      type: "object",
      properties: {
        pattern: { type: "string", description: "Glob pattern." },
        path: { type: "string", description: "Root directory (default '.')." },
      },
      required: ["pattern"],
    },
  },
  {
    name: "grep",
    description: "Search file contents using a regular expression.",
    parameters: {
      type: "object",
      properties: {
        pattern: { type: "string", description: "Regex pattern to search for." },
        path: { type: "string", description: "File or directory to search (default '.')." },
        include: { type: "string", description: "Optional filename glob filter (e.g. '*.py')." },
      },
      required: ["pattern"],
    },
  },
  {
    name: "bash",
    description: "Run a shell command in the project workspace with timeout and output truncation.",
    parameters: {
      type: "object",
      properties: {
        command: { type: "string", description: "Shell command to execute." },
        timeout: { type: "integer", description: "Timeout in seconds (default 60)." },
      },
      required: ["command"],
    },
  },
  {
    name: "web_fetch",
    description: "Fetch a web URL and return readable text content.",
    parameters: {
      type: "object",
      properties: {
        url: { type: "string", description: "HTTP or HTTPS URL to fetch." },
        max_chars: { type: "integer", description: "Max characters to return (default 10000)." },
      },
      required: ["url"],
    },
  },
  {
    name: "todo_list",
    description: "Update the current session task checklist.",
    parameters: {
      type: "object",
      properties: {
        todos: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              content: { type: "string" },
              status: { type: "string", enum: ["pending", "in_progress", "completed"] },
            },
            required: ["content", "status"],
          },
        },
      },
      required: ["todos"],
    },
  },
  {
    name: "task",
    description: "Spawn a subagent in an isolated context ('explore', 'plan', or 'general').",
    parameters: {
      type: "object",
      properties: {
        agent_type: { type: "string", enum: ["explore", "plan", "general"] },
        prompt: { type: "string", description: "Self-contained task prompt for the subagent." },
      },
      required: ["agent_type", "prompt"],
    },
  },
  {
    name: "memory",
    description:
      "Curate persistent memory. target: 'user' (profile), 'memory' (global notes), or 'project' (this repo). " +
      "Batch related edits in one call. Operations: add, patch (replace a span inside one entry), remove. " +
      "The cap is checked on the final batch result, so remove/shorten and add together. Never store secrets.",
    parameters: {
      type: "object",
      properties: {
        target: { type: "string", enum: ["user", "memory", "project"] },
        operations: {
          type: "array",
          minItems: 1,
          maxItems: 20,
          items: {
            oneOf: [
              {
                type: "object",
                properties: {
                  action: { const: "add" },
                  content: { type: "string", description: "New durable fact, preference, decision, or TODO." },
                },
                required: ["action", "content"],
              },
              {
                type: "object",
                properties: {
                  action: { const: "patch" },
                  old_text: { type: "string", description: "Unique span inside one existing entry." },
                  content: { type: "string", description: "Replacement text for that span only." },
                },
                required: ["action", "old_text", "content"],
              },
              {
                type: "object",
                properties: {
                  action: { const: "remove" },
                  old_text: { type: "string", description: "Unique substring of the entry to remove." },
                },
                required: ["action", "old_text"],
              },
            ],
          },
        },
      },
      required: ["target", "operations"],
    },
  },
  {
    name: "memory_save",
    description: "[Deprecated: use `memory`] Save a durable fact to persistent memory ('user', 'global', or 'project'). Never store secrets.",
    parameters: {
      type: "object",
      properties: {
        target: { type: "string", enum: ["user", "global", "project"] },
        content: { type: "string", description: "Concise fact, preference, decision, or TODO." },
      },
      required: ["target", "content"],
    },
  },
  {
    name: "memory_update",
    description: "[Deprecated: use `memory` with action `patch`] Replace one whole memory entry. Never store secrets.",
    parameters: {
      type: "object",
      properties: {
        target: { type: "string", enum: ["user", "global", "project"] },
        old_text: { type: "string", description: "Unique substring identifying the entry." },
        new_text: { type: "string", description: "Updated entry text." },
      },
      required: ["target", "old_text", "new_text"],
    },
  },
  {
    name: "memory_delete",
    description: "[Deprecated: use `memory` with action `remove`] Delete an outdated memory entry matched by unique substring.",
    parameters: {
      type: "object",
      properties: {
        target: { type: "string", enum: ["user", "global", "project"] },
        match_text: { type: "string", description: "Unique substring identifying the entry." },
      },
      required: ["target", "match_text"],
    },
  },
  {
    name: "session_search",
    description:
      "Search past session transcripts (FTS5) or page through one session. " +
      "mode 'discovery' (default) needs query; mode 'scroll' needs session_id plus optional around_message_id/direction; " +
      "mode 'browse' needs session_id plus optional offset/limit.",
    parameters: {
      type: "object",
      properties: {
        mode: { type: "string", enum: ["discovery", "scroll", "browse"] },
        query: { type: "string", description: "Discovery keywords." },
        current_project_only: { type: "boolean", description: "Discovery: limit to current project (default true)." },
        session_id: { type: "string", description: "Scroll/browse: session id (prefix allowed)." },
        around_message_id: { type: "integer", description: "Scroll: anchor message id." },
        direction: { type: "string", enum: ["before", "after"], description: "Scroll direction (default after)." },
        offset: { type: "integer", description: "Browse: 0-based offset (default 0)." },
        limit: { type: "integer", description: "Max rows (discovery default 6, scroll/browse default 20)." },
      },
    },
  },
];

export interface ToolContext {
  config: Config;
  memory: MemoryStore;
  sessions: SessionStore;
  undo: UndoManager;
  mcp: MCPManager;
  todos: TodoItem[];
  sessionAlways: Set<string>;
  confirmFn?: ConfirmFn;
  onDiff?: (filePath: string, diff: string) => void;
  onTodos?: (todos: TodoItem[]) => void;
  onToolEvent?: (event: ToolEvent) => void;
  subagentRunner?: (agentType: string, prompt: string) => Promise<string>;
  allowSubagents: boolean;
  pendingDiff: DiffPayload | null;
}

export interface ToolContextInit {
  config: Config;
  memory: MemoryStore;
  sessions: SessionStore;
  undo: UndoManager;
  mcp?: MCPManager;
  todos?: TodoItem[];
  sessionAlways?: Set<string>;
  confirmFn?: ConfirmFn;
  onDiff?: (filePath: string, diff: string) => void;
  onTodos?: (todos: TodoItem[]) => void;
  onToolEvent?: (event: ToolEvent) => void;
  subagentRunner?: (agentType: string, prompt: string) => Promise<string>;
  allowSubagents?: boolean;
}

export function createToolContext(init: ToolContextInit): ToolContext {
  return {
    config: init.config,
    memory: init.memory,
    sessions: init.sessions,
    undo: init.undo,
    mcp: init.mcp ?? new MCPManager(),
    todos: init.todos ?? [],
    sessionAlways: init.sessionAlways ?? new Set<string>(),
    confirmFn: init.confirmFn,
    onDiff: init.onDiff,
    onTodos: init.onTodos,
    onToolEvent: init.onToolEvent,
    subagentRunner: init.subagentRunner,
    allowSubagents: init.allowSubagents ?? true,
    pendingDiff: null,
  };
}

export function getToolSchemas(ctx: ToolContext, readOnly = false): ToolSchema[] {
  const schemas: ToolSchema[] = [];
  for (const s of BUILTIN_SCHEMAS) {
    if (!ctx.allowSubagents && s.name === "task") continue;
    if (readOnly && !READ_ONLY_TOOLS.has(s.name)) continue;

    if (s.name === "task" && Object.keys(ctx.config.agents).length > 0) {
      const agentsEnum = Array.from(new Set(["explore", "plan", "general", ...Object.keys(ctx.config.agents).sort()]));
      const cloned: ToolSchema = {
        name: s.name,
        description: s.description,
        parameters: {
          type: "object",
          properties: {
            agent_type: { type: "string", enum: agentsEnum },
            prompt: { type: "string", description: "Self-contained task prompt for the subagent." },
          },
          required: ["agent_type", "prompt"],
        },
      };
      schemas.push(cloned);
    } else {
      schemas.push(s);
    }
  }

  if (!readOnly) {
    for (const t of ctx.mcp.tools.values()) {
      schemas.push({
        name: t.fullName,
        description: t.description,
        parameters: t.parameters,
      });
    }
  }
  return schemas;
}

// Zod schemas for tool argument boundaries
const ReadFileArgs = z.object({
  path: z.string(),
  offset: z.coerce.number().int().optional(),
  limit: z.coerce.number().int().optional(),
});

const WriteFileArgs = z.object({
  path: z.string(),
  content: z.string(),
});

const EditFileArgs = z.object({
  path: z.string(),
  old_string: z.string(),
  new_string: z.string(),
  replace_all: z.boolean().optional(),
});

const ListDirArgs = z.object({
  path: z.string().default("."),
});

const GlobArgs = z.object({
  pattern: z.string(),
  path: z.string().default("."),
});

const GrepArgs = z.object({
  pattern: z.string(),
  path: z.string().default("."),
  include: z.string().default(""),
});

const BashArgs = z.object({
  command: z.string(),
  timeout: z.coerce.number().int().optional(),
});

const WebFetchArgs = z.object({
  url: z.string(),
  max_chars: z.coerce.number().int().optional(),
});

const TodoListArgs = z.object({
  todos: z
    .array(
      z.object({
        id: z.union([z.string(), z.number()]).optional(),
        content: z.string().default(""),
        status: z.string().default("pending"),
      }),
    )
    .default([]),
});

const TaskArgs = z.object({
  agent_type: z.string().default("explore"),
  prompt: z.string(),
});

const MemorySaveArgs = z.object({
  target: z.string(),
  content: z.string(),
});

const MemoryUpdateArgs = z.object({
  target: z.string(),
  old_text: z.string(),
  new_text: z.string(),
});

const MemoryDeleteArgs = z.object({
  target: z.string(),
  match_text: z.string(),
});

const MemoryToolArgs = MemoryToolArgsSchema;

const SessionSearchArgs = z
  .object({
    mode: z.enum(["discovery", "scroll", "browse"]).default("discovery"),
    query: z.string().optional(),
    current_project_only: z.boolean().default(true),
    session_id: z.string().optional(),
    around_message_id: z.coerce.number().int().optional(),
    direction: z.enum(["before", "after"]).default("after"),
    offset: z.coerce.number().int().default(0),
    limit: z.coerce.number().int().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.mode === "discovery" && !value.query?.trim()) {
      ctx.addIssue({ code: "custom", path: ["query"], message: "query is required for discovery mode" });
    }
    if ((value.mode === "scroll" || value.mode === "browse") && !value.session_id?.trim()) {
      ctx.addIssue({ code: "custom", path: ["session_id"], message: "session_id is required for scroll/browse mode" });
    }
  });

function globPatternToRegex(pattern: string): RegExp {
  const norm = pattern.replace(/\\/g, "/");
  let re = "^";
  let i = 0;
  while (i < norm.length) {
    const ch = norm[i] ?? "";
    if (ch === "*" && norm[i + 1] === "*") {
      if (norm[i + 2] === "/") {
        re += "(?:.*/)?";
        i += 3;
      } else {
        re += ".*";
        i += 2;
      }
    } else if (ch === "*") {
      re += "[^/]*";
      i += 1;
    } else if (ch === "?") {
      re += "[^/]";
      i += 1;
    } else if (/[\\^$.|+()[\]{}]/.test(ch)) {
      re += `\\${ch}`;
      i += 1;
    } else {
      re += ch;
      i += 1;
    }
  }
  re += "$";
  return new RegExp(re, process.platform === "win32" ? "i" : "");
}

function walkFiles(root: string, maxFiles = 5000): string[] {
  const results: string[] = [];
  const stack: string[] = [root];
  while (stack.length > 0 && results.length < maxFiles) {
    const dir = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (!IGNORE_DIRS.has(entry.name)) {
          stack.push(path.join(dir, entry.name));
        }
      } else if (entry.isFile()) {
        results.push(path.join(dir, entry.name));
        if (results.length >= maxFiles) break;
      }
    }
  }
  return results;
}

function runReadFile(rawArgs: Record<string, unknown>, ctx: ToolContext): string {
  const args = ReadFileArgs.parse(rawArgs);
  const filePath = resolveProjectPath(args.path, ctx.config.projectDir, ctx.config.cwd, false);
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    return `Error: file not found: ${filePath}`;
  }
  const offset = Math.max(1, args.offset ?? 1);
  const limit = Math.max(1, Math.min(1000, args.limit ?? 250));
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  const selected = lines.slice(offset - 1, offset - 1 + limit);
  const numbered = selected.map((line, i) => `${offset + i}: ${line}`).join("\n");
  const endLine = selected.length > 0 ? offset + selected.length - 1 : offset;
  const header = `File: ${filePath} (lines ${offset}-${endLine} of ${lines.length})\n`;
  return truncateOutput(header + numbered);
}

function runWriteFile(rawArgs: Record<string, unknown>, ctx: ToolContext): string {
  const args = WriteFileArgs.parse(rawArgs);
  const filePath = resolveProjectPath(args.path, ctx.config.projectDir, ctx.config.cwd, true);
  const oldText = fs.existsSync(filePath) && fs.statSync(filePath).isFile() ? fs.readFileSync(filePath, "utf8") : "";
  ctx.undo.beforeEdit(`before write ${path.basename(filePath)}`);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, args.content, "utf8");
  ctx.undo.afterEdit(`write_file ${path.basename(filePath)}`);
  const diff = unifiedDiff(filePath, oldText, args.content, ctx.config.projectDir);
  if (diff) {
    ctx.pendingDiff = { path: filePath, diff };
  }
  const diags = collectDiagnostics(filePath, ctx.config);
  return `Wrote ${args.content.length} chars to ${filePath}.${diags}`;
}

function runEditFile(rawArgs: Record<string, unknown>, ctx: ToolContext): string {
  const args = EditFileArgs.parse(rawArgs);
  const filePath = resolveProjectPath(args.path, ctx.config.projectDir, ctx.config.cwd, true);
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    return `Error: file not found: ${filePath}`;
  }
  const oldText = fs.readFileSync(filePath, "utf8");
  const replaceAll = Boolean(args.replace_all);

  let count = 0;
  if (args.old_string.length > 0) {
    let idx = oldText.indexOf(args.old_string);
    while (idx !== -1) {
      count += 1;
      idx = oldText.indexOf(args.old_string, idx + args.old_string.length);
    }
  }
  if (count === 0) {
    return `Error: old_string not found in ${filePath}.`;
  }
  if (count > 1 && !replaceAll) {
    return `Error: old_string matched ${count} times in ${filePath}. Provide more context or set replace_all=true.`;
  }

  const updated = replaceAll
    ? oldText.split(args.old_string).join(args.new_string)
    : oldText.replace(args.old_string, () => args.new_string);
  ctx.undo.beforeEdit(`before edit ${path.basename(filePath)}`);
  fs.writeFileSync(filePath, updated, "utf8");
  ctx.undo.afterEdit(`edit_file ${path.basename(filePath)}`);
  const diff = unifiedDiff(filePath, oldText, updated, ctx.config.projectDir);
  if (diff) {
    ctx.pendingDiff = { path: filePath, diff };
  }
  const diags = collectDiagnostics(filePath, ctx.config);
  return `Edited ${filePath} (${replaceAll ? count : 1} replacement).${diags}`;
}

function runListDir(rawArgs: Record<string, unknown>, ctx: ToolContext): string {
  const args = ListDirArgs.parse(rawArgs);
  const dirPath = resolveProjectPath(args.path, ctx.config.projectDir, ctx.config.cwd, false);
  if (!fs.existsSync(dirPath) || !fs.statSync(dirPath).isDirectory()) {
    return `Error: not a directory: ${dirPath}`;
  }
  const items = fs.readdirSync(dirPath, { withFileTypes: true }).sort((a, b) => {
    const dirDiff = Number(b.isDirectory()) - Number(a.isDirectory());
    return dirDiff !== 0 ? dirDiff : a.name.toLowerCase().localeCompare(b.name.toLowerCase());
  });
  const lines: string[] = [];
  for (const item of items.slice(0, 200)) {
    if (item.isDirectory()) {
      lines.push(`[DIR]  ${item.name}/`);
    } else {
      const sz = fs.statSync(path.join(dirPath, item.name)).size;
      lines.push(`[FILE] ${item.name} (${sz} B)`);
    }
  }
  if (items.length > 200) {
    lines.push(`... (${items.length - 200} more entries)`);
  }
  return lines.join("\n") || "(empty directory)";
}

function runGlob(rawArgs: Record<string, unknown>, ctx: ToolContext): string {
  const args = GlobArgs.parse(rawArgs);
  const root = resolveProjectPath(args.path, ctx.config.projectDir, ctx.config.cwd, false);
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    return `Error: directory not found: ${root}`;
  }
  const regex = globPatternToRegex(args.pattern);
  const files = walkFiles(root);
  const matches: string[] = [];
  for (const fp of files) {
    const rel = path.relative(root, fp).replace(/\\/g, "/");
    if (regex.test(rel)) {
      matches.push(rel);
      if (matches.length >= 200) break;
    }
  }
  return matches.sort().join("\n") || "(no matches)";
}

function runGrep(rawArgs: Record<string, unknown>, ctx: ToolContext): string {
  const args = GrepArgs.parse(rawArgs);
  const root = resolveProjectPath(args.path, ctx.config.projectDir, ctx.config.cwd, false);
  let regex: RegExp;
  try {
    regex = new RegExp(args.pattern);
  } catch (err) {
    return `Error: invalid regex '${args.pattern}': ${err instanceof Error ? err.message : String(err)}`;
  }
  const includeRegex = args.include.trim() ? globPatternToRegex(args.include.trim()) : null;

  let files: string[] = [];
  if (fs.existsSync(root)) {
    const st = fs.statSync(root);
    if (st.isFile()) {
      files = [root];
    } else if (st.isDirectory()) {
      files = walkFiles(root).filter((fp) => {
        if (!includeRegex) return true;
        return includeRegex.test(path.basename(fp)) || includeRegex.test(path.relative(root, fp).replace(/\\/g, "/"));
      });
    }
  }

  const hits: string[] = [];
  for (const fp of files) {
    let size = 0;
    try {
      size = fs.statSync(fp).size;
    } catch {
      continue;
    }
    if (size > 1_000_000) continue;
    let buf: Buffer;
    try {
      buf = fs.readFileSync(fp);
    } catch {
      continue;
    }
    // Skip binary files containing NUL bytes
    if (buf.includes(0)) continue;
    const text = buf.toString("utf8");
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i] ?? "";
      if (regex.test(line)) {
        const rel = path.relative(ctx.config.projectDir, fp);
        const displayPath = rel && !rel.startsWith("..") && !path.isAbsolute(rel) ? rel : fp;
        hits.push(`${displayPath}:${i + 1}: ${line.slice(0, 200)}`);
        if (hits.length >= 100) {
          return hits.join("\n") + "\n... [capped at 100 matches]";
        }
      }
    }
  }
  return hits.join("\n") || "(no matches)";
}

async function runBash(rawArgs: Record<string, unknown>, ctx: ToolContext): Promise<string> {
  const args = BashArgs.parse(rawArgs);
  const timeoutSec = Math.max(1, Math.min(300, args.timeout ?? 60));

  return new Promise<string>((resolve) => {
    const child = spawn(args.command, {
      shell: true,
      cwd: ctx.config.cwd,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const stdoutChunks: string[] = [];
    const stderrChunks: string[] = [];
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
      setTimeout(() => child.kill("SIGKILL"), 500).unref();
    }, timeoutSec * 1000);

    child.stdout?.on("data", (chunk: Buffer) => stdoutChunks.push(chunk.toString("utf8")));
    child.stderr?.on("data", (chunk: Buffer) => stderrChunks.push(chunk.toString("utf8")));

    child.on("error", (err) => {
      clearTimeout(timer);
      resolve(`Error executing bash: ${err.message}`);
    });

    child.on("close", (code) => {
      clearTimeout(timer);
      if (timedOut) {
        resolve(`Error: command timed out after ${timeoutSec}s.`);
        return;
      }
      const stdoutStr = stdoutChunks.join("");
      const stderrStr = stderrChunks.join("");
      let out = stdoutStr;
      if (stderrStr) {
        out += (out ? "\n[stderr]\n" : "[stderr]\n") + stderrStr;
      }
      const clean = redactSecrets(out.trim() || "(no output)");
      resolve(truncateOutput(`Exit code: ${code ?? 0}\n${clean}`));
    });
  });
}

function decodeBasicEntities(text: string): string {
  return text
    .replaceAll("&nbsp;", " ")
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'");
}

async function runWebFetch(rawArgs: Record<string, unknown>): Promise<string> {
  const args = WebFetchArgs.parse(rawArgs);
  if (!args.url.startsWith("http://") && !args.url.startsWith("https://")) {
    return "Error: URL must start with http:// or https://";
  }
  const maxChars = Math.max(500, Math.min(30_000, args.max_chars ?? 10_000));
  try {
    const resp = await fetch(args.url, {
      redirect: "follow",
      signal: AbortSignal.timeout(15_000),
      headers: { "User-Agent": "OpenAgent/0.1" },
    });
    if (!resp.ok) {
      return `Error fetching ${args.url}: HTTP ${resp.status} ${resp.statusText}`;
    }
    let text = await resp.text();
    const ct = (resp.headers.get("content-type") ?? "").toLowerCase();
    if (ct.includes("html") || text.slice(0, 400).toLowerCase().includes("<html")) {
      text = text.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, " ");
      text = text.replace(/<[^>]+>/g, " ");
      text = decodeBasicEntities(text.replace(/\s+/g, " ")).trim();
    }
    return truncateOutput(redactSecrets(text), maxChars);
  } catch (err) {
    return `Error fetching ${args.url}: ${err instanceof Error ? err.message : String(err)}`;
  }
}

function runTodoList(rawArgs: Record<string, unknown>, ctx: ToolContext): string {
  const args = TodoListArgs.parse(rawArgs);
  ctx.todos = args.todos.map((t, i) =>
    TodoItemSchema.parse({
      id: String(t.id ?? i + 1),
      content: t.content,
      status: ["pending", "in_progress", "completed"].includes(t.status) ? t.status : "pending",
    }),
  );
  const lines = ctx.todos.map((t) => `[${t.status}] ${t.id}: ${t.content}`);
  return "Updated todo list:\n" + (lines.join("\n") || "(empty)");
}

async function runTask(rawArgs: Record<string, unknown>, ctx: ToolContext): Promise<string> {
  if (!ctx.allowSubagents || !ctx.subagentRunner) {
    return "Error: subagent execution is not available in this context.";
  }
  const args = TaskArgs.parse(rawArgs);
  return ctx.subagentRunner(args.agent_type.toLowerCase(), args.prompt);
}

function runMemory(rawArgs: Record<string, unknown>, ctx: ToolContext): string {
  const args = MemoryToolArgs.parse(rawArgs);
  const target = normalizeMemoryTarget(args.target);
  const result = ctx.memory.applyOperations(target, args.operations, {
    origin: "tool",
    writeApproval: ctx.config.memory.write_approval,
  });
  const payload: Record<string, unknown> = {
    success: result.success,
    message: result.message,
    usage: result.usage,
    results: result.results,
    staged: result.staged,
  };
  if (result.error) payload.error = result.error;
  if (result.stagedId) payload.staged_id = result.stagedId;
  if (result.entries) payload.entries = result.entries;
  if (result.currentEntries) payload.current_entries = result.currentEntries;
  if (result.closestEntries) payload.closest_entries = result.closestEntries;
  return JSON.stringify(payload, null, 2);
}

function runMemorySave(rawArgs: Record<string, unknown>, ctx: ToolContext): string {
  const args = MemorySaveArgs.parse(rawArgs);
  const [, msg] = ctx.memory.save(args.target, args.content, {
    origin: "tool",
    writeApproval: ctx.config.memory.write_approval,
  });
  return msg;
}

function runMemoryUpdate(rawArgs: Record<string, unknown>, ctx: ToolContext): string {
  const args = MemoryUpdateArgs.parse(rawArgs);
  const [, msg] = ctx.memory.update(args.target, args.old_text, args.new_text, {
    origin: "tool",
    writeApproval: ctx.config.memory.write_approval,
  });
  return msg;
}

function runMemoryDelete(rawArgs: Record<string, unknown>, ctx: ToolContext): string {
  const args = MemoryDeleteArgs.parse(rawArgs);
  const [, msg] = ctx.memory.delete(args.target, args.match_text, {
    origin: "tool",
    writeApproval: ctx.config.memory.write_approval,
  });
  return msg;
}

function formatStoredMessages(rows: readonly StoredMessageLike[]): string {
  if (rows.length === 0) return "(no messages)";
  return rows
    .map((row) => `[#${row.id} ${row.timestamp} ${row.role}] ${row.content.replace(/\s+/g, " ").slice(0, 500)}`)
    .join("\n");
}

interface StoredMessageLike {
  readonly id: number;
  readonly role: string;
  readonly content: string;
  readonly timestamp: string;
}

function runSessionSearch(rawArgs: Record<string, unknown>, ctx: ToolContext): string {
  const args = SessionSearchArgs.parse(rawArgs);
  const mode = args.mode;
  if (mode === "discovery") {
    const limit = Math.max(1, Math.min(20, args.limit ?? 6));
    const hits = ctx.sessions.searchSessions(
      args.query ?? "",
      args.current_project_only ? ctx.config.projHash : undefined,
      limit,
    );
    if (hits.length === 0) return "No matching past sessions found.";
    return hits
      .map((h) => {
        const sid = "session_id" in h ? h.session_id : h.id;
        const title = h.title || "(untitled)";
        const when = h.updated_at || "";
        const snippet = ("snippet" in h ? h.snippet : undefined) || h.summary || "";
        const role = "role" in h ? ` [${h.role}]` : "";
        return `- [${sid}] (${when})${role} ${title}: ${snippet}`;
      })
      .join("\n");
  }

  const sessionId = args.session_id ?? "";
  const session = ctx.sessions.getSession(sessionId);
  if (!session) return `No session found matching '${sessionId}'.`;
  if (mode === "scroll") {
    const limit = Math.max(1, Math.min(100, args.limit ?? 20));
    const rows = ctx.sessions.scrollSession(session.id, {
      aroundMessageId: args.around_message_id,
      direction: args.direction,
      limit,
    });
    return `Session ${session.id} (${session.title || "untitled"}) scroll ${args.direction}:\n${formatStoredMessages(rows)}`;
  }
  const limit = Math.max(1, Math.min(100, args.limit ?? 20));
  const offset = Math.max(0, args.offset);
  const rows = ctx.sessions.browseSession(session.id, { offset, limit });
  return (
    `Session ${session.id} (${session.title || "untitled"}) browse offset=${offset} limit=${limit}:\n` +
    formatStoredMessages(rows)
  );
}

type ToolHandler = (args: Record<string, unknown>, ctx: ToolContext) => Promise<string> | string;

const HANDLERS: Record<string, ToolHandler> = {
  read_file: runReadFile,
  write_file: runWriteFile,
  edit_file: runEditFile,
  list_dir: runListDir,
  glob: runGlob,
  grep: runGrep,
  bash: runBash,
  web_fetch: (args) => runWebFetch(args),
  todo_list: runTodoList,
  task: runTask,
  memory: runMemory,
  memory_save: runMemorySave,
  memory_update: runMemoryUpdate,
  memory_delete: runMemoryDelete,
  session_search: runSessionSearch,
};

function previewDiffForApproval(name: string, rawArgs: Record<string, unknown>, ctx: ToolContext): DiffPayload | null {
  if (!ctx.confirmFn || (name !== "write_file" && name !== "edit_file")) {
    return null;
  }
  const rawPath = rawArgs.path;
  if (typeof rawPath !== "string" || !rawPath) return null;
  let filePath: string;
  try {
    filePath = resolveProjectPath(rawPath, ctx.config.projectDir, ctx.config.cwd, true);
  } catch {
    return null;
  }

  if (name === "write_file") {
    const oldText =
      fs.existsSync(filePath) && fs.statSync(filePath).isFile() ? fs.readFileSync(filePath, "utf8") : "";
    const diff = unifiedDiff(filePath, oldText, String(rawArgs.content ?? ""), ctx.config.projectDir);
    return diff ? { path: filePath, diff } : null;
  }

  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) return null;
  const oldText = fs.readFileSync(filePath, "utf8");
  const oldStr = String(rawArgs.old_string ?? "");
  const newStr = String(rawArgs.new_string ?? "");
  if (!oldStr || !oldText.includes(oldStr)) return null;
  const replaceAll = Boolean(rawArgs.replace_all);
  const updated = replaceAll ? oldText.split(oldStr).join(newStr) : oldText.replace(oldStr, () => newStr);
  const diff = unifiedDiff(filePath, oldText, updated, ctx.config.projectDir);
  return diff ? { path: filePath, diff } : null;
}

function resetPendingDiff(ctx: ToolContext): void {
  ctx.pendingDiff = null;
}

function takePendingDiff(ctx: ToolContext): DiffPayload | null {
  const diff = ctx.pendingDiff;
  ctx.pendingDiff = null;
  return diff;
}

export async function executeSingleTool(
  name: string,
  args: Record<string, unknown>,
  ctx: ToolContext,
): Promise<string> {
  debugLog(`Tool start: ${name} args_keys=${JSON.stringify(Object.keys(args))}`);
  resetPendingDiff(ctx);
  ctx.onToolEvent?.({ kind: "start", name, args });

  const diffPreview = previewDiffForApproval(name, args, ctx);
  const perm = await checkPermission(name, args, {
    mode: ctx.config.mode,
    approval: ctx.config.approval,
    confirmFn: ctx.confirmFn,
    sessionAlways: ctx.sessionAlways,
    rules: ctx.config.permissions,
    projectDir: ctx.config.projectDir,
    diffPreview,
  });
  if (!perm.allowed) {
    debugLog(`Tool denied: ${name} -> ${perm.reason}`);
    const res = `Permission denied: ${perm.reason}`;
    ctx.onToolEvent?.({ kind: "end", name, args, result: res, diff: null });
    return res;
  }

  const preHook = runHooks({
    commands: ctx.config.hooks.pre_tool ?? [],
    event: "pre_tool",
    toolName: name,
    toolArgs: args,
    projectDir: ctx.config.projectDir,
  });
  if (!preHook.ok) {
    debugLog(`Tool blocked by hook: ${name} -> ${preHook.message}`);
    const res = `Blocked by pre_tool hook: ${preHook.message}`;
    ctx.onToolEvent?.({ kind: "end", name, args, result: res, diff: null });
    return res;
  }

  let result: string;
  try {
    if (name.startsWith("mcp__")) {
      result = await ctx.mcp.call(name, args);
    } else if (name in HANDLERS) {
      const handler = HANDLERS[name]!;
      result = await handler(args, ctx);
    } else {
      result = `Error: unknown tool '${name}'`;
    }
  } catch (err) {
    const errName = err instanceof Error ? err.name : "Error";
    const errMsg = err instanceof Error ? err.message : String(err);
    debugLog(`Tool exception: ${name} -> ${errName}: ${errMsg}`);
    result = `Error executing ${name}: ${errMsg}`;
  }

  runHooks({
    commands: ctx.config.hooks.post_tool ?? [],
    event: "post_tool",
    toolName: name,
    toolArgs: args,
    projectDir: ctx.config.projectDir,
    toolResult: result,
  });

  const cleanResult = redactSecrets(result);
  const pendingDiff = takePendingDiff(ctx);
  ctx.onToolEvent?.({ kind: "end", name, args, result: cleanResult, diff: pendingDiff });
  if (pendingDiff) {
    ctx.onDiff?.(pendingDiff.path, pendingDiff.diff);
  }
  if (name === "todo_list") {
    ctx.onTodos?.(ctx.todos);
  }
  debugLog(`Tool end: ${name} (${cleanResult.length} chars)`);
  return cleanResult;
}

export async function dispatchToolCalls(
  calls: ReadonlyArray<readonly [string, Record<string, unknown>]>,
  ctx: ToolContext,
): Promise<string[]> {
  if (calls.length <= 1) {
    const out: string[] = [];
    for (const [name, args] of calls) {
      out.push(await executeSingleTool(name, args, ctx));
    }
    return out;
  }

  const allReadOnly = calls.every(([name]) => READ_ONLY_TOOLS.has(name));
  if (allReadOnly) {
    return Promise.all(calls.map(([name, args]) => executeSingleTool(name, args, ctx)));
  }

  const results: string[] = new Array<string>(calls.length).fill("");
  let i = 0;
  while (i < calls.length) {
    const first = calls[i]!;
    if (READ_ONLY_TOOLS.has(first[0])) {
      let j = i;
      while (j < calls.length && READ_ONLY_TOOLS.has(calls[j]![0])) {
        j += 1;
      }
      if (j - i > 1) {
        const slice = calls.slice(i, j);
        const batchRes = await Promise.all(slice.map(([name, args]) => executeSingleTool(name, args, ctx)));
        for (let k = 0; k < batchRes.length; k += 1) {
          results[i + k] = batchRes[k]!;
        }
      } else {
        results[i] = await executeSingleTool(first[0], first[1], ctx);
      }
      i = j;
    } else {
      results[i] = await executeSingleTool(first[0], first[1], ctx);
      i += 1;
    }
  }
  return results;
}
