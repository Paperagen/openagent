import { z } from "zod";

/**
 * Core provider data model.
 *
 * Providers are data, not code paths: a single descriptor drives config
 * validation, client construction, model discovery and (later) the `/provider`
 * wizard. See `docs/providers/PROVIDER_MATRIX.md` and `docs/providers/QUIRKS.md`.
 */

export const TransportKindSchema = z.enum([
  "openai-compatible",
  "local",
  "gemini-native",
  "anthropic-native",
]);
export type TransportKind = z.infer<typeof TransportKindSchema>;

/** Wire format used for the request body. */
export const ApiFormatSchema = z.enum(["chat_completions", "responses", "responses_compat"]);
export type ApiFormat = z.infer<typeof ApiFormatSchema>;

export const MaxTokensFieldSchema = z.enum(["max_tokens", "max_completion_tokens"]);
export type MaxTokensField = z.infer<typeof MaxTokensFieldSchema>;

export const ReasoningWireFormatSchema = z.enum([
  "none",
  "reasoning_effort",
  "reasoning_object",
  "thinking_type",
  "deepseek_compatible",
  "zai_compatible",
]);
export type ReasoningWireFormat = z.infer<typeof ReasoningWireFormatSchema>;

export const ReasoningLevelSchema = z.enum(["low", "medium", "high", "xhigh", "max"]);
export type ReasoningLevel = z.infer<typeof ReasoningLevelSchema>;

/** Minimum capability surface the agent loop needs to adapt to. */
export const CapabilityFlagsSchema = z.object({
  tools: z.boolean().default(true),
  vision: z.boolean().default(true),
  reasoning: z.boolean().default(false),
  streaming: z.boolean().default(true),
});
export type CapabilityFlags = z.infer<typeof CapabilityFlagsSchema>;

const ReasoningQuirksSchema = z.object({
  mode: z.enum(["none", "levels", "toggle", "always-on"]).default("none"),
  levels: z.array(ReasoningLevelSchema).default([]),
  defaultLevel: ReasoningLevelSchema.optional(),
  wireFormat: ReasoningWireFormatSchema.default("none"),
  disableFormat: z.enum(["thinking_type_disabled"]).optional(),
});

/** Default quirks object; Zod v4 wants the output value, not `{}`. */
function emptyQuirks(): TransportQuirks {
  return {
    apiFormat: "chat_completions",
    maxTokensField: "max_tokens",
    authHeader: "authorization",
    authScheme: "bearer",
    extraHeaders: {},
    removeBodyFields: [],
    supportsImageInputs: true,
    supportsToolStreaming: false,
    preserveReasoningContent: false,
    requireReasoningContentOnAssistantMessages: false,
    numCtx: false,
    reasoning: { mode: "none", levels: [], wireFormat: "none" },
  };
}

function defaultCapabilities(): CapabilityFlags {
  return { tools: true, vision: true, reasoning: false, streaming: true };
}

/**
 * Per-transport request shaping. Profile overrides are merged on top of these
 * defaults by `resolveQuirks()`; descriptors should stay minimal.
 */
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
  /** Ollama's shim silently truncates unless `options.num_ctx` is sent. */
  numCtx: z.boolean().default(false),
  reasoning: ReasoningQuirksSchema.default(() => ReasoningQuirksSchema.parse({})),
  /** Override the discovery/request path (e.g. "/responses"). */
  endpointPath: z.string().optional(),
  maxContextLength: z.number().int().positive().optional(),
});
export type TransportQuirks = z.infer<typeof TransportQuirksSchema>;

/**
 * A registry entry. `detectPriority` > 0 opts the provider into env autodetect;
 * lower numbers win (see PROVIDER_MATRIX.md §4). Use 0 to opt out.
 */
export const ProviderDescriptorSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  transport: TransportKindSchema,
  baseUrl: z.string().min(1),
  envVars: z.array(z.string().min(1)).default([]),
  defaultModel: z.string().min(1),
  setupUrl: z.string().min(1).optional(),
  notes: z.string().optional(),
  detectPriority: z.number().int().nonnegative().default(0),
  requiresAccountId: z.boolean().default(false),
  /**
   * Model id prefixes that should use the `responses` wire format once Phase 2
   * lands. Recorded now so discovery/selection logic can honour it later.
   */
  responsesModelPrefixes: z.array(z.string()).default([]),
  capabilities: CapabilityFlagsSchema.default(defaultCapabilities),
  quirks: TransportQuirksSchema.default(emptyQuirks),
});
export type ProviderDescriptor = z.infer<typeof ProviderDescriptorSchema>;

// ---------------------------------------------------------------------------
// Profiles
// ---------------------------------------------------------------------------

export const ProviderProfileSchema = z.object({
  id: z.string().min(1),
  providerId: z.string().min(1),
  name: z.string().min(1),
  baseUrl: z.string().min(1),
  model: z.string().min(1),
  apiFormat: ApiFormatSchema.default("chat_completions"),
  authHeader: z.string().optional(),
  authScheme: z.enum(["bearer", "raw"]).default("bearer"),
  customHeaders: z.record(z.string(), z.string()).default({}),
  maxContextLength: z.number().int().positive().optional(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type ProviderProfile = z.infer<typeof ProviderProfileSchema>;

export const ProfilesFileSchema = z
  .object({
    version: z.literal(1),
    activeProfileId: z.string().nullable().default(null),
    profiles: z.array(ProviderProfileSchema).default([]),
  })
  .superRefine((val, ctx) => {
    const ids = new Set<string>();
    for (const p of val.profiles) {
      if (ids.has(p.id)) {
        ctx.addIssue({ code: "custom", message: `duplicate profile id: ${p.id}` });
      }
      ids.add(p.id);
    }
    if (val.activeProfileId && !ids.has(val.activeProfileId)) {
      ctx.addIssue({
        code: "custom",
        message: `activeProfileId not found: ${val.activeProfileId}`,
      });
    }
  });
export type ProfilesFile = z.infer<typeof ProfilesFileSchema>;

export const CredentialsFileSchema = z.object({
  version: z.literal(1),
  keys: z.record(z.string(), z.object({ apiKey: z.string() })).default({}),
});
export type CredentialsFile = z.infer<typeof CredentialsFileSchema>;

/** Input accepted by `createProfile`/`updateProfile` (id/timestamps generated). */
export interface ProviderProfileInput {
  readonly providerId: string;
  readonly name: string;
  readonly baseUrl?: string;
  readonly model?: string;
  readonly apiFormat?: ApiFormat;
  readonly authHeader?: string;
  readonly authScheme?: "bearer" | "raw";
  readonly customHeaders?: Record<string, string>;
  readonly maxContextLength?: number;
  readonly apiKey?: string;
}

export type ResolvedProviderSource = "cli" | "env" | "profile" | "detect" | "config" | "default";

/** Plain, file-free view of the provider a request will use. */
export interface ResolvedProvider {
  readonly providerId: string;
  readonly profileId: string | null;
  readonly baseUrl: string;
  readonly model: string;
  readonly apiKey: string;
  readonly apiFormat: ApiFormat;
  readonly customHeaders: Record<string, string>;
  readonly source: ResolvedProviderSource;
}
