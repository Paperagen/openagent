import { type Config, createConfig, debugLog, memoryLimitsFromConfig } from "./config.js";
import { loadAgentsMd } from "./instructions.js";
import { type BaseLLM, estimateTokens, LLMInterruptedError, type StreamCallback } from "./llm.js";
import { MCPManager } from "./mcpClient.js";
import { MemoryStore, runMemoryReview, type MemoryReviewResult } from "./memory.js";
import { type ConfirmFn, redactSecrets } from "./safety.js";
import { SessionStore } from "./sessions.js";
import { type Skill, discoverSkills, renderSkillsIndex } from "./skills.js";
import { type ToolContext, createToolContext, dispatchToolCalls, getToolSchemas } from "./tools.js";
import type { ChatMessage, SessionId, TodoItem, ToolCall, ToolEvent } from "./types.js";
import { UndoManager } from "./undo.js";

export class UsageStats {
  inputTokens = 0;
  outputTokens = 0;
  thoughtTokens = 0;
  turns = 0;
  lastContextTokens = 0;
  lastTurnDuration = 0;

  get estimatedCostUsd(): number {
    return (this.inputTokens * 0.5 + (this.outputTokens + this.thoughtTokens) * 2.0) / 1_000_000;
  }
}

function fallbackSessionSummary(messages: ReadonlyArray<ChatMessage>): string {
  let lastUser = "";
  let lastAssistant = "";
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i]!;
    const content = redactSecrets((m.content || "").trim());
    if (!content) continue;
    if (m.role === "assistant" && !lastAssistant) {
      lastAssistant = content.replace(/\n/g, " ").slice(0, 180);
    } else if (m.role === "user" && !lastUser && !content.startsWith("[COMPACTED")) {
      lastUser = content.replace(/\n/g, " ").slice(0, 140);
    }
    if (lastUser && lastAssistant) break;
  }
  if (lastUser && lastAssistant) return `Last asked: '${lastUser}'. Outcome: ${lastAssistant}`;
  if (lastUser) return `Last asked: '${lastUser}'.`;
  return "";
}

export function splitCompactionBoundary(
  messages: ReadonlyArray<ChatMessage>,
  keepRecent: number,
): [ChatMessage[], ChatMessage[]] {
  if (messages.length <= keepRecent) return [[], [...messages]];
  let cut = messages.length - keepRecent;
  while (cut > 0 && messages[cut]?.role === "tool") {
    cut -= 1;
  }
  return [messages.slice(0, cut), messages.slice(cut)];
}

export async function compactMessages(
  messages: ReadonlyArray<ChatMessage>,
  llm: BaseLLM | null,
  model: string,
  keepRecent = 6,
): Promise<{ compacted: ChatMessage[]; before: number; after: number }> {
  const before = estimateTokens(messages);
  if (messages.length <= keepRecent) {
    return { compacted: [...messages], before, after: before };
  }

  const [oldPart, recentPart] = splitCompactionBoundary(messages, keepRecent);
  if (oldPart.length === 0) {
    return { compacted: [...messages], before, after: before };
  }

  const transcriptLines: string[] = [];
  for (const m of oldPart) {
    const role = m.role.toUpperCase();
    let content = redactSecrets(m.content || "");
    if (role === "TOOL" && content.length > 600) {
      content = `${content.slice(0, 400)}\n...[pruned]...`;
    } else if (content.length > 1200) {
      content = `${content.slice(0, 1000)}\n...[truncated]...`;
    }
    if (content) transcriptLines.push(`${role}: ${content}`);
  }

  let summaryText = "";
  if (llm && transcriptLines.length > 0) {
    try {
      const prompt =
        "Summarize the earlier part of this coding session concisely so work can continue seamlessly. " +
        "Include: user goals, files modified/created, key decisions, command/test results, and open TODOs.\n\n" +
        transcriptLines.slice(-40).join("\n");
      const resp = await llm.chat({
        model,
        system: "Summarize conversation history accurately and concisely.",
        messages: [{ role: "user", content: prompt }],
        tools: [],
        stream: false,
      });
      summaryText = (resp.text || "").trim();
    } catch {
      summaryText = "";
    }
  }

  if (!summaryText) {
    const bullets = transcriptLines.slice(0, 10).map((line) => line.slice(0, 180));
    summaryText = "Earlier session events:\n" + bullets.map((b) => `- ${b}`).join("\n");
  }

  const compacted: ChatMessage[] = [
    { role: "user", content: `[COMPACTED CONVERSATION SUMMARY]\n${redactSecrets(summaryText)}` },
    ...recentPart,
  ];
  const after = estimateTokens(compacted);
  return { compacted, before, after };
}

export interface OpenAgentOptions {
  readonly sessionId?: SessionId;
  readonly resumeMessages?: ChatMessage[];
  readonly confirmFn?: ConfirmFn;
  readonly onDiff?: (filePath: string, diff: string) => void;
  readonly onTodos?: (todos: TodoItem[]) => void;
  readonly onToolEvent?: (event: ToolEvent) => void;
  readonly onMemoryNotice?: (message: string) => void;
}

export interface RunTurnCallbacks {
  readonly onChunk?: StreamCallback;
  readonly onStatus?: (msg: string) => void;
  readonly onLlmWait?: () => void;
  readonly onThinking?: StreamCallback;
}

export class OpenAgent {
  readonly config: Config;
  llm: BaseLLM | null;
  readonly memory: MemoryStore;
  readonly sessions: SessionStore;
  readonly undo: UndoManager;
  readonly mcp: MCPManager;
  readonly skills: Map<string, Skill>;
  readonly usage = new UsageStats();
  messages: ChatMessage[];
  sessionId: SessionId;
  readonly toolCtx: ToolContext;
  onMemoryNotice?: (message: string) => void;

  private cancelController = new AbortController();
  private bgTail: Promise<void> = Promise.resolve();
  private pendingBgCount = 0;
  private readonly memorySnapshot: string;
  private readonly agentsMd: string;
  private readonly skillsIndex: string;

  constructor(config: Config, llm: BaseLLM | null, opts: OpenAgentOptions = {}) {
    this.config = config;
    this.llm = llm;
    this.memory = new MemoryStore(config.projectDir, undefined, memoryLimitsFromConfig(config.memory));
    this.sessions = new SessionStore();
    this.undo = new UndoManager(config.projectDir);
    this.mcp = new MCPManager();
    this.skills = discoverSkills(config.projectDir);
    this.messages = [...(opts.resumeMessages ?? [])];
    this.onMemoryNotice = opts.onMemoryNotice;

    this.sessionId =
      opts.sessionId ??
      this.sessions.createSession(config.projHash, config.projectDir, config.model);

    this.toolCtx = createToolContext({
      config: this.config,
      memory: this.memory,
      sessions: this.sessions,
      undo: this.undo,
      mcp: this.mcp,
      confirmFn: opts.confirmFn,
      onDiff: opts.onDiff,
      onTodos: opts.onTodos,
      onToolEvent: opts.onToolEvent,
      subagentRunner: (agentType, prompt) => this.runSubagent(agentType, prompt),
      allowSubagents: true,
    });

    this.memorySnapshot = this.memory.renderPromptSnapshot();
    this.agentsMd = loadAgentsMd(config.projectDir, config.cwd);
    this.skillsIndex = renderSkillsIndex(this.skills);
  }

  async connectMcp(): Promise<void> {
    if (Object.keys(this.config.mcpServers).length > 0) {
      await this.mcp.connectAll(this.config.mcpServers);
    }
  }

  cancelCurrentTurn(): void {
    this.cancelController.abort();
  }

  private enqueueBg(fn: () => Promise<void> | void): void {
    this.pendingBgCount += 1;
    this.bgTail = this.bgTail
      .then(async () => {
        try {
          await fn();
        } catch (err) {
          const name = err instanceof Error ? err.name : "Error";
          const msg = err instanceof Error ? err.message : String(err);
          debugLog(`Background task error: ${name}: ${msg}`);
        } finally {
          this.pendingBgCount = Math.max(0, this.pendingBgCount - 1);
        }
      });
  }

  async flushBg(timeoutMs = 2000): Promise<void> {
    if (this.pendingBgCount === 0) return;
    await Promise.race([
      this.bgTail,
      new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
    ]);
  }

  buildSystemPrompt(modeOverride?: string): string {
    const mode = (modeOverride ?? this.config.mode).toUpperCase();
    const parts = [
      "You are OpenAgent, a terminal AI coding agent built with TypeScript, React, and Ink.",
      "Capabilities & controls (for answering 'what are you / what can you do / how do I use you'): " +
        "you read, edit, and create files with pre-edit diff previews and LSP/syntax diagnostics; run shell commands " +
        "(or user `!` instant shell mode); resolve fuzzy `@file#start-end` mentions; delegate to `@explore`, `@plan`, " +
        "or `@general` subagents; switch `BUILD` (full tools) and `PLAN` (read-only) with `Tab`; roll back edits via " +
        "shadow-git (`/undo`, `/redo`); connect MCP servers and `SKILL.md` skills; and retain cross-session persistent " +
        "memory under `~/.openagent/`. Suggest `/init`, `/help`, `Ctrl+P`, or `@explore <question>` to new users.",
      `Project root: ${this.config.projectDir}`,
      `Working directory: ${this.config.cwd}`,
      `Current mode: ${mode}. ` +
        (mode === "PLAN"
          ? "PLAN mode is strictly read-only: explore, analyze, and propose plans without modifying files or running mutating commands."
          : "BUILD mode: read relevant files before editing, make clean minimal changes, and verify with tests/commands when appropriate."),
      "Memory guidance: Use the `memory` tool (target `user` for preferences, `memory` for global notes, `project` for this repo) " +
        "with batched add/patch/remove operations when you learn durable preferences, project stack/commands, architectural decisions, " +
        "or open TODOs. The cap is checked on the final batch, so remove/shorten and add in one call. Never store API keys, passwords, " +
        "or tokens. Use `session_search` (discovery/scroll/browse) for details from past sessions not shown in the memory snapshot.",
    ];
    if (this.memorySnapshot) parts.push(this.memorySnapshot);
    if (this.agentsMd) parts.push("=== PROJECT INSTRUCTIONS (AGENTS.md) ===\n" + this.agentsMd);
    if (this.skillsIndex) parts.push(this.skillsIndex);
    return parts.join("\n\n");
  }

  async runSubagent(agentType: string, prompt: string): Promise<string> {
    if (!this.llm) return "Error: no LLM configured.";
    const subType = agentType.toLowerCase().trim();
    const custom = this.config.agents[subType] ?? {};
    const readOnly = Boolean(custom.read_only ?? (subType === "explore" || subType === "plan")) || this.config.mode === "PLAN";
    const subModel = custom.model ?? this.config.model;
    const subMaxIter = custom.max_iterations ?? (readOnly ? 12 : 15);

    const subCfg = createConfig({
      provider: this.config.provider,
      model: subModel,
      apiKey: this.config.apiKey,
      baseUrl: this.config.baseUrl,
      profileId: this.config.profileId,
      apiFormat: this.config.apiFormat,
      headers: { ...this.config.headers },
      providerSource: this.config.providerSource,
      reasoning: this.config.reasoning,
      maxOutputTokens: this.config.maxOutputTokens,
      mode: readOnly ? "PLAN" : this.config.mode,
      approval: this.config.approval,
      maxIterations: subMaxIter,
      projectDir: this.config.projectDir,
      cwd: this.config.cwd,
      permissions: { ...this.config.permissions },
      lsp: { ...this.config.lsp },
      memory: { ...this.config.memory },
    });

    const subCtx = createToolContext({
      config: subCfg,
      memory: this.memory,
      sessions: this.sessions,
      undo: this.undo,
      mcp: this.mcp,
      confirmFn: this.toolCtx.confirmFn,
      allowSubagents: false,
    });

    const rolePrompt = (custom.prompt ?? "").trim();
    const sysPrompt =
      `You are a focused '${subType}' subagent working inside ${this.config.projectDir}. ` +
      (rolePrompt ? `${rolePrompt} ` : "") +
      "Complete the delegated task thoroughly and return a concise, factual summary of your findings/changes.";

    const subMsgs: ChatMessage[] = [{ role: "user", content: prompt }];
    const schemas = getToolSchemas(subCtx, readOnly);

    for (let i = 0; i < subCfg.maxIterations; i += 1) {
      const resp = await this.llm.chat({
        model: subCfg.model,
        system: sysPrompt,
        messages: subMsgs,
        tools: schemas,
        stream: false,
        cancelSignal: this.cancelController.signal,
      });
      this.usage.inputTokens += resp.inputTokens;
      this.usage.outputTokens += resp.outputTokens;
      this.usage.thoughtTokens += resp.thoughtTokens;

      if (resp.toolCalls.length === 0) {
        return resp.text || "(subagent returned empty response)";
      }

      subMsgs.push({
        role: "assistant",
        content: resp.text,
        tool_calls: resp.toolCalls,
        raw_parts: resp.rawParts,
      });

      const results = await dispatchToolCalls(
        resp.toolCalls.map((tc) => [tc.name, tc.args] as const),
        subCtx,
      );
      for (let k = 0; k < resp.toolCalls.length; k += 1) {
        const tc = resp.toolCalls[k]!;
        const res = results[k] ?? "";
        subMsgs.push({ role: "tool", tool_call_id: tc.id, name: tc.name, content: res });
      }
    }
    return "Subagent reached max iterations before finishing.";
  }

  async maybeAutoCompact(): Promise<{ compacted: boolean; before: number; after: number }> {
    const system = this.buildSystemPrompt();
    const est = estimateTokens(this.messages, system);
    this.usage.lastContextTokens = est;
    const limit = Math.floor(this.config.contextLimit * this.config.compactThreshold);
    if (est < limit) {
      return { compacted: false, before: est, after: est };
    }
    const { compacted, before, after } = await compactMessages(
      this.messages,
      this.llm,
      this.config.effectiveReviewModel,
    );
    this.messages = compacted;
    this.usage.lastContextTokens = after;
    return { compacted: true, before, after };
  }

  async compactNow(): Promise<{ before: number; after: number }> {
    const { compacted, before, after } = await compactMessages(
      this.messages,
      this.llm,
      this.config.effectiveReviewModel,
    );
    this.messages = compacted;
    this.usage.lastContextTokens = after;
    return { before, after };
  }

  async runTurn(userText: string, cbs: RunTurnCallbacks = {}): Promise<string> {
    if (!this.llm) {
      throw new Error("API key missing. Run setup or set GEMINI_API_KEY.");
    }

    const tTurn = performance.now();
    this.cancelController = new AbortController();
    this.messages.push({ role: "user", content: userText });

    const pendingRecords: Array<{ role: string; content: string; toolCalls?: ToolCall[] }> = [
      { role: "user", content: userText },
    ];
    this.usage.turns += 1;

    const readOnly = this.config.mode === "PLAN";
    let finalText = "";

    const statusAndWait = (msg: string): void => {
      cbs.onStatus?.(msg);
      cbs.onLlmWait?.();
    };

    try {
      for (let iteration = 1; iteration <= this.config.maxIterations; iteration += 1) {
        const { compacted, before, after } = await this.maybeAutoCompact();
        if (compacted) {
          cbs.onStatus?.(`Auto-compacted context (${before} -> ${after} est. tokens)`);
        }

        const system = this.buildSystemPrompt();
        const schemas = getToolSchemas(this.toolCtx, readOnly);

        cbs.onLlmWait?.();

        const resp = await this.llm.chat({
          model: this.config.model,
          system,
          messages: this.messages,
          tools: schemas,
          stream: true,
          onChunk: cbs.onChunk,
          onStatus: cbs.onStatus ? statusAndWait : undefined,
          onThinking: cbs.onThinking,
          cancelSignal: this.cancelController.signal,
        });

        this.usage.inputTokens += resp.inputTokens;
        this.usage.outputTokens += resp.outputTokens;
        this.usage.thoughtTokens += resp.thoughtTokens;
        this.usage.lastContextTokens = resp.inputTokens || estimateTokens(this.messages, system);

        this.messages.push({
          role: "assistant",
          content: resp.text,
          tool_calls: resp.toolCalls,
          raw_parts: resp.rawParts,
          ...(resp.reasoningContent ? { reasoning_content: resp.reasoningContent } : {}),
        });
        pendingRecords.push({
          role: "assistant",
          content: resp.text,
          toolCalls: resp.toolCalls.length > 0 ? resp.toolCalls : undefined,
        });

        if (resp.toolCalls.length === 0) {
          finalText = resp.text;
          break;
        }

        const results = await dispatchToolCalls(
          resp.toolCalls.map((tc) => [tc.name, tc.args] as const),
          this.toolCtx,
        );
        for (let k = 0; k < resp.toolCalls.length; k += 1) {
          const tc = resp.toolCalls[k]!;
          const result = results[k] ?? "";
          this.messages.push({
            role: "tool",
            tool_call_id: tc.id,
            name: tc.name,
            content: result,
          });
          pendingRecords.push({
            role: "tool",
            content: `[${tc.name}] ${result}`,
          });
        }

        if (iteration === this.config.maxIterations) {
          finalText = resp.text || `[Stopped after reaching max_iterations=${this.config.maxIterations}]`;
        }
      }
    } finally {
      this.usage.lastTurnDuration = (performance.now() - tTurn) / 1000;
      const recordsCopy = [...pendingRecords];
      const snapshotMsgs = [...this.messages];
      const sid = this.sessionId;

      this.enqueueBg(() => {
        for (const rec of recordsCopy) {
          this.sessions.addMessage(sid, rec.role, rec.content, rec.toolCalls);
        }
        const fallback = fallbackSessionSummary(snapshotMsgs);
        if (fallback) {
          this.memory.setLastSessionSummary(fallback);
          this.sessions.updateSessionSummary(sid, fallback);
        }
        debugLog(`Background saved ${recordsCopy.length} messages to session ${sid}`);
      });
    }

    // Periodic background memory curation (strictly async, never blocks prompt).
    if (
      this.llm &&
      this.config.memory.review_enabled &&
      this.usage.turns > 0 &&
      this.usage.turns % this.config.memory.review_interval_turns === 0
    ) {
      const snapshotMsgs = [...this.messages];
      const llmRef = this.llm;
      const reviewModel = this.config.effectiveReviewModel;
      const sid = this.sessionId;
      this.enqueueBg(async () => {
        const result = await runMemoryReview(llmRef, reviewModel, snapshotMsgs, this.memory, this.sessions, sid, {
          digest: reviewModel !== this.config.model,
          maxInputTokens: this.config.memory.review_max_input_tokens,
        });
        this.notifyMemory(result);
      });
    }

    return finalText;
  }

  private notifyMemory(result: MemoryReviewResult): void {
    const mode = this.config.memory.notifications;
    if (mode === "off" || !this.onMemoryNotice) return;
    if (result.saved === 0 && result.staged === 0) return;
    if (result.staged > 0) {
      const savedPart = result.saved > 0 ? `${result.saved} applied, ` : "";
      this.onMemoryNotice(`💾 Memory ${savedPart}${result.staged} staged — /memory pending`);
      return;
    }
    if (mode === "verbose") {
      const preview = result.previews[0] ?? `${result.saved} memory update(s)`;
      this.onMemoryNotice(`💾 Memory ➕ ${preview}`);
    } else {
      this.onMemoryNotice("💾 Memory updated");
    }
  }

  async close(runFinalReview = true): Promise<void> {
    try {
      await this.flushBg(2000);
      if (runFinalReview && this.llm && this.messages.length > 0 && this.config.memory.review_enabled) {
        const snapshot = [...this.messages];
        const llmRef = this.llm;
        const reviewModel = this.config.effectiveReviewModel;
        const sid = this.sessionId;
        this.enqueueBg(async () => {
          const result = await runMemoryReview(llmRef, reviewModel, snapshot, this.memory, this.sessions, sid, {
            digest: reviewModel !== this.config.model,
            maxInputTokens: this.config.memory.review_max_input_tokens,
          });
          this.notifyMemory(result);
        });
        await this.flushBg(4000);
      }
    } catch (err) {
      if (!(err instanceof LLMInterruptedError)) {
        // Ignore close errors
      }
    } finally {
      await this.mcp.closeAll();
      this.sessions.close();
    }
  }
}
