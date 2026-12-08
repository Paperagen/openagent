import { GoogleGenAI, type Interactions } from "@google/genai";
import OpenAI from "openai";
import { z } from "zod";
import { type Config, debugLog } from "./config.js";
import type { ChatMessage, LLMResponse, ToolCall, ToolSchema } from "./types.js";

export const REQUEST_TIMEOUT_SECONDS = 30.0;
export const REQUEST_TIMEOUT_MS = 30_000;

export class LLMTimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TimeoutError";
  }
}

export class LLMInterruptedError extends Error {
  constructor(message = "Interrupted") {
    super(message);
    this.name = "KeyboardInterrupt";
  }
}

export type StreamCallback = (chunk: string) => void;
export type StatusCallback = (status: string) => void;

export interface ChatOptions {
  readonly model: string;
  readonly system: string;
  readonly messages: ChatMessage[];
  readonly tools: readonly ToolSchema[];
  readonly stream?: boolean;
  readonly onChunk?: StreamCallback;
  readonly onStatus?: StatusCallback;
  readonly onThinking?: StreamCallback;
  readonly cancelSignal?: AbortSignal;
}

export interface BaseLLM {
  chat(opts: ChatOptions): Promise<LLMResponse>;
}

export function estimateTokens(messages: ReadonlyArray<ChatMessage>, system = ""): number {
  let totalChars = system.length;
  for (const m of messages) {
    totalChars += (m.content || "").length;
    if (m.tool_calls) {
      for (const tc of m.tool_calls) {
        totalChars += JSON.stringify(tc).length;
      }
    }
  }
  return Math.max(1, Math.floor(totalChars / 4));
}

export function isRetryable(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  const fatals = [
    "limit: 0",
    "free tier",
    "not_found",
    "404",
    "401",
    "403",
    "api_key_invalid",
    "invalid_request",
    "400",
  ];
  if (fatals.some((f) => msg.includes(f))) return false;
  const retryTokens = [
    "429",
    "rate",
    "quota",
    "500",
    "502",
    "503",
    "504",
    "timeout",
    "timed out",
    "temporarily",
    "connection",
    "unavailable",
  ];
  return retryTokens.some((tok) => msg.includes(tok));
}

function retryReason(err: unknown): string {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  if (msg.includes("429") || msg.includes("rate") || msg.includes("quota")) return "Rate limited";
  if (msg.includes("503") || msg.includes("unavailable")) return "Model overloaded (503)";
  if (err instanceof LLMTimeoutError || msg.includes("timeout") || msg.includes("timed out") || msg.includes("504")) {
    return "Timed out";
  }
  return "Temporary network error";
}

export function formatLlmError(err: unknown, model = ""): string {
  const msg = err instanceof Error ? err.message : String(err);
  const low = msg.toLowerCase();
  if (low.includes("missing gemini_api_key") || low.includes("api key missing")) {
    return "API key missing. Set GEMINI_API_KEY in your environment, .env, or ~/.openagent/config.toml (get one at https://aistudio.google.com/apikey).";
  }
  if (
    low.includes("api_key_invalid") ||
    low.includes("401") ||
    low.includes("403") ||
    low.includes("unauthorized") ||
    low.includes("permission_denied")
  ) {
    return "API key invalid or unauthorized. Check GEMINI_API_KEY / your provider key in ~/.openagent/config.toml.";
  }
  if (low.includes("404") || low.includes("not_found") || low.includes("model not found")) {
    const hint = model ? " Try /model gemini-3.5-flash-lite." : "";
    return `Model not found: '${model}'.${hint}`;
  }
  if (low.includes("limit: 0") || low.includes("free tier")) {
    return `Model '${model}' requires a paid plan (Free Tier limit: 0). Switch with /model gemini-3.5-flash-lite.`;
  }
  if (low.includes("429") || low.includes("resource_exhausted") || low.includes("quota")) {
    return `Rate limited or quota exceeded for '${model}'. Wait a moment or switch with /model gemini-3.5-flash-lite.`;
  }
  if (low.includes("503") || low.includes("unavailable")) {
    return `Model '${model}' is currently overloaded (503 UNAVAILABLE). Try again or switch with /model gemini-3.5-flash-lite.`;
  }
  if (err instanceof LLMTimeoutError || low.includes("timeout") || low.includes("timed out") || low.includes("504")) {
    return `Request timed out after ${Math.floor(REQUEST_TIMEOUT_SECONDS)}s waiting for '${model}'.`;
  }
  const errType = err instanceof Error ? err.name : "Error";
  return `${errType}: ${msg}`;
}

async function sleepWithCancel(seconds: number, cancelSignal?: AbortSignal): Promise<void> {
  if (cancelSignal?.aborted) throw new LLMInterruptedError();
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      cancelSignal?.removeEventListener("abort", onAbort);
      resolve();
    }, seconds * 1000);
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new LLMInterruptedError());
    };
    cancelSignal?.addEventListener("abort", onAbort, { once: true });
  });
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function cleanSchemaForGemini(schema: Record<string, unknown>): Record<string, unknown> {
  const allowed = new Set(["type", "description", "properties", "required", "items", "enum"]);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(schema)) {
    if (!allowed.has(k)) continue;
    if (k === "properties" && isPlainObject(v)) {
      const cleanedProps: Record<string, unknown> = {};
      for (const [pk, pv] of Object.entries(v)) {
        if (isPlainObject(pv)) {
          cleanedProps[pk] = cleanSchemaForGemini(pv);
        }
      }
      out[k] = cleanedProps;
    } else if (k === "items" && isPlainObject(v)) {
      out[k] = cleanSchemaForGemini(v);
    } else {
      out[k] = v;
    }
  }
  if (!("type" in out)) {
    out.type = "object";
  }
  return out;
}

export async function runWithDeadlineAndCancel<T>(
  produce: (signal: AbortSignal) => AsyncIterable<T> | Promise<AsyncIterable<T> | T> | T,
  onItem: (item: T) => boolean,
  opts: {
    timeoutSec?: number;
    cancelSignal?: AbortSignal;
    abortCb?: () => void;
  } = {},
): Promise<void> {
  const timeoutSec = opts.timeoutSec ?? REQUEST_TIMEOUT_SECONDS;
  const stallTimeoutMs = Math.max(timeoutSec * 2000, 60_000);
  const controller = new AbortController();
  let gotFirst = false;

  const triggerAbort = (): void => {
    if (!controller.signal.aborted) {
      controller.abort();
      opts.abortCb?.();
    }
  };

  if (opts.cancelSignal?.aborted) {
    triggerAbort();
    throw new LLMInterruptedError();
  }

  const onExternalAbort = (): void => {
    triggerAbort();
  };
  opts.cancelSignal?.addEventListener("abort", onExternalAbort, { once: true });

  const nextWithDeadline = async <R>(promise: Promise<R>, deadlineMs: number, timeoutMessage: string): Promise<R> => {
    if (opts.cancelSignal?.aborted) {
      triggerAbort();
      throw new LLMInterruptedError();
    }
    return new Promise<R>((resolve, reject) => {
      const timer = setTimeout(() => {
        triggerAbort();
        reject(new LLMTimeoutError(timeoutMessage));
      }, deadlineMs);
      const onCancel = (): void => {
        clearTimeout(timer);
        triggerAbort();
        reject(new LLMInterruptedError());
      };
      opts.cancelSignal?.addEventListener("abort", onCancel, { once: true });
      promise.then(
        (val) => {
          clearTimeout(timer);
          opts.cancelSignal?.removeEventListener("abort", onCancel);
          resolve(val);
        },
        (err: unknown) => {
          clearTimeout(timer);
          opts.cancelSignal?.removeEventListener("abort", onCancel);
          if (opts.cancelSignal?.aborted) {
            reject(new LLMInterruptedError());
          } else {
            reject(err);
          }
        },
      );
    });
  };

  try {
    const produced = await nextWithDeadline(
      Promise.resolve(produce(controller.signal)),
      timeoutSec * 1000,
      `Timed out after ${Math.floor(timeoutSec)}s waiting for first token.`,
    );

    const isAsyncIterable = (val: unknown): val is AsyncIterable<T> =>
      typeof val === "object" && val !== null && Symbol.asyncIterator in val;

    if (!isAsyncIterable(produced)) {
      onItem(produced);
      return;
    }

    const iterator = produced[Symbol.asyncIterator]();
    while (true) {
      const ms = gotFirst ? stallTimeoutMs : timeoutSec * 1000;
      const msg = gotFirst
        ? `Stream stalled for over ${Math.floor(stallTimeoutMs / 1000)}s.`
        : `Timed out after ${Math.floor(timeoutSec)}s waiting for first token.`;
      const step = await nextWithDeadline(iterator.next(), ms, msg);
      if (step.done) break;
      if (onItem(step.value)) {
        gotFirst = true;
      }
    }
  } finally {
    opts.cancelSignal?.removeEventListener("abort", onExternalAbort);
  }
}

export function messagesToInteractionSteps(messages: ReadonlyArray<ChatMessage>): Interactions.Step[] {
  const steps: Interactions.Step[] = [];
  let i = 0;
  while (i < messages.length) {
    const m = messages[i]!;
    if (m.role === "user") {
      if (m.content) {
        steps.push({ type: "user_input", content: [{ type: "text", text: m.content }] });
      }
      i += 1;
    } else if (m.role === "assistant") {
      const toolCalls = m.tool_calls ?? [];
      const sigs = m.raw_parts?.signatures ?? [];

      if (toolCalls.length > 0 && sigs.length === 0) {
        const recap: string[] = [];
        if (m.content) recap.push(m.content);
        for (const tc of toolCalls) {
          recap.push(`[Called ${tc.name}(${JSON.stringify(tc.args).slice(0, 120)})]`);
        }
        let j = i + 1;
        while (j < messages.length && messages[j]!.role === "tool") {
          const tm = messages[j]!;
          recap.push(`[Result ${tm.name ?? "tool"}: ${tm.content.slice(0, 300)}]`);
          j += 1;
        }
        steps.push({ type: "model_output", content: [{ type: "text", text: recap.join("\n") }] });
        i = j;
        continue;
      }

      for (const sig of sigs) {
        steps.push({ type: "thought", signature: sig });
      }
      if (m.content) {
        steps.push({ type: "model_output", content: [{ type: "text", text: m.content }] });
      }
      for (const tc of toolCalls) {
        steps.push({
          type: "function_call",
          id: tc.id,
          name: tc.name,
          arguments: tc.args,
        });
      }
      i += 1;
    } else if (m.role === "tool") {
      const contentStr = m.content || "";
      const low = contentStr.toLowerCase();
      steps.push({
        type: "function_result",
        call_id: m.tool_call_id ?? "call_0",
        name: m.name ?? "tool",
        result: contentStr,
        is_error:
          low.startsWith("error") ||
          low.startsWith("permission denied") ||
          low.startsWith("blocked") ||
          low.startsWith("mcp error"),
      });
      i += 1;
    } else {
      i += 1;
    }
  }
  return steps.length > 0 ? steps : [{ type: "user_input", content: [{ type: "text", text: "Continue." }] }];
}

const JsonObjectSchema = z.record(z.string(), z.unknown());

function safeParseArgsObject(raw: string): Record<string, unknown> {
  try {
    const parsed = JsonObjectSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

type ThoughtSummaryDelta = Extract<Interactions.StepDelta["delta"], { type: "thought_summary" }>;

function extractThoughtText(delta: ThoughtSummaryDelta): string {
  const c = delta.content;
  if (!c) return "";
  if ("text" in c && typeof c.text === "string") return c.text;
  return "";
}

export class GeminiProvider implements BaseLLM {
  private readonly apiKey: string;
  private readonly timeoutSeconds: number;

  constructor(apiKey: string, timeoutSeconds = REQUEST_TIMEOUT_SECONDS) {
    this.apiKey = apiKey;
    this.timeoutSeconds = timeoutSeconds;
  }

  private newClient(): GoogleGenAI {
    return new GoogleGenAI({
      apiKey: this.apiKey,
      httpOptions: {
        timeout: Math.floor(this.timeoutSeconds * 1000),
      },
    });
  }

  async chat(opts: ChatOptions): Promise<LLMResponse> {
    const stream = opts.stream ?? true;
    const steps = messagesToInteractionSteps(opts.messages);
    const interTools: Interactions.Tool[] | undefined =
      opts.tools.length > 0
        ? opts.tools.map((t) => ({
            type: "function",
            name: t.name,
            description: t.description,
            parameters: cleanSchemaForGemini(t.parameters),
          }))
        : undefined;

    let genCfg: Interactions.GenerationConfig | undefined =
      opts.model.startsWith("gemini-") && !opts.model.includes("image") && !opts.model.includes("tts")
        ? { thinking_summaries: "auto" }
        : undefined;

    let lastErr: unknown = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (opts.cancelSignal?.aborted) throw new LLMInterruptedError();
      const tReq = performance.now();
      debugLog(
        `Request sent -> provider=gemini-interactions model=${opts.model} steps=${steps.length} ` +
          `tools=${opts.tools.length} stream=${String(stream)} attempt=${attempt + 1}/3`,
      );
      const client = this.newClient();

      try {
        if (stream) {
          const textParts: string[] = [];
          const thoughtParts: string[] = [];
          const signatures: string[] = [];
          const pendingCalls = new Map<
            number,
            { id: string; name: string; argsStr: string; argsObj: Record<string, unknown> }
          >();
          const completedCalls: ToolCall[] = [];
          let inTok = 0;
          let outTok = 0;
          let thoughtTok = 0;
          let firstLogged = false;

          await runWithDeadlineAndCancel<Interactions.InteractionSSEEvent>(
            (signal) =>
              client.interactions.create(
                {
                  model: opts.model,
                  input: steps,
                  store: false,
                  stream: true,
                  ...(opts.system ? { system_instruction: opts.system } : {}),
                  ...(interTools ? { tools: interTools } : {}),
                  ...(genCfg ? { generation_config: genCfg } : {}),
                },
                { signal },
              ),
            (ev) => {
              switch (ev.event_type) {
                case "step.start": {
                  if (ev.step.type === "function_call") {
                    pendingCalls.set(ev.index, {
                      id: ev.step.id || `call_${ev.index}_${pendingCalls.size}`,
                      name: ev.step.name,
                      argsStr: "",
                      argsObj: { ...(ev.step.arguments ?? {}) },
                    });
                    if (!firstLogged) {
                      firstLogged = true;
                      debugLog(`First tool_call received in ${((performance.now() - tReq) / 1000).toFixed(2)}s`);
                    }
                    return true;
                  }
                  return false;
                }
                case "step.delta": {
                  const delta = ev.delta;
                  if (delta.type === "text" && delta.text) {
                    if (!firstLogged) {
                      firstLogged = true;
                      debugLog(`First token received in ${((performance.now() - tReq) / 1000).toFixed(2)}s`);
                    }
                    textParts.push(delta.text);
                    opts.onChunk?.(delta.text);
                    return true;
                  }
                  if (delta.type === "thought_signature" && delta.signature) {
                    signatures.push(delta.signature);
                    return false;
                  }
                  if (delta.type === "thought_summary") {
                    const th = extractThoughtText(delta);
                    if (th) {
                      if (!firstLogged) {
                        firstLogged = true;
                        debugLog(`First thought received in ${((performance.now() - tReq) / 1000).toFixed(2)}s`);
                      }
                      thoughtParts.push(th);
                      opts.onThinking?.(th);
                      return true;
                    }
                    return false;
                  }
                  if (delta.type === "arguments_delta") {
                    const existing = pendingCalls.get(ev.index) ?? {
                      id: `call_${ev.index}`,
                      name: "",
                      argsStr: "",
                      argsObj: {},
                    };
                    existing.argsStr += delta.arguments ?? "";
                    pendingCalls.set(ev.index, existing);
                    return true;
                  }
                  return false;
                }
                case "step.stop": {
                  const entry = pendingCalls.get(ev.index);
                  if (entry) {
                    pendingCalls.delete(ev.index);
                    const rawS = entry.argsStr.trim();
                    const argsObj = rawS ? safeParseArgsObject(rawS) : entry.argsObj;
                    if (entry.name) {
                      completedCalls.push({ id: entry.id, name: entry.name, args: argsObj });
                    }
                  }
                  return false;
                }
                case "interaction.completed": {
                  const usage = ev.interaction.usage;
                  if (usage) {
                    inTok = usage.total_input_tokens ?? inTok;
                    outTok = usage.total_output_tokens ?? outTok;
                    thoughtTok = usage.total_thought_tokens ?? thoughtTok;
                  }
                  return false;
                }
                default:
                  return false;
              }
            },
            { timeoutSec: this.timeoutSeconds, cancelSignal: opts.cancelSignal },
          );

          for (const [, entry] of Array.from(pendingCalls.entries()).sort(([a], [b]) => a - b)) {
            const rawS = entry.argsStr.trim();
            const argsObj = rawS ? safeParseArgsObject(rawS) : entry.argsObj;
            if (entry.name) {
              completedCalls.push({ id: entry.id, name: entry.name, args: argsObj });
            }
          }

          debugLog(
            `Stream completed in ${((performance.now() - tReq) / 1000).toFixed(2)}s ` +
              `(in=${inTok}, out=${outTok}, thought=${thoughtTok}, calls=${completedCalls.length})`,
          );
          return {
            text: textParts.join(""),
            thoughtSummary: thoughtParts.join(""),
            toolCalls: completedCalls,
            inputTokens: inTok,
            outputTokens: outTok,
            thoughtTokens: thoughtTok,
            rawParts: signatures.length > 0 ? { signatures } : null,
          };
        }

        // Non-streaming
        const holder: { value: Interactions.Interaction | null } = { value: null };
        await runWithDeadlineAndCancel<Interactions.Interaction>(
          (signal) =>
            client.interactions.create(
              {
                model: opts.model,
                input: steps,
                store: false,
                stream: false,
                ...(opts.system ? { system_instruction: opts.system } : {}),
                ...(interTools ? { tools: interTools } : {}),
                ...(genCfg ? { generation_config: genCfg } : {}),
              },
              { signal },
            ),
          (r) => {
            holder.value = r;
            return true;
          },
          { timeoutSec: this.timeoutSeconds, cancelSignal: opts.cancelSignal },
        );

        const interaction = holder.value;
        const textParts: string[] = [];
        const thoughtParts: string[] = [];
        const signatures: string[] = [];
        const calls: ToolCall[] = [];

        for (const step of interaction?.steps ?? []) {
          if (step.type === "thought") {
            if (step.signature) signatures.push(step.signature);
            for (const sc of step.summary ?? []) {
              if (sc.type === "text" && sc.text) thoughtParts.push(sc.text);
            }
          } else if (step.type === "model_output") {
            for (const c of step.content ?? []) {
              if (c.type === "text" && c.text) textParts.push(c.text);
            }
          } else if (step.type === "function_call") {
            calls.push({
              id: step.id || `call_${calls.length}`,
              name: step.name,
              args: { ...(step.arguments ?? {}) },
            });
          }
        }

        const usage = interaction?.usage;
        const inTok = usage?.total_input_tokens ?? 0;
        const outTok = usage?.total_output_tokens ?? 0;
        const thoughtTok = usage?.total_thought_tokens ?? 0;
        debugLog(
          `Response received in ${((performance.now() - tReq) / 1000).toFixed(2)}s ` +
            `(in=${inTok}, out=${outTok}, calls=${calls.length})`,
        );

        return {
          text: textParts.join("") || interaction?.output_text || "",
          thoughtSummary: thoughtParts.join(""),
          toolCalls: calls,
          inputTokens: inTok,
          outputTokens: outTok,
          thoughtTokens: thoughtTok,
          rawParts: signatures.length > 0 ? { signatures } : null,
        };
      } catch (err) {
        if (err instanceof LLMInterruptedError) throw err;
        lastErr = err;
        const errName = err instanceof Error ? err.name : "Error";
        const errMsg = err instanceof Error ? err.message : String(err);
        debugLog(
          `LLM error on attempt ${attempt + 1}/3 after ${((performance.now() - tReq) / 1000).toFixed(2)}s: ${errName}: ${errMsg}`,
        );
        if (genCfg && errMsg.toLowerCase().includes("thinking") && (errMsg.includes("400") || errMsg.toLowerCase().includes("invalid"))) {
          genCfg = undefined;
          continue;
        }
        if (attempt < 2 && isRetryable(err)) {
          const delay = attempt === 0 ? 2 : 5;
          opts.onStatus?.(`${retryReason(err)}, retrying in ${delay}s (${attempt + 2}/3)...`);
          await sleepWithCancel(delay, opts.cancelSignal);
          continue;
        }
        throw err;
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error("Gemini request failed");
  }
}

export class OpenAICompatProvider implements BaseLLM {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly timeoutSeconds: number;

  constructor(apiKey: string, baseUrl = "", timeoutSeconds = REQUEST_TIMEOUT_SECONDS) {
    this.apiKey = apiKey || "ollama";
    this.baseUrl = baseUrl;
    this.timeoutSeconds = timeoutSeconds;
  }

  private newClient(): OpenAI {
    return new OpenAI({
      apiKey: this.apiKey,
      ...(this.baseUrl ? { baseURL: this.baseUrl } : {}),
      timeout: Math.floor(this.timeoutSeconds * 1000),
      maxRetries: 0,
    });
  }

  async chat(opts: ChatOptions): Promise<LLMResponse> {
    const stream = opts.stream ?? true;
    const oaiMessages: OpenAI.Chat.ChatCompletionMessageParam[] = [];
    if (opts.system) {
      oaiMessages.push({ role: "system", content: opts.system });
    }
    for (const m of opts.messages) {
      if (m.role === "assistant") {
        oaiMessages.push({
          role: "assistant",
          content: m.content || "",
          ...(m.tool_calls && m.tool_calls.length > 0
            ? {
                tool_calls: m.tool_calls.map((tc) => ({
                  id: tc.id,
                  type: "function" as const,
                  function: { name: tc.name, arguments: JSON.stringify(tc.args) },
                })),
              }
            : {}),
        });
      } else if (m.role === "tool") {
        oaiMessages.push({
          role: "tool",
          tool_call_id: m.tool_call_id ?? "call_0",
          content: m.content || "",
        });
      } else {
        oaiMessages.push({ role: "user", content: m.content || "" });
      }
    }

    const oaiTools: OpenAI.Chat.ChatCompletionTool[] | undefined =
      opts.tools.length > 0
        ? opts.tools.map((t) => ({
            type: "function" as const,
            function: {
              name: t.name,
              description: t.description,
              parameters: t.parameters,
            },
          }))
        : undefined;

    let lastErr: unknown = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (opts.cancelSignal?.aborted) throw new LLMInterruptedError();
      const tReq = performance.now();
      debugLog(
        `Request sent -> provider=openai model=${opts.model} msgs=${oaiMessages.length} ` +
          `tools=${opts.tools.length} stream=${String(stream)} attempt=${attempt + 1}/3`,
      );
      const client = this.newClient();

      try {
        if (stream) {
          const textParts: string[] = [];
          const tcBuf = new Map<number, { id: string; name: string; args: string }>();
          let inTok = 0;
          let outTok = 0;
          let firstLogged = false;

          await runWithDeadlineAndCancel<OpenAI.Chat.Completions.ChatCompletionChunk>(
            (signal) =>
              client.chat.completions.create(
                {
                  model: opts.model,
                  messages: oaiMessages,
                  ...(oaiTools ? { tools: oaiTools } : {}),
                  stream: true,
                },
                { signal },
              ),
            (chunk) => {
              if (chunk.usage) {
                inTok = chunk.usage.prompt_tokens || inTok;
                outTok = chunk.usage.completion_tokens || outTok;
              }
              const choice = chunk.choices[0];
              if (!choice) return false;
              const delta = choice.delta;
              let gotMeaningful = false;
              if (delta.content) {
                if (!firstLogged) {
                  firstLogged = true;
                  debugLog(`First token received in ${((performance.now() - tReq) / 1000).toFixed(2)}s`);
                }
                textParts.push(delta.content);
                opts.onChunk?.(delta.content);
                gotMeaningful = true;
              }
              for (const tcDelta of delta.tool_calls ?? []) {
                if (!firstLogged) {
                  firstLogged = true;
                  debugLog(`First tool_call chunk received in ${((performance.now() - tReq) / 1000).toFixed(2)}s`);
                }
                const idx = tcDelta.index;
                const entry = tcBuf.get(idx) ?? { id: `call_${idx}`, name: "", args: "" };
                if (tcDelta.id) entry.id = tcDelta.id;
                if (tcDelta.function?.name) entry.name += tcDelta.function.name;
                if (tcDelta.function?.arguments) entry.args += tcDelta.function.arguments;
                tcBuf.set(idx, entry);
                gotMeaningful = true;
              }
              return gotMeaningful;
            },
            { timeoutSec: this.timeoutSeconds, cancelSignal: opts.cancelSignal },
          );

          const calls: ToolCall[] = Array.from(tcBuf.entries())
            .sort(([a], [b]) => a - b)
            .map(([, v]) => v)
            .filter((v) => Boolean(v.name))
            .map((v) => ({
              id: v.id,
              name: v.name,
              args: v.args.trim() ? safeParseArgsObject(v.args) : {},
            }));

          debugLog(
            `Stream completed in ${((performance.now() - tReq) / 1000).toFixed(2)}s (in=${inTok}, out=${outTok}, calls=${calls.length})`,
          );
          return {
            text: textParts.join(""),
            thoughtSummary: "",
            toolCalls: calls,
            inputTokens: inTok,
            outputTokens: outTok,
            thoughtTokens: 0,
            rawParts: null,
          };
        }

        const holder: { value: OpenAI.Chat.Completions.ChatCompletion | null } = { value: null };
        await runWithDeadlineAndCancel<OpenAI.Chat.Completions.ChatCompletion>(
          (signal) =>
            client.chat.completions.create(
              {
                model: opts.model,
                messages: oaiMessages,
                ...(oaiTools ? { tools: oaiTools } : {}),
                stream: false,
              },
              { signal },
            ),
          (r) => {
            holder.value = r;
            return true;
          },
          { timeoutSec: this.timeoutSeconds, cancelSignal: opts.cancelSignal },
        );

        const completion = holder.value;
        const choice = completion?.choices[0]?.message;
        const calls: ToolCall[] = [];
        for (const tc of choice?.tool_calls ?? []) {
          if (tc.type === "function") {
            calls.push({
              id: tc.id,
              name: tc.function.name,
              args: tc.function.arguments ? safeParseArgsObject(tc.function.arguments) : {},
            });
          }
        }
        const inTok = completion?.usage?.prompt_tokens ?? 0;
        const outTok = completion?.usage?.completion_tokens ?? 0;
        debugLog(
          `Response received in ${((performance.now() - tReq) / 1000).toFixed(2)}s (in=${inTok}, out=${outTok}, calls=${calls.length})`,
        );
        return {
          text: choice?.content ?? "",
          thoughtSummary: "",
          toolCalls: calls,
          inputTokens: inTok,
          outputTokens: outTok,
          thoughtTokens: 0,
          rawParts: null,
        };
      } catch (err) {
        if (err instanceof LLMInterruptedError) throw err;
        lastErr = err;
        const errName = err instanceof Error ? err.name : "Error";
        const errMsg = err instanceof Error ? err.message : String(err);
        debugLog(
          `LLM error on attempt ${attempt + 1}/3 after ${((performance.now() - tReq) / 1000).toFixed(2)}s: ${errName}: ${errMsg}`,
        );
        if (attempt < 2 && isRetryable(err)) {
          const delay = attempt === 0 ? 2 : 5;
          opts.onStatus?.(`${retryReason(err)}, retrying in ${delay}s (${attempt + 2}/3)...`);
          await sleepWithCancel(delay, opts.cancelSignal);
          continue;
        }
        throw err;
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error("OpenAI-compatible request failed");
  }
}

export async function listAvailableModels(cfg: Config): Promise<string[]> {
  try {
    if (cfg.provider === "openai") {
      const client = new OpenAI({
        apiKey: cfg.apiKey || "ollama",
        ...(cfg.baseUrl ? { baseURL: cfg.baseUrl } : {}),
        timeout: 10_000,
      });
      const list = await client.models.list();
      const ids: string[] = [];
      for await (const m of list) {
        if (m.id) ids.push(m.id);
      }
      return ids.sort();
    }
    if (!cfg.apiKey) return [];
    const client = new GoogleGenAI({ apiKey: cfg.apiKey, httpOptions: { timeout: 10_000 } });
    const pager = await client.models.list();
    const out: string[] = [];
    for await (const m of pager) {
      const actions = m.supportedActions ?? [];
      if (actions.length === 0 || actions.includes("generateContent")) {
        const name = m.name ?? "";
        out.push(name.startsWith("models/") ? name.slice("models/".length) : name);
      }
    }
    return out;
  } catch {
    return [];
  }
}

export function createProvider(cfg: Config): BaseLLM {
  if (cfg.provider === "openai") {
    return new OpenAICompatProvider(cfg.apiKey, cfg.baseUrl);
  }
  if (!cfg.apiKey) {
    throw new Error("API key missing. Set GEMINI_API_KEY in .env, your environment, or ~/.openagent/config.toml.");
  }
  return new GeminiProvider(cfg.apiKey);
}
