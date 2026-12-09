import { GoogleGenAI, type Interactions } from "@google/genai";
import OpenAI from "openai";
import { type Config, debugLog } from "./config.js";
import {
  LLMInterruptedError,
  LLMTimeoutError,
  REQUEST_TIMEOUT_MS,
  REQUEST_TIMEOUT_SECONDS,
  isRetryable,
  retryReason,
  runWithDeadlineAndCancel,
  sleepWithCancel,
} from "./llmErrors.js";
import {
  createProvider as buildProvider,
  type ProviderConstructors,
} from "./providers/factory.js";
import { listModelsForConfig } from "./providers/models.js";
import { AnthropicProvider } from "./providers/anthropic.js";
import { safeParseArgsObject } from "./providers/parse.js";
import {
  chatReasoningFields,
  namesReasoningMismatch,
  namesTokenFieldMismatch,
  responsesReasoning,
} from "./providers/reasoning.js";
import { parseResponsesOutput, toResponsesInput, toResponsesTools } from "./providers/responses.js";
import {
  TransportQuirksSchema,
  type ApiFormat,
  type MaxTokensField,
  type ReasoningLevel,
  type TransportQuirks,
} from "./providers/types.js";
import type { ChatMessage, LLMResponse, ToolCall, ToolSchema } from "./types.js";

export {
  LLMInterruptedError,
  LLMTimeoutError,
  REQUEST_TIMEOUT_MS,
  REQUEST_TIMEOUT_SECONDS,
  formatLlmError,
  isRetryable,
  runWithDeadlineAndCancel,
} from "./llmErrors.js";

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

export interface OpenAICompatProviderOptions {
  readonly apiKey?: string;
  readonly baseUrl?: string;
  readonly timeoutSeconds?: number;
  readonly headers?: Record<string, string>;
  readonly apiFormat?: ApiFormat;
  readonly maxTokensField?: MaxTokensField;
  /** Descriptor quirks (reasoning shape, num_ctx, replay rules). */
  readonly quirks?: TransportQuirks;
  /** `/thinking` config, already mapped to a wire level by the factory. */
  readonly reasoningLevel?: ReasoningLevel | null;
  /** Maximum output tokens; when unset the request omits the field entirely. */
  readonly maxOutputTokens?: number;
  /** Local servers should not receive a placeholder Authorization header. */
  readonly omitAuth?: boolean;
  /** Test seam: inject the SDK transport. */
  readonly fetchImpl?: typeof fetch;
}

export class OpenAICompatProvider implements BaseLLM {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly timeoutSeconds: number;
  private readonly headers: Record<string, string>;
  private readonly apiFormat: ApiFormat;
  private readonly quirks: TransportQuirks;
  private readonly reasoningLevel: ReasoningLevel | null;
  private readonly maxOutputTokens: number;
  private readonly omitAuth: boolean;
  private readonly fetchImpl: typeof fetch | undefined;
  /** Mutable so a rejected token field is remembered for the session. */
  private maxTokensField: MaxTokensField;
  /** Mutable so reasoning is not re-sent after a provider rejects it. */
  private reasoningDisabled = false;

  constructor(options: OpenAICompatProviderOptions = {}) {
    this.apiKey = options.apiKey?.trim() || "ollama";
    this.baseUrl = options.baseUrl ?? "";
    this.timeoutSeconds = options.timeoutSeconds ?? REQUEST_TIMEOUT_SECONDS;
    this.headers = options.headers ?? {};
    this.apiFormat = options.apiFormat ?? "chat_completions";
    this.quirks =
      options.quirks ??
      TransportQuirksSchema.parse({
        ...(options.maxTokensField ? { maxTokensField: options.maxTokensField } : {}),
      });
    this.maxTokensField = options.maxTokensField ?? this.quirks.maxTokensField;
    this.reasoningLevel = options.reasoningLevel ?? null;
    this.maxOutputTokens = options.maxOutputTokens ?? 0;
    this.omitAuth = options.omitAuth ?? false;
    this.fetchImpl = options.fetchImpl;
  }

  private newClient(): OpenAI {
    const clientOptions: ConstructorParameters<typeof OpenAI>[0] = {
      apiKey: this.apiKey,
      ...(this.baseUrl ? { baseURL: this.baseUrl } : {}),
      timeout: Math.floor(this.timeoutSeconds * 1000),
      maxRetries: 0,
      ...(Object.keys(this.headers).length > 0 ? { defaultHeaders: this.headers } : {}),
      ...(this.fetchImpl ? { fetch: this.fetchImpl } : {}),
    };
    if (this.omitAuth) {
      // The SDK always sends an Authorization header; strip it for keyless
      // loopback servers (QUIRKS.md §3).
      clientOptions.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
        const headers = new Headers(init?.headers);
        headers.delete("authorization");
        return (this.fetchImpl ?? fetch)(input, { ...init, headers });
      };
    }
    return new OpenAI(clientOptions);
  }

  async chat(opts: ChatOptions): Promise<LLMResponse> {
    const stream = opts.stream ?? true;
    const format: ApiFormat = this.apiFormat === "responses_compat" ? "responses" : this.apiFormat;
    if (format === "responses") {
      return this.chatResponses(opts, stream);
    }

    const oaiMessages: Array<Record<string, unknown>> = [];
    const replayReasoning =
      this.quirks.preserveReasoningContent ||
      this.quirks.requireReasoningContentOnAssistantMessages;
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
          // DeepSeek/Moonshot require the prior thought text on assistant
          // turns; other providers never see the field (QUIRKS.md §5).
          ...(replayReasoning ? { reasoning_content: m.reasoning_content ?? "" } : {}),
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
    let tokenSwapUsed = false;
    let reasoningFallbackUsed = false;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (opts.cancelSignal?.aborted) throw new LLMInterruptedError();
      const tReq = performance.now();
      const tokenField = this.maxTokensField;
      const reasoningFields =
        this.reasoningDisabled || reasoningFallbackUsed
          ? {}
          : chatReasoningFields(this.quirks.reasoning.wireFormat, this.reasoningLevel);
      debugLog(
        `Request sent -> provider=openai model=${opts.model} format=${this.apiFormat} ` +
          `maxTokensField=${tokenField} reasoning=${Object.keys(reasoningFields).length > 0 ? "on" : "off"} ` +
          `msgs=${oaiMessages.length} tools=${opts.tools.length} stream=${String(stream)} attempt=${attempt + 1}/3`,
      );
      const client = this.newClient();

      try {
        if (stream) {
          const textParts: string[] = [];
          const reasoningParts: string[] = [];
          const tcBuf = new Map<number, { id: string; name: string; args: string }>();
          let inTok = 0;
          let outTok = 0;
          let firstLogged = false;
          const body: Record<string, unknown> = {
            model: opts.model,
            messages: oaiMessages,
            ...(oaiTools ? { tools: oaiTools } : {}),
            ...(this.maxOutputTokens > 0 ? { [tokenField]: this.maxOutputTokens } : {}),
            ...reasoningFields,
            ...(this.quirks.numCtx
              ? { options: { num_ctx: this.quirks.maxContextLength ?? 32768 } }
              : {}),
            stream: true,
          };

          await runWithDeadlineAndCancel<OpenAI.Chat.Completions.ChatCompletionChunk>(
            (signal) =>
              client.chat.completions.create(
                body as unknown as OpenAI.Chat.Completions.ChatCompletionCreateParamsStreaming,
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
              const reasoningChunk = (delta as unknown as { reasoning_content?: unknown }).reasoning_content;
              if (typeof reasoningChunk === "string" && reasoningChunk.length > 0) {
                reasoningParts.push(reasoningChunk);
                opts.onThinking?.(reasoningChunk);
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
            ...(reasoningParts.length > 0 ? { reasoningContent: reasoningParts.join("") } : {}),
          };
        }

        const holder: { value: OpenAI.Chat.Completions.ChatCompletion | null } = { value: null };
        const body: Record<string, unknown> = {
          model: opts.model,
          messages: oaiMessages,
          ...(oaiTools ? { tools: oaiTools } : {}),
          ...(this.maxOutputTokens > 0 ? { [tokenField]: this.maxOutputTokens } : {}),
          ...reasoningFields,
          ...(this.quirks.numCtx
            ? { options: { num_ctx: this.quirks.maxContextLength ?? 32768 } }
            : {}),
          stream: false,
        };
        await runWithDeadlineAndCancel<OpenAI.Chat.Completions.ChatCompletion>(
          (signal) =>
            client.chat.completions.create(
              body as unknown as OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming,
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
        const reasoningContent = (choice as unknown as { reasoning_content?: unknown } | undefined)
          ?.reasoning_content;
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
          ...(typeof reasoningContent === "string" && reasoningContent.length > 0
            ? { reasoningContent }
            : {}),
        };
      } catch (err) {
        if (err instanceof LLMInterruptedError) throw err;
        lastErr = err;
        const errName = err instanceof Error ? err.name : "Error";
        const errMsg = err instanceof Error ? err.message : String(err);
        debugLog(
          `LLM error on attempt ${attempt + 1}/3 after ${((performance.now() - tReq) / 1000).toFixed(2)}s: ${errName}: ${errMsg}`,
        );
        if (!tokenSwapUsed && this.maxOutputTokens > 0 && namesTokenFieldMismatch(err)) {
          tokenSwapUsed = true;
          this.maxTokensField =
            this.maxTokensField === "max_tokens" ? "max_completion_tokens" : "max_tokens";
          opts.onStatus?.(`Provider rejected ${tokenField}; retrying with ${this.maxTokensField}.`);
          continue;
        }
        const sentReasoning = Object.keys(reasoningFields).length > 0;
        if (!reasoningFallbackUsed && sentReasoning && namesReasoningMismatch(err)) {
          reasoningFallbackUsed = true;
          opts.onStatus?.("Reasoning unsupported by this provider; continuing without it.");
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
    throw lastErr instanceof Error ? lastErr : new Error("OpenAI-compatible request failed");
  }

  /**
   * Responses-API transport (`POST /responses`). Used for OpenAI GPT-5-class
   * models and gateways that expose the newer wire format (QUIRKS.md §2).
   */
  private async chatResponses(opts: ChatOptions, stream: boolean): Promise<LLMResponse> {
    let lastErr: unknown = null;
    let reasoningFallbackUsed = false;

    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (opts.cancelSignal?.aborted) throw new LLMInterruptedError();
      const tReq = performance.now();
      const reasoning =
        this.reasoningDisabled || reasoningFallbackUsed
          ? undefined
          : responsesReasoning(this.reasoningLevel);
      const body: Record<string, unknown> = {
        model: opts.model,
        input: toResponsesInput(opts.messages),
        store: false,
        ...(opts.system ? { instructions: opts.system } : {}),
        ...(opts.tools.length > 0 ? { tools: toResponsesTools(opts.tools) } : {}),
        ...(reasoning ? { reasoning } : {}),
        ...(this.maxOutputTokens > 0 ? { max_output_tokens: this.maxOutputTokens } : {}),
        stream,
      };
      debugLog(
        `Request sent -> provider=openai model=${opts.model} format=responses ` +
          `reasoning=${reasoning ? "on" : "off"} msgs=${opts.messages.length} ` +
          `tools=${opts.tools.length} stream=${String(stream)} attempt=${attempt + 1}/3`,
      );
      const client = this.newClient();

      try {
        if (stream) {
          const textParts: string[] = [];
          const reasoningParts: string[] = [];
          const tcBuf = new Map<number, { id: string; name: string; args: string }>();
          const holder: { value: OpenAI.Responses.Response | null } = { value: null };
          let inTok = 0;
          let outTok = 0;
          let thoughtTok = 0;
          let firstLogged = false;

          await runWithDeadlineAndCancel<OpenAI.Responses.ResponseStreamEvent>(
            (signal) =>
              client.responses.create(
                body as unknown as OpenAI.Responses.ResponseCreateParamsStreaming,
                { signal },
              ),
            (ev) => {
              switch (ev.type) {
                case "response.output_text.delta": {
                  if (!firstLogged) {
                    firstLogged = true;
                    debugLog(`First token received in ${((performance.now() - tReq) / 1000).toFixed(2)}s`);
                  }
                  textParts.push(ev.delta);
                  opts.onChunk?.(ev.delta);
                  return true;
                }
                case "response.reasoning_summary_text.delta": {
                  reasoningParts.push(ev.delta);
                  opts.onThinking?.(ev.delta);
                  return true;
                }
                case "response.output_item.added": {
                  if (ev.item.type === "function_call") {
                    tcBuf.set(ev.output_index, {
                      id: ev.item.call_id || ev.item.id || `call_${ev.output_index}`,
                      name: ev.item.name,
                      args: "",
                    });
                  }
                  return false;
                }
                case "response.function_call_arguments.delta": {
                  const entry =
                    tcBuf.get(ev.output_index) ?? {
                      id: `call_${ev.output_index}`,
                      name: "",
                      args: "",
                    };
                  entry.args += ev.delta;
                  tcBuf.set(ev.output_index, entry);
                  return true;
                }
                case "response.completed": {
                  holder.value = ev.response;
                  const usage = ev.response.usage;
                  if (usage) {
                    inTok = usage.input_tokens;
                    outTok = usage.output_tokens;
                    thoughtTok = usage.output_tokens_details?.reasoning_tokens ?? 0;
                  }
                  return false;
                }
                default:
                  return false;
              }
            },
            { timeoutSec: this.timeoutSeconds, cancelSignal: opts.cancelSignal },
          );

          const parsed = holder.value ? parseResponsesOutput(holder.value) : null;
          const calls =
            parsed?.toolCalls ??
            Array.from(tcBuf.entries())
              .sort(([a], [b]) => a - b)
              .map(([, v]) => v)
              .filter((v) => Boolean(v.name))
              .map((v) => ({
                id: v.id,
                name: v.name,
                args: v.args.trim() ? safeParseArgsObject(v.args) : {},
              }));
          const text = parsed?.text || textParts.join("");
          const thought = parsed?.reasoningText || reasoningParts.join("");
          debugLog(
            `Stream completed in ${((performance.now() - tReq) / 1000).toFixed(2)}s ` +
              `(in=${inTok}, out=${outTok}, calls=${calls.length})`,
          );
          return {
            text,
            thoughtSummary: thought,
            toolCalls: calls,
            inputTokens: inTok,
            outputTokens: outTok,
            thoughtTokens: thoughtTok,
            rawParts: null,
            ...(thought ? { reasoningContent: thought } : {}),
          };
        }

        const holder: { value: OpenAI.Responses.Response | null } = { value: null };
        await runWithDeadlineAndCancel<OpenAI.Responses.Response>(
          (signal) =>
            client.responses.create(
              body as unknown as OpenAI.Responses.ResponseCreateParamsNonStreaming,
              { signal },
            ),
          (r) => {
            holder.value = r;
            return true;
          },
          { timeoutSec: this.timeoutSeconds, cancelSignal: opts.cancelSignal },
        );

        const response = holder.value;
        if (!response) throw new Error("Responses API returned no body");
        const parsed = parseResponsesOutput(response);
        const usage = response.usage;
        debugLog(
          `Response received in ${((performance.now() - tReq) / 1000).toFixed(2)}s ` +
            `(in=${usage?.input_tokens ?? 0}, out=${usage?.output_tokens ?? 0}, calls=${parsed.toolCalls.length})`,
        );
        return {
          text: parsed.text,
          thoughtSummary: parsed.reasoningText,
          toolCalls: parsed.toolCalls,
          inputTokens: usage?.input_tokens ?? 0,
          outputTokens: usage?.output_tokens ?? 0,
          thoughtTokens: usage?.output_tokens_details?.reasoning_tokens ?? 0,
          rawParts: null,
          ...(parsed.reasoningText ? { reasoningContent: parsed.reasoningText } : {}),
        };
      } catch (err) {
        if (err instanceof LLMInterruptedError) throw err;
        lastErr = err;
        const errName = err instanceof Error ? err.name : "Error";
        const errMsg = err instanceof Error ? err.message : String(err);
        debugLog(
          `Responses error on attempt ${attempt + 1}/3 after ${((performance.now() - tReq) / 1000).toFixed(2)}s: ${errName}: ${errMsg}`,
        );
        if (!reasoningFallbackUsed && reasoning && namesReasoningMismatch(err)) {
          reasoningFallbackUsed = true;
          opts.onStatus?.("Reasoning unsupported by this provider; continuing without it.");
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
    throw lastErr instanceof Error ? lastErr : new Error("Responses API request failed");
  }
}

export async function listAvailableModels(cfg: Config): Promise<string[]> {
  return listModelsForConfig(cfg);
}

const PROVIDER_CONSTRUCTORS: ProviderConstructors = {
  gemini: (apiKey: string) => new GeminiProvider(apiKey),
  openAICompat: (options: OpenAICompatProviderOptions) => new OpenAICompatProvider(options),
  anthropic: (options) => new AnthropicProvider(options),
};

export function createProvider(cfg: Config): BaseLLM {
  return buildProvider(cfg, PROVIDER_CONSTRUCTORS);
}
