import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { discoveryHeaders } from "./quirks.js";
import { getProvider, requireProvider } from "./registry.js";
import type { ProviderDescriptor } from "./types.js";
import type { Config } from "../config.js";

const ModelsResponseSchema = z
  .object({
    data: z
      .array(z.object({ id: z.string().min(1) }).passthrough())
      .optional(),
  })
  .passthrough();

const DISCOVERY_TIMEOUT_MS = 10_000;

function joinModelsUrl(baseUrl: string): string {
  const trimmed = baseUrl.replace(/\/+$/g, "");
  if (trimmed.endsWith("/models")) return trimmed;
  return `${trimmed}/models`;
}

async function discoverGeminiModels(apiKey: string): Promise<string[]> {
  if (!apiKey) return [];
  try {
    const client = new GoogleGenAI({ apiKey, httpOptions: { timeout: DISCOVERY_TIMEOUT_MS } });
    const pager = await client.models.list();
    const out: string[] = [];
    for await (const model of pager) {
      const actions = model.supportedActions ?? [];
      if (actions.length === 0 || actions.includes("generateContent")) {
        const name = model.name ?? "";
        out.push(name.startsWith("models/") ? name.slice("models/".length) : name);
      }
    }
    return out;
  } catch {
    return [];
  }
}

async function discoverOpenAICompatibleModels(
  descriptor: ProviderDescriptor,
  baseUrl: string,
  apiKey: string,
  customHeaders: Record<string, string>,
): Promise<string[]> {
  if (!baseUrl) return [];
  try {
    const response = await fetch(joinModelsUrl(baseUrl), {
      method: "GET",
      headers: discoveryHeaders(descriptor, apiKey, customHeaders),
      signal: AbortSignal.timeout(DISCOVERY_TIMEOUT_MS),
    });
    if (!response.ok) return [];
    const parsed = ModelsResponseSchema.safeParse(await response.json());
    if (!parsed.success || !parsed.data.data) return [];
    return [...new Set(parsed.data.data.map((m) => m.id))].sort();
  } catch {
    return [];
  }
}

export interface ModelDiscoveryRequest {
  readonly descriptor: ProviderDescriptor;
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly customHeaders?: Record<string, string>;
}

/** Returns discovered model ids, or `[]` on any failure (never throws). */
export async function discoverModels(request: ModelDiscoveryRequest): Promise<string[]> {
  const { descriptor } = request;
  if (descriptor.transport === "gemini-native") {
    return discoverGeminiModels(request.apiKey);
  }
  if (descriptor.transport === "anthropic-native") {
    // Anthropic has no public /models list; Phase 2 ships a curated catalog.
    return [];
  }
  return discoverOpenAICompatibleModels(
    descriptor,
    request.baseUrl,
    request.apiKey,
    request.customHeaders ?? {},
  );
}

/** Curated fallback used when discovery fails or is unsupported. */
export function curatedModels(descriptor: ProviderDescriptor, currentModel = ""): string[] {
  const models = [currentModel.trim(), descriptor.defaultModel].filter((m) => m.length > 0);
  return [...new Set(models)];
}

/**
 * Model list for `/model`: discovery first, curated fallback when the provider
 * cannot be reached. Never persists model lists (PROVIDER_MATRIX.md §5).
 */
export async function listModelsForConfig(config: Config): Promise<string[]> {
  const descriptor = getProvider(config.provider);
  if (!descriptor) return [];
  const baseUrl = config.baseUrl || descriptor.baseUrl;
  const discovered = await discoverModels({
    descriptor,
    baseUrl,
    apiKey: config.apiKey,
    customHeaders: config.headers,
  });
  if (discovered.length > 0) return discovered;
  return curatedModels(descriptor, config.model);
}

export function defaultModelFor(providerId: string): string {
  return requireProvider(providerId).defaultModel;
}
