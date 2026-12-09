import type { Config } from "../config.js";
import type { BaseLLM, OpenAICompatProviderOptions } from "../llm.js";
import type { AnthropicProviderOptions } from "./anthropic.js";
import { extraRequestHeaders, resolveQuirks, selectApiFormat } from "./quirks.js";
import { reasoningLevelFromConfig } from "./reasoning.js";
import {
  getProvider,
  isLocalBaseUrl,
  providerBaseUrlHasPlaceholder,
  providerMissingKeyMessage,
} from "./registry.js";

export interface ProviderConstructors {
  readonly gemini: (apiKey: string) => BaseLLM;
  readonly openAICompat: (options: OpenAICompatProviderOptions) => BaseLLM;
  readonly anthropic: (options: AnthropicProviderOptions) => BaseLLM;
}

/**
 * Resolve the descriptor for `config.provider` and hand off to the matching
 * transport constructor. Adding a provider means adding a descriptor — this
 * function does not branch per provider id.
 */
export function createProvider(config: Config, constructors: ProviderConstructors): BaseLLM {
  const descriptor = getProvider(config.provider);
  if (!descriptor) {
    throw new Error(`Unknown provider '${config.provider}'. Run /provider to choose one.`);
  }

  if (descriptor.transport === "gemini-native") {
    if (!config.apiKey) {
      throw new Error(providerMissingKeyMessage(descriptor.id));
    }
    return constructors.gemini(config.apiKey);
  }

  const baseUrl = config.baseUrl || descriptor.baseUrl;
  const maxOutputTokens = config.maxOutputTokens > 0 ? config.maxOutputTokens : undefined;

  if (descriptor.transport === "anthropic-native") {
    if (!config.apiKey) {
      throw new Error(providerMissingKeyMessage(descriptor.id, baseUrl));
    }
    return constructors.anthropic({
      apiKey: config.apiKey,
      baseUrl,
      headers: extraRequestHeaders(descriptor, config.headers),
      ...(maxOutputTokens ? { maxTokens: maxOutputTokens } : {}),
      reasoningLevel: reasoningLevelFromConfig(config.reasoning),
    });
  }

  if (descriptor.requiresAccountId && providerBaseUrlHasPlaceholder(baseUrl)) {
    throw new Error(
      `${descriptor.label} requires your account id in the base URL. ` +
        `Replace <ACCOUNT_ID> with the value from your Cloudflare dashboard, then retry.`,
    );
  }

  const quirks = resolveQuirks(descriptor, {
    apiFormat: config.apiFormat,
    customHeaders: config.headers,
  });

  return constructors.openAICompat({
    apiKey: config.apiKey,
    baseUrl,
    headers: extraRequestHeaders(descriptor, config.headers),
    // Model prefixes decide between /chat/completions and /responses; models
    // outside `responsesModelPrefixes` never switch formats (QUIRKS.md §2).
    apiFormat: selectApiFormat(descriptor, config.model),
    maxTokensField: quirks.maxTokensField,
    quirks,
    reasoningLevel: reasoningLevelFromConfig(config.reasoning),
    ...(maxOutputTokens ? { maxOutputTokens } : {}),
    omitAuth:
      !config.apiKey.trim() && (descriptor.transport === "local" || isLocalBaseUrl(baseUrl)),
  });
}
