import { requireProvider } from "./registry.js";
import {
  TransportQuirksSchema,
  type ApiFormat,
  type ProviderDescriptor,
  type TransportQuirks,
} from "./types.js";

export interface QuirkOverrides {
  readonly apiFormat?: ApiFormat;
  readonly authHeader?: string;
  readonly authScheme?: "bearer" | "raw";
  readonly customHeaders?: Record<string, string>;
  readonly maxContextLength?: number;
}

function toDescriptor(input: string | ProviderDescriptor): ProviderDescriptor {
  return typeof input === "string" ? requireProvider(input) : input;
}

/**
 * Descriptor defaults → profile overrides. Runtime env overrides are applied by
 * the caller (Phase 3 wizard); everything is schema-validated here.
 */
export function resolveQuirks(
  provider: string | ProviderDescriptor,
  overrides: QuirkOverrides = {},
): TransportQuirks {
  const descriptor = toDescriptor(provider);
  const base = descriptor.quirks;
  return TransportQuirksSchema.parse({
    ...base,
    ...(overrides.apiFormat ? { apiFormat: overrides.apiFormat } : {}),
    ...(overrides.authHeader ? { authHeader: overrides.authHeader } : {}),
    ...(overrides.authScheme ? { authScheme: overrides.authScheme } : {}),
    ...(overrides.maxContextLength ? { maxContextLength: overrides.maxContextLength } : {}),
    extraHeaders: {
      ...base.extraHeaders,
      ...(overrides.customHeaders ?? {}),
    },
  });
}

/**
 * Headers the provider SDK does not add itself (attribution, versioning,
 * Accept). Auth is handled separately so a local server never receives it.
 */
export function extraRequestHeaders(
  provider: string | ProviderDescriptor,
  customHeaders: Record<string, string> = {},
): Record<string, string> {
  const descriptor = toDescriptor(provider);
  return { ...descriptor.quirks.extraHeaders, ...customHeaders };
}

/**
 * Full header set for raw discovery requests (`GET {baseUrl}/models`).
 * Loops over custom headers last so a user can override anything.
 */
export function discoveryHeaders(
  provider: string | ProviderDescriptor,
  apiKey: string,
  customHeaders: Record<string, string> = {},
): Record<string, string> {
  const descriptor = toDescriptor(provider);
  const quirks = descriptor.quirks;
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...quirks.extraHeaders,
  };
  const key = apiKey.trim();
  if (key.length > 0) {
    headers[quirks.authHeader] =
      quirks.authScheme === "raw" ? key : `Bearer ${key}`;
  }
  return { ...headers, ...customHeaders };
}

/**
 * Pick the wire format for a request. Responses-capable model prefixes win;
 * everything else (and `responses_compat`, which needs the same body shape)
 * falls back to chat completions so an unsupported model never fails the turn.
 */
export function selectApiFormat(
  provider: string | ProviderDescriptor,
  model: string,
): ApiFormat {
  const descriptor = toDescriptor(provider);
  const trimmed = model.trim();
  if (
    trimmed.length > 0 &&
    descriptor.responsesModelPrefixes.some((prefix) => trimmed.startsWith(prefix))
  ) {
    return "responses";
  }
  return "chat_completions";
}
