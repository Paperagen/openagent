import fs from "node:fs";
import path from "node:path";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Box, Text, useFocusManager, useInput, usePaste, useWindowSize } from "ink";
import { getHome } from "../config.js";
import type { AgentMode, ApprovalLevel, PromptVariantKind } from "../types.js";
import { getBreakpoint, middleTruncate, useTheme } from "./tokens.js";

export const IGNORE_WALK = new Set([
  ".git",
  ".venv",
  "venv",
  "node_modules",
  "__pycache__",
  ".pytest_cache",
  ".mypy_cache",
  "dist",
  "build",
]);

export const COMMAND_DESCRIPTIONS: ReadonlyArray<readonly [string, string]> = [
  ["/help", "Show all commands and keyboard shortcuts"],
  ["/mode", "Switch between BUILD and PLAN mode (or Tab)"],
  ["/model", "Pick or switch the active AI model"],
  ["/provider", "Add, switch, edit, test, or delete model providers"],
  ["/theme", "Switch color theme (dark, light, nord)"],
  ["/agents", "List primary, built-in, and custom subagents"],
  ["/permissions", "View or edit per-tool allow/ask/deny rules"],
  ["/thinking", "Toggle collapsible reasoning summary expansion"],
  ["/expand", "Show full output from recent collapsed tool calls"],
  ["/clear", "Clear context and start a fresh session"],
  ["/compact", "Summarize older turns to free context"],
  ["/timeline", "View or jump to conversation & snapshot timeline"],
  ["/fork", "Branch current conversation into a new session"],
  ["/export", "Export current session transcript to Markdown"],
  ["/memory", "View, save, edit, or delete memory"],
  ["/forget", "Remove entries matching a topic from memory"],
  ["/sessions", "List or search saved sessions (FTS5)"],
  ["/resume", "Resume a saved session by ID"],
  ["/undo", "Revert the last file edit snapshot"],
  ["/redo", "Re-apply an undone file edit snapshot"],
  ["/init", "Scan repo and generate AGENTS.md"],
  ["/skills", "List auto-discovered SKILL.md skills"],
  ["/mcp", "Show connected MCP servers and tools"],
  ["/cost", "Show session tokens and estimated cost"],
  ["/usage", "Show detailed token and context usage breakdown"],
  ["/exit", "Save session summary and quit"],
];

export const SLASH_COMMANDS: readonly string[] = COMMAND_DESCRIPTIONS.map(([cmd]) => cmd);

export interface PromptVariant {
  readonly kind: PromptVariantKind;
  readonly tokenField: "build" | "plan" | "shell";
  readonly modeBadge: string;
  readonly fullLabel: string;
  readonly compactLabel: string;
}

export const MODE_VARIANTS: Record<PromptVariantKind, PromptVariant> = {
  BUILD: {
    kind: "BUILD",
    tokenField: "build",
    modeBadge: "BUILD",
    fullLabel: "OpenAgent (Enter: send | Alt+Enter: newline)",
    compactLabel: "OpenAgent",
  },
  PLAN: {
    kind: "PLAN",
    tokenField: "plan",
    modeBadge: "PLAN",
    fullLabel: "OpenAgent PLAN (read-only | Alt+Enter: newline)",
    compactLabel: "OpenAgent PLAN",
  },
  SHELL: {
    kind: "SHELL",
    tokenField: "shell",
    modeBadge: "SHELL",
    fullLabel: "Shell (!cmd | Esc: chat mode)",
    compactLabel: "Shell",
  },
};

export const LEADER_MAP: Readonly<Record<string, string>> = {
  m: "/model",
  t: "/theme",
  u: "/undo",
  r: "/redo",
  c: "/compact",
  n: "/clear",
  l: "/sessions",
  p: "/permissions",
  o: "/expand",
  h: "/help",
};

export function fuzzyScore(query: string, text: string): number | null {
  const q = query.toLowerCase();
  const t = text.toLowerCase();
  if (!q) return 0;
  const idx = t.indexOf(q);
  if (idx !== -1) {
    return 1000 - idx - Math.floor(t.length / 4);
  }
  let qi = 0;
  let score = 0;
  let last = -1;
  for (let ti = 0; ti < t.length; ti += 1) {
    if (t[ti] === q[qi]) {
      score += ti === last + 1 ? 20 : 5;
      if (ti === 0 || "/\\_-.".includes(t[ti - 1] ?? "")) {
        score += 15;
      }
      last = ti;
      qi += 1;
      if (qi === q.length) {
        return score - Math.floor(t.length / 8);
      }
    }
  }
  return null;
}

export function scanProjectFiles(projectDir: string, maxFiles = 400): string[] {
  const files: string[] = [];
  const walk = (dir: string): void => {
    if (files.length >= maxFiles) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    const dirs = entries
      .filter((e) => e.isDirectory() && !IGNORE_WALK.has(e.name) && !e.name.startsWith("."))
      .sort((a, b) => a.name.localeCompare(b.name));
    const regular = entries
      .filter((e) => e.isFile())
      .sort((a, b) => a.name.localeCompare(b.name));
    for (const f of regular) {
      const full = path.join(dir, f.name);
      const rel = path.relative(projectDir, full).replace(/\\/g, "/");
      files.push(rel || f.name);
      if (files.length >= maxFiles) return;
    }
    for (const d of dirs) {
      walk(path.join(dir, d.name));
      if (files.length >= maxFiles) return;
    }
  };
  walk(projectDir);
  return files;
}

export interface CompletionItem {
  readonly text: string;
  readonly display: string;
  readonly meta: string;
  readonly replaceStart: number;
}

export function getCompletions(
  beforeCursor: string,
  extraCommands: ReadonlyArray<readonly [string, string]>,
  projectFiles: readonly string[],
  agentNames: ReadonlyArray<readonly [string, string]>,
): CompletionItem[] {
  const trimmedStart = beforeCursor.trimStart();
  if (trimmedStart.startsWith("/") && !trimmedStart.includes(" ")) {
    const head = trimmedStart.toLowerCase();
    const all = [...COMMAND_DESCRIPTIONS, ...extraCommands];
    const replaceStart = beforeCursor.length - trimmedStart.length;
    const items: CompletionItem[] = [];
    for (const [cmd, desc] of all) {
      if (cmd.toLowerCase().startsWith(head) || cmd.toLowerCase().includes(head.slice(1))) {
        items.push({ text: cmd, display: cmd, meta: desc, replaceStart });
      }
    }
    return items.slice(0, 12);
  }

  const m = beforeCursor.match(/(?:^|\s)@([^\s@]*)$/);
  if (m) {
    const query = m[1] ?? "";
    const replaceStart = beforeCursor.length - query.length - 1;
    const scored: Array<{ score: number; text: string; meta: string }> = [];
    for (const [aname, adesc] of agentNames) {
      const s = fuzzyScore(query, aname.replace(/^@/, ""));
      if (s !== null) {
        scored.push({ score: s + 50, text: aname, meta: `agent: ${adesc}` });
      }
    }
    for (const rel of projectFiles) {
      const s = fuzzyScore(query, rel);
      if (s !== null) {
        scored.push({ score: s, text: `@${rel}`, meta: "file" });
      }
    }
    scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.text.localeCompare(b.text)));
    return scored.slice(0, 12).map((item) => ({
      text: item.text,
      display: item.text,
      meta: item.meta,
      replaceStart,
    }));
  }
  return [];
}

export function expandPromptReferences(
  raw: string,
  pastedChunks: Readonly<Record<string, string>>,
  projectDir: string,
): string {
  let text = raw;
  for (const [chip, body] of Object.entries(pastedChunks)) {
    if (text.includes(chip)) {
      text = text.replaceAll(chip, body);
    }
  }

  const attachments: string[] = [];
  const seen = new Set<string>();
  const projResolved = path.resolve(projectDir);
  const re = /(?:^|\s)@([A-Za-z0-9_./\\-]+)(?:#(\d+)(?:-(\d+))?)?/g;

  for (const m of text.matchAll(re)) {
    const token = (m[1] ?? "").replace(/\\/g, "/");
    const startS = m[2];
    const endS = m[3];
    if (!token || seen.has(token)) continue;
    const candidate = path.resolve(projResolved, token);
    const rel = path.relative(
      process.platform === "win32" ? projResolved.toLowerCase() : projResolved,
      process.platform === "win32" ? candidate.toLowerCase() : candidate,
    );
    if (rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
      continue;
    }
    try {
      const st = fs.statSync(candidate);
      if (!st.isFile() || st.size > 200_000) continue;
      seen.add(token);
      const lines = fs.readFileSync(candidate, "utf8").split(/\r?\n/);
      let sliceLines: string[];
      let label: string;
      if (startS) {
        const a = Math.max(1, Number.parseInt(startS, 10));
        const b = Math.max(a, Number.parseInt(endS ?? startS, 10));
        sliceLines = lines.slice(a - 1, b);
        label = `${token}#L${a}-L${b}`;
      } else {
        sliceLines = lines.slice(0, 250);
        label = token + (lines.length > 250 ? " (first 250 lines)" : "");
      }
      attachments.push(`<attached_file path="${label}">\n${sliceLines.join("\n")}\n</attached_file>`);
    } catch {
      continue;
    }
  }

  if (attachments.length > 0) {
    return `${text}\n\n${attachments.join("\n\n")}`;
  }
  return text;
}

function loadHistory(): string[] {
  const p = path.join(getHome(), "history.txt");
  if (!fs.existsSync(p)) return [];
  try {
    return fs
      .readFileSync(p, "utf8")
      .split(/\r?\n/)
      .filter((l) => l.trim().length > 0)
      .slice(-200);
  } catch {
    return [];
  }
}

function saveHistoryEntry(line: string): void {
  const clean = line.trim();
  if (!clean) return;
  const p = path.join(getHome(), "history.txt");
  try {
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.appendFileSync(p, clean.replace(/\r?\n/g, " ") + "\n", "utf8");
  } catch {
    // Ignore history write failure
  }
}

export interface StatusBarProps {
  readonly mode: AgentMode;
  readonly shellMode: boolean;
  readonly model: string;
  readonly provider?: string;
  readonly tokensText: string;
  readonly costText: string;
  readonly projectName: string;
  readonly approval: ApprovalLevel;
  readonly widthOverride?: number;
}

export const StatusBar: React.FC<StatusBarProps> = React.memo(
  ({ mode, shellMode, model, provider = "", tokensText, costText, projectName, approval, widthOverride }) => {
    const { tokens, glyphs, noColor } = useTheme();
    const { columns } = useWindowSize();
    const cols = widthOverride ?? columns ?? 80;
    const tier = getBreakpoint(cols);

    const variant = shellMode ? MODE_VARIANTS.SHELL : MODE_VARIANTS[mode];
    const badgeColor = noColor ? undefined : tokens[variant.tokenField];
    const badgeText = `[${variant.modeBadge}]`;
    const sep = glyphs.boxVt;
    const innerCols = Math.max(20, cols - 2);
    const compact = tier === "compact";
    const withCost = !compact && cols >= 100;
    const modelLabel = provider ? `${provider} · ${model}` : model;

    // Every field except the model and project names has a fixed width, so the
    // remaining columns are split between those two before printing. Without
    // this the badge/tokens/approval tail could push the row past the terminal
    // edge and Ink would wrap or ellipsize it.
    const tokensBlock = withCost ? `${tokensText} (${costText})` : tokensText;
    const fixedLen =
      badgeText.length + 3 + 3 + tokensBlock.length + (compact ? 0 : 3 + (withCost ? 3 + approval.length : 3));
    const available = Math.max(14, innerCols - fixedLen);
    let projBudget = compact
      ? 0
      : Math.min(withCost ? 22 : 14, Math.max(0, Math.floor(available * 0.4)));
    const modelBudget = Math.max(8, available - projBudget);
    // Prefer showing the whole model id: borrow columns from the project name
    // (which the composer already displays) rather than ellipsizing the model.
    if (modelLabel.length > modelBudget) {
      projBudget -= Math.min(modelLabel.length - modelBudget, Math.max(0, projBudget - 10));
    }
    const projDisp = compact ? "" : middleTruncate(projectName, projBudget);
    const modelDisp = middleTruncate(modelLabel, Math.max(8, available - projDisp.length));
    const midText = compact
      ? ` ${sep} ${tokensText}`
      : withCost
        ? ` ${sep} ${tokensText} (${costText}) ${sep} ${projDisp} ${sep} ${approval}`
        : ` ${sep} ${tokensText} ${sep} ${projDisp}`;
    const hintText = cols >= 100 ? ` ${sep} Tab:mode · ^P:cmd · !:sh` : ` ${sep} Tab · ^P · !`;
    const usedLen = badgeText.length + 3 + modelDisp.length + midText.length;
    const showHint = !compact && usedLen + hintText.length <= innerCols;

    return (
      <Box
        backgroundColor={noColor ? undefined : tokens.toolbarBg}
        paddingX={1}
        width="100%"
        flexWrap="nowrap"
        overflow="hidden"
      >
        <Box flexShrink={0}>
          <Text bold inverse={noColor} color={badgeColor}>
            {badgeText}
          </Text>
        </Box>
        <Text inverse={noColor} color={noColor ? undefined : tokens.toolbarFg} wrap="truncate">
          {` ${sep} `}
        </Text>
        <Text bold={!noColor} inverse={noColor} color={noColor ? undefined : tokens.toolbarFg} wrap="truncate">
          {modelDisp}
        </Text>
        <Text inverse={noColor} color={noColor ? undefined : tokens.toolbarFg} wrap="truncate">
          {midText}
        </Text>
        {showHint ? (
          <Text italic={!noColor} inverse={noColor} color={noColor ? undefined : tokens.muted} wrap="truncate">
            {hintText}
          </Text>
        ) : null}
      </Box>
    );
  },
);

export interface ComposerProps {
  readonly mode: AgentMode;
  readonly model: string;
  readonly provider?: string;
  readonly tokensText: string;
  readonly costText: string;
  readonly projectName: string;
  readonly approval: ApprovalLevel;
  readonly isActive: boolean;
  readonly extraCommands?: ReadonlyArray<readonly [string, string]>;
  readonly projectDir: string;
  readonly agentNames?: ReadonlyArray<readonly [string, string]>;
  readonly widthOverride?: number;
  readonly onToggleMode: () => void;
  readonly onSubmit: (text: string, shellMode: boolean, pastedChunks: Record<string, string>) => void;
  readonly onSlashShortcut: (cmd: string) => void;
  readonly onCtrlC?: () => void;
  readonly onExit?: () => void;
}

export const Composer: React.FC<ComposerProps> = ({
  mode,
  model,
  provider = "",
  tokensText,
  costText,
  projectName,
  approval,
  isActive,
  extraCommands = [],
  projectDir,
  agentNames = [
    ["@explore", "Read-only fast search subagent"],
    ["@plan", "Read-only planning subagent"],
    ["@general", "Full multi-step subagent"],
  ],
  widthOverride,
  onToggleMode,
  onSubmit,
  onSlashShortcut,
  onCtrlC,
  onExit,
}) => {
  const { tokens, glyphs, noColor } = useTheme();
  const { columns } = useWindowSize();
  const { disableFocus } = useFocusManager();
  const cols = widthOverride ?? columns ?? 80;

  const [value, setValue] = useState("");
  const [cursorPos, setCursorPos] = useState(0);
  const [shellMode, setShellMode] = useState(false);
  const [leaderPending, setLeaderPending] = useState(false);
  const [completionIdx, setCompletionIdx] = useState(0);
  const [hideCompletions, setHideCompletions] = useState(false);
  const [history, setHistory] = useState<string[]>(() => loadHistory());
  const [historyIdx, setHistoryIdx] = useState<number>(-1);
  const draftBeforeHistoryRef = useRef("");

  const pastedChunksRef = useRef<Record<string, string>>({});
  const pasteCounterRef = useRef(0);
  const fileCacheRef = useRef<{ at: number; files: string[] }>({ at: 0, files: [] });

  useEffect(() => {
    // Allow Tab to reach useInput for BUILD/PLAN mode toggle & completions
    disableFocus();
  }, [disableFocus]);

  const projectFiles = useMemo(() => {
    const now = Date.now();
    if (now - fileCacheRef.current.at > 8000 || fileCacheRef.current.files.length === 0) {
      fileCacheRef.current = { at: now, files: scanProjectFiles(projectDir) };
    }
    return fileCacheRef.current.files;
  }, [projectDir, value]);

  const completions = useMemo(() => {
    if (hideCompletions) return [];
    return getCompletions(value.slice(0, cursorPos), extraCommands, projectFiles, agentNames);
  }, [value, cursorPos, hideCompletions, extraCommands, projectFiles, agentNames]);

  const safeCompIdx = completions.length > 0 ? Math.min(completionIdx, completions.length - 1) : 0;

  const insertAtCursor = (snippet: string): void => {
    setValue((prev) => prev.slice(0, cursorPos) + snippet + prev.slice(cursorPos));
    setCursorPos((p) => p + snippet.length);
  };

  usePaste(
    (rawText) => {
      const normalized = rawText.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
      const lines = normalized.split("\n");
      setHideCompletions(false);
      if (lines.length >= 3 || normalized.length > 150) {
        pasteCounterRef.current += 1;
        const chip = `[Pasted ~${lines.length} lines #${pasteCounterRef.current}]`;
        pastedChunksRef.current[chip] = normalized;
        insertAtCursor(chip);
      } else {
        insertAtCursor(normalized);
      }
    },
    { isActive },
  );

  useInput(
    (input, key) => {
      if (key.ctrl && input === "c") {
        onCtrlC?.();
        return;
      }

      if (key.ctrl && input === "d" && value.length === 0) {
        onExit?.();
        return;
      }

      if (leaderPending) {
        setLeaderPending(false);
        const cmd = LEADER_MAP[input.toLowerCase()];
        if (cmd) {
          onSlashShortcut(cmd);
        }
        return;
      }

      if (key.ctrl && input === "x") {
        setLeaderPending(true);
        return;
      }

      if (key.ctrl && input === "p") {
        onSlashShortcut("/palette");
        return;
      }

      // Alt+Enter or Ctrl+J inserts newline
      if ((key.meta && key.return) || (key.ctrl && input === "j")) {
        insertAtCursor("\n");
        return;
      }

      if (key.tab) {
        if (completions.length > 0) {
          const picked = completions[safeCompIdx];
          if (picked) {
            const nextVal = value.slice(0, picked.replaceStart) + picked.text + " " + value.slice(cursorPos);
            const nextPos = picked.replaceStart + picked.text.length + 1;
            setValue(nextVal);
            setCursorPos(nextPos);
            setCompletionIdx(0);
            setHideCompletions(true);
          }
          return;
        }
        onToggleMode();
        return;
      }

      if (shellMode && key.escape) {
        setShellMode(false);
        return;
      }

      if (key.escape && completions.length > 0) {
        setHideCompletions(true);
        return;
      }

      if (key.leftArrow) {
        setCursorPos((p) => Math.max(0, p - 1));
        return;
      }
      if (key.rightArrow) {
        setCursorPos((p) => Math.min(value.length, p + 1));
        return;
      }
      if ((key.ctrl && input === "a") || (key as { home?: boolean }).home) {
        const lineStart = value.lastIndexOf("\n", Math.max(0, cursorPos - 1)) + 1;
        setCursorPos(lineStart);
        return;
      }
      if ((key.ctrl && input === "e") || (key as { end?: boolean }).end) {
        const nextNl = value.indexOf("\n", cursorPos);
        setCursorPos(nextNl === -1 ? value.length : nextNl);
        return;
      }
      if (key.ctrl && input === "u") {
        const lineStart = value.lastIndexOf("\n", Math.max(0, cursorPos - 1)) + 1;
        setValue(value.slice(0, lineStart) + value.slice(cursorPos));
        setCursorPos(lineStart);
        return;
      }
      if (key.ctrl && input === "k") {
        const nextNl = value.indexOf("\n", cursorPos);
        const end = nextNl === -1 ? value.length : nextNl;
        setValue(value.slice(0, cursorPos) + value.slice(end));
        return;
      }
      if (key.ctrl && input === "w") {
        const before = value.slice(0, cursorPos);
        const trimmed = before.replace(/\S+\s*$/, "");
        setValue(trimmed + value.slice(cursorPos));
        setCursorPos(trimmed.length);
        return;
      }

      if (key.upArrow) {
        if (completions.length > 0) {
          setCompletionIdx((i) => (i - 1 + completions.length) % completions.length);
          return;
        }
        const onFirstLine = !value.slice(0, cursorPos).includes("\n");
        if (onFirstLine && history.length > 0) {
          if (historyIdx === -1) {
            draftBeforeHistoryRef.current = value;
          }
          const nextIdx = historyIdx === -1 ? history.length - 1 : Math.max(0, historyIdx - 1);
          const nextVal = history[nextIdx] ?? "";
          setHistoryIdx(nextIdx);
          setValue(nextVal);
          setCursorPos(nextVal.length);
        }
        return;
      }

      if (key.downArrow) {
        if (completions.length > 0) {
          setCompletionIdx((i) => (i + 1) % completions.length);
          return;
        }
        const onLastLine = !value.slice(cursorPos).includes("\n");
        if (onLastLine && historyIdx !== -1) {
          if (historyIdx >= history.length - 1) {
            setHistoryIdx(-1);
            setValue(draftBeforeHistoryRef.current);
            setCursorPos(draftBeforeHistoryRef.current.length);
          } else {
            const nextIdx = historyIdx + 1;
            const nextVal = history[nextIdx] ?? "";
            setHistoryIdx(nextIdx);
            setValue(nextVal);
            setCursorPos(nextVal.length);
          }
        }
        return;
      }

      if (key.return) {
        const trimmed = value.trim();
        if (!trimmed) return;
        const pastedSnapshot = { ...pastedChunksRef.current };
        pastedChunksRef.current = {};
        const wasShell = shellMode;
        const submittedRaw = value;
        setValue("");
        setCursorPos(0);
        setShellMode(false);
        setHistoryIdx(-1);
        draftBeforeHistoryRef.current = "";
        setHideCompletions(false);
        setHistory((prev) => [...prev.slice(-199), trimmed]);
        saveHistoryEntry(trimmed);
        onSubmit(submittedRaw, wasShell, pastedSnapshot);
        return;
      }

      if (key.backspace || key.delete) {
        if (shellMode && value.length === 0) {
          setShellMode(false);
          return;
        }
        if (cursorPos === 0) return;
        setHideCompletions(false);
        setCompletionIdx(0);
        // Atomic deletion of [Pasted ~N lines #k] chips
        const before = value.slice(0, cursorPos);
        const chipMatch = before.match(/(\[Pasted ~\d+ lines #\d+\])$/);
        if (chipMatch && chipMatch[1]) {
          const chip = chipMatch[1];
          delete pastedChunksRef.current[chip];
          const start = cursorPos - chip.length;
          setValue(value.slice(0, start) + value.slice(cursorPos));
          setCursorPos(start);
          return;
        }
        setValue(value.slice(0, cursorPos - 1) + value.slice(cursorPos));
        setCursorPos((p) => Math.max(0, p - 1));
        return;
      }

      if (input === "!" && value.length === 0 && !shellMode && !key.ctrl && !key.meta) {
        setShellMode(true);
        return;
      }

      if (input && !key.ctrl && !key.meta) {
        setHideCompletions(false);
        setCompletionIdx(0);
        insertAtCursor(input);
      }
    },
    { isActive },
  );

  const variant = shellMode ? MODE_VARIANTS.SHELL : MODE_VARIANTS[mode];
  const borderColor = noColor ? undefined : tokens[variant.tokenField];
  const label = leaderPending
    ? cols >= 108
      ? "Leader (Ctrl+X): m:model t:theme u:undo r:redo c:compact n:new l:sessions p:perms o:expand h:help"
      : "Leader (Ctrl+X): m·t·u·r·c·n·l·p·o·h"
    : cols >= 72
      ? variant.fullLabel
      : variant.compactLabel;

  const compWindowSize = 8;
  const compWinStart = Math.max(
    0,
    Math.min(safeCompIdx - Math.floor(compWindowSize / 2), Math.max(0, completions.length - compWindowSize)),
  );
  const visibleCompletions = completions.slice(compWinStart, compWinStart + compWindowSize);

  const lines = value.split("\n");
  let cursorLineIdx = 0;
  let cursorCol = 0;
  let remaining = cursorPos;
  for (let i = 0; i < lines.length; i += 1) {
    const lnLen = (lines[i] ?? "").length;
    if (remaining <= lnLen) {
      cursorLineIdx = i;
      cursorCol = remaining;
      break;
    }
    remaining -= lnLen + 1;
  }

  return (
    <Box flexDirection="column" width="100%">
      {visibleCompletions.length > 0 && isActive ? (
        <Box
          flexDirection="column"
          backgroundColor={noColor ? undefined : tokens.menuBg}
          paddingX={1}
          marginBottom={0}
        >
          {visibleCompletions.map((item, vIdx) => {
            const idx = compWinStart + vIdx;
            const isCur = idx === safeCompIdx;
            if (isCur) {
              return (
                <Box key={item.text} backgroundColor={noColor ? undefined : tokens.menuCurBg}>
                  <Text bold inverse={noColor} color={noColor ? undefined : tokens.menuCurFg}>
                    {` ${item.display.padEnd(18)} ${middleTruncate(item.meta, Math.max(16, cols - 26))}`}
                  </Text>
                </Box>
              );
            }
            return (
              <Box key={item.text}>
                <Text color={noColor ? undefined : tokens.menuFg}>{` ${item.display.padEnd(18)} `}</Text>
                <Text color={noColor ? undefined : tokens.metaFg}>
                  {middleTruncate(item.meta, Math.max(16, cols - 26))}
                </Text>
              </Box>
            );
          })}
          {completions.length > compWindowSize ? (
            <Text color={noColor ? undefined : tokens.metaFg}>
              {`  +${completions.length - visibleCompletions.length} more (${compWinStart + 1}-${compWinStart + visibleCompletions.length}/${completions.length})`}
            </Text>
          ) : null}
        </Box>
      ) : null}

      <Box
        borderStyle={glyphs.borderStyle}
        borderColor={borderColor}
        backgroundColor={noColor ? undefined : tokens.surfaceBase}
        flexDirection="column"
        paddingX={1}
        width="100%"
      >
        <Text bold={!noColor} color={borderColor} wrap="wrap">
          {` ${label} `}
        </Text>
        {lines.map((ln, idx) => (
          <Box key={idx} flexDirection="row">
            <Text bold={!noColor} color={borderColor}>
              {idx === 0 ? `${glyphs.promptArrow} ` : "  "}
            </Text>
            {idx === cursorLineIdx && isActive ? (
              <>
                <Text>{ln.slice(0, cursorCol)}</Text>
                <Text inverse>{ln[cursorCol] ?? (glyphs.isUtf8 ? " " : "_")}</Text>
                <Text>{ln.slice(cursorCol + 1)}</Text>
              </>
            ) : (
              <Text>{ln}</Text>
            )}
          </Box>
        ))}
      </Box>

      <StatusBar
        mode={mode}
        shellMode={shellMode}
        model={model}
        provider={provider}
        tokensText={tokensText}
        costText={costText}
        projectName={projectName}
        approval={approval}
        widthOverride={cols}
      />
    </Box>
  );
};
