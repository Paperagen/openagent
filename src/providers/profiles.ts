import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { detectProviderFromEnv } from "./detect.js";
import { DEFAULT_PROVIDER_ID, getProvider, isKnownProvider, requireProvider } from "./registry.js";
import {
  CredentialsFileSchema,
  ProfilesFileSchema,
  ProviderProfileSchema,
  type ApiFormat,
  type CredentialsFile,
  type ProfilesFile,
  type ProviderProfile,
  type ProviderProfileInput,
  type ResolvedProvider,
} from "./types.js";
import type { Config } from "../config.js";

const warned = new Set<string>();

function warnOnce(message: string): void {
  if (warned.has(message)) return;
  warned.add(message);
  process.stderr.write(`[openagent] ${message}\n`);
}

function expandHome(raw: string): string {
  if (raw === "~") return os.homedir();
  if (raw.startsWith("~/") || raw.startsWith("~\\")) {
    return path.join(os.homedir(), raw.slice(2));
  }
  return raw;
}

/** Mirrors `getHome()` without importing config (avoids a runtime cycle). */
export function defaultHome(): string {
  const envHome = process.env.OPENAGENT_HOME;
  if (envHome && envHome.trim()) {
    return path.resolve(expandHome(envHome.trim()));
  }
  return path.join(os.homedir(), ".openagent");
}

export function profilesPath(home = defaultHome()): string {
  return path.join(home, "profiles.json");
}

export function credentialsPath(home = defaultHome()): string {
  return path.join(home, "credentials.json");
}

function readJson(file: string): unknown {
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function writeJsonAtomic(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  try {
    fs.renameSync(tmp, file);
  } catch {
    // Windows can refuse a replace-rename in rare cases; fall back to unlink+rename.
    try {
      fs.rmSync(file, { force: true });
      fs.renameSync(tmp, file);
    } catch {
      fs.rmSync(tmp, { force: true });
      throw new Error(`Could not write ${file}`);
    }
  }
  if (process.platform !== "win32") {
    fs.chmodSync(file, 0o600);
  }
}

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------

export function loadProfiles(home = defaultHome()): ProfilesFile {
  const raw = readJson(profilesPath(home));
  if (raw === null) {
    return { version: 1, activeProfileId: null, profiles: [] };
  }
  const parsed = ProfilesFileSchema.safeParse(raw);
  if (!parsed.success) {
    warnOnce(
      `Ignoring invalid ${profilesPath(home)} (${parsed.error.issues[0]?.message ?? "schema error"}).`,
    );
    return { version: 1, activeProfileId: null, profiles: [] };
  }
  return parsed.data;
}

export function saveProfiles(file: ProfilesFile, home = defaultHome()): void {
  const validated = ProfilesFileSchema.parse(file);
  writeJsonAtomic(profilesPath(home), validated);
}

export function loadCredentials(home = defaultHome()): CredentialsFile {
  const raw = readJson(credentialsPath(home));
  if (raw === null) {
    return { version: 1, keys: {} };
  }
  const parsed = CredentialsFileSchema.safeParse(raw);
  if (!parsed.success) {
    warnOnce(
      `Could not read ${credentialsPath(home)}; profiles will run keyless. Run /provider to re-enter keys.`,
    );
    return { version: 1, keys: {} };
  }
  return parsed.data;
}

export function saveCredentials(file: CredentialsFile, home = defaultHome()): void {
  const validated = CredentialsFileSchema.parse(file);
  writeJsonAtomic(credentialsPath(home), validated);
}

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function uniqueProfileId(file: ProfilesFile, providerId: string, name: string): string {
  const base = `${providerId}-${slugify(name) || "default"}`;
  const existing = new Set(file.profiles.map((p) => p.id));
  if (!existing.has(base)) return base;
  let suffix = 2;
  while (existing.has(`${base}-${suffix}`)) suffix += 1;
  return `${base}-${suffix}`;
}

export function createProfile(input: ProviderProfileInput, home = defaultHome()): ProviderProfile {
  const descriptor = requireProvider(input.providerId);
  const file = loadProfiles(home);
  const now = new Date().toISOString();
  const name = input.name.trim() || descriptor.label;
  const id = uniqueProfileId(file, descriptor.id, name);
  const profile = ProviderProfileSchema.parse({
    id,
    providerId: descriptor.id,
    name,
    baseUrl: input.baseUrl?.trim() || descriptor.baseUrl,
    model: input.model?.trim() || descriptor.defaultModel,
    apiFormat: input.apiFormat ?? "chat_completions",
    ...(input.authHeader ? { authHeader: input.authHeader } : {}),
    authScheme: input.authScheme ?? "bearer",
    customHeaders: input.customHeaders ?? {},
    ...(input.maxContextLength ? { maxContextLength: input.maxContextLength } : {}),
    createdAt: now,
    updatedAt: now,
  });
  file.profiles.push(profile);
  file.activeProfileId = profile.id;
  saveProfiles(file, home);
  if (input.apiKey && input.apiKey.trim()) {
    const credentials = loadCredentials(home);
    credentials.keys[profile.id] = { apiKey: input.apiKey.trim() };
    saveCredentials(credentials, home);
  }
  return profile;
}

export function getProfileById(id: string, home = defaultHome()): ProviderProfile | null {
  return loadProfiles(home).profiles.find((p) => p.id === id) ?? null;
}

export function getActiveProfile(home = defaultHome()): ProviderProfile | null {
  const file = loadProfiles(home);
  if (!file.activeProfileId) return null;
  return file.profiles.find((p) => p.id === file.activeProfileId) ?? null;
}

export function updateProfile(
  id: string,
  patch: Partial<ProviderProfileInput>,
  home = defaultHome(),
): ProviderProfile {
  const file = loadProfiles(home);
  const index = file.profiles.findIndex((p) => p.id === id);
  const existing = file.profiles[index];
  if (index < 0 || !existing) {
    throw new Error(`Profile '${id}' not found.`);
  }
  const providerId = patch.providerId ?? existing.providerId;
  requireProvider(providerId);
  const updated = ProviderProfileSchema.parse({
    ...existing,
    ...(patch.providerId ? { providerId } : {}),
    ...(patch.name && patch.name.trim() ? { name: patch.name.trim() } : {}),
    ...(patch.baseUrl && patch.baseUrl.trim() ? { baseUrl: patch.baseUrl.trim() } : {}),
    ...(patch.model && patch.model.trim() ? { model: patch.model.trim() } : {}),
    ...(patch.apiFormat ? { apiFormat: patch.apiFormat } : {}),
    ...(patch.authHeader ? { authHeader: patch.authHeader } : {}),
    ...(patch.authScheme ? { authScheme: patch.authScheme } : {}),
    ...(patch.customHeaders ? { customHeaders: patch.customHeaders } : {}),
    ...(patch.maxContextLength ? { maxContextLength: patch.maxContextLength } : {}),
    updatedAt: new Date().toISOString(),
  });
  file.profiles[index] = updated;
  saveProfiles(file, home);
  // A blank key means "keep the stored key" (PROFILE_SCHEMA.md §4).
  if (patch.apiKey && patch.apiKey.trim()) {
    const credentials = loadCredentials(home);
    credentials.keys[id] = { apiKey: patch.apiKey.trim() };
    saveCredentials(credentials, home);
  }
  return updated;
}

export function deleteProfile(id: string, home = defaultHome()): void {
  const file = loadProfiles(home);
  const remaining = file.profiles.filter((p) => p.id !== id);
  if (remaining.length === file.profiles.length) {
    throw new Error(`Profile '${id}' not found.`);
  }
  file.profiles = remaining;
  if (file.activeProfileId === id) {
    file.activeProfileId = null;
  }
  saveProfiles(file, home);
  const credentials = loadCredentials(home);
  if (credentials.keys[id]) {
    delete credentials.keys[id];
    saveCredentials(credentials, home);
  }
}

export function setActiveProfile(id: string | null, home = defaultHome()): void {
  const file = loadProfiles(home);
  if (id !== null && !file.profiles.some((p) => p.id === id)) {
    throw new Error(`Cannot activate unknown profile '${id}'.`);
  }
  file.activeProfileId = id;
  saveProfiles(file, home);
}

export function keyForProfile(id: string, home = defaultHome()): string {
  return loadCredentials(home).keys[id]?.apiKey ?? "";
}

export function maskSecret(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return "";
  if (trimmed.length <= 8) return "\u2026";
  return `${trimmed.slice(0, 3)}\u2026${trimmed.slice(-4)}`;
}

// ---------------------------------------------------------------------------
// Resolution
// ---------------------------------------------------------------------------

function cleanEnv(name: string): string {
  return (process.env[name] ?? "").trim();
}

function fromProfile(
  profile: ProviderProfile,
  apiKey: string,
  modelOverride: string,
  baseUrlOverride: string,
): ResolvedProvider {
  return {
    providerId: profile.providerId,
    profileId: profile.id,
    baseUrl: baseUrlOverride || profile.baseUrl,
    model: modelOverride || profile.model,
    apiKey,
    apiFormat: profile.apiFormat,
    customHeaders: profile.customHeaders,
    source: "profile",
  };
}

/**
 * Resolve the effective provider following PROFILE_SCHEMA.md §3.
 * Priority: env intent → active profile → config.toml → env autodetect → default.
 * `config` is expected to already carry CLI/TOML values; env is read live.
 */
export function resolveProvider(config: Config, home = defaultHome()): ResolvedProvider {
  const envProvider = cleanEnv("OPENAGENT_PROVIDER").toLowerCase();
  const envModel = cleanEnv("OPENAGENT_MODEL");
  const envBaseUrl = cleanEnv("OPENAGENT_BASE_URL");

  // 1. Explicit CLI flags (recorded by createConfig as providerSource "cli").
  if (config.providerSource === "cli" && isKnownProvider(config.provider)) {
    const descriptor = requireProvider(config.provider);
    return {
      providerId: descriptor.id,
      profileId: config.profileId,
      baseUrl: envBaseUrl || config.baseUrl || descriptor.baseUrl,
      model: envModel || config.model || descriptor.defaultModel,
      apiKey: config.apiKey,
      apiFormat: config.apiFormat,
      customHeaders: config.headers,
      source: "cli",
    };
  }

  // 2. Session env intent.
  if (envProvider && isKnownProvider(envProvider)) {
    const descriptor = requireProvider(envProvider);
    return {
      providerId: descriptor.id,
      profileId: null,
      baseUrl: envBaseUrl || config.baseUrl || descriptor.baseUrl,
      model: envModel || config.model || descriptor.defaultModel,
      apiKey: config.apiKey,
      apiFormat: config.apiFormat,
      customHeaders: config.headers,
      source: "env",
    };
  }

  // 3. Active saved profile.
  const active = getActiveProfile(home);
  if (active && isKnownProvider(active.providerId)) {
    return fromProfile(active, keyForProfile(active.id, home), envModel, envBaseUrl);
  }

  // 4. Env credential autodetect.
  const detected = detectProviderFromEnv();
  if (detected) {
    return {
      providerId: detected.descriptor.id,
      profileId: null,
      baseUrl: envBaseUrl || detected.descriptor.baseUrl,
      model: envModel || detected.descriptor.defaultModel,
      apiKey: detected.apiKey,
      apiFormat: detected.descriptor.quirks.apiFormat,
      customHeaders: {},
      source: "detect",
    };
  }

  // 5. config.toml fallback.
  if (isKnownProvider(config.provider) && config.providerSource === "config") {
    const descriptor = requireProvider(config.provider);
    return {
      providerId: descriptor.id,
      profileId: null,
      baseUrl: envBaseUrl || config.baseUrl || descriptor.baseUrl,
      model: envModel || config.model || descriptor.defaultModel,
      apiKey: config.apiKey,
      apiFormat: config.apiFormat,
      customHeaders: config.headers,
      source: "config",
    };
  }

  // 6. Built-in default.
  const fallbackId = isKnownProvider(config.provider) ? config.provider : DEFAULT_PROVIDER_ID;
  const descriptor = requireProvider(fallbackId);
  return {
    providerId: descriptor.id,
    profileId: config.profileId,
    baseUrl: envBaseUrl || config.baseUrl || descriptor.baseUrl,
    model: envModel || config.model || descriptor.defaultModel,
    apiKey: config.apiKey,
    apiFormat: config.apiFormat,
    customHeaders: config.headers,
    source: config.providerSource ?? "default",
  };
}

/** Convenience used by callers that only have a provider id. */
export function defaultProfileBaseUrl(providerId: string): string {
  return getProvider(providerId)?.baseUrl ?? "";
}

export function profileApiFormat(providerId: string): ApiFormat {
  return getProvider(providerId)?.quirks.apiFormat ?? "chat_completions";
}
