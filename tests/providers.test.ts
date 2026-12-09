import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createConfig, saveGlobalConfig } from "../src/config.js";
import type { BaseLLM } from "../src/llm.js";
import {
  PROVIDERS,
  createProvider as buildProvider,
  createProfile,
  deleteProfile,
  detectProviderFromEnv,
  getActiveProfile,
  isKnownProvider,
  keyForProfile,
  loadCredentials,
  loadProfiles,
  maskSecret,
  profilesPath,
  resolveProvider,
  setActiveProfile,
  updateProfile,
  type ProviderConstructors,
} from "../src/providers/index.js";
import { ProviderNameSchema } from "../src/types.js";
import { credentialsPath } from "../src/providers/profiles.js";

const fakeLLM: BaseLLM = {
  chat: async () => ({
    text: "",
    thoughtSummary: "",
    toolCalls: [],
    inputTokens: 0,
    outputTokens: 0,
    thoughtTokens: 0,
    rawParts: null,
  }),
};

const MANAGED_ENV = [
  "OPENAGENT_HOME",
  "OPENAGENT_PROVIDER",
  "OPENAGENT_MODEL",
  "OPENAGENT_BASE_URL",
  ...PROVIDERS.flatMap((p) => p.envVars),
];

let savedEnv: Record<string, string | undefined> = {};
let tempHome = "";

beforeEach(() => {
  savedEnv = {};
  for (const key of MANAGED_ENV) {
    savedEnv[key] = process.env[key];
    delete process.env[key];
  }
  tempHome = fs.mkdtempSync(path.join(os.tmpdir(), "oa-providers-"));
});

afterEach(() => {
  for (const key of MANAGED_ENV) {
    const value = savedEnv[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  fs.rmSync(tempHome, { recursive: true, force: true });
});

describe("provider registry", () => {
  it("has unique ids, non-empty defaults, and usable base URLs", () => {
    const ids = new Set<string>();
    expect(PROVIDERS.length).toBeGreaterThanOrEqual(20);
    for (const descriptor of PROVIDERS) {
      expect(descriptor.id).toMatch(/^[a-z0-9][a-z0-9-]*$/);
      expect(ids.has(descriptor.id)).toBe(false);
      ids.add(descriptor.id);
      expect(descriptor.defaultModel.trim().length).toBeGreaterThan(0);
      // Placeholder hosts (<ACCOUNT_ID>) are valid once substituted.
      expect(() => new URL(descriptor.baseUrl.replace(/<[^>]+>/g, "placeholder"))).not.toThrow();
    }
  });

  it("exposes gemini and openai and rejects unknown ids", () => {
    expect(isKnownProvider("gemini")).toBe(true);
    expect(isKnownProvider("openai")).toBe(true);
    expect(isKnownProvider("not-a-provider")).toBe(false);
    expect(ProviderNameSchema.safeParse("openrouter").success).toBe(true);
    expect(ProviderNameSchema.safeParse("not-a-provider").success).toBe(false);
  });

  it("detects env credentials in the documented order", () => {
    process.env.DEEPSEEK_API_KEY = "deepseek-key";
    process.env.OPENAI_API_KEY = "openai-key";
    const detected = detectProviderFromEnv();
    expect(detected?.descriptor.id).toBe("openai");
    expect(detected?.envVar).toBe("OPENAI_API_KEY");
  });
});

describe("profile persistence", () => {
  it("splits profiles and credentials and never writes the key into profiles.json", () => {
    const profile = createProfile(
      {
        providerId: "openrouter",
        name: "Work Router",
        baseUrl: "https://openrouter.ai/api/v1",
        model: "openai/gpt-4o",
        apiKey: "sk-test-secret",
      },
      tempHome,
    );

    const rawProfiles = fs.readFileSync(profilesPath(tempHome), "utf8");
    expect(rawProfiles).not.toContain("sk-test-secret");
    expect(rawProfiles).not.toContain("apiKey");

    expect(loadProfiles(tempHome).profiles).toHaveLength(1);
    expect(getActiveProfile(tempHome)?.id).toBe(profile.id);
    expect(keyForProfile(profile.id, tempHome)).toBe("sk-test-secret");
  });

  it("keeps the stored key when an edit leaves it blank", () => {
    const profile = createProfile(
      { providerId: "groq", name: "Groq", apiKey: "gsk_keep_me" },
      tempHome,
    );
    updateProfile(profile.id, { name: "Groq Renamed" }, tempHome);
    expect(keyForProfile(profile.id, tempHome)).toBe("gsk_keep_me");
    updateProfile(profile.id, { apiKey: "   " }, tempHome);
    expect(keyForProfile(profile.id, tempHome)).toBe("gsk_keep_me");
  });

  it("clears the active pointer and credential on delete", () => {
    const profile = createProfile(
      { providerId: "mistral", name: "Mistral", apiKey: "key-123456" },
      tempHome,
    );
    deleteProfile(profile.id, tempHome);
    expect(loadProfiles(tempHome).profiles).toHaveLength(0);
    expect(loadProfiles(tempHome).activeProfileId).toBeNull();
    expect(loadCredentials(tempHome).keys[profile.id]).toBeUndefined();
  });

  it("degrades to keyless profiles when credentials.json is corrupt", () => {
    fs.mkdirSync(tempHome, { recursive: true });
    fs.writeFileSync(credentialsPath(tempHome), "{not json", "utf8");
    expect(() => loadCredentials(tempHome)).not.toThrow();
    expect(loadCredentials(tempHome).keys).toEqual({});
  });

  it("never writes api keys into config.toml", () => {
    process.env.OPENAGENT_HOME = tempHome;
    const cfgPath = saveGlobalConfig("openai", "gpt-4.1", "sk-should-not-persist", "", "auto-edit", "openai-default");
    const raw = fs.readFileSync(cfgPath, "utf8");
    expect(raw).not.toContain("sk-should-not-persist");
    expect(raw).not.toContain("api_key");
    expect(raw).toContain('active_profile = "openai-default"');
  });

  it("masks secrets without leaking the middle", () => {
    expect(maskSecret("sk-1234567890abcdef")).toBe("sk-\u2026cdef");
    expect(maskSecret("short")).toBe("\u2026");
  });
});

describe("provider resolution", () => {
  it("prefers explicit env intent", () => {
    process.env.OPENAGENT_PROVIDER = "openrouter";
    process.env.OPENAGENT_MODEL = "anthropic/claude-3.5";
    const cfg = createConfig({ provider: "gemini", apiKey: "gem-key" });
    const resolved = resolveProvider(cfg, tempHome);
    expect(resolved.source).toBe("env");
    expect(resolved.providerId).toBe("openrouter");
    expect(resolved.model).toBe("anthropic/claude-3.5");
  });

  it("prefers the active profile over config.toml", () => {
    const profile = createProfile(
      {
        providerId: "deepseek",
        name: "DeepSeek",
        baseUrl: "https://api.deepseek.com/v1",
        model: "deepseek-reasoner",
        apiKey: "ds-key",
      },
      tempHome,
    );
    const cfg = createConfig({ provider: "gemini", providerSource: "config", apiKey: "gem-key" });
    const resolved = resolveProvider(cfg, tempHome);
    expect(resolved.source).toBe("profile");
    expect(resolved.profileId).toBe(profile.id);
    expect(resolved.providerId).toBe("deepseek");
    expect(resolved.model).toBe("deepseek-reasoner");
    expect(resolved.apiKey).toBe("ds-key");
  });

  it("falls back to config.toml when there is no profile", () => {
    const cfg = createConfig({
      provider: "groq",
      model: "llama-3.3-70b-versatile",
      providerSource: "config",
    });
    const resolved = resolveProvider(cfg, tempHome);
    expect(resolved.source).toBe("config");
    expect(resolved.providerId).toBe("groq");
  });

  it("detects credentials when nothing is configured", () => {
    process.env.TOGETHER_API_KEY = "together-key";
    const cfg = createConfig({ provider: "gemini", providerSource: "default" });
    const resolved = resolveProvider(cfg, tempHome);
    expect(resolved.source).toBe("detect");
    expect(resolved.providerId).toBe("together");
    expect(resolved.apiKey).toBe("together-key");
    expect(resolved.model).toBe(PROVIDERS.find((p) => p.id === "together")?.defaultModel);
  });

  it("defaults to gemini when nothing is available", () => {
    const cfg = createConfig({ provider: "gemini", providerSource: "default" });
    const resolved = resolveProvider(cfg, tempHome);
    expect(resolved.source).toBe("default");
    expect(resolved.providerId).toBe("gemini");
  });

  it("clears the active profile without crashing", () => {
    const profile = createProfile(
      { providerId: "groq", name: "Temp", apiKey: "k" },
      tempHome,
    );
    setActiveProfile(profile.id, tempHome);
    setActiveProfile(null, tempHome);
    expect(getActiveProfile(tempHome)).toBeNull();
    const cfg = createConfig({ provider: "gemini", providerSource: "config" });
    expect(resolveProvider(cfg, tempHome).providerId).toBe("gemini");
  });
});

describe("provider factory", () => {
  const makeConstructors = () => {
    const calls: Array<{ kind: "gemini" | "openai" | "anthropic"; value: unknown }> = [];
    const constructors: ProviderConstructors = {
      gemini: (apiKey) => {
        calls.push({ kind: "gemini", value: apiKey });
        return fakeLLM;
      },
      openAICompat: (options) => {
        calls.push({ kind: "openai", value: options });
        return fakeLLM;
      },
      anthropic: (options) => {
        calls.push({ kind: "anthropic", value: options });
        return fakeLLM;
      },
    };
    return { calls, constructors };
  };

  it("routes gemini to the native constructor", () => {
    const { calls, constructors } = makeConstructors();
    const cfg = createConfig({ provider: "gemini", apiKey: "gem-key" });
    expect(buildProvider(cfg, constructors)).toBe(fakeLLM);
    expect(calls).toEqual([{ kind: "gemini", value: "gem-key" }]);
  });

  it("routes OpenAI-compatible providers through the shared client", () => {
    const { calls, constructors } = makeConstructors();
    const cfg = createConfig({ provider: "openrouter", apiKey: "or-key" });
    buildProvider(cfg, constructors);
    const call = calls[0];
    expect(call?.kind).toBe("openai");
    const options = call?.value as { apiKey: string; baseUrl: string; headers: Record<string, string>; omitAuth: boolean };
    expect(options.apiKey).toBe("or-key");
    expect(options.baseUrl).toBe("https://openrouter.ai/api/v1");
    expect(options.headers["X-Title"]).toBe("OpenAgent");
    expect(options.omitAuth).toBe(false);
  });

  it("omits auth for keyless local providers", () => {
    const { calls, constructors } = makeConstructors();
    const cfg = createConfig({ provider: "ollama", apiKey: "" });
    buildProvider(cfg, constructors);
    const options = calls[0]?.value as { omitAuth: boolean; baseUrl: string };
    expect(options.omitAuth).toBe(true);
    expect(options.baseUrl).toBe("http://localhost:11434/v1");
  });

  it("rejects unknown providers and unavailable natives", () => {
    const { constructors } = makeConstructors();
    expect(() => buildProvider(createConfig({ provider: "not-real" }), constructors)).toThrow(
      /Unknown provider/,
    );
    expect(() =>
      buildProvider(createConfig({ provider: "cloudflare-workers-ai", apiKey: "x" }), constructors),
    ).toThrow(/account id/i);
  });

  it("routes Anthropic to the native constructor with x-api-key headers", () => {
    const { calls, constructors } = makeConstructors();
    buildProvider(
      createConfig({ provider: "anthropic", apiKey: "sk-ant", reasoning: "high" }),
      constructors,
    );
    const call = calls[0];
    expect(call?.kind).toBe("anthropic");
    const options = call?.value as {
      apiKey: string;
      headers: Record<string, string>;
      reasoningLevel: string | null;
    };
    expect(options.apiKey).toBe("sk-ant");
    expect(options.headers["anthropic-version"]).toBe("2023-06-01");
    expect(options.reasoningLevel).toBe("high");
  });

  it("selects the Responses wire format only for matching model prefixes", () => {
    const { calls, constructors } = makeConstructors();
    buildProvider(createConfig({ provider: "openai", apiKey: "k", model: "gpt-5-mini" }), constructors);
    buildProvider(createConfig({ provider: "openai", apiKey: "k", model: "gpt-4.1" }), constructors);
    const [responses, chat] = calls;
    expect((responses?.value as { apiFormat: string }).apiFormat).toBe("responses");
    expect((chat?.value as { apiFormat: string }).apiFormat).toBe("chat_completions");
  });
});
