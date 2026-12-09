import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline/promises";
import toml from "@iarna/toml";
import { z } from "zod";
import {
  DEFAULT_PROVIDER_ID,
  createProfile,
  getProvider,
  resolveProvider,
} from "./providers/index.js";
import { ApiFormatSchema, type ApiFormat, type ResolvedProviderSource } from "./providers/types.js";
import {
  AgentModeSchema,
  ApprovalLevelSchema,
  PermissionPolicySchema,
  ProviderNameSchema,
  ThemeNameSchema,
  parseProjectHash,
  type AgentMode,
  type ApprovalLevel,
  type PermissionPolicy,
  type ProjectHash,
  type ProviderName,
  type ThemeName,
} from "./types.js";

export const APP_VERSION = "0.1.0";
export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

let debugEnabled = false;

export function setDebug(enabled: boolean): void {
  debugEnabled = Boolean(enabled);
}

export function isDebug(): boolean {
  const envVal = (process.env.OPENAGENT_DEBUG ?? "").trim().toLowerCase();
  return debugEnabled || ["1", "true", "yes", "on"].includes(envVal);
}

export function debugLog(message: string): void {
  if (!isDebug()) return;
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, "0");
  const mm = String(now.getMinutes()).padStart(2, "0");
  const ss = String(now.getSeconds()).padStart(2, "0");
  const ms = String(now.getMilliseconds()).padStart(3, "0");
  process.stderr.write(`[DEBUG ${hh}:${mm}:${ss}.${ms}] ${message}\n`);
}

function expandHome(raw: string): string {
  if (raw === "~") return os.homedir();
  if (raw.startsWith("~/") || raw.startsWith("~\\")) {
    return path.join(os.homedir(), raw.slice(2));
  }
  return raw;
}

export function getHome(): string {
  const envHome = process.env.OPENAGENT_HOME;
  if (envHome && envHome.trim()) {
    return path.resolve(expandHome(envHome.trim()));
  }
  return path.join(os.homedir(), ".openagent");
}

export function findProjectRoot(cwd?: string): string {
  const start = path.resolve(cwd ?? process.cwd());
  let cur = start;
  while (true) {
    if (fs.existsSync(path.join(cur, ".git"))) {
      return cur;
    }
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return start;
}

export function projectHash(projectDir: string): ProjectHash {
  const resolved = path.resolve(projectDir);
  const normalized = process.platform === "win32" ? resolved.toLowerCase() : resolved;
  const digest = crypto.createHash("sha256").update(normalized, "utf8").digest("hex").slice(0, 12);
  return parseProjectHash(digest);
}

export function projectPermissionsPath(projectDir: string): string {
  return path.join(getHome(), "projects", projectHash(projectDir), "permissions.json");
}

const ProjectPermissionsFileSchema = z.record(z.string(), z.string());

export function loadProjectPermissions(projectDir: string): Record<string, PermissionPolicy> {
  const p = projectPermissionsPath(projectDir);
  if (!fs.existsSync(p)) return {};
  try {
    const raw: unknown = JSON.parse(fs.readFileSync(p, "utf8"));
    const parsed = ProjectPermissionsFileSchema.safeParse(raw);
    if (!parsed.success) return {};
    const out: Record<string, PermissionPolicy> = {};
    for (const [k, v] of Object.entries(parsed.data)) {
      const pol = PermissionPolicySchema.safeParse(v.trim().toLowerCase());
      if (pol.success) {
        out[k.trim().toLowerCase()] = pol.data;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveProjectPermission(projectDir: string, ruleKey: string, decision: PermissionPolicy): string {
  const p = projectPermissionsPath(projectDir);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const existing = loadProjectPermissions(projectDir);
  existing[ruleKey.trim().toLowerCase()] = decision;
  fs.writeFileSync(p, JSON.stringify(existing, null, 2) + "\n", "utf8");
  return p;
}

export function resetProjectPermissions(projectDir: string): void {
  const p = projectPermissionsPath(projectDir);
  if (fs.existsSync(p)) {
    fs.unlinkSync(p);
  }
}

function loadDotenvFile(filePath: string): void {
  if (!fs.existsSync(filePath)) return;
  try {
    const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith("#") || !line.includes("=")) continue;
      const eqIdx = line.indexOf("=");
      const key = line.slice(0, eqIdx).trim();
      let val = line.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (key && !(key in process.env) && !val.startsWith("your-")) {
        process.env[key] = val;
      }
    }
  } catch {
    // Ignore unreadable .env
  }
}

export const CustomAgentConfigSchema = z.object({
  description: z.string().optional(),
  prompt: z.string().optional(),
  read_only: z.boolean().optional(),
  model: z.string().optional(),
  max_iterations: z.number().int().positive().optional(),
});
export type CustomAgentConfig = z.infer<typeof CustomAgentConfigSchema>;

export const McpServerConfigSchema = z.object({
  command: z.string().min(1),
  args: z.array(z.string()).default([]),
  env: z.record(z.string(), z.string()).default({}),
});
export type McpServerConfig = z.infer<typeof McpServerConfigSchema>;

const ConfigTomlSchema = z
  .object({
    provider: z.string().optional(),
    model: z.string().optional(),
    review_model: z.string().optional(),
    api_key: z.string().optional(),
    base_url: z.string().optional(),
    active_profile: z.string().optional(),
    api_format: ApiFormatSchema.optional(),
    mode: z.string().optional(),
    approval: z.string().optional(),
    max_iterations: z.number().int().positive().optional(),
    context_limit: z.number().int().positive().optional(),
    compact_threshold: z.number().min(0.1).max(1.0).optional(),
    theme: z.string().optional(),
    reasoning: z.string().optional(),
    max_output_tokens: z.number().int().positive().optional(),
    permissions: z.record(z.string(), z.string()).optional(),
    lsp: z.record(z.string(), z.string()).optional(),
    agents: z.record(z.string(), CustomAgentConfigSchema).optional(),
    mcp_servers: z.record(z.string(), McpServerConfigSchema).optional(),
    hooks: z.record(z.string(), z.array(z.string())).optional(),
  })
  .passthrough();

function isPlainRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function deepMerge(base: Record<string, unknown>, overlay: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(overlay)) {
    const existing = out[k];
    if (isPlainRecord(v) && isPlainRecord(existing)) {
      out[k] = deepMerge(existing, v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

export interface Config {
  provider: ProviderName;
  model: string;
  reviewModel: string;
  apiKey: string;
  keySource: string;
  baseUrl: string;
  profileId: string | null;
  apiFormat: ApiFormat;
  headers: Record<string, string>;
  providerSource: ResolvedProviderSource;
  mode: AgentMode;
  approval: ApprovalLevel;
  maxIterations: number;
  contextLimit: number;
  compactThreshold: number;
  theme: ThemeName;
  reasoning: string;
  maxOutputTokens: number;
  projectDir: string;
  cwd: string;
  mcpServers: Record<string, McpServerConfig>;
  hooks: Record<string, string[]>;
  permissions: Record<string, string>;
  lsp: Record<string, string>;
  agents: Record<string, CustomAgentConfig>;
  readonly home: string;
  readonly projHash: ProjectHash;
  readonly effectiveReviewModel: string;
}

export interface ConfigInit {
  provider?: ProviderName;
  model?: string;
  reviewModel?: string;
  apiKey?: string;
  keySource?: string;
  baseUrl?: string;
  profileId?: string | null;
  apiFormat?: ApiFormat;
  headers?: Record<string, string>;
  providerSource?: ResolvedProviderSource;
  mode?: AgentMode;
  approval?: ApprovalLevel;
  maxIterations?: number;
  contextLimit?: number;
  compactThreshold?: number;
  theme?: ThemeName;
  reasoning?: string;
  maxOutputTokens?: number;
  projectDir?: string;
  cwd?: string;
  mcpServers?: Record<string, McpServerConfig>;
  hooks?: Record<string, string[]>;
  permissions?: Record<string, string>;
  lsp?: Record<string, string>;
  agents?: Record<string, CustomAgentConfig>;
}

export function createConfig(init: ConfigInit = {}): Config {
  const projectDir = path.resolve(init.projectDir ?? findProjectRoot(init.cwd));
  const cwd = path.resolve(init.cwd ?? projectDir);
  const cfg: Config = {
    provider: init.provider ?? "gemini",
    model: init.model ?? DEFAULT_GEMINI_MODEL,
    reviewModel: init.reviewModel ?? "",
    apiKey: init.apiKey ?? "",
    keySource: init.keySource ?? (init.apiKey ? "config" : "none"),
    baseUrl: init.baseUrl ?? "",
    profileId: init.profileId ?? null,
    apiFormat: init.apiFormat ?? "chat_completions",
    headers: init.headers ?? {},
    providerSource: init.providerSource ?? "default",
    mode: init.mode ?? "BUILD",
    approval: init.approval ?? "auto-edit",
    maxIterations: init.maxIterations ?? 30,
    contextLimit: init.contextLimit ?? 128_000,
    compactThreshold: init.compactThreshold ?? 0.8,
    theme: init.theme ?? "nord",
    reasoning: init.reasoning ?? "summary",
    maxOutputTokens: init.maxOutputTokens ?? 0,
    projectDir,
    cwd,
    mcpServers: init.mcpServers ?? {},
    hooks: init.hooks ?? {},
    permissions: init.permissions ?? {},
    lsp: init.lsp ?? {},
    agents: init.agents ?? {},
    get home(): string {
      return getHome();
    },
    get projHash(): ProjectHash {
      return projectHash(this.projectDir);
    },
    get effectiveReviewModel(): string {
      return this.reviewModel || this.model;
    },
  };
  return cfg;
}

export function loadConfig(cwd?: string): Config {
  const cur = path.resolve(cwd ?? process.cwd());
  const proj = findProjectRoot(cur);
  const home = getHome();

  loadDotenvFile(path.join(home, ".env"));
  loadDotenvFile(path.join(proj, ".env"));
  if (cur !== proj) {
    loadDotenvFile(path.join(cur, ".env"));
  }

  let merged: Record<string, unknown> = {};
  const loadedFiles: string[] = [];
  for (const cfgPath of [path.join(home, "config.toml"), path.join(proj, ".openagent", "config.toml")]) {
    if (fs.existsSync(cfgPath)) {
      const parsedToml = toml.parse(fs.readFileSync(cfgPath, "utf8"));
      merged = deepMerge(merged, parsedToml);
      loadedFiles.push(cfgPath);
    }
  }

  const data = ConfigTomlSchema.parse(merged);

  const envProvider = (process.env.OPENAGENT_PROVIDER ?? "").trim().toLowerCase();
  const tomlProvider = (data.provider ?? "").trim().toLowerCase();
  const rawProvider = envProvider || tomlProvider || DEFAULT_PROVIDER_ID;
  const providerParsed = ProviderNameSchema.safeParse(rawProvider);
  const provider: ProviderName = providerParsed.success ? providerParsed.data : DEFAULT_PROVIDER_ID;
  const providerSource: ResolvedProviderSource = envProvider
    ? "env"
    : tomlProvider
      ? "config"
      : "default";
  if (!providerParsed.success && rawProvider) {
    debugLog(`Unknown provider '${rawProvider}' in config; falling back to ${DEFAULT_PROVIDER_ID}.`);
  }

  const envModel = (process.env.OPENAGENT_MODEL ?? "").trim();
  const model = envModel || data.model || DEFAULT_GEMINI_MODEL;
  const baseUrl = process.env.OPENAGENT_BASE_URL || data.base_url || "";

  const rawTheme = (process.env.OPENAGENT_THEME || data.theme || "nord").trim().toLowerCase();
  const themeParsed = ThemeNameSchema.safeParse(rawTheme);
  const theme: ThemeName = themeParsed.success ? themeParsed.data : "nord";

  const rawMode = (data.mode || "BUILD").trim().toUpperCase();
  const modeParsed = AgentModeSchema.safeParse(rawMode);
  const mode: AgentMode = modeParsed.success ? modeParsed.data : "BUILD";

  const rawApproval = (data.approval || "auto-edit").trim().toLowerCase();
  const approvalParsed = ApprovalLevelSchema.safeParse(rawApproval);
  const approval: ApprovalLevel = approvalParsed.success ? approvalParsed.data : "auto-edit";

  let apiKey = data.api_key || "";
  let keySource = apiKey ? "config.toml" : "none";
  const descriptor = getProvider(provider);
  for (const envName of descriptor?.envVars ?? []) {
    const value = (process.env[envName] ?? "").trim();
    if (value) {
      apiKey = value;
      keySource = `env:${envName}`;
      break;
    }
  }
  // Legacy: `provider = "openai"` historically also accepted OpenRouter keys.
  if (provider === "openai" && !keySource.startsWith("env:")) {
    const openrouterKey = (process.env.OPENROUTER_API_KEY ?? "").trim();
    if (openrouterKey) {
      apiKey = openrouterKey;
      keySource = "env:OPENROUTER_API_KEY";
    }
  }

  const perms: Record<string, string> = {};
  for (const [k, v] of Object.entries(data.permissions ?? {})) {
    perms[k.trim().toLowerCase()] = v.trim().toLowerCase();
  }
  Object.assign(perms, loadProjectPermissions(proj));

  const lspCfg: Record<string, string> = {};
  for (const [k, v] of Object.entries(data.lsp ?? {})) {
    lspCfg[k.trim().toLowerCase()] = v.trim();
  }

  const agentsCfg: Record<string, CustomAgentConfig> = {};
  for (const [k, v] of Object.entries(data.agents ?? {})) {
    agentsCfg[k.trim().toLowerCase()] = v;
  }

  const cfg = createConfig({
    provider,
    model,
    reviewModel: data.review_model ?? "",
    apiKey,
    keySource,
    baseUrl,
    profileId: data.active_profile ?? null,
    ...(data.api_format ? { apiFormat: data.api_format } : {}),
    providerSource,
    mode,
    approval,
    maxIterations: data.max_iterations ?? 30,
    contextLimit: data.context_limit ?? 128_000,
    compactThreshold: data.compact_threshold ?? 0.8,
    theme,
    reasoning: (data.reasoning || "summary").toLowerCase(),
    ...(data.max_output_tokens ? { maxOutputTokens: data.max_output_tokens } : {}),
    projectDir: proj,
    cwd: cur,
    mcpServers: data.mcp_servers ?? {},
    hooks: data.hooks ?? {},
    permissions: perms,
    lsp: lspCfg,
    agents: agentsCfg,
  });

  const resolved = resolveProvider(cfg, home);
  cfg.provider = resolved.providerId;
  cfg.profileId = resolved.profileId;
  cfg.model = resolved.model;
  cfg.baseUrl = resolved.baseUrl;
  cfg.apiKey = resolved.apiKey;
  cfg.apiFormat = resolved.apiFormat;
  cfg.headers = resolved.customHeaders;
  cfg.providerSource = resolved.source;
  if (resolved.source === "profile" && resolved.profileId) {
    cfg.keySource = `profile:${resolved.profileId}`;
  } else if (resolved.source === "detect" && resolved.apiKey) {
    cfg.keySource = "env:autodetect";
  }

  debugLog(
    `Config loaded: files=${loadedFiles.length ? loadedFiles.join(",") : "none"} provider=${cfg.provider} model=${cfg.model} ` +
      `source=${cfg.providerSource} profile=${cfg.profileId ?? "none"} theme=${theme} ` +
      `key=${cfg.apiKey ? "found" : "missing"} (source=${cfg.keySource})`,
  );

  return cfg;
}

/**
 * Write non-secret global defaults. Keys live in `credentials.json` and are
 * never persisted here (PROFILE_SCHEMA.md §1); the `apiKey` parameter is kept
 * only for signature compatibility with older callers.
 */
export function saveGlobalConfig(
  provider: ProviderName,
  model: string,
  apiKey = "",
  baseUrl = "",
  approval: ApprovalLevel = "auto-edit",
  profileId = "",
): string {
  void apiKey;
  const home = getHome();
  fs.mkdirSync(home, { recursive: true });
  const cfgPath = path.join(home, "config.toml");

  const lines = [`provider = "${provider}"`, `model = "${model}"`, `approval = "${approval}"`];
  if (baseUrl) {
    lines.push(`base_url = "${baseUrl}"`);
  }
  if (profileId) {
    lines.push(`active_profile = "${profileId}"`);
  }
  lines.push("");

  fs.writeFileSync(cfgPath, lines.join("\n"), "utf8");
  if (process.platform !== "win32") {
    fs.chmodSync(cfgPath, 0o600);
  }
  return cfgPath;
}

function providerIdForBaseUrl(baseUrl: string): string {
  const lower = baseUrl.toLowerCase();
  if (lower.includes("localhost") || lower.includes("127.0.0.1")) {
    return lower.includes("1234") || lower.includes("lmstudio") ? "lm-studio" : "ollama";
  }
  if (lower.includes("openrouter.ai")) return "openrouter";
  if (lower.includes("deepseek.com")) return "deepseek";
  if (lower.includes("groq.com")) return "groq";
  if (lower.includes("mistral.ai")) return "mistral";
  if (lower.includes("api.x.ai")) return "xai";
  return "openai";
}

function applyProfileToConfig(cfg: Config, profile: ReturnType<typeof createProfile>, apiKey: string): void {
  cfg.provider = profile.providerId;
  cfg.profileId = profile.id;
  cfg.model = profile.model;
  cfg.baseUrl = profile.baseUrl;
  cfg.apiFormat = profile.apiFormat;
  cfg.headers = profile.customHeaders;
  cfg.providerSource = "profile";
  cfg.apiKey = apiKey;
  cfg.keySource = apiKey ? `profile:${profile.id}` : "none";
}

export async function runFirstRunSetup(cfg: Config): Promise<Config> {
  const home = getHome();
  const cfgPath = path.join(home, "config.toml");
  if (cfg.apiKey || cfg.providerSource === "profile") {
    return cfg;
  }
  if (fs.existsSync(cfgPath) && cfg.provider !== DEFAULT_PROVIDER_ID) {
    return cfg;
  }

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    process.stdout.write("\nWelcome to OpenAgent! Let's finish quick setup.\n\n");
    process.stdout.write("Choose your AI provider:\n");
    process.stdout.write("  1. Google Gemini (default, free tier available)\n");
    process.stdout.write("     Get a key at: https://aistudio.google.com/apikey\n");
    process.stdout.write("  2. OpenAI-compatible (OpenRouter, Ollama, OpenAI, LM Studio)\n");

    const choice = (await rl.question("\nSelect [1/2] (default 1): ")).trim() || "1";
    if (choice === "2") {
      const baseUrl = (
        await rl.question(
          "Base URL (e.g. http://localhost:11434/v1 for Ollama, or https://openrouter.ai/api/v1): ",
        )
      ).trim();
      const providerId = providerIdForBaseUrl(baseUrl);
      const descriptor = getProvider(providerId) ?? getProvider("openai");
      if (!descriptor) {
        process.stdout.write("Unknown provider. Run OpenAgent again to retry setup.\n\n");
        return cfg;
      }
      const model =
        (await rl.question(`Model name (default ${descriptor.defaultModel}): `)).trim() ||
        descriptor.defaultModel;
      const apiKey = (await rl.question("API key (leave blank for local Ollama): ")).trim();
      const profile = createProfile(
        {
          providerId: descriptor.id,
          name: descriptor.label,
          baseUrl: baseUrl || descriptor.baseUrl,
          model,
          apiKey,
        },
        home,
      );
      saveGlobalConfig(descriptor.id, profile.model, "", profile.baseUrl, cfg.approval, profile.id);
      applyProfileToConfig(cfg, profile, apiKey);
      process.stdout.write(`Saved profile '${profile.id}'. Run /provider to manage providers.\n\n`);
      return cfg;
    }

    process.stdout.write("\nTo get a Gemini API key:\n");
    process.stdout.write("  1. Visit https://aistudio.google.com/apikey\n");
    process.stdout.write("  2. Click 'Create API key' and copy it\n");
    process.stdout.write("  3. Tip: You can also set GEMINI_API_KEY in your environment or .env file.\n\n");
    const apiKey = (await rl.question("Paste your GEMINI_API_KEY (or press Enter to skip for now): ")).trim();
    if (apiKey) {
      const descriptor = getProvider("gemini");
      const profile = createProfile(
        {
          providerId: "gemini",
          name: descriptor?.label ?? "Google Gemini",
          baseUrl: descriptor?.baseUrl,
          model: cfg.model,
          apiKey,
        },
        home,
      );
      saveGlobalConfig("gemini", profile.model, "", "", cfg.approval, profile.id);
      applyProfileToConfig(cfg, profile, apiKey);
      process.stdout.write(`Saved profile '${profile.id}'. Run /provider to manage providers.\n\n`);
    } else {
      process.stdout.write("Skipped API key setup. Set GEMINI_API_KEY before sending prompts.\n\n");
    }
    return cfg;
  } finally {
    rl.close();
  }
}
