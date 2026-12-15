import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { Command } from "commander";
import { Box, Static, Text, render, useApp, useInput, useStdout } from "ink";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { OpenAgent } from "./agent.js";
import {
  APP_VERSION,
  type Config,
  debugLog,
  loadConfig,
  resetProjectPermissions,
  saveMemorySettings,
  saveProjectPermission,
  setDebug,
} from "./config.js";
import { generateFallbackAgentsMd, scanRepoSummary } from "./instructions.js";
import { createProvider, formatLlmError, listAvailableModels, LLMInterruptedError } from "./llm.js";
import { providerMissingKeyMessage, providerNeedsKey } from "./providers/index.js";
import { isBlockedCommand, isMutatingBash, redactSecrets, resolveProjectPath } from "./safety.js";
import { SessionStore } from "./sessions.js";
import type {
  AgentMode,
  ApprovalDecision,
  ApprovalLevel,
  ChatMessage,
  DiffPayload,
  HeadlessJsonEvent,
  PermissionPolicy,
  SessionId,
  ThemeName,
  TodoItem,
  ToolEvent,
} from "./types.js";
import {
  COMMAND_DESCRIPTIONS,
  Composer,
  expandPromptReferences,
} from "./ui/Composer.js";
import { DiffPanel } from "./ui/DiffView.js";
import {
  ApprovalPrompt,
  KeyValuePanel,
  OptionPicker,
  type PickerOption,
  SessionsTable,
  type SessionTableRow,
  TextBoxPanel,
} from "./ui/Overlays.js";
import { Banner, MarkdownView, OPENAGENT_VERBS, Spinner, Toast, type ToastKind } from "./ui/primitives.js";
import { ProviderWizard, type ProviderWizardResult } from "./ui/ProviderWizard.js";
import { formatTok, noColorEnabled, shortArg, THEME_TOKENS, ThemeProvider, useTheme } from "./ui/tokens.js";
import {
  ExploreGroup,
  type ExploreSummary,
  ExpandedOutputPanel,
  ThinkingView,
  TodoChecklist,
  ToolRow,
  TurnFooter,
  UserTurnBlock,
  verbForTool,
} from "./ui/ToolViews.js";

export function loadResumeSession(
  sessions: SessionStore,
  projHash: string,
  continueLast: boolean,
  resumeId?: string,
): { sessionId: SessionId | undefined; messages: ChatMessage[] } {
  const target = resumeId
    ? sessions.getSession(resumeId)
    : continueLast
      ? (sessions.latestSession(projHash) ?? sessions.latestSession())
      : null;

  if (!target) {
    return { sessionId: undefined, messages: [] };
  }
  const rows = sessions.getMessages(target.id);
  const msgs: ChatMessage[] = [];
  for (const r of rows) {
    if (r.role === "user" || r.role === "assistant") {
      msgs.push({
        role: r.role,
        content: r.content,
        tool_calls: r.tool_calls,
      });
    } else if (r.role === "tool") {
      msgs.push({
        role: "tool",
        name: "tool",
        tool_call_id: "resumed",
        content: r.content,
      });
    }
  }
  return { sessionId: target.id as SessionId, messages: msgs };
}

function agentChoices(agent: OpenAgent): Array<readonly [string, string]> {
  const items: Array<readonly [string, string]> = [
    ["@explore", "Read-only fast codebase explorer"],
    ["@plan", "Read-only architectural planner"],
    ["@general", "Full multi-step worker subagent"],
  ];
  for (const [name, spec] of Object.entries(agent.config.agents).sort(([a], [b]) => a.localeCompare(b))) {
    const desc = (spec.description || spec.prompt || "Custom configured agent").slice(0, 60);
    items.push([`@${name}`, desc]);
  }
  return items;
}

export type ScrollbackItem =
  | {
      readonly kind: "banner";
      readonly id: string;
      readonly config: Config;
      readonly sessionId: string;
      readonly skillCount: number;
      readonly mcpCount: number;
      readonly memoryLabel?: string;
      readonly shadowGitLabel?: string;
    }
  | { readonly kind: "user"; readonly id: string; readonly text: string; readonly mode: AgentMode; readonly shell: boolean }
  | { readonly kind: "markdown"; readonly id: string; readonly content: string }
  | { readonly kind: "thinking"; readonly id: string; readonly text: string; readonly elapsedSec: number; readonly expanded: boolean }
  | { readonly kind: "explore"; readonly id: string; readonly summary: ExploreSummary }
  | {
      readonly kind: "tool";
      readonly id: string;
      readonly name: string;
      readonly args: Record<string, unknown>;
      readonly result: string;
      readonly diff: DiffPayload | null;
    }
  | { readonly kind: "diff"; readonly id: string; readonly path: string; readonly diff: string }
  | { readonly kind: "todos"; readonly id: string; readonly todos: TodoItem[] }
  | {
      readonly kind: "footer";
      readonly id: string;
      readonly mode: AgentMode;
      readonly model: string;
      readonly duration: number;
      readonly totalTokens: number;
      readonly costUsd: number;
    }
  | { readonly kind: "toast"; readonly id: string; readonly message: string; readonly toastKind: ToastKind }
  | { readonly kind: "sessions"; readonly id: string; readonly rows: SessionTableRow[] }
  | {
      readonly kind: "kv";
      readonly id: string;
      readonly title: string;
      readonly rows: ReadonlyArray<readonly [string, string]>;
      readonly borderColor?: string;
    }
  | { readonly kind: "textbox"; readonly id: string; readonly title: string; readonly body: string; readonly borderColor?: string }
  | { readonly kind: "expanded"; readonly id: string; readonly label: string; readonly body: string }
  | { readonly kind: "text"; readonly id: string; readonly text: string; readonly tone?: "default" | "muted" | "warning" | "error" };

type ActiveOverlay =
  | {
      readonly kind: "approval";
      readonly toolName: string;
      readonly detail: string;
      readonly diffPreview: DiffPayload | null;
      readonly resolve: (d: ApprovalDecision) => void;
    }
  | {
      readonly kind: "picker";
      readonly title: string;
      readonly options: PickerOption[];
      readonly searchable: boolean;
      readonly resolve: (id: string | null) => void;
    }
  | {
      readonly kind: "provider";
      readonly resolve: (result: ProviderWizardResult) => void;
    };

const ScrollbackEntry: React.FC<{ readonly item: ScrollbackItem }> = React.memo(({ item }) => {
  const { tokens, glyphs, noColor } = useTheme();
  switch (item.kind) {
    case "banner":
      return (
        <Box marginBottom={1} width="100%">
          <Banner
            config={item.config}
            sessionId={item.sessionId}
            skillCount={item.skillCount}
            mcpCount={item.mcpCount}
            memoryLabel={item.memoryLabel}
            shadowGitLabel={item.shadowGitLabel}
          />
        </Box>
      );
    case "user":
      return <UserTurnBlock text={item.text} mode={item.mode} shell={item.shell} />;
    case "markdown":
      return <MarkdownView content={item.content} withRail={true} />;
    case "thinking":
      return <ThinkingView text={item.text} elapsedSec={item.elapsedSec} expanded={item.expanded} />;
    case "explore":
      return <ExploreGroup summary={item.summary} />;
    case "tool":
      return <ToolRow name={item.name} args={item.args} result={item.result} diff={item.diff} />;
    case "diff":
      return (
        <Box marginTop={1}>
          <DiffPanel filePath={item.path} diff={item.diff} />
        </Box>
      );
    case "todos":
      return (
        <Box marginTop={1}>
          <TodoChecklist todos={item.todos} />
        </Box>
      );
    case "footer":
      return (
        <Box marginTop={1}>
          <TurnFooter
            mode={item.mode}
            model={item.model}
            duration={item.duration}
            totalTokens={item.totalTokens}
            costUsd={item.costUsd}
          />
        </Box>
      );
    case "toast":
      return <Toast message={item.message} kind={item.toastKind} />;
    case "sessions":
      return <SessionsTable rows={item.rows} />;
    case "kv":
      return <KeyValuePanel title={item.title} rows={item.rows} borderColor={item.borderColor} />;
    case "textbox":
      return <TextBoxPanel title={item.title} body={item.body} borderColor={item.borderColor} />;
    case "expanded":
      return <ExpandedOutputPanel label={item.label} body={item.body} />;
    case "text": {
      const color = noColor
        ? undefined
        : item.tone === "error"
          ? tokens.error
          : item.tone === "warning"
            ? tokens.warning
            : item.tone === "muted"
              ? tokens.muted
              : undefined;
      return (
        <Box>
          <Text bold={item.tone === "error" && !noColor} color={color}>
            {item.text}
          </Text>
        </Box>
      );
    }
    default: {
      const _exhaustive: never = item;
      return _exhaustive;
    }
  }
});

export interface OpenAgentAppProps {
  readonly agent: OpenAgent;
  readonly initialTheme?: ThemeName;
  readonly noColor?: boolean;
  readonly ascii?: boolean;
  readonly onExitComplete?: () => void;
}

export const OpenAgentApp: React.FC<OpenAgentAppProps> = ({
  agent,
  initialTheme,
  noColor = noColorEnabled(),
  ascii = false,
  onExitComplete,
}) => {
  const { exit } = useApp();
  const { stdout } = useStdout();

  const [themeName, setThemeName] = useState<ThemeName>(initialTheme ?? agent.config.theme);
  const [mode, setMode] = useState<AgentMode>(agent.config.mode);
  const [modelName, setModelName] = useState<string>(agent.config.model);
  const [showThinking, setShowThinking] = useState(false);

  const nextIdRef = useRef(0);
  const makeId = (prefix: string): string => {
    nextIdRef.current += 1;
    return `${prefix}-${nextIdRef.current}`;
  };

  const [scrollback, setScrollback] = useState<ScrollbackItem[]>(() => {
    const hasCustomMem = [agent.memory.userPath, agent.memory.globalPath, agent.memory.projectPath].some((p) => {
      try {
        return fs.existsSync(p) && fs.readFileSync(p, "utf8").includes("\n- ");
      } catch {
        return false;
      }
    });
    const shadowLabel = fs.existsSync(agent.undo.gitDir) ? "active" : "armed";
    const initial: ScrollbackItem[] = [
      {
        kind: "banner",
        id: "banner-0",
        config: agent.config,
        sessionId: agent.sessionId,
        skillCount: agent.skills.size,
        mcpCount: agent.mcp.tools.size,
        memoryLabel: hasCustomMem ? "loaded" : "ready",
        shadowGitLabel: shadowLabel,
      },
    ];
    if (!agent.llm) {
      initial.push({
        kind: "toast",
        id: "banner-nokey",
        message: "API key missing. Set GEMINI_API_KEY in .env or ~/.openagent/config.toml before sending prompts.",
        toastKind: "warning",
      });
    }
    return initial;
  });

  const appendScrollback = useCallback((...items: ScrollbackItem[]) => {
    if (items.length === 0) return;
    setScrollback((prev) => [...prev, ...items]);
  }, []);

  const [isBusy, setIsBusy] = useState(false);
  const [spinnerVerb, setSpinnerVerb] = useState("Thinking...");
  const [turnStartMs, setTurnStartMs] = useState(() => Date.now());
  const [streamText, setStreamText] = useState("");
  const [thinkingText, setThinkingText] = useState("");
  const [overlay, setOverlay] = useState<ActiveOverlay | null>(null);
  const [usageTick, setUsageTick] = useState(0);

  const recentOutputsRef = useRef<Array<{ label: string; body: string }>>([]);
  const exploreRef = useRef<{ files: string[]; searches: number; lists: number }>({
    files: [],
    searches: 0,
    lists: 0,
  });
  const streamTextRef = useRef("");
  const thinkingRef = useRef("");
  const turnStartRef = useRef(Date.now());
  const showThinkingRef = useRef(showThinking);
  showThinkingRef.current = showThinking;
  const lastInterruptAtRef = useRef(0);
  const hadSuccessRef = useRef(false);

  useEffect(() => {
    if (!noColor && process.stdout.isTTY) {
      stdout.write(`\x1b]0;OpenAgent - ${path.basename(agent.config.projectDir)}\x07`);
    }
  }, [agent.config.projectDir, noColor, stdout]);

  const flushThinkingToScrollback = useCallback(() => {
    const full = thinkingRef.current.trim();
    thinkingRef.current = "";
    setThinkingText("");
    if (!full) return;
    const elapsedSec = Math.max(0, (Date.now() - turnStartRef.current) / 1000);
    appendScrollback({
      kind: "thinking",
      id: makeId("think"),
      text: full,
      elapsedSec,
      expanded: showThinkingRef.current,
    });
  }, [appendScrollback]);

  const flushExploreToScrollback = useCallback(() => {
    const cur = exploreRef.current;
    if (cur.files.length === 0 && cur.searches === 0 && cur.lists === 0) return;
    const summary: ExploreSummary = {
      files: [...cur.files],
      searches: cur.searches,
      lists: cur.lists,
    };
    cur.files = [];
    cur.searches = 0;
    cur.lists = 0;
    appendScrollback({
      kind: "explore",
      id: makeId("explore"),
      summary,
    });
  }, [appendScrollback]);

  const flushStreamToScrollback = useCallback(() => {
    flushThinkingToScrollback();
    flushExploreToScrollback();
    const text = streamTextRef.current;
    streamTextRef.current = "";
    setStreamText("");
    if (text.trim()) {
      appendScrollback({
        kind: "markdown",
        id: makeId("md"),
        content: text,
      });
    }
  }, [appendScrollback, flushExploreToScrollback, flushThinkingToScrollback]);

  // Wire agent callbacks to UI state
  useEffect(() => {
    agent.toolCtx.confirmFn = (toolName, detail, diffPreview) => {
      flushStreamToScrollback();
      return new Promise<ApprovalDecision>((resolve) => {
        setOverlay({
          kind: "approval",
          toolName,
          detail,
          diffPreview: diffPreview ?? null,
          resolve: (decision) => {
            setOverlay(null);
            resolve(decision);
          },
        });
      });
    };

    agent.toolCtx.onDiff = (filePath, diff) => {
      flushStreamToScrollback();
      appendScrollback({
        kind: "diff",
        id: makeId("diff"),
        path: filePath,
        diff,
      });
    };

    agent.toolCtx.onTodos = (todos) => {
      flushStreamToScrollback();
      appendScrollback({
        kind: "todos",
        id: makeId("todos"),
        todos: [...todos],
      });
    };

    agent.toolCtx.onToolEvent = (ev: ToolEvent) => {
      if (ev.kind === "start") {
        flushStreamToScrollback();
        setSpinnerVerb(verbForTool(ev.name, ev.args));
        return;
      }
      flushThinkingToScrollback();
      const label = `${ev.name}(${shortArg(Object.values(ev.args)[0] ?? "")})`;
      recentOutputsRef.current.push({ label, body: ev.result });
      if (recentOutputsRef.current.length > 20) {
        recentOutputsRef.current.shift();
      }
      const low = ev.result.toLowerCase();
      const isErr =
        low.startsWith("error") ||
        low.startsWith("permission denied") ||
        low.startsWith("blocked by") ||
        low.startsWith("mcp error") ||
        low.startsWith("user declined") ||
        low.startsWith("rejected:");

      if (["read_file", "glob", "grep", "list_dir"].includes(ev.name) && !isErr) {
        if (ev.name === "read_file" && typeof ev.args.path === "string") {
          exploreRef.current.files.push(ev.args.path);
        } else if (ev.name === "glob" || ev.name === "grep") {
          exploreRef.current.searches += 1;
        } else {
          exploreRef.current.lists += 1;
        }
        return;
      }

      flushExploreToScrollback();
      appendScrollback({
        kind: "tool",
        id: makeId("tool"),
        name: ev.name,
        args: ev.args,
        result: ev.result,
        diff: ev.diff,
      });
    };

    agent.onMemoryNotice = (message) => {
      appendScrollback({
        kind: "toast",
        id: makeId("mem-note"),
        message,
        toastKind: "info",
      });
    };
  }, [agent, appendScrollback, flushExploreToScrollback, flushStreamToScrollback, flushThinkingToScrollback]);

  const pickOption = useCallback(
    (title: string, options: PickerOption[], searchable = true): Promise<string | null> => {
      if (options.length === 0) return Promise.resolve(null);
      return new Promise<string | null>((resolve) => {
        setOverlay({
          kind: "picker",
          title,
          options,
          searchable,
          resolve: (picked) => {
            setOverlay(null);
            resolve(picked);
          },
        });
      });
    },
    [],
  );

  const openProviderWizard = useCallback(
    (): Promise<ProviderWizardResult> =>
      new Promise<ProviderWizardResult>((resolve) => {
        setOverlay({
          kind: "provider",
          resolve: (result) => {
            setOverlay(null);
            resolve(result);
          },
        });
      }),
    [],
  );

  /** Re-resolve provider settings from disk and swap the live client. */
  const refreshProvider = useCallback(
    (message: string) => {
      const fresh = loadConfig();
      const cfg = agent.config;
      cfg.provider = fresh.provider;
      cfg.profileId = fresh.profileId;
      cfg.model = fresh.model;
      cfg.baseUrl = fresh.baseUrl;
      cfg.apiKey = fresh.apiKey;
      cfg.apiFormat = fresh.apiFormat;
      cfg.headers = fresh.headers;
      cfg.providerSource = fresh.providerSource;
      cfg.keySource = fresh.keySource;
      setModelName(fresh.model);

      let nextLlm = null;
      let warning = "";
      try {
        nextLlm =
          !providerNeedsKey(cfg.provider, cfg.baseUrl) || cfg.apiKey ? createProvider(cfg) : null;
        if (!nextLlm) warning = providerMissingKeyMessage(cfg.provider, cfg.baseUrl);
      } catch (err) {
        warning = formatLlmError(err, cfg.model, cfg.provider);
      }
      agent.llm = nextLlm;
      if (message) {
        appendScrollback({
          kind: "toast",
          id: makeId("provider"),
          message: warning ? `${message} ${warning}` : message,
          toastKind: warning ? "warning" : "success",
        });
      }
    },
    [agent, appendScrollback],
  );

  const performExit = useCallback(
    async (interrupted = false) => {
      if (hadSuccessRef.current && !interrupted) {
        appendScrollback({
          kind: "text",
          id: makeId("exit-save"),
          text: "Saving session memory summary...",
          tone: "muted",
        });
      }
      await agent.close(hadSuccessRef.current && !interrupted);
      appendScrollback({
        kind: "text",
        id: makeId("bye"),
        text: `Goodbye. Session ID: ${agent.sessionId}`,
        tone: "muted",
      });
      onExitComplete?.();
      setTimeout(() => exit(), 30);
    },
    [agent, appendScrollback, exit, onExitComplete],
  );

  const runShellShortcut = useCallback(
    async (cmd: string) => {
      const stripped = cmd.trim();
      if (!stripped) return;
      if (agent.config.mode === "PLAN" && isMutatingBash(stripped)) {
        appendScrollback({
          kind: "text",
          id: makeId("sh-err"),
          text: "Blocked in PLAN mode: only read-only shell commands are allowed.",
          tone: "error",
        });
        return;
      }
      const blocked = isBlockedCommand(stripped);
      if (blocked) {
        appendScrollback({
          kind: "text",
          id: makeId("sh-blk"),
          text: blocked,
          tone: "error",
        });
        return;
      }

      setIsBusy(true);
      setSpinnerVerb(`Running ${shortArg(stripped, 28)}...`);
      turnStartRef.current = Date.now();
      setTurnStartMs(turnStartRef.current);

      const output = await new Promise<string>((resolve) => {
        const child = spawn(stripped, {
          shell: true,
          cwd: agent.config.cwd,
          stdio: ["ignore", "pipe", "pipe"],
        });
        const stdoutChunks: string[] = [];
        const stderrChunks: string[] = [];
        let timedOut = false;
        const timer = setTimeout(() => {
          timedOut = true;
          child.kill("SIGTERM");
        }, 60_000);
        child.stdout?.on("data", (d: Buffer) => stdoutChunks.push(d.toString("utf8")));
        child.stderr?.on("data", (d: Buffer) => stderrChunks.push(d.toString("utf8")));
        child.on("close", (code) => {
          clearTimeout(timer);
          if (timedOut) {
            resolve("Error: command timed out after 60s.");
            return;
          }
          const raw =
            stdoutChunks.join("") + (stderrChunks.length > 0 ? `\n[stderr]\n${stderrChunks.join("")}` : "");
          const clean = redactSecrets(raw.trim() || "(no output)");
          resolve(`Exit code: ${code ?? 0}\n${clean}`);
        });
        child.on("error", (err) => {
          clearTimeout(timer);
          resolve(`Error: ${err.message}`);
        });
      });

      setIsBusy(false);
      appendScrollback({
        kind: "tool",
        id: makeId("sh-res"),
        name: "bash",
        args: { command: stripped },
        result: output,
        diff: null,
      });
    },
    [agent.config.cwd, agent.config.mode, appendScrollback],
  );

  const runAgentTurn = useCallback(
    async (promptText: string, subagent?: readonly [string, string]) => {
      if (!agent.llm) {
        appendScrollback({
          kind: "text",
          id: makeId("nokey"),
          text: "API key missing. Set GEMINI_API_KEY and restart, or run /help.",
          tone: "error",
        });
        return;
      }

      setIsBusy(true);
      const started = Date.now();
      turnStartRef.current = started;
      setTurnStartMs(started);
      setSpinnerVerb("Thinking...");
      streamTextRef.current = "";
      setStreamText("");
      thinkingRef.current = "";
      setThinkingText("");

      const verbs = OPENAGENT_VERBS.map((v) => `${v}...`);
      let verbIdx = 0;

      try {
        if (subagent) {
          setSpinnerVerb(`Running ${subagent[0]} subagent...`);
          const out = await agent.runSubagent(subagent[0], subagent[1]);
          streamTextRef.current = out;
          setStreamText(out);
        } else {
          await agent.runTurn(promptText, {
            onChunk: (chunk) => {
              flushThinkingToScrollback();
              flushExploreToScrollback();
              streamTextRef.current += chunk;
              setStreamText(streamTextRef.current);
            },
            onStatus: (msg) => {
              flushStreamToScrollback();
              appendScrollback({
                kind: "toast",
                id: makeId("status"),
                message: msg,
                toastKind: "warning",
              });
            },
            onLlmWait: () => {
              flushThinkingToScrollback();
              setSpinnerVerb(verbs[verbIdx % verbs.length] ?? "Thinking...");
              verbIdx += 1;
            },
            onThinking: (chunk) => {
              thinkingRef.current += chunk;
              setThinkingText(thinkingRef.current);
              const firstLine = thinkingRef.current.trim().split(/\r?\n/)[0] ?? "";
              setSpinnerVerb(firstLine ? `Thinking: ${shortArg(firstLine, 40)}` : "Reasoning...");
            },
          });
        }
        flushStreamToScrollback();
        const totalTok = agent.usage.inputTokens + agent.usage.outputTokens + agent.usage.thoughtTokens;
        appendScrollback({
          kind: "footer",
          id: makeId("foot"),
          mode: agent.config.mode,
          model: agent.config.model,
          duration: agent.usage.lastTurnDuration || (Date.now() - started) / 1000,
          totalTokens: totalTok,
          costUsd: agent.usage.estimatedCostUsd,
        });
        hadSuccessRef.current = true;
      } catch (err) {
        flushStreamToScrollback();
        if (err instanceof LLMInterruptedError) {
          lastInterruptAtRef.current = Date.now();
          appendScrollback({
            kind: "text",
            id: makeId("int"),
            text: "Task stopped (press Ctrl+C again to exit).",
            tone: "warning",
          });
        } else {
          appendScrollback({
            kind: "text",
            id: makeId("err"),
            text: `Error: ${formatLlmError(err, agent.config.model, agent.config.provider)}`,
            tone: "error",
          });
        }
      } finally {
        setIsBusy(false);
        setUsageTick((n) => n + 1);
      }
    },
    [agent, appendScrollback, flushExploreToScrollback, flushStreamToScrollback, flushThinkingToScrollback],
  );

  const handleSlash = useCallback(
    async (raw: string): Promise<boolean> => {
      const trimmed = raw.trim();
      const spaceIdx = trimmed.indexOf(" ");
      const cmd = (spaceIdx === -1 ? trimmed : trimmed.slice(0, spaceIdx)).toLowerCase();
      const arg = spaceIdx === -1 ? "" : trimmed.slice(spaceIdx + 1).trim();

      if (cmd === "/exit" || cmd === "/quit" || cmd === "/q") {
        await performExit(false);
        return true;
      }

      if (cmd === "/palette") {
        const choices: PickerOption[] = [
          ...COMMAND_DESCRIPTIONS.map(([c, d]) => ({ id: c, label: `${c.padEnd(14)} ${d}` })),
          ...Array.from(agent.skills.values()).map((s) => ({
            id: `/${s.name}`,
            label: `/${s.name.padEnd(13)} ${s.description}`,
          })),
        ];
        const picked = await pickOption("Command Palette", choices, true);
        if (picked) {
          return handleSlash(picked);
        }
        return true;
      }

      if (cmd === "/help") {
        appendScrollback(
          {
            kind: "kv",
            id: makeId("help-cmds"),
            title: "OpenAgent Commands",
            rows: COMMAND_DESCRIPTIONS,
          },
          {
            kind: "textbox",
            id: makeId("help-keys"),
            title: "Keyboard Shortcuts",
            body: [
              "Tab: toggle BUILD/PLAN  ·  Alt+Enter / Ctrl+J: newline  ·  Ctrl+P: palette  ·  !: shell  ·  @: mention",
              "Leader (Ctrl+X): m models · t theme · u undo · r redo · c compact · n new · l sessions · p permissions · o expand · h help",
              "Interrupt: Ctrl+C stops current turn · double Ctrl+C exits",
            ].join("\n"),
          },
        );
        return true;
      }

      if (cmd === "/mode") {
        const nextMode: AgentMode =
          arg.toUpperCase() === "BUILD" || arg.toUpperCase() === "PLAN"
            ? (arg.toUpperCase() as AgentMode)
            : agent.config.mode === "BUILD"
              ? "PLAN"
              : "BUILD";
        agent.config.mode = nextMode;
        setMode(nextMode);
        appendScrollback({
          kind: "toast",
          id: makeId("mode"),
          message: `Mode switched to ${nextMode}`,
          toastKind: "success",
        });
        return true;
      }

      if (cmd === "/provider") {
        const result = await openProviderWizard();
        if (result.changed) {
          refreshProvider(result.message);
        } else if (result.message) {
          appendScrollback({
            kind: "toast",
            id: makeId("provider"),
            message: result.message,
            toastKind: "warning",
          });
        }
        return true;
      }

      if (cmd === "/model") {
        if (!agent.llm && !agent.config.apiKey) {
          const result = await openProviderWizard();
          if (result.changed) refreshProvider(result.message);
          return true;
        }
        if (arg) {
          agent.config.model = arg;
          setModelName(arg);
          appendScrollback({
            kind: "toast",
            id: makeId("model"),
            message: `Model switched to ${arg}`,
            toastKind: "success",
          });
          return true;
        }
        setIsBusy(true);
        setSpinnerVerb("Fetching available models...");
        turnStartRef.current = Date.now();
        setTurnStartMs(turnStartRef.current);
        let liveModels: string[] = [];
        try {
          liveModels = await listAvailableModels(agent.config);
        } finally {
          setIsBusy(false);
        }
        const defaults =
          agent.config.provider === "gemini"
            ? [
                "gemini-3.5-flash-lite",
                "gemini-4-hydrogen",
                "gemini-3.8-flash",
                "gemini-4-carbon",
                "gemini-4-neon",
              ]
            : [];
        const list = Array.from(new Set([agent.config.model, ...liveModels, ...defaults])).slice(0, 20);
        const picked = await pickOption(
          `Select Model (current: ${agent.config.model})`,
          list.map((m) => ({ id: m, label: `${m}${m === agent.config.model ? " (active)" : ""}` })),
          true,
        );
        if (picked) {
          agent.config.model = picked;
          setModelName(picked);
          appendScrollback({
            kind: "toast",
            id: makeId("model-p"),
            message: `Model switched to ${picked}`,
            toastKind: "success",
          });
        }
        return true;
      }

      if (cmd === "/theme") {
        let target = arg.toLowerCase();
        if (!target) {
          const picked = await pickOption(
            `Select Theme (current: ${themeName})`,
            (["dark", "light", "nord"] as const).map((k) => ({
              id: k,
              label: `${k}${k === themeName ? " (active)" : ""}`,
            })),
            false,
          );
          target = picked ?? "";
        }
        if (target) {
          if (target === "dark" || target === "light" || target === "nord") {
            setThemeName(target);
            agent.config.theme = target;
            appendScrollback({
              kind: "toast",
              id: makeId("theme"),
              message: `Theme switched to ${target}`,
              toastKind: "success",
            });
          } else {
            appendScrollback({
              kind: "text",
              id: makeId("theme-err"),
              text: `Unknown theme '${target}'. Available: ${Object.keys(THEME_TOKENS).join(", ")}`,
              tone: "error",
            });
          }
        }
        return true;
      }

      if (cmd === "/thinking") {
        const next = !showThinking;
        setShowThinking(next);
        appendScrollback({
          kind: "toast",
          id: makeId("think-tog"),
          message: `Full reasoning display ${next ? "enabled" : "collapsed"}`,
          toastKind: "success",
        });
        return true;
      }

      if (cmd === "/expand") {
        const last = recentOutputsRef.current[recentOutputsRef.current.length - 1];
        if (!last) {
          appendScrollback({
            kind: "text",
            id: makeId("exp-none"),
            text: "No recent tool outputs to expand.",
            tone: "muted",
          });
        } else {
          appendScrollback({
            kind: "expanded",
            id: makeId("exp"),
            label: last.label,
            body: last.body,
          });
        }
        return true;
      }

      if (cmd === "/agents") {
        const rows: Array<readonly [string, string]> = [
          ["BUILD", `primary · read/write · ${agent.config.model} · Default full coding agent`],
          ["PLAN", `primary · read-only · ${agent.config.model} · Explore & plan without writes`],
          ["explore", `subagent · read-only · ${agent.config.model} · Fast repo search (@explore)`],
          ["plan", `subagent · read-only · ${agent.config.model} · Design & planning (@plan)`],
          ["general", `subagent · read/write · ${agent.config.model} · Multi-step task (@general)`],
        ];
        for (const [name, spec] of Object.entries(agent.config.agents).sort(([a], [b]) => a.localeCompare(b))) {
          const ro = spec.read_only ? "read-only" : "read/write";
          const m = spec.model || agent.config.model;
          const note = (spec.description || spec.prompt || "").slice(0, 50);
          rows.push([name, `custom · ${ro} · ${m} · ${note}`]);
        }
        appendScrollback({
          kind: "kv",
          id: makeId("agents"),
          title: "Configured Agents",
          rows,
        });
        return true;
      }

      if (cmd === "/permissions") {
        const parts = arg ? arg.split(/\s+/) : [];
        const sub = (parts[0] ?? "").toLowerCase();
        const rest = parts.slice(1).join(" ").trim().toLowerCase();
        if (sub === "reset") {
          resetProjectPermissions(agent.config.projectDir);
          for (const k of Object.keys(agent.config.permissions)) {
            delete agent.config.permissions[k];
          }
          agent.toolCtx.sessionAlways.clear();
          appendScrollback({
            kind: "toast",
            id: makeId("perm-rst"),
            message: "Cleared all project & session permission overrides.",
            toastKind: "success",
          });
          return true;
        }
        if ((sub === "allow" || sub === "ask" || sub === "deny") && rest) {
          const policy: PermissionPolicy = sub;
          agent.config.permissions[rest] = policy;
          saveProjectPermission(agent.config.projectDir, rest, policy);
          appendScrollback({
            kind: "toast",
            id: makeId("perm-save"),
            message: `Saved project rule: ${rest} = ${policy}`,
            toastKind: "success",
          });
          return true;
        }
        const rows: Array<readonly [string, string]> = [
          ["mode", agent.config.mode],
          ["approval", agent.config.approval],
          ...Array.from(agent.toolCtx.sessionAlways)
            .sort()
            .map((t) => [`session:${t}`, "allow (this session)"] as const),
          ...Object.entries(agent.config.permissions)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([k, v]) => [`rule:${k}`, v] as const),
        ];
        appendScrollback(
          {
            kind: "kv",
            id: makeId("perms"),
            title: "Permissions & Rules",
            rows,
          },
          {
            kind: "text",
            id: makeId("perm-hint"),
            text: "Usage: /permissions [allow|ask|deny <tool|bash:pattern> | reset]",
            tone: "muted",
          },
        );
        return true;
      }

      if (cmd === "/clear") {
        await agent.flushBg(1000);
        agent.messages.length = 0;
        agent.usage.lastContextTokens = 0;
        agent.sessionId = agent.sessions.createSession(
          agent.config.projHash,
          agent.config.projectDir,
          agent.config.model,
        );
        setUsageTick((n) => n + 1);
        appendScrollback({
          kind: "toast",
          id: makeId("clear"),
          message: `Started new session ${agent.sessionId}`,
          toastKind: "success",
        });
        return true;
      }

      if (cmd === "/compact") {
        const { before, after } = await agent.compactNow();
        setUsageTick((n) => n + 1);
        appendScrollback({
          kind: "toast",
          id: makeId("compact"),
          message: `Compacted conversation: ~${before} -> ~${after} tokens`,
          toastKind: "success",
        });
        return true;
      }

      if (cmd === "/timeline") {
        const rows: Array<readonly [string, string]> = [];
        let turn = 0;
        for (const m of agent.messages) {
          if (m.role === "user") {
            turn += 1;
            rows.push([`Turn ${turn}`, m.content.replace(/\r?\n/g, " ").slice(0, 75)]);
          }
        }
        if (agent.undo.timeline.length > 0) {
          const snaps = agent.undo.timeline
            .map((s, i) => `${i === agent.undo.cursor ? "*" : ""}${i}:${s.label}`)
            .join(", ");
          rows.push(["Snapshots", snaps]);
        }
        appendScrollback(
          {
            kind: "kv",
            id: makeId("tl"),
            title: `Session Timeline (${agent.sessionId})`,
            rows: rows.length > 0 ? rows : [["(empty)", "No turns yet"]],
          },
          {
            kind: "text",
            id: makeId("tl-hint"),
            text: "Fork from turn N with: /fork <N>",
            tone: "muted",
          },
        );
        return true;
      }

      if (cmd === "/fork") {
        const turnLimit = /^\d+$/.test(arg) ? Number.parseInt(arg, 10) : null;
        const copied: ChatMessage[] = [];
        let seenTurns = 0;
        for (const m of agent.messages) {
          if (m.role === "user") {
            seenTurns += 1;
            if (turnLimit !== null && seenTurns > turnLimit) break;
          }
          copied.push({ ...m });
        }
        const newSid = agent.sessions.createSession(
          agent.config.projHash,
          agent.config.projectDir,
          agent.config.model,
          `Fork of ${agent.sessionId.slice(0, 15)}`,
        );
        for (const m of copied) {
          agent.sessions.addMessage(newSid, m.role, m.content, m.tool_calls);
        }
        agent.sessionId = newSid;
        agent.messages = copied;
        setUsageTick((n) => n + 1);
        appendScrollback({
          kind: "toast",
          id: makeId("fork"),
          message: `Forked into new session ${newSid} (${copied.length} messages)`,
          toastKind: "success",
        });
        return true;
      }

      if (cmd === "/export") {
        try {
          const rel = arg || `session-${agent.sessionId}.md`;
          const outPath = resolveProjectPath(rel, agent.config.projectDir, agent.config.cwd, true);
          const lines = [
            `# OpenAgent Session \`${agent.sessionId}\``,
            `- Project: \`${agent.config.projectDir}\``,
            `- Model: \`${agent.config.model}\``,
            "",
          ];
          for (const m of agent.messages) {
            lines.push(`## ${m.role.toUpperCase()}\n\n${redactSecrets(m.content)}\n`);
          }
          fs.mkdirSync(path.dirname(outPath), { recursive: true });
          fs.writeFileSync(outPath, lines.join("\n"), "utf8");
          appendScrollback({
            kind: "toast",
            id: makeId("export"),
            message: `Exported session to ${outPath}`,
            toastKind: "success",
          });
        } catch (err) {
          appendScrollback({
            kind: "toast",
            id: makeId("export-err"),
            message: `Export failed: ${err instanceof Error ? err.message : String(err)}`,
            toastKind: "error",
          });
        }
        return true;
      }

      if (cmd === "/memory") {
        const tokens = arg ? arg.split(/\s+/) : [];
        const sub = (tokens[0] ?? "").toLowerCase();
        if (!sub || sub === "view") {
          const rawMem = agent.memory.readAllRaw();
          appendScrollback(
            { kind: "textbox", id: makeId("mem-u"), title: "Memory: user", body: rawMem.user.trim() },
            { kind: "textbox", id: makeId("mem-g"), title: "Memory: global", body: rawMem.global.trim() },
            { kind: "textbox", id: makeId("mem-p"), title: "Memory: project", body: rawMem.project.trim() },
            {
              kind: "text",
              id: makeId("mem-hint"),
              text:
                "Edit: /memory save <user|memory|project> <text> | /memory edit <target> <old> => <new> | " +
                "/memory delete <target> <match> | /memory pending | /memory approve <id|all> | " +
                "/memory reject <id|all> | /memory approval on|off",
              tone: "muted",
            },
          );
        } else if (sub === "pending") {
          const items = agent.memory.listPending();
          if (items.length === 0) {
            appendScrollback({ kind: "text", id: makeId("mem-pend-0"), text: "No pending memory writes.", tone: "muted" });
          } else {
            const body = items
              .map((item) => {
                const marker = item.origin === "background" ? " [auto]" : "";
                const previews = item.previews.length > 0 ? `\n  ${item.previews.join("\n  ")}` : "";
                return `${item.id} [${item.target}]${marker} ${item.origin} ${item.createdAt}${previews}`;
              })
              .join("\n\n");
            appendScrollback({
              kind: "textbox",
              id: makeId("mem-pend"),
              title: `Pending memory writes (${items.length})`,
              body,
            });
          }
        } else if (sub === "approve") {
          const targetId = (tokens[1] ?? "").trim();
          if (!targetId) {
            appendScrollback({
              kind: "text",
              id: makeId("mem-appr-u"),
              text: "Usage: /memory approve <id|all>",
              tone: "warning",
            });
          } else {
            const results = agent.memory.approvePending(targetId);
            const body = results.map((r) => `${r.ok ? "✔" : "✘"} ${r.id}: ${r.message}`).join("\n");
            appendScrollback({
              kind: "text",
              id: makeId("mem-appr"),
              text: body,
              tone: results.every((r) => r.ok) ? "default" : "warning",
            });
          }
        } else if (sub === "reject") {
          const targetId = (tokens[1] ?? "").trim();
          if (!targetId) {
            appendScrollback({
              kind: "text",
              id: makeId("mem-rej-u"),
              text: "Usage: /memory reject <id|all>",
              tone: "warning",
            });
          } else {
            const count = agent.memory.rejectPending(targetId);
            appendScrollback({
              kind: "toast",
              id: makeId("mem-rej"),
              message: count > 0 ? `Rejected ${count} pending memory write(s).` : "No matching pending memory writes.",
              toastKind: count > 0 ? "success" : "warning",
            });
          }
        } else if (sub === "approval") {
          const value = (tokens[1] ?? "").toLowerCase();
          if (value !== "on" && value !== "off") {
            appendScrollback({
              kind: "text",
              id: makeId("mem-approval-status"),
              text: `Write approval is ${agent.config.memory.write_approval ? "on" : "off"}. Usage: /memory approval on|off`,
              tone: "muted",
            });
          } else {
            const enabled = value === "on";
            agent.config.memory.write_approval = enabled;
            try {
              saveMemorySettings({ write_approval: enabled });
              appendScrollback({
                kind: "toast",
                id: makeId("mem-approval"),
                message: `Memory write approval ${enabled ? "enabled" : "disabled"}.`,
                toastKind: "success",
              });
            } catch (err) {
              appendScrollback({
                kind: "toast",
                id: makeId("mem-approval-err"),
                message: `Could not save memory approval: ${err instanceof Error ? err.message : String(err)}`,
                toastKind: "error",
              });
            }
          }
        } else if (sub === "save" && tokens.length >= 3) {
          const target = tokens[1]!;
          const text = arg.slice(arg.indexOf(target) + target.length).trim();
          const [, msg] = agent.memory.save(target, text, { writeApproval: agent.config.memory.write_approval });
          appendScrollback({ kind: "text", id: makeId("mem-s"), text: msg });
        } else if (sub === "delete" && tokens.length >= 3) {
          const target = tokens[1]!;
          const matchText = arg.slice(arg.indexOf(target) + target.length).trim();
          const [, msg] = agent.memory.delete(target, matchText, {
            writeApproval: agent.config.memory.write_approval,
          });
          appendScrollback({ kind: "text", id: makeId("mem-d"), text: msg });
        } else if (sub === "edit" && tokens.length >= 3 && arg.includes("=>")) {
          const target = tokens[1]!;
          const rest = arg.slice(arg.indexOf(target) + target.length).trim();
          const arrowIdx = rest.indexOf("=>");
          const oldT = rest.slice(0, arrowIdx).trim();
          const newT = rest.slice(arrowIdx + 2).trim();
          const [, msg] = agent.memory.patch(target, oldT, newT, {
            writeApproval: agent.config.memory.write_approval,
          });
          appendScrollback({ kind: "text", id: makeId("mem-e"), text: msg });
        } else {
          appendScrollback({
            kind: "text",
            id: makeId("mem-usage"),
            text:
              "Usage: /memory [view | save <target> <text> | edit <target> <span> => <new> | delete <target> <match> | " +
              "pending | approve <id|all> | reject <id|all> | approval on|off]",
            tone: "warning",
          });
        }
        return true;
      }

      if (cmd === "/forget") {
        if (!arg) {
          appendScrollback({ kind: "text", id: makeId("fgt-u"), text: "Usage: /forget <topic>", tone: "warning" });
        } else {
          const count = agent.memory.forget(arg);
          appendScrollback({
            kind: "toast",
            id: makeId("fgt"),
            message: `Removed ${count} matching memory entries.`,
            toastKind: "success",
          });
        }
        return true;
      }

      if (cmd === "/sessions") {
        const rows = arg
          ? agent.sessions.searchSessions(arg, undefined, 15)
          : agent.sessions.listSessions(undefined, 15);
        appendScrollback({ kind: "sessions", id: makeId("sess"), rows });
        return true;
      }

      if (cmd === "/resume") {
        let targetId = arg;
        if (!targetId) {
          const rows = agent.sessions.listSessions(undefined, 12);
          if (rows.length === 0) {
            appendScrollback({ kind: "text", id: makeId("res-none"), text: "No saved sessions found.", tone: "warning" });
            return true;
          }
          const picked = await pickOption(
            "Select Session to Resume",
            rows.map((r) => ({
              id: r.id,
              label: `${r.id}  ${r.title || "(untitled)"}  (${r.updated_at})`,
            })),
            true,
          );
          if (!picked) {
            appendScrollback({ kind: "sessions", id: makeId("res-tbl"), rows });
            return true;
          }
          targetId = picked;
        }
        const loaded = loadResumeSession(agent.sessions, agent.config.projHash, false, targetId);
        if (!loaded.sessionId) {
          appendScrollback({
            kind: "text",
            id: makeId("res-err"),
            text: `Session '${targetId}' not found.`,
            tone: "error",
          });
        } else {
          agent.sessionId = loaded.sessionId;
          agent.messages = loaded.messages;
          setUsageTick((n) => n + 1);
          appendScrollback({
            kind: "toast",
            id: makeId("res-ok"),
            message: `Resumed session ${loaded.sessionId} (${loaded.messages.length} messages)`,
            toastKind: "success",
          });
        }
        return true;
      }

      if (cmd === "/undo") {
        const [ok, msg] = agent.undo.undo();
        appendScrollback({ kind: "toast", id: makeId("undo"), message: msg, toastKind: ok ? "success" : "info" });
        return true;
      }

      if (cmd === "/redo") {
        const [ok, msg] = agent.undo.redo();
        appendScrollback({ kind: "toast", id: makeId("redo"), message: msg, toastKind: ok ? "success" : "info" });
        return true;
      }

      if (cmd === "/init") {
        const target = path.join(agent.config.projectDir, "AGENTS.md");
        let content = "";
        if (agent.llm) {
          setIsBusy(true);
          setSpinnerVerb("Scanning repository for AGENTS.md...");
          turnStartRef.current = Date.now();
          setTurnStartMs(turnStartRef.current);
          try {
            const summary = scanRepoSummary(agent.config.projectDir);
            const resp = await agent.llm.chat({
              model: agent.config.model,
              system: "Write a concise, practical AGENTS.md for coding agents working in this repository.",
              messages: [{ role: "user", content: `Generate AGENTS.md from this repo scan:\n${summary}` }],
              tools: [],
              stream: false,
            });
            content = (resp.text || "").trim();
          } catch {
            content = "";
          } finally {
            setIsBusy(false);
          }
        }
        if (!content) {
          content = generateFallbackAgentsMd(agent.config.projectDir);
        }
        try {
          fs.writeFileSync(target, content + "\n", "utf8");
          appendScrollback({ kind: "toast", id: makeId("init"), message: `Generated ${target}`, toastKind: "success" });
        } catch (err) {
          appendScrollback({
            kind: "toast",
            id: makeId("init-err"),
            message: `Failed to write ${target}: ${err instanceof Error ? err.message : String(err)}`,
            toastKind: "error",
          });
        }
        return true;
      }

      if (cmd === "/skills") {
        if (agent.skills.size === 0) {
          appendScrollback({
            kind: "text",
            id: makeId("sk-none"),
            text: "No skills found in ~/.openagent/skills or ./.openagent/skills.",
          });
        } else {
          appendScrollback({
            kind: "kv",
            id: makeId("skills"),
            title: "Discovered Skills",
            rows: Array.from(agent.skills.values()).map((s) => [`/${s.name}`, `${s.description} (${s.path})`]),
          });
        }
        return true;
      }

      if (cmd === "/mcp") {
        if (agent.mcp.servers.size === 0 && agent.mcp.errors.size === 0) {
          appendScrollback({
            kind: "text",
            id: makeId("mcp-none"),
            text: "No MCP servers configured in config.toml.",
          });
        } else {
          const rows: Array<readonly [string, string]> = [];
          for (const name of agent.mcp.servers.keys()) {
            const tools = Array.from(agent.mcp.tools.values())
              .filter((t) => t.server === name)
              .map((t) => t.name);
            rows.push([name, `${tools.length} tools (${tools.join(", ")})`]);
          }
          for (const [name, err] of agent.mcp.errors.entries()) {
            rows.push([name, `error: ${err}`]);
          }
          appendScrollback({ kind: "kv", id: makeId("mcp"), title: "MCP Servers", rows });
        }
        return true;
      }

      if (cmd === "/cost" || cmd === "/usage") {
        const u = agent.usage;
        const totalTok = u.inputTokens + u.outputTokens + u.thoughtTokens;
        const ctxPct = Math.min(100, Math.floor(((u.lastContextTokens || totalTok) * 100) / Math.max(1, agent.config.contextLimit)));
        if (cmd === "/cost") {
          appendScrollback({
            kind: "text",
            id: makeId("cost"),
            text: `Turns: ${u.turns} | Input: ${u.inputTokens} | Output: ${u.outputTokens} | Thought: ${u.thoughtTokens} | Est. cost: $${u.estimatedCostUsd.toFixed(4)}`,
          });
        } else {
          appendScrollback({
            kind: "kv",
            id: makeId("usage"),
            title: "Usage & Cost",
            rows: [
              ["Model", agent.config.model],
              ["Turns", String(u.turns)],
              ["Context Usage", `~${u.lastContextTokens} / ${agent.config.contextLimit} (${ctxPct}%)`],
              ["Input Tokens", u.inputTokens.toLocaleString()],
              ["Output Tokens", u.outputTokens.toLocaleString()],
              ["Thought Tokens", u.thoughtTokens.toLocaleString()],
              ["Est. Cost", `$${u.estimatedCostUsd.toFixed(4)}`],
            ],
          });
        }
        return true;
      }

      const skillKey = cmd.replace(/^\//, "");
      const skill = agent.skills.get(skillKey);
      if (skill) {
        const prompt = `[Skill: ${skill.name}]\n${skill.body}\n\n` + (arg ? `User request: ${arg}` : "Apply this skill.");
        appendScrollback({ kind: "toast", id: makeId("sk-run"), message: `Running skill /${skill.name}...`, toastKind: "info" });
        await runAgentTurn(prompt);
        return true;
      }

      return false;
    },
    [
      agent,
      appendScrollback,
      openProviderWizard,
      performExit,
      pickOption,
      refreshProvider,
      runAgentTurn,
      showThinking,
      themeName,
    ],
  );

  // Active Ctrl+C listener while agent turn is busy (without an open modal)
  useInput(
    (input, key) => {
      if (key.ctrl && input === "c") {
        agent.cancelCurrentTurn();
      }
    },
    { isActive: isBusy && !overlay },
  );

  const handleCtrlCIdle = useCallback(() => {
    const now = Date.now();
    if (now - lastInterruptAtRef.current <= 2000) {
      appendScrollback({ kind: "text", id: makeId("dbl-c"), text: "Double Ctrl+C - exiting.", tone: "muted" });
      void performExit(true);
      return;
    }
    lastInterruptAtRef.current = now;
    appendScrollback({
      kind: "text",
      id: makeId("hint-c"),
      text: "(Press Ctrl+C again within 2s, Ctrl+D, or /exit to quit)",
      tone: "muted",
    });
  }, [appendScrollback, performExit]);

  const handleToggleMode = useCallback(() => {
    const next: AgentMode = agent.config.mode === "BUILD" ? "PLAN" : "BUILD";
    agent.config.mode = next;
    setMode(next);
  }, [agent]);

  const handleSubmit = useCallback(
    async (rawInput: string, shellMode: boolean, pastedChunks: Record<string, string>) => {
      const text = rawInput.trim();
      if (!text) return;
      lastInterruptAtRef.current = 0;

      appendScrollback({
        kind: "user",
        id: makeId("user"),
        text,
        mode: agent.config.mode,
        shell: shellMode || text.startsWith("!"),
      });

      if (shellMode && !text.startsWith("/")) {
        await runShellShortcut(text);
        return;
      }
      if (text.startsWith("!")) {
        await runShellShortcut(text.slice(1));
        return;
      }
      if (text.startsWith("/")) {
        const handled = await handleSlash(text);
        if (handled) return;
        const cmd = (text.split(/\s+/, 1)[0] ?? text).toLowerCase();
        appendScrollback({
          kind: "toast",
          id: makeId("unknown-cmd"),
          message: `Unknown command '${cmd}'. Type /help or press Ctrl+P for available commands.`,
          toastKind: "warning",
        });
        return;
      }

      const expanded = expandPromptReferences(text, pastedChunks, agent.config.projectDir);
      let subMatch: readonly [string, string] | undefined;
      if (expanded.startsWith("@")) {
        const spaceIdx = expanded.indexOf(" ");
        if (spaceIdx > 1) {
          const head = expanded.slice(1, spaceIdx).toLowerCase();
          const rest = expanded.slice(spaceIdx + 1).trim();
          const known = new Set(["explore", "plan", "general", ...Object.keys(agent.config.agents)]);
          if (known.has(head) && rest) {
            subMatch = [head, rest];
          }
        }
      }
      await runAgentTurn(expanded, subMatch);
    },
    [agent, appendScrollback, handleSlash, runAgentTurn, runShellShortcut],
  );

  const usedTokens =
    agent.usage.lastContextTokens ||
    agent.usage.inputTokens + agent.usage.outputTokens + agent.usage.thoughtTokens + usageTick * 0;
  const limit = Math.max(1, agent.config.contextLimit);
  const pct = Math.min(100, Math.floor((usedTokens * 100) / limit));
  const tokensText = `${formatTok(usedTokens)}/${formatTok(limit)} (${pct}%)`;
  const costText = `$${agent.usage.estimatedCostUsd.toFixed(4)}`;

  return (
    <ThemeProvider theme={themeName} noColor={noColor} ascii={ascii}>
      <Static items={scrollback}>{(item) => <ScrollbackEntry key={item.id} item={item} />}</Static>

      <Box flexDirection="column" marginTop={1}>
        {isBusy && !overlay ? (
          <Box flexDirection="column">
            {thinkingText ? (
              <ThinkingView
                text={thinkingText}
                elapsedSec={Math.max(0, (Date.now() - turnStartMs) / 1000)}
                expanded={showThinking}
              />
            ) : null}
            {streamText ? <MarkdownView content={streamText} withRail={true} /> : null}
            <Box marginTop={streamText ? 1 : 0}>
              <Spinner
                verb={spinnerVerb}
                startedAtMs={turnStartMs}
                tokensCount={agent.usage.inputTokens + agent.usage.outputTokens + agent.usage.thoughtTokens}
              />
            </Box>
          </Box>
        ) : null}

        {overlay?.kind === "approval" ? (
          <ApprovalPrompt
            toolName={overlay.toolName}
            detail={overlay.detail}
            diffPreview={overlay.diffPreview}
            isActive={true}
            onResolve={overlay.resolve}
          />
        ) : null}

        {overlay?.kind === "picker" ? (
          <OptionPicker
            title={overlay.title}
            options={overlay.options}
            searchable={overlay.searchable}
            isActive={true}
            onSelect={overlay.resolve}
          />
        ) : null}

        {overlay?.kind === "provider" ? (
          <ProviderWizard isActive={true} onClose={overlay.resolve} />
        ) : null}

        <Box display={isBusy || overlay ? "none" : "flex"} width="100%">
          <Composer
            mode={mode}
            model={modelName}
            provider={agent.config.provider}
            tokensText={tokensText}
            costText={costText}
            projectName={path.basename(agent.config.projectDir)}
            approval={agent.config.approval}
            isActive={!isBusy && !overlay}
            extraCommands={Array.from(agent.skills.values()).map((s) => [`/${s.name}`, s.description] as const)}
            projectDir={agent.config.projectDir}
            agentNames={agentChoices(agent)}
            onToggleMode={handleToggleMode}
            onSubmit={(t, sh, chunks) => {
              void handleSubmit(t, sh, chunks);
            }}
            onSlashShortcut={(cmd) => {
              void handleSlash(cmd);
            }}
            onCtrlC={handleCtrlCIdle}
            onExit={() => {
              void performExit(false);
            }}
          />
        </Box>
      </Box>
    </ThemeProvider>
  );
};

const FirstRunWizardApp: React.FC<{
  readonly theme: ThemeName;
  readonly onDone: (result: ProviderWizardResult) => void;
}> = ({ theme, onDone }) => {
  const { exit } = useApp();
  return (
    <ThemeProvider theme={theme}>
      <ProviderWizard
        initialStep="preset"
        onClose={(result) => {
          onDone(result);
          exit();
        }}
      />
    </ThemeProvider>
  );
};

/** First TTY launch: drop into the preset picker instead of the readline prompt. */
async function runFirstRunWizard(cfg: Config): Promise<Config> {
  if (cfg.apiKey || cfg.profileId) return cfg;
  if (!providerNeedsKey(cfg.provider, cfg.baseUrl)) return cfg;
  if (!process.stdin.isTTY || !process.stdout.isTTY) return cfg;

  let outcome: ProviderWizardResult = { changed: false, message: "" };
  const app = render(
    <FirstRunWizardApp
      theme={cfg.theme}
      onDone={(result) => {
        outcome = result;
      }}
    />,
    { exitOnCtrlC: false },
  );
  await app.waitUntilExit();
  return outcome.changed ? loadConfig() : cfg;
}

export interface CliOptions {
  readonly prompt?: string;
  readonly format: string;
  readonly continue?: boolean;
  readonly resume?: string;
  readonly model?: string;
  readonly mode?: string;
  readonly approval?: string;
  readonly theme?: string;
  readonly debug?: boolean;
}

function emitJson(obj: HeadlessJsonEvent): void {
  process.stdout.write(JSON.stringify(obj) + "\n");
}

export async function runCli(argv = process.argv): Promise<number> {
  const program = new Command();
  program
    .name("openagent")
    .version(APP_VERSION, "-v, --version", "Print the OpenAgent version and exit.")
    .description("OpenAgent: terminal AI coding agent with persistent memory.")
    .option("-p, --prompt <text>", "Run a single headless prompt and exit.")
    .option("--format <format>", "Headless output format: text or json.", "text")
    .option("-c, --continue", "Continue the most recent session.")
    .option("-r, --resume <id>", "Resume a specific session ID.")
    .option("-m, --model <model>", "Override configured model.")
    .option("--mode <mode>", "Initial mode: BUILD or PLAN.")
    .option("--approval <level>", "Approval level: suggest, auto-edit, or full-auto.")
    .option("--theme <theme>", "UI theme: dark, light, or nord.")
    .option("-d, --debug", "Print debug diagnostics (or set OPENAGENT_DEBUG=1).");

  program.parse(argv);
  const opts = program.opts<CliOptions>();

  setDebug(Boolean(opts.debug));
  let cfg = loadConfig();
  if (opts.model) cfg.model = opts.model;
  if (opts.mode && (opts.mode.toUpperCase() === "BUILD" || opts.mode.toUpperCase() === "PLAN")) {
    cfg.mode = opts.mode.toUpperCase() as AgentMode;
  }
  if (opts.approval && ["suggest", "auto-edit", "full-auto"].includes(opts.approval.toLowerCase())) {
    cfg.approval = opts.approval.toLowerCase() as ApprovalLevel;
  }
  if (opts.theme && ["dark", "light", "nord"].includes(opts.theme.toLowerCase())) {
    cfg.theme = opts.theme.toLowerCase() as ThemeName;
  }

  const jsonMode = Boolean(opts.prompt && opts.format.toLowerCase() === "json");

  if (!opts.prompt && process.stdin.isTTY) {
    cfg = await runFirstRunWizard(cfg);
  }

  if (providerNeedsKey(cfg.provider, cfg.baseUrl) && !cfg.apiKey) {
    const msg = providerMissingKeyMessage(cfg.provider, cfg.baseUrl);
    if (jsonMode) {
      emitJson({ type: "error", error: "API key missing" });
    } else {
      process.stderr.write(`${msg}\n`);
    }
    if (opts.prompt) return 1;
  }

  let llm = null;
  try {
    llm = !providerNeedsKey(cfg.provider, cfg.baseUrl) || cfg.apiKey ? createProvider(cfg) : null;
  } catch (err) {
    const errMsg = formatLlmError(err, cfg.model, cfg.provider);
    if (jsonMode) {
      emitJson({ type: "error", error: errMsg });
    } else {
      process.stderr.write(`Error: ${errMsg}\n`);
    }
    return 1;
  }

  const preStore = new SessionStore();
  const resumed = loadResumeSession(preStore, cfg.projHash, Boolean(opts.continue), opts.resume);
  preStore.close();

  const agent = new OpenAgent(cfg, llm, {
    sessionId: resumed.sessionId,
    resumeMessages: resumed.messages,
  });
  await agent.connectMcp();

  if (opts.prompt) {
    let succeeded = false;
    agent.toolCtx.confirmFn = () => true;
    if (jsonMode) {
      agent.toolCtx.onToolEvent = (ev) => {
        if (ev.kind === "end") {
          emitJson({
            type: "tool",
            phase: "end",
            name: ev.name,
            args: ev.args,
            result: ev.result.slice(0, 500),
          });
        }
      };
    }

    try {
      debugLog(`Headless prompt start (session=${agent.sessionId}, format=${opts.format})`);
      const reply = await agent.runTurn(opts.prompt, {
        onChunk: (c) => {
          if (jsonMode) emitJson({ type: "chunk", text: c });
          else process.stdout.write(c);
        },
        onStatus: (msg) => {
          if (jsonMode) emitJson({ type: "status", message: msg });
          else process.stderr.write(`${msg}\n`);
        },
      });
      if (jsonMode) {
        emitJson({
          type: "result",
          session_id: agent.sessionId,
          text: reply,
          usage: {
            input_tokens: agent.usage.inputTokens,
            output_tokens: agent.usage.outputTokens,
            thought_tokens: agent.usage.thoughtTokens,
            estimated_cost_usd: Number(agent.usage.estimatedCostUsd.toFixed(6)),
          },
        });
      } else {
        process.stdout.write("\n");
      }
      succeeded = true;
      return 0;
    } catch (err) {
      const errMsg = formatLlmError(err, agent.config.model, agent.config.provider);
      if (jsonMode) emitJson({ type: "error", error: errMsg });
      else process.stderr.write(`\nError: ${errMsg}\n`);
      return 1;
    } finally {
      await agent.close(succeeded);
    }
  }

  const instance = render(<OpenAgentApp agent={agent} initialTheme={cfg.theme} />, {
    exitOnCtrlC: false,
  });
  await instance.waitUntilExit();
  return 0;
}

function isMainEntry(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  if (entry.includes("~BUN") || import.meta.url.includes("%7EBUN") || import.meta.url.includes("~BUN")) {
    return true;
  }
  try {
    return import.meta.url === pathToFileURL(fs.realpathSync(entry)).href;
  } catch {
    return false;
  }
}

if (isMainEntry()) {
  runCli().then(
    (code) => {
      if (code !== 0) process.exitCode = code;
    },
    (err: unknown) => {
      process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
      process.exitCode = 1;
    },
  );
}
