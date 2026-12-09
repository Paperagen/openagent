import Anthropic from "@anthropic-ai/sdk";
import {
  LLMInterruptedError,
  REQUEST_TIMEOUT_SECONDS,
  isRetryable,
  retryReason,
  runWithDeadlineAndCancel,
  sleepWithCancel,
} from "../llmErrors.js";
import type { BaseLLM, ChatOptions } from "../llm.js";
import type { ChatMessage, LLMResponse, ToolCall, ToolSchema } from "../types.js";
import { safeParseArgsObject, toArgsObject } from "./parse.js";
import { namesReasoningMismatch } from "./reasoning.js";
import type { ReasoningLevel } from "./types.js";

export interface AnthropicProviderOptions {
  readonly apiKey: string;
  readonly baseUrl?: string;
  readonly timeoutSeconds?: number;
  readonly headers?: Record<string, string>;
  /** Anthropic requires `max_tokens`; 8192 is a safe default for current models. */
  readonly maxTokens?: number;
  readonly reasoningLevel?: ReasoningLevel | null;
  /** Test seam: inject the SDK transport. */
  readonly fetchImpl?: typeof fetch;
}

const THINKING_BUDGETS: Record<ReasoningLevel, number> = {
  low: 1024,
  medium: 4096,
  high: 8192,
  xhigh: 16384,
  max: 24576,
};

/**
 * Chat-shaped transcript → Anthropic messages. Tool results become `user`
 * messages with `tool_result` blocks; assistant thinking blocks are replayed
 * with their signatures so extended thinking survives tool use.
 */
export function toAnthropicMessages(
  messages: readonly ChatMessage[],
): Anthropic.Messages.MessageParam[] {
  const out: Anthropic.Messages.MessageParam[] = [];
  for (const m of messages) {
    if (m.role === "assistant") {
      const content: Anthropic.Messages.ContentBlockParam[] = [];
      const signature = m.raw_parts?.signatures[0];
      if (signature && m.reasoning_content) {
        content.push({
          type: "thinking",
          thinking: m.reasoning_content,
          signature,
        });
      }
      if (m.content) content.push({ type: "text", text: m.content });
      for (const tc of m.tool_calls ?? []) {
        content.push({ type: "tool_use", id: tc.id, name: tc.name, input: tc.args });
      }
      if (content.length > 0) out.push({ role: "assistant", content });
    } else if (m.role === "tool") {
      out.push({
        role: "user",
        content: [
          {
            type: "tool_result",
            tool_use_id: m.tool_call_id ?? "call_0",
            content: m.content,
          },
        ],
      });
    } else {
      out.push({ role: "user", content: m.content });
    }
  }
  return out;
}

export function toAnthropicTools(tools: readonly ToolSchema[]): Anthropic.Messages.Tool[] {
  return tools.map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: { type: "object", ...t.parameters },
  }));
}

function thinkingBudget(level: ReasoningLevel, maxTokens: number): number {
  const cap = Math.max(2048, maxTokens);
  return Math.max(1024, Math.min(THINKING_BUDGETS[level], cap - 1024));
}

/**
 * Native Anthropic transport: `x-api-key` auth, `anthropic-version` header,
 * tool-use blocks and extended thinking (QUIRKS.md §3, §5).
 */
export class AnthropicProvider implements BaseLLM {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly timeoutSeconds: number;
  private readonly headers: Record<string, string>;
  private readonly maxTokens: number;
  private readonly reasoningLevel: ReasoningLevel | null;
  private readonly fetchImpl: typeof fetch | undefined;
  private reasoningDisabled = false;

  constructor(options: AnthropicProviderOptions) {
    this.apiKey = options.apiKey;
    this.baseUrl = options.baseUrl ?? "";
    this.timeoutSeconds = options.timeoutSeconds ?? REQUEST_TIMEOUT_SECONDS;
    this.headers = options.headers ?? {};
    this.maxTokens = options.maxTokens && options.maxTokens > 0 ? options.maxTokens : 8192;
    this.reasoningLevel = options.reasoningLevel ?? null;
    this.fetchImpl = options.fetchImpl;
  }

  private newClient(): Anthropic {
    // The SDK defaults `apiKey` to `Authorization: Bearer`, which many
    // Anthropic-compatible gateways reject. Send the documented `x-api-key`
    // header instead unless the caller supplied their own auth header.
    const headers: Record<string, string> = { ...this.headers };
    const hasAuthHeader = Object.keys(headers).some(
      (name) => name.toLowerCase() === "authorization" || name.toLowerCase() === "x-api-key",
    );
    if (!hasAuthHeader) headers["x-api-key"] = this.apiKey;
    return new Anthropic({
      apiKey: null,
      ...(this.baseUrl ? { baseURL: this.baseUrl } : {}),
      timeout: Math.floor(this.timeoutSeconds * 1000),
      maxRetries: 0,
      defaultHeaders: headers,
      ...(this.fetchImpl ? { fetch: this.fetchImpl } : {}),
    });
  }

  private thinkingConfig(): Anthropic.Messages.ThinkingConfigParam | undefined {
    if (this.reasoningDisabled || !this.reasoningLevel) return undefined;
    return {
      type: "enabled",
      budget_tokens: thinkingBudget(this.reasoningLevel, this.maxTokens),
      display: "summarized",
    };
  }

  async chat(opts: ChatOptions): Promise<LLMResponse> {
    const stream = opts.stream ?? true;
    const messages = toAnthropicMessages(opts.messages);
    const tools = opts.tools.length > 0 ? toAnthropicTools(opts.tools) : undefined;
    let lastErr: unknown = null;

    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (opts.cancelSignal?.aborted) throw new LLMInterruptedError();
      const thinking = this.thinkingConfig();
      const body: Record<string, unknown> = {
        model: opts.model,
        max_tokens: this.maxTokens,
        messages,
        ...(opts.system ? { system: opts.system } : {}),
        ...(tools ? { tools } : {}),
        ...(thinking ? { thinking } : {}),
        stream,
      };
      const client = this.newClient();

      try {
        if (stream) {
          const textParts: string[] = [];
          const thinkingParts: string[] = [];
          const signatures: string[] = [];
          const toolBuf = new Map<
            number,
            { id: string; name: string; args: string; initial: unknown }
          >();
          let inTok = 0;
          let outTok = 0;

          await runWithDeadlineAndCancel<Anthropic.Messages.RawMessageStreamEvent>(
            (signal) =>
              client.messages.create(
                body as unknown as Anthropic.Messages.MessageCreateParamsStreaming,
                { signal },
              ),
            (ev) => {
              switch (ev.type) {
                case "message_start": {
                  inTok = ev.message.usage.input_tokens || inTok;
                  return false;
                }
                case "content_block_start": {
                  const block = ev.content_block;
                  if (block.type === "tool_use") {
                    toolBuf.set(ev.index, {
                      id: block.id,
                      name: block.name,
                      args: "",
                      initial: block.input,
                    });
                  } else if (block.type === "thinking" && block.thinking) {
                    thinkingParts.push(block.thinking);
                    opts.onThinking?.(block.thinking);
                  } else if (block.type === "redacted_thinking") {
                    signatures.push(block.data);
                  }
                  return false;
                }
                case "content_block_delta": {
                  const delta = ev.delta;
                  if (delta.type === "text_delta") {
                    textParts.push(delta.text);
                    opts.onChunk?.(delta.text);
                    return true;
                  }
                  if (delta.type === "thinking_delta") {
                    thinkingParts.push(delta.thinking);
                    opts.onThinking?.(delta.thinking);
                    return true;
                  }
                  if (delta.type === "signature_delta") {
                    signatures.push(delta.signature);
                    return false;
                  }
                  if (delta.type === "input_json_delta") {
                    const entry = toolBuf.get(ev.index);
                    if (entry) entry.args += delta.partial_json;
                    return true;
                  }
                  return false;
                }
                case "message_delta": {
                  outTok = ev.usage.output_tokens || outTok;
                  return false;
                }
                default:
                  return false;
              }
            },
            { timeoutSec: this.timeoutSeconds, cancelSignal: opts.cancelSignal },
          );

          const calls: ToolCall[] = Array.from(toolBuf.entries())
            .sort(([a], [b]) => a - b)
            .map(([, v]) => ({
              id: v.id,
              name: v.name,
              args: v.args.trim() ? safeParseArgsObject(v.args) : toArgsObject(v.initial),
            }))
            .filter((v) => Boolean(v.name));
          const thought = thinkingParts.join("");
          return {
            text: textParts.join(""),
            thoughtSummary: thought,
            toolCalls: calls,
            inputTokens: inTok,
            outputTokens: outTok,
            thoughtTokens: 0,
            rawParts: signatures.length > 0 ? { signatures } : null,
            ...(thought ? { reasoningContent: thought } : {}),
          };
        }

        const holder: { value: Anthropic.Messages.Message | null } = { value: null };
        await runWithDeadlineAndCancel<Anthropic.Messages.Message>(
          (signal) =>
            client.messages.create(
              body as unknown as Anthropic.Messages.MessageCreateParamsNonStreaming,
              { signal },
            ),
          (m) => {
            holder.value = m;
            return true;
          },
          { timeoutSec: this.timeoutSeconds, cancelSignal: opts.cancelSignal },
        );

        const message = holder.value;
        if (!message) throw new Error("Anthropic returned no body");
        const textParts: string[] = [];
        const thinkingParts: string[] = [];
        const signatures: string[] = [];
        const calls: ToolCall[] = [];
        for (const block of message.content) {
          if (block.type === "text") {
            textParts.push(block.text);
          } else if (block.type === "thinking") {
            thinkingParts.push(block.thinking);
            if (block.signature) signatures.push(block.signature);
          } else if (block.type === "redacted_thinking") {
            signatures.push(block.data);
          } else if (block.type === "tool_use") {
            calls.push({
              id: block.id,
              name: block.name,
              args: toArgsObject(block.input),
            });
          }
        }
        const thought = thinkingParts.join("");
        return {
          text: textParts.join(""),
          thoughtSummary: thought,
          toolCalls: calls,
          inputTokens: message.usage.input_tokens,
          outputTokens: message.usage.output_tokens,
          thoughtTokens: 0,
          rawParts: signatures.length > 0 ? { signatures } : null,
          ...(thought ? { reasoningContent: thought } : {}),
        };
      } catch (err) {
        if (err instanceof LLMInterruptedError) throw err;
        lastErr = err;
        if (!this.reasoningDisabled && thinking && namesReasoningMismatch(err)) {
          this.reasoningDisabled = true;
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
    throw lastErr instanceof Error ? lastErr : new Error("Anthropic request failed");
  }
}
