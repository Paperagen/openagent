# Provider Matrix

> **Clean-room specification.** Derived from observed behavior, public provider documentation, and OpenClaude's feature surface. No OpenClaude or Claude Code source is reproduced here. Treat this as acceptance criteria, not as code to port.

Status: **Phase 0–3 implemented** (see §9)
Owner: OpenAgent core
Related: [`PROFILE_SCHEMA.md`](./PROFILE_SCHEMA.md) · [`QUIRKS.md`](./QUIRKS.md) · [`../ui/PROVIDER_WIZARD_SPEC.md`](../ui/PROVIDER_WIZARD_SPEC.md)

---

## 1. Why a registry (not an enum)

Today provider choice is a two-value enum (`src/types.ts:39`), threaded through `config.ts`, `llm.ts`, and `cli.tsx`. Adding a provider means editing four files and a switch statement.

Target: **providers are data**. A single descriptor table drives config validation, client construction, model discovery, the `/provider` wizard, and diagnostics. Adding a provider is a ~10-line object, not a code path.

Key insight: roughly 90% of providers speak OpenAI-compatible `/v1/chat/completions`. The existing `OpenAICompatProvider` (`src/llm.ts:638`) already handles them. Native Gemini and native Anthropic are the only real special cases.

---

## 2. Transport families

| Transport | Client | Used by |
|---|---|---|
| `openai-compatible` | `OpenAICompatProvider` (existing) | OpenAI, OpenRouter, DeepSeek, Groq, Mistral, xAI, Fireworks, Together, Z.AI, Moonshot, MiniMax, GitHub Models, OpenCode Zen, Requesty, NEAR AI, Cloudflare, Cerebras |
| `local` | `OpenAICompatProvider` with no key | Ollama, LM Studio, vLLM |
| `gemini-native` | `GeminiProvider` (existing) | Google Gemini |
| `anthropic-native` | New fetch-based adapter | Anthropic |

`local` is a labeling distinction (no auth, reachability probe) — it does **not** need its own transport code.

---

## 3. V1 provider matrix

Defaults are **hints**. Always allow discovery and manual override; model names drift faster than releases.

| id | Transport | Auth | Base URL | Env var | Default model (hint) | Notes |
|---|---|---|---|---|---|---|
| `openai` | openai-compatible | bearer | `https://api.openai.com/v1` | `OPENAI_API_KEY` | `gpt-4.1` | `responses` format for GPT-5-class models |
| `openrouter` | openai-compatible | bearer | `https://openrouter.ai/api/v1` | `OPENROUTER_API_KEY` | `openai/gpt-4o` | Send `HTTP-Referer` + `X-Title` attribution headers |
| `deepseek` | openai-compatible | bearer | `https://api.deepseek.com/v1` | `DEEPSEEK_API_KEY` | `deepseek-chat` | `deepseek-reasoner`; reasoning quirks |
| `groq` | openai-compatible | bearer | `https://api.groq.com/openai/v1` | `GROQ_API_KEY` | `llama-3.3-70b-versatile` | Strict tool schema support varies by model |
| `mistral` | openai-compatible | bearer | `https://api.mistral.ai/v1` | `MISTRAL_API_KEY` | `mistral-large-latest` | — |
| `xai` | openai-compatible | bearer | `https://api.x.ai/v1` | `XAI_API_KEY` | `grok-4` | Verify live catalog |
| `fireworks` | openai-compatible | bearer | `https://api.fireworks.ai/inference/v1` | `FIREWORKS_API_KEY` | `accounts/fireworks/models/llama-v3p3-70b-instruct` | Large curated catalog |
| `together` | openai-compatible | bearer | `https://api.together.xyz/v1` | `TOGETHER_API_KEY` | `meta-llama/Llama-3.3-70B-Instruct-Turbo` | — |
| `zai` | openai-compatible | bearer | `https://api.z.ai/api/paas/v4` | `ZAI_API_KEY` | `glm-4.6` | Coding plan uses `/api/coding/paas/v4` |
| `moonshot` | openai-compatible | bearer | `https://api.moonshot.ai/v1` | `MOONSHOT_API_KEY` | `kimi-k2` | Preserve `reasoning_content` on assistant turns |
| `minimax` | openai-compatible | bearer | `https://api.minimax.chat/v1` | `MINIMAX_API_KEY` | `MiniMax-M1` | Verify regional host |
| `github-models` | openai-compatible | bearer | `https://models.github.ai/inference` | `GITHUB_TOKEN` | `openai/gpt-4o` | Also accepts `GH_TOKEN` |
| `opencode-zen` | openai-compatible | bearer | `https://opencode.ai/zen/v1` | `OPENCODE_API_KEY` | (discover) | Pay-as-you-go gateway |
| `requesty` | openai-compatible | bearer | `https://router.requesty.ai/v1` | `REQUESTY_API_KEY` | `openai/gpt-4o-mini` | Regional hosts exist |
| `nearai` | openai-compatible | bearer | `https://cloud-api.near.ai/v1` | `NEARAI_API_KEY` | (discover) | — |
| `cloudflare-workers-ai` | openai-compatible | bearer | `https://api.cloudflare.com/client/v4/accounts/<ACCOUNT_ID>/ai/v1` | `CLOUDFLARE_API_TOKEN` | `@cf/meta/llama-3.3-70b-instruct-fp8-fast` | Requires account id substitution |
| `cerebras` | openai-compatible | bearer | `https://api.cerebras.ai/v1` | `CEREBRAS_API_KEY` | `llama-3.3-70b` | — |
| `ollama` | local | none | `http://localhost:11434/v1` | — | `qwen2.5-coder:7b` | Also probe native `/api/tags`; request `num_ctx` |
| `lm-studio` | local | none | `http://localhost:1234/v1` | — | (discover) | Probe only when explicitly selected |
| `gemini` | gemini-native | api-key | SDK default | `GEMINI_API_KEY` | `gemini-2.5-flash` | Accept `GOOGLE_API_KEY` too |
| `anthropic` | anthropic-native | `x-api-key` | `https://api.anthropic.com` | `ANTHROPIC_API_KEY` | `claude-sonnet-4-5` | Phase 2 |

### Explicitly deferred

`bedrock`, `vertex`, `azure-openai`, OAuth providers (Codex, Copilot), GitHub Enterprise, and branded gateways. They add auth/transport complexity without improving the core "runs anywhere" story. Add them only when a user asks.

---

## 4. Autodetect order

On startup, when no explicit provider/profile is selected, scan env in this order (first match wins):

1. `OPENAI_API_KEY`
2. `OPENROUTER_API_KEY`
3. `DEEPSEEK_API_KEY`
4. `GROQ_API_KEY`
5. `MISTRAL_API_KEY`
6. `XAI_API_KEY`
7. `GEMINI_API_KEY` / `GOOGLE_API_KEY`
8. `FIREWORKS_API_KEY`
9. `TOGETHER_API_KEY`
10. `ZAI_API_KEY`
11. `MOONSHOT_API_KEY`
12. Local probe: Ollama at `http://localhost:11434/api/tags` (short timeout), then LM Studio at `http://localhost:1234/v1/models`

Rules:
- Env scan is synchronous and runs before any network probe.
- A detected provider still opens the wizard **pre-filled**, not auto-saved. Never persist a credential the user did not confirm.
- `OPENAGENT_PROVIDER` / `OPENAGENT_MODEL` / `OPENAGENT_BASE_URL` always win over autodetect.

---

## 5. Model defaults policy

- Descriptor `defaultModel` is a **fallback only**.
- On `/provider` save, call discovery first (`GET /models` with auth). If discovery fails, offer the curated fallback list and "Enter manually".
- Never hard-fail on an unknown model id; the provider's error message is the source of truth.
- Cache discovery per `(profileId, baseUrl)` for the session only; do not persist model lists.

---

## 6. Capability flags

Each descriptor declares the minimum the agent loop needs to adapt:

```ts
capabilities: {
  tools: boolean;      // function calling
  vision: boolean;     // image content parts
  reasoning: boolean;  // emits reasoning/thinking
  streaming: boolean;  // default true
}
```

The loop uses these to:
- drop image parts before sending when `vision === false`
- skip tool schemas when `tools === false` (and warn the user)
- choose whether to render a thinking block

Do **not** over-model capabilities. If unsure, assume `true` and let the provider error guide the fallback.

---

## 7. Acceptance criteria

- [ ] `ProviderNameSchema` is replaced by a registry id validated with `z.string().refine(isKnownProvider)`.
- [ ] `createProvider(cfg)` resolves a descriptor + profile and returns a `BaseLLM` without editing `llm.ts` per provider.
- [ ] `listAvailableModels(cfg)` returns discovered models for `openai-compatible`/`local`, curated list for native transports.
- [ ] Adding a provider is a single descriptor entry; no other file changes required.
- [ ] `npm run typecheck` passes with `strict` + `noUncheckedIndexedAccess`.
- [ ] A unit test asserts every descriptor has a unique id, valid URL, and non-empty default model.

---

## 8. File map (target)

```
src/providers/
  types.ts        ProviderDescriptor, TransportKind, CapabilityFlags (Zod)
  registry.ts     PROVIDERS array + getProvider(id), listProviders()
  detect.ts       detectProviderFromEnv() + probeLocalProviders()
  profiles.ts     profile persistence + active pointer (see PROFILE_SCHEMA.md)
  models.ts       discoverModels(descriptor, profile) + curated fallbacks
  factory.ts      createProvider(cfg): BaseLLM
  quirks.ts       transport quirks applied by the factory (see QUIRKS.md)
```

Touch points in existing code:

| File | Change |
|---|---|
| `src/types.ts` | remove `ProviderNameSchema` enum; re-export registry id type |
| `src/config.ts` | validate provider against registry; add `profileId`, `apiFormat`, `headers` |
| `src/llm.ts` | `createProvider` delegates to `providers/factory`; `listAvailableModels` delegates to `providers/models` |
| `src/cli.tsx` | `/provider` command; replace readline `runFirstRunSetup` |
| `src/ui/Composer.tsx` | add `/provider` to `COMMAND_DESCRIPTIONS` |

---

## 9. Implementation notes (Phase 0–3)

What shipped differs from the draft in a few small ways:

1. **Id validation** is `z.string().min(1).refine(isKnownProvider)` in `src/types.ts`; `ProviderName` is now a `string`, so downstream code should never assume a closed union.
2. **Base URLs may contain placeholders.** `baseUrl` is validated as non-empty because Cloudflare Workers AI needs `<ACCOUNT_ID>` substitution; descriptors are checked with a URL parse after substituting a placeholder in `tests/providers.test.ts`.
3. **`responses` is selected by model prefix.** `selectApiFormat()` routes `responsesModelPrefixes` models to `POST /responses`; everything else uses `chat_completions`. `responses_compat` is treated as `responses` (no v1 descriptor needs it).
4. **Anthropic native is active.** `src/providers/anthropic.ts` implements `x-api-key`, `anthropic-version`, tool-use blocks and extended thinking with signature replay.
5. **First-run writes a profile, not a key.** The TTY wizard creates `profiles.json` + `credentials.json`; `saveGlobalConfig` no longer persists `api_key` (it still parses it for migration).
6. **Local auth omission is real.** `OpenAICompatProvider` installs a fetch wrapper that strips `Authorization` for keyless local/loopback base URLs (QUIRKS.md §3).
7. **`/provider` is a stateful Ink overlay** (`src/ui/ProviderWizard.tsx`): menu → preset → credential → model → confirm, plus edit, delete, and test. Only confirm writes to disk.
8. **Discovery and test share one path.** `testConnection()` issues one `GET /models` (Anthropic: `/v1/models`) and never sends conversation content; the status bar now renders `provider · model` at standard/wide widths.

Phase 2 adds reasoning shaping (per `reasoning.wireFormat`), one-shot max-token-field swap,
one-shot reasoning fallback, Ollama `num_ctx`, `reasoning_content` replay, and
provider-aware error copy. See `QUIRKS.md` §9 for the detail.

Verified by `npm run typecheck`, `npm test` (all suites, including
`tests/providers.test.ts`, `tests/providerPhase2.test.ts`, and
`tests/providerWizard.test.tsx`), and `npm run build`.
