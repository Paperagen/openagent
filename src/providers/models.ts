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

function joinAnthropicModelsUrl(baseUrl: string): string {
  const trimmed = baseUrl.replace(/\/+$/g, "");
  if (trimmed.endsWith("/v1/models")) return trimmed;
  if (trimmed.endsWith("/v1")) return `${trimmed}/models`;
  return `${trimmed}/v1/models`;
}

async function fetchModelIds(
  url: string,
  descriptor: ProviderDescriptor,
  apiKey: string,
  customHeaders: Record<string, string>,
): Promise<string[]> {
  try {
    const response = await fetch(url, {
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

async function discoverOpenAICompatibleModels(
  descriptor: ProviderDescriptor,
  baseUrl: string,
  apiKey: string,
  customHeaders: Record<string, string>,
): Promise<string[]> {
  if (!baseUrl) return [];
  return fetchModelIds(joinModelsUrl(baseUrl), descriptor, apiKey, customHeaders);
}

async function discoverAnthropicModels(
  descriptor: ProviderDescriptor,
  baseUrl: string,
  apiKey: string,
  customHeaders: Record<string, string>,
): Promise<string[]> {
  const base = baseUrl || descriptor.baseUrl;
  if (!base) return [];
  return fetchModelIds(joinAnthropicModelsUrl(base), descriptor, apiKey, customHeaders);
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
    return discoverAnthropicModels(
      descriptor,
      request.baseUrl,
      request.apiKey,
      request.customHeaders ?? {},
    );
  }
  return discoverOpenAICompatibleModels(
    descriptor,
    request.baseUrl,
    request.apiKey,
    request.customHeaders ?? {},
  );
}

export type ConnectionStatus =
  | "ok"
  | "unauthorized"
  | "not_found"
  | "timeout"
  | "network"
  | "unsupported";

export interface ConnectionTest {
  readonly status: ConnectionStatus;
  /** Quiet, provider-neutral copy for the wizard. */
  readonly detail: string;
  readonly modelCount?: number;
}

function statusCopy(status: ConnectionStatus): string {
  switch (status) {
    case "ok":
      return "Reachable · key accepted";
    case "unauthorized":
      return "Key rejected. Check the key and try again.";
    case "not_found":
      return "Model list not found. Check the base URL.";
    case "timeout":
      return "No response. Check the base URL and your connection.";
    case "network":
      return "Could not reach the provider. Check your connection.";
    default:
      return "This provider does not expose model discovery.";
  }
}

function isTimeoutError(err: unknown): boolean {
  return err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
}

/**
 * Minimal, credential-safe reachability check: one `GET /models` (or the
 * native equivalent). Never sends conversation content (PROVIDER_WIZARD_SPEC §4.5).
 */
export async function testConnection(request: ModelDiscoveryRequest): Promise<ConnectionTest> {
  const { descriptor } = request;
  const baseUrl = request.baseUrl || descriptor.baseUrl;
  const customHeaders = request.customHeaders ?? {};

  if (descriptor.transport === "gemini-native") {
    const models = await discoverGeminiModels(request.apiKey);
    return models.length > 0
      ? { status: "ok", detail: statusCopy("ok"), modelCount: models.length }
      : { status: "unauthorized", detail: statusCopy("unauthorized") };
  }

  const url =
    descriptor.transport === "anthropic-native"
      ? joinAnthropicModelsUrl(baseUrl)
      : joinModelsUrl(baseUrl);
  if (!baseUrl) return { status: "not_found", detail: statusCopy("not_found") };

  try {
    const response = await fetch(url, {
      method: "GET",
      headers: discoveryHeaders(descriptor, request.apiKey, customHeaders),
      signal: AbortSignal.timeout(DISCOVERY_TIMEOUT_MS),
    });
    if (response.status === 401 || response.status === 403) {
      return { status: "unauthorized", detail: statusCopy("unauthorized") };
    }
    if (!response.ok) {
      return {
        status: "unsupported",
        detail: `${statusCopy("unsupported")} (HTTP ${response.status})`,
      };
    }
    const parsed = ModelsResponseSchema.safeParse(await response.json());
    const count = parsed.success ? (parsed.data.data?.length ?? 0) : 0;
    return {
      status: "ok",
      detail: count > 0 ? statusCopy("ok") : "Reachable · no model list returned",
      modelCount: count,
    };
  } catch (err) {
    if (isTimeoutError(err)) return { status: "timeout", detail: statusCopy("timeout") };
    return { status: "network", detail: statusCopy("network") };
  }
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
