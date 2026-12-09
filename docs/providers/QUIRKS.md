# Provider Quirks

> **Clean-room specification.** Per-provider transport deviations, written as behavior to implement. Cross-check defaults against each provider's public API docs at implementation time. No OpenClaude or Claude Code source is reproduced.

Status: **Phase 2 implemented; Phase 3 discovery/test added** (see §9)
Related: [`PROVIDER_MATRIX.md`](./PROVIDER_MATRIX.md) · [`PROFILE_SCHEMA.md`](./PROFILE_SCHEMA.md)

---

## 1. Where quirks live

One module (`src/providers/quirks.ts`) owns all provider-specific request shaping. The factory passes a `ResolvedProvider` in and gets a normalized request config out. The agent loop and tool layer stay provider-agnostic.

```ts
export const ApiFormatSchema = z.enum(["chat_completions", "responses", "responses_compat"]);
export const MaxTokensFieldSchema = z.enum(["max_tokens", "max_completion_tokens"]);
export const ReasoningWireFormatSchema = z.enum([
  "none",
  "reasoning_effort",
  "reasoning_object",
  "thinking_type",
  "deepseek_compatible",
  "zai_compatible",
]);

export const TransportQuirksSchema = z.object({
  apiFormat: ApiFormatSchema.default("chat_completions"),
  maxTokensField: MaxTokensFieldSchema.default("max_tokens"),
  authHeader: z.string().default("authorization"),
  authScheme: z.enum(["bearer", "raw"]).default("bearer"),
  extraHeaders: z.record(z.string(), z.string()).default({}),
  removeBodyFields: z.array(z.string()).default([]),
  supportsImageInputs: z.boolean().default(true),
  supportsToolStreaming: z.boolean().default(false),
  preserveReasoningContent: z.boolean().default(false),
  requireReasoningContentOnAssistantMessages: z.boolean().default(false),
  reasoning: z.object({
    mode: z.enum(["none", "levels", "toggle", "always-on"]).default("none"),
    levels: z.array(z.enum(["low", "medium", "high", "xhigh", "max"])).default([]),
    defaultLevel: z.enum(["low", "medium", "high", "xhigh", "max"]).optional(),
    wireFormat: ReasoningWireFormatSchema.default("none"),
    disableFormat: z.enum(["thinking_type_disabled"]).optional(),
  }).default({}),
  endpointPath: z.string().optional(),       // override, e.g. "/responses"
  maxContextLength: z.number().int().positive().optional(),
});
export type TransportQuirks = z.infer<typeof TransportQuirksSchema>;
```

Build order: `descriptor.quirks` (defaults) → `profile` overrides (`apiFormat`, `authHeader`, `customHeaders`, `maxContextLength`) → runtime env overrides. Profile wins over descriptor.

---

## 2. API format

| Format | Request path | When |
|---|---|---|
| `chat_completions` | `POST {baseUrl}/chat/completions` | Default for almost everything |
| `responses` | `POST {baseUrl}/responses` | OpenAI GPT-5-class models; some gateways |
| `responses_compat` | `POST {baseUrl}/responses` with chat-style body translation | Gateways that expose Responses but not natively |

Rules:
- `responses` uses `input` instead of `messages` and a different tool schema shape. Implement a request/response adapter; do **not** fork the whole provider class.
- If `apiFormat` is `responses` and the model is not in the descriptor's `responsesModelPrefixes`, fall back to `chat_completions` and log once.
- `responses_compat` is a compatibility shim; keep it out of v1 unless a target provider needs it.

---

## 3. Auth headers

| Provider | Header | Scheme | Extra |
|---|---|---|---|
| OpenAI-compatible (generic) | `authorization` | `bearer` | — |
| Anthropic native | `x-api-key` | `raw` | `anthropic-version: 2023-06-01` |
| Azure OpenAI | `api-key` | `raw` | deployment name in path |
| Cloudflare Workers AI | `authorization` | `bearer` | account id in base URL |
| OpenRouter | `authorization` | `bearer` | `HTTP-Referer`, `X-Title` |
| GitHub Models | `authorization` | `bearer` | `Accept: application/json` |
| Local (Ollama/LM Studio) | — | — | omit auth entirely |

Rules:
- Never send an `Authorization` header to a `http://localhost` or `127.0.0.1` base URL unless the user explicitly set a key.
- Header names are case-insensitive; normalize to lowercase in the client.
- Custom headers from the profile are merged **after** defaults so a user can override.

---

## 4. Token field

Newer OpenAI models reject `max_tokens`; most compatible servers reject `max_completion_tokens`.

| Field | Providers |
|---|---|
| `max_tokens` | DeepSeek, Groq, Mistral, xAI, Fireworks, Together, Z.AI, Moonshot, MiniMax, Ollama, LM Studio, most gateways |
| `max_completion_tokens` | OpenAI GPT-5-class, some Azure deployments |

If the provider returns a 400 naming the other field, retry **once** with the swapped field and remember the choice for the session. Log the swap at debug level only.

---

## 5. Reasoning wire formats

| Format | Request shape | Providers |
|---|---|---|
| `none` | no reasoning params | Mistral, Groq (most), local |
| `reasoning_effort` | `reasoning_effort: low\|medium\|high` | OpenAI, some gateways |
| `reasoning_object` | `reasoning: { effort }` | OpenAI Responses |
| `thinking_type` | `thinking: { type: "enabled"\|"disabled" }` | Anthropic-native, Gemini-compatible shims |
| `deepseek_compatible` | `thinking` + preserve `reasoning_content` on assistant turns | DeepSeek reasoner |
| `zai_compatible` | `thinking: { type }` + GLM-specific fields | Z.AI GLM |

Rules:
- Reasoning is **opt-in per request** via the agent's `/thinking` setting, mapped to the tier (`off` / `summary` / `full`).
- If reasoning params cause a 400, drop them, retry once, and surface a dim warning: `Reasoning unsupported by <provider>; continuing without it.`
- Never inject reasoning content into tool results or memory.

---

## 6. Provider quirk table

| Provider | apiFormat | maxTokensField | Reasoning | Notable extras |
|---|---|---|---|---|
| `openai` | `responses` for GPT-5*, else `chat_completions` | `max_completion_tokens` for newer | `reasoning_object` on Responses; none on chat | — |
| `openrouter` | `chat_completions` | `max_tokens` | passthrough | Attribution headers |
| `deepseek` | `chat_completions` | `max_tokens` | `deepseek_compatible` | Preserve `reasoning_content` |
| `groq` | `chat_completions` | `max_tokens` | `none` | Strict tool schemas on some models |
| `mistral` | `chat_completions` | `max_tokens` | `none` | — |
| `xai` | `chat_completions` | `max_tokens` | `none` | — |
| `fireworks` | `chat_completions` | `max_tokens` | `none` | Full model path ids |
| `together` | `chat_completions` | `max_tokens` | `none` | — |
| `zai` | `chat_completions` | `max_tokens` | `zai_compatible` | Coding-plan base URL |
| `moonshot` | `chat_completions` | `max_tokens` | `none` | `requireReasoningContentOnAssistantMessages` |
| `minimax` | `chat_completions` | `max_tokens` | `none` | Verify regional host |
| `github-models` | `chat_completions` | `max_tokens` | `none` | — |
| `cloudflare-workers-ai` | `chat_completions` | `max_tokens` | `none` | Account id in path |
| `ollama` | `chat_completions` | `max_tokens` | `none` | Send `num_ctx` (default 32768) |
| `lm-studio` | `chat_completions` | `max_tokens` | `none` | — |
| `gemini` | native | — | `thinking_type` | Preserve thought signatures |
| `anthropic` | native | — | `thinking_type` | `anthropic-version` header |

---

## 7. Special cases

### Ollama context window
Ollama's OpenAI shim silently truncates history unless a context size is requested. Send `options: { num_ctx: <n> }` on the **native** `/api/chat` path, or set the equivalent request field when using the shim. Default 32768; allow profile override. Do not claim a larger window than the loaded model supports.

### Anthropic native auth and discovery
Send `x-api-key` (raw scheme) plus `anthropic-version: 2023-06-01`. The official JS SDK defaults an `apiKey` to `Authorization: Bearer`, so the adapter passes `apiKey: null` and sets `x-api-key` explicitly; many Anthropic-compatible gateways reject Bearer. Discovery and the wizard connection test use `GET {baseUrl}/v1/models` with the same headers.

### Gemini thought signatures
When talking to a Gemini-compatible endpoint through an OpenAI shim, assistant turns may carry a thought signature. Preserve it on replay; dropping it breaks multi-turn reasoning. Store it on the message's opaque metadata, never in visible text.

### Azure deployment paths
`baseUrl` includes the resource; the model field is the **deployment name**, not the model id. Do not append `/models` discovery to Azure hosts; the catalog endpoint differs.

### OpenRouter attribution
Send `HTTP-Referer: https://github.com/<owner>/<repo>` and `X-Title: OpenAgent` when not already set. Purely informational; never required.

### Local reachability
Probe `GET {baseUrl}/models` with a 750 ms timeout. If unreachable, do not block startup; mark the profile `offline` in the wizard and let the user retry.

---

## 8. Failure handling

| Symptom | Response |
|---|---|
| 401 / 403 | "Key rejected by `<provider>`. Run `/provider` to update it." Do not retry. |
| 404 on model | Show the model id + "Run `/model` to pick another." Do not retry. |
| 400 naming a token field | Swap once, retry, remember for session. |
| 400 naming reasoning | Drop reasoning, retry once, warn dim. |
| 429 / 5xx | Existing backoff in `llm.ts` applies. |
| Network/DNS | "Cannot reach `<host>`. Check the base URL or your connection." |

All provider-specific errors must pass through `formatLlmError` so users get exact recovery guidance, not raw JSON.

---

## 9. Acceptance criteria

- [x] `TransportQuirksSchema` validates every descriptor; defaults fill missing fields.
- [x] Profile overrides beat descriptor defaults; runtime env beats both.
- [x] max-token-field auto-swap retries exactly once and is covered by a unit test.
- [x] Reasoning fallback retries once and never crashes the turn.
- [x] Local providers never receive an auth header unless a key is set.
- [x] Error strings match the table (§8) and include a recovery command.
- [x] No provider-specific branching exists in `agent.ts` or `tools.ts`.
- [x] `/provider` wizard saves profiles/keys atomically and only on confirm.

### Implementation notes (Phase 2)

1. **Responses adapter** lives in `src/providers/responses.ts`. The factory picks
   `responses` only when the model matches a descriptor `responsesModelPrefixes`
   entry; `selectApiFormat()` keeps every other model on chat completions.
2. **Anthropic native** (`src/providers/anthropic.ts`) uses the official SDK:
   `x-api-key` + `anthropic-version`, tool-use blocks, and extended thinking with
   signature replay when `raw_parts.signatures` is present.
3. **Reasoning** is derived from `config.reasoning` (`summary → medium`,
   `full → high`, `off → none`) and shaped per `reasoning.wireFormat`. A 400
   naming reasoning/thinking drops the field and retries once.
4. **Token fields** are only sent when `max_output_tokens` is configured; a 400
   naming the field swaps it once and remembers the choice on the provider
   instance.
5. **Ollama** sets `numCtx: true`, so the chat body includes
   `options: { num_ctx: maxContextLength ?? 32768 }`.
6. **Gemini thought signatures** were already preserved by the native provider;
   the OpenAI-compatible path additionally captures `reasoning_content` for
   DeepSeek and Moonshot replay.
