import { z } from "zod";
import { ProviderDescriptorSchema, type ProviderDescriptor } from "./types.js";

function define(input: z.input<typeof ProviderDescriptorSchema>): ProviderDescriptor {
  return ProviderDescriptorSchema.parse(input);
}

export const DEFAULT_PROVIDER_ID = "gemini";

/**
 * V1 provider matrix (see `docs/providers/PROVIDER_MATRIX.md` §3).
 * `detectPriority` follows the env autodetect order in §4; 0 means "explicit
 * selection only".
 */
export const PROVIDERS: readonly ProviderDescriptor[] = [
  define({
    id: "openai",
    label: "OpenAI",
    transport: "openai-compatible",
    baseUrl: "https://api.openai.com/v1",
    envVars: ["OPENAI_API_KEY"],
    defaultModel: "gpt-4.1",
    setupUrl: "https://platform.openai.com/api-keys",
    detectPriority: 1,
    responsesModelPrefixes: ["gpt-5", "o1", "o3", "o4"],
    quirks: { maxTokensField: "max_completion_tokens" },
  }),
  define({
    id: "openrouter",
    label: "OpenRouter",
    transport: "openai-compatible",
    baseUrl: "https://openrouter.ai/api/v1",
    envVars: ["OPENROUTER_API_KEY"],
    defaultModel: "openai/gpt-4o",
    setupUrl: "https://openrouter.ai/keys",
    detectPriority: 2,
    quirks: {
      extraHeaders: {
        "HTTP-Referer": "https://github.com/openagent/openagent",
        "X-Title": "OpenAgent",
      },
    },
  }),
  define({
    id: "deepseek",
    label: "DeepSeek",
    transport: "openai-compatible",
    baseUrl: "https://api.deepseek.com/v1",
    envVars: ["DEEPSEEK_API_KEY"],
    defaultModel: "deepseek-chat",
    setupUrl: "https://platform.deepseek.com/api_keys",
    detectPriority: 3,
    quirks: {
      preserveReasoningContent: true,
      reasoning: { mode: "toggle", wireFormat: "deepseek_compatible" },
    },
  }),
  define({
    id: "groq",
    label: "Groq",
    transport: "openai-compatible",
    baseUrl: "https://api.groq.com/openai/v1",
    envVars: ["GROQ_API_KEY"],
    defaultModel: "llama-3.3-70b-versatile",
    setupUrl: "https://console.groq.com/keys",
    detectPriority: 4,
  }),
  define({
    id: "mistral",
    label: "Mistral",
    transport: "openai-compatible",
    baseUrl: "https://api.mistral.ai/v1",
    envVars: ["MISTRAL_API_KEY"],
    defaultModel: "mistral-large-latest",
    setupUrl: "https://console.mistral.ai/api-keys",
    detectPriority: 5,
  }),
  define({
    id: "xai",
    label: "xAI",
    transport: "openai-compatible",
    baseUrl: "https://api.x.ai/v1",
    envVars: ["XAI_API_KEY"],
    defaultModel: "grok-4",
    setupUrl: "https://console.x.ai",
    detectPriority: 6,
  }),
  define({
    id: "gemini",
    label: "Google Gemini",
    transport: "gemini-native",
    baseUrl: "https://generativelanguage.googleapis.com",
    envVars: ["GEMINI_API_KEY", "GOOGLE_API_KEY"],
    defaultModel: "gemini-3.5-flash-lite",
    setupUrl: "https://aistudio.google.com/apikey",
    detectPriority: 7,
    quirks: { reasoning: { mode: "levels", levels: ["low", "high"], wireFormat: "thinking_type" } },
  }),
  define({
    id: "fireworks",
    label: "Fireworks",
    transport: "openai-compatible",
    baseUrl: "https://api.fireworks.ai/inference/v1",
    envVars: ["FIREWORKS_API_KEY"],
    defaultModel: "accounts/fireworks/models/llama-v3p3-70b-instruct",
    setupUrl: "https://fireworks.ai/account/api-keys",
    detectPriority: 8,
  }),
  define({
    id: "together",
    label: "Together AI",
    transport: "openai-compatible",
    baseUrl: "https://api.together.xyz/v1",
    envVars: ["TOGETHER_API_KEY"],
    defaultModel: "meta-llama/Llama-3.3-70B-Instruct-Turbo",
    setupUrl: "https://api.together.ai/settings/api-keys",
    detectPriority: 9,
  }),
  define({
    id: "zai",
    label: "Z.AI",
    transport: "openai-compatible",
    baseUrl: "https://api.z.ai/api/paas/v4",
    envVars: ["ZAI_API_KEY"],
    defaultModel: "glm-4.6",
    setupUrl: "https://z.ai/manage-apikey/apikey-list",
    detectPriority: 10,
    notes: "Coding plan uses https://api.z.ai/api/coding/paas/v4.",
    quirks: { reasoning: { mode: "toggle", wireFormat: "zai_compatible" } },
  }),
  define({
    id: "moonshot",
    label: "Moonshot (Kimi)",
    transport: "openai-compatible",
    baseUrl: "https://api.moonshot.ai/v1",
    envVars: ["MOONSHOT_API_KEY"],
    defaultModel: "kimi-k2",
    setupUrl: "https://platform.moonshot.ai/console/api-keys",
    detectPriority: 11,
    quirks: { requireReasoningContentOnAssistantMessages: true },
  }),
  define({
    id: "minimax",
    label: "MiniMax",
    transport: "openai-compatible",
    baseUrl: "https://api.minimax.chat/v1",
    envVars: ["MINIMAX_API_KEY"],
    defaultModel: "MiniMax-M1",
    setupUrl: "https://platform.minimax.io",
  }),
  define({
    id: "github-models",
    label: "GitHub Models",
    transport: "openai-compatible",
    baseUrl: "https://models.github.ai/inference",
    envVars: ["GITHUB_TOKEN", "GH_TOKEN"],
    defaultModel: "openai/gpt-4o",
    setupUrl: "https://github.com/settings/tokens",
    quirks: { extraHeaders: { Accept: "application/json" } },
  }),
  define({
    id: "opencode-zen",
    label: "OpenCode Zen",
    transport: "openai-compatible",
    baseUrl: "https://opencode.ai/zen/v1",
    envVars: ["OPENCODE_API_KEY"],
    defaultModel: "gpt-5-nano",
  }),
  define({
    id: "requesty",
    label: "Requesty",
    transport: "openai-compatible",
    baseUrl: "https://router.requesty.ai/v1",
    envVars: ["REQUESTY_API_KEY"],
    defaultModel: "openai/gpt-4o-mini",
    setupUrl: "https://app.requesty.ai/api-keys",
  }),
  define({
    id: "nearai",
    label: "NEAR AI",
    transport: "openai-compatible",
    baseUrl: "https://cloud-api.near.ai/v1",
    envVars: ["NEARAI_API_KEY"],
    defaultModel: "anthropic/claude-sonnet-4",
  }),
  define({
    id: "cloudflare-workers-ai",
    label: "Cloudflare Workers AI",
    transport: "openai-compatible",
    baseUrl: "https://api.cloudflare.com/client/v4/accounts/<ACCOUNT_ID>/ai/v1",
    envVars: ["CLOUDFLARE_API_TOKEN"],
    defaultModel: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    setupUrl: "https://dash.cloudflare.com/profile/api-tokens",
    requiresAccountId: true,
  }),
  define({
    id: "cerebras",
    label: "Cerebras",
    transport: "openai-compatible",
    baseUrl: "https://api.cerebras.ai/v1",
    envVars: ["CEREBRAS_API_KEY"],
    defaultModel: "llama-3.3-70b",
    setupUrl: "https://cloud.cerebras.ai",
  }),
  define({
    id: "ollama",
    label: "Ollama (local)",
    transport: "local",
    baseUrl: "http://localhost:11434/v1",
    envVars: [],
    defaultModel: "qwen2.5-coder:7b",
    setupUrl: "https://ollama.com",
    detectPriority: 12,
    quirks: { maxContextLength: 32768, supportsImageInputs: false, numCtx: true },
  }),
  define({
    id: "lm-studio",
    label: "LM Studio (local)",
    transport: "local",
    baseUrl: "http://localhost:1234/v1",
    envVars: [],
    defaultModel: "local-model",
    setupUrl: "https://lmstudio.ai",
    detectPriority: 13,
  }),
  define({
    id: "anthropic",
    label: "Anthropic",
    transport: "anthropic-native",
    baseUrl: "https://api.anthropic.com",
    envVars: ["ANTHROPIC_API_KEY"],
    defaultModel: "claude-sonnet-4-5",
    setupUrl: "https://console.anthropic.com/settings/keys",
    notes: "Native Messages API transport with extended thinking.",
    quirks: {
      authHeader: "x-api-key",
      authScheme: "raw",
      extraHeaders: { "anthropic-version": "2023-06-01" },
      reasoning: { mode: "toggle", wireFormat: "thinking_type" },
    },
  }),
];

const PROVIDER_MAP: ReadonlyMap<string, ProviderDescriptor> = new Map(
  PROVIDERS.map((p) => [p.id, p] as const),
);

export function getProvider(id: string): ProviderDescriptor | undefined {
  return PROVIDER_MAP.get(id.trim().toLowerCase());
}

export function requireProvider(id: string): ProviderDescriptor {
  const descriptor = getProvider(id);
  if (!descriptor) {
    throw new Error(`Unknown provider id '${id}'. Run /provider to choose one.`);
  }
  return descriptor;
}

export function isKnownProvider(id: string): boolean {
  return getProvider(id) !== undefined;
}

export function listProviders(): readonly ProviderDescriptor[] {
  return PROVIDERS;
}

/** Providers eligible for env autodetect, in priority order. */
export function autodetectCandidates(): readonly ProviderDescriptor[] {
  return PROVIDERS.filter((p) => p.detectPriority > 0).sort(
    (a, b) => a.detectPriority - b.detectPriority,
  );
}

export function isLocalBaseUrl(baseUrl: string): boolean {
  try {
    const host = new URL(baseUrl).hostname.toLowerCase();
    return (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "0.0.0.0" ||
      host === "::1" ||
      host === "[::1]"
    );
  } catch {
    return false;
  }
}

/**
 * Whether the provider needs a credential before a request can be attempted.
 * Local transports and loopback base URLs are allowed to run keyless.
 */
export function providerNeedsKey(providerId: string, baseUrl = ""): boolean {
  const descriptor = getProvider(providerId);
  if (!descriptor) return true;
  if (descriptor.transport === "local") return false;
  if (isLocalBaseUrl(baseUrl || descriptor.baseUrl)) return false;
  return true;
}

export function providerMissingKeyMessage(providerId: string, baseUrl = ""): string {
  const descriptor = getProvider(providerId);
  const label = descriptor?.label ?? providerId;
  const envVar = descriptor?.envVars[0];
  const kbHint = envVar
    ? `Set ${envVar} in your environment or .env`
    : "Run /provider to configure a key";
  const setup = descriptor?.setupUrl ? ` Get one at ${descriptor.setupUrl}.` : "";
  return `API key missing for ${label}. ${kbHint}.${setup}`;
}

export function providerBaseUrlHasPlaceholder(baseUrl: string): boolean {
  return /<[A-Z0-9_]+>/.test(baseUrl);
}
