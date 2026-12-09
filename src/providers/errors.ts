import { getProvider } from "./registry.js";

export interface ProviderErrorContext {
  readonly providerId?: string;
  readonly model?: string;
}

function statusOf(err: unknown): number | null {
  if (typeof err !== "object" || err === null) return null;
  const maybe = err as { status?: unknown; statusCode?: unknown; code?: unknown };
  if (typeof maybe.status === "number") return maybe.status;
  if (typeof maybe.statusCode === "number") return maybe.statusCode;
  if (typeof maybe.code === "number") return maybe.code;
  return null;
}

function messageOf(err: unknown): string {
  return (err instanceof Error ? err.message : String(err)).toLowerCase();
}

function hostOf(providerId: string): string {
  const descriptor = getProvider(providerId);
  if (!descriptor) return providerId;
  try {
    return new URL(descriptor.baseUrl.replace(/<[^>]+>/g, "placeholder")).host;
  } catch {
    return descriptor.label;
  }
}

/**
 * Provider-aware recovery copy for the failure table in QUIRKS.md §8.
 * Returns `null` when the failure is not one of the known categories so the
 * caller can fall through to its generic formatting.
 */
export function providerErrorHint(err: unknown, ctx: ProviderErrorContext = {}): string | null {
  const providerId = (ctx.providerId ?? "").trim().toLowerCase();
  if (!providerId) return null;
  const descriptor = getProvider(providerId);
  const label = descriptor?.label ?? providerId;
  const low = messageOf(err);
  const status = statusOf(err);

  if (
    status === 401 ||
    status === 403 ||
    low.includes("401") ||
    low.includes("403") ||
    low.includes("unauthorized") ||
    low.includes("permission_denied") ||
    low.includes("invalid api key") ||
    low.includes("api_key_invalid")
  ) {
    return `Key rejected by ${label}. Run /provider to update it.`;
  }

  if (
    status === 404 ||
    low.includes("404") ||
    low.includes("not_found") ||
    low.includes("model not found") ||
    low.includes("does not exist")
  ) {
    const model = ctx.model ? ` '${ctx.model}'` : "";
    return `Model${model} not found on ${label}. Run /model to pick another.`;
  }

  if (
    low.includes("fetch failed") ||
    low.includes("econnrefused") ||
    low.includes("enotfound") ||
    low.includes("getaddrinfo") ||
    low.includes("network error") ||
    low.includes("socket hang up")
  ) {
    return `Cannot reach ${hostOf(providerId)}. Check the base URL or your connection.`;
  }

  return null;
}
