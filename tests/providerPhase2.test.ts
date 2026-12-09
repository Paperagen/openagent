import { describe, expect, it } from "vitest";
import { formatLlmError } from "../src/llmErrors.js";
import { OpenAICompatProvider } from "../src/llm.js";
import { AnthropicProvider, toAnthropicMessages, toAnthropicTools } from "../src/providers/anthropic.js";import { providerErrorHint } from "../src/providers/errors.js";
import { resolveQuirks, selectApiFormat } from "../src/providers/quirks.js";
import {
  chatReasoningFields,
  namesReasoningMismatch,
  namesTokenFieldMismatch,
  reasoningLevelFromConfig,
  responsesReasoning,
} from "../src/providers/reasoning.js";
import type { ChatMessage, ToolSchema } from "../src/types.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function completion(text: string, reasoning?: string): unknown {
  return {
    id: "chatcmpl-1",
    object: "chat.completion",
    created: 0,
    model: "test",
    choices: [
      {
        index: 0,
        message: {
          role: "assistant",
          content: text,
          ...(reasoning ? { reasoning_content: reasoning } : {}),
        },
        finish_reason: "stop",
      },
    ],
    usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 },
  };
}

const opts = {
  model: "test-model",
  system: "be brief",
  messages: [{ role: "user" as const, content: "hi" }],
  tools: [] as readonly ToolSchema[],
  stream: false,
};

describe("reasoning wire formats", () => {
  it("maps the config string to a level", () => {
    expect(reasoningLevelFromConfig("off")).toBeNull();
    expect(reasoningLevelFromConfig("summary")).toBe("medium");
    expect(reasoningLevelFromConfig("full")).toBe("high");
    expect(reasoningLevelFromConfig("max")).toBe("max");
    expect(reasoningLevelFromConfig("nonsense")).toBeNull();
  });

  it("builds per-format request fields", () => {
    expect(chatReasoningFields("none", "high")).toEqual({});
    expect(chatReasoningFields("reasoning_effort", "low")).toEqual({ reasoning_effort: "low" });
    expect(chatReasoningFields("reasoning_object", "high")).toEqual({
      reasoning: { effort: "high", summary: "auto" },
    });
    expect(chatReasoningFields("thinking_type", null)).toEqual({
      thinking: { type: "disabled" },
    });
    expect(responsesReasoning("medium")).toEqual({ effort: "medium", summary: "auto" });
    expect(responsesReasoning(null)).toBeUndefined();
  });

  it("recognises token-field and reasoning 400s", () => {
    expect(namesTokenFieldMismatch(new Error("400 unsupported parameter max_tokens"))).toBe(true);
    expect(namesTokenFieldMismatch(new Error("connection reset"))).toBe(false);
    expect(namesReasoningMismatch(new Error("400 invalid reasoning.effort"))).toBe(true);
    expect(namesReasoningMismatch(new Error("429 rate limited"))).toBe(false);
  });
});

describe("OpenAI-compatible transport", () => {
  it("swaps the max-token field once after a 400 and remembers it", async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const fetchImpl: typeof fetch = async (_input, init) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      bodies.push(body);
      if (bodies.length === 1) {
        return jsonResponse(
          {
            error: {
              message: "Unsupported parameter: max_tokens. Use max_completion_tokens instead.",
              type: "invalid_request_error",
              param: "max_tokens",
              code: null,
            },
          },
          400,
        );
      }
      return jsonResponse(completion("ok"));
    };

    const provider = new OpenAICompatProvider({
      apiKey: "test",
      baseUrl: "https://api.example/v1",
      apiFormat: "chat_completions",
      maxOutputTokens: 64,
      fetchImpl,
    });
    const res = await provider.chat(opts);

    expect(res.text).toBe("ok");
    expect(bodies).toHaveLength(2);
    expect(bodies[0]?.max_tokens).toBe(64);
    expect(bodies[1]?.max_completion_tokens).toBe(64);
    expect(bodies[1]?.max_tokens).toBeUndefined();
  });

  it("captures reasoning_content for replay", async () => {
    const fetchImpl: typeof fetch = async () => jsonResponse(completion("answer", "step 1"));
    const provider = new OpenAICompatProvider({
      apiKey: "test",
      baseUrl: "https://api.example/v1",
      apiFormat: "chat_completions",
      quirks: resolveQuirks("deepseek"),
      fetchImpl,
    });
    const res = await provider.chat(opts);
    expect(res.reasoningContent).toBe("step 1");
  });

  it("drops reasoning once after a 400 and retries", async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const fetchImpl: typeof fetch = async (_input, init) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      bodies.push(body);
      if (bodies.length === 1) {
        return jsonResponse(
          {
            error: {
              message: "400 invalid reasoning: thinking is not supported by this model",
              type: "invalid_request_error",
            },
          },
          400,
        );
      }
      return jsonResponse(completion("ok"));
    };
    const provider = new OpenAICompatProvider({
      apiKey: "test",
      baseUrl: "https://api.deepseek.com/v1",
      apiFormat: "chat_completions",
      quirks: resolveQuirks("deepseek"),
      reasoningLevel: "high",
      fetchImpl,
    });
    const res = await provider.chat(opts);
    expect(res.text).toBe("ok");
    expect(bodies[0]?.thinking).toEqual({ type: "enabled" });
    expect(bodies[1]?.thinking).toBeUndefined();
  });

  it("sends num_ctx for local Ollama requests", async () => {
    let body: Record<string, unknown> = {};
    let authHeader = "unset";
    const fetchImpl: typeof fetch = async (_input, init) => {
      body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      const headers = new Headers(init?.headers);
      authHeader = headers.get("authorization") ?? "missing";
      return jsonResponse(completion("local"));
    };
    const provider = new OpenAICompatProvider({
      apiKey: "",
      baseUrl: "http://localhost:11434/v1",
      apiFormat: "chat_completions",
      quirks: resolveQuirks("ollama"),
      omitAuth: true,
      fetchImpl,
    });
    await provider.chat(opts);
    expect(body.options).toEqual({ num_ctx: 32768 });
    expect(authHeader).toBe("missing");
  });

  it("uses the Responses API for GPT-5-class models", async () => {
    let url = "";
    let body: Record<string, unknown> = {};
    const fetchImpl: typeof fetch = async (input, init) => {
      url = String(input);
      body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      return jsonResponse({
        id: "resp_1",
        object: "response",
        created_at: 0,
        model: "gpt-5",
        output: [
          {
            type: "message",
            id: "msg_1",
            role: "assistant",
            status: "completed",
            content: [{ type: "output_text", text: "hello", annotations: [] }],
          },
          {
            type: "function_call",
            id: "fc_1",
            call_id: "call_1",
            name: "read_file",
            arguments: '{"path":"a.txt"}',
            status: "completed",
          },
        ],
        output_text: "hello",
        usage: {
          input_tokens: 4,
          output_tokens: 5,
          total_tokens: 9,
          input_tokens_details: { cached_tokens: 0, cache_write_tokens: 0 },
          output_tokens_details: { reasoning_tokens: 2 },
        },
      });
    };

    const provider = new OpenAICompatProvider({
      apiKey: "test",
      baseUrl: "https://api.openai.com/v1",
      apiFormat: "responses",
      reasoningLevel: "medium",
      fetchImpl,
    });
    const res = await provider.chat(opts);

    expect(url).toContain("/responses");
    expect(body.instructions).toBe("be brief");
    expect(Array.isArray(body.input)).toBe(true);
    expect(body.reasoning).toEqual({ effort: "medium", summary: "auto" });
    expect(res.text).toBe("hello");
    expect(res.toolCalls[0]).toMatchObject({ id: "call_1", name: "read_file" });
    expect(res.toolCalls[0]?.args).toEqual({ path: "a.txt" });
    expect(res.thoughtTokens).toBe(2);
  });

  it("selects responses only for listed model prefixes", () => {
    expect(selectApiFormat("openai", "gpt-5-mini")).toBe("responses");
    expect(selectApiFormat("openai", "o3-mini")).toBe("responses");
    expect(selectApiFormat("openai", "gpt-4.1")).toBe("chat_completions");
    expect(selectApiFormat("groq", "llama-3.3-70b-versatile")).toBe("chat_completions");
  });
});

describe("Anthropic message conversion", () => {
  const tools: ToolSchema[] = [
    { name: "read_file", description: "Read a file", parameters: { type: "object", properties: {} } },
  ];

  it("maps assistant tool calls and tool results to content blocks", () => {
    const messages: ChatMessage[] = [
      { role: "user", content: "open it" },
      {
        role: "assistant",
        content: "",
        tool_calls: [{ id: "toolu_1", name: "read_file", args: { path: "a" } }],
      },
      { role: "tool", tool_call_id: "toolu_1", content: "contents" },
    ];
    const out = toAnthropicMessages(messages);
    expect(out[0]).toEqual({ role: "user", content: "open it" });
    expect(out[1]).toMatchObject({
      role: "assistant",
      content: [{ type: "tool_use", id: "toolu_1", name: "read_file", input: { path: "a" } }],
    });
    expect(out[2]).toMatchObject({
      role: "user",
      content: [{ type: "tool_result", tool_use_id: "toolu_1", content: "contents" }],
    });
  });

  it("replays thinking blocks with their signatures", () => {
    const out = toAnthropicMessages([
      {
        role: "assistant",
        content: "done",
        reasoning_content: "thought",
        raw_parts: { signatures: ["sig-1"] },
      },
    ]);
    expect(out[0]).toMatchObject({
      role: "assistant",
      content: [
        { type: "thinking", thinking: "thought", signature: "sig-1" },
        { type: "text", text: "done" },
      ],
    });
  });

  it("converts tool schemas to input_schema", () => {
    expect(toAnthropicTools(tools)[0]).toMatchObject({
      name: "read_file",
      input_schema: { type: "object" },
    });
  });
});

describe("Anthropic transport", () => {
  it("sends native headers and parses text/tool/signature blocks", async () => {
    let url = "";
    let body: Record<string, unknown> = {};
    let apiKeyHeader = "";
    let versionHeader = "";
    const fetchImpl: typeof fetch = async (input, init) => {
      url = String(input);
      body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      const headers = new Headers(init?.headers);
      apiKeyHeader = headers.get("x-api-key") ?? "";
      versionHeader = headers.get("anthropic-version") ?? "";
      return jsonResponse({
        id: "msg_1",
        type: "message",
        role: "assistant",
        model: "claude-sonnet-4-5",
        content: [
          { type: "thinking", thinking: "step", signature: "sig-1" },
          { type: "text", text: "done" },
          {
            type: "tool_use",
            id: "toolu_1",
            name: "read_file",
            input: { path: "a.txt" },
            caller: { type: "direct" },
          },
        ],
        stop_reason: "tool_use",
        stop_sequence: null,
        usage: { input_tokens: 5, output_tokens: 7 },
      });
    };

    const provider = new AnthropicProvider({
      apiKey: "sk-ant-test",
      baseUrl: "https://api.anthropic.com",
      headers: { "anthropic-version": "2023-06-01" },
      maxTokens: 4096,
      reasoningLevel: "high",
      fetchImpl,
    });
    const res = await provider.chat(opts);

    expect(url).toContain("/v1/messages");
    expect(apiKeyHeader).toBe("sk-ant-test");
    expect(versionHeader).toBe("2023-06-01");
    expect(body.max_tokens).toBe(4096);
    expect(body.thinking).toEqual({
      type: "enabled",
      budget_tokens: 3072,
      display: "summarized",
    });
    expect(res.text).toBe("done");
    expect(res.toolCalls[0]).toMatchObject({ id: "toolu_1", name: "read_file" });
    expect(res.toolCalls[0]?.args).toEqual({ path: "a.txt" });
    expect(res.reasoningContent).toBe("step");
    expect(res.rawParts?.signatures).toEqual(["sig-1"]);
  });
});

describe("provider error hints", () => {
  it("returns recovery copy for auth, model and network failures", () => {
    expect(providerErrorHint(new Error("401 Unauthorized"), { providerId: "openai" })).toContain(
      "Key rejected by OpenAI",
    );
    expect(
      providerErrorHint(new Error("404 model not found"), { providerId: "groq", model: "x" }),
    ).toContain("/model");
    expect(providerErrorHint(new Error("fetch failed"), { providerId: "deepseek" })).toContain(
      "Cannot reach api.deepseek.com",
    );
    expect(providerErrorHint(new Error("boom"), { providerId: "openai" })).toBeNull();
    expect(providerErrorHint(new Error("401"), {})).toBeNull();
  });

  it("formatLlmError uses provider-aware copy when an id is supplied", () => {
    const text = formatLlmError(new Error("401 Unauthorized"), "gpt-4.1", "openai");
    expect(text).toContain("/provider");
    expect(text).not.toContain("GEMINI_API_KEY");
  });
});
