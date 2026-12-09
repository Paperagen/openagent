import { autodetectCandidates, getProvider } from "./registry.js";
import type { ProviderDescriptor } from "./types.js";

export interface DetectedProvider {
  readonly descriptor: ProviderDescriptor;
  readonly apiKey: string;
  readonly envVar: string;
}

const LOCAL_PROBES: ReadonlyArray<{ readonly providerId: string; readonly probeUrl: string }> = [
  { providerId: "ollama", probeUrl: "http://localhost:11434/api/tags" },
  { providerId: "lm-studio", probeUrl: "http://localhost:1234/v1/models" },
];

function isUsableKey(value: string | undefined): value is string {
  const trimmed = (value ?? "").trim();
  return trimmed.length > 0 && !trimmed.toLowerCase().startsWith("your-");
}

/**
 * Synchronous env scan in the order defined by PROVIDER_MATRIX.md §4.
 * Returns the first provider with a usable key; never touches the network.
 */
export function detectProviderFromEnv(
  env: Readonly<Record<string, string | undefined>> = process.env,
): DetectedProvider | null {
  for (const descriptor of autodetectCandidates()) {
    for (const envVar of descriptor.envVars) {
      const value = env[envVar];
      if (isUsableKey(value)) {
        return { descriptor, apiKey: value.trim(), envVar };
      }
    }
  }
  return null;
}

async function probe(url: string, timeoutMs: number): Promise<boolean> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Best-effort local server probe (Ollama, then LM Studio). Uses short timeouts
 * and never blocks startup: callers should treat a null result as "not running".
 */
export async function probeLocalProviders(timeoutMs = 750): Promise<DetectedProvider | null> {
  for (const probeEntry of LOCAL_PROBES) {
    if (await probe(probeEntry.probeUrl, timeoutMs)) {
      const descriptor = getProvider(probeEntry.providerId);
      if (descriptor) {
        return { descriptor, apiKey: "", envVar: "" };
      }
    }
  }
  return null;
}

/** Convenience: env scan first, then local probe. */
export async function detectProvider(
  timeoutMs = 750,
): Promise<DetectedProvider | null> {
  return detectProviderFromEnv() ?? (await probeLocalProviders(timeoutMs));
}
