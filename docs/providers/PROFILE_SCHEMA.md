# Provider Profile Schema

> **Clean-room specification.** Behavioral spec for saved provider profiles. No OpenClaude or Claude Code source is reproduced.

Status: **Phase 1 implemented; Phase 3 wizard integration** (see [`PROVIDER_MATRIX.md`](./PROVIDER_MATRIX.md) §9)
Related: [`PROVIDER_MATRIX.md`](./PROVIDER_MATRIX.md) · [`QUIRKS.md`](./QUIRKS.md) · [`../ui/PROVIDER_WIZARD_SPEC.md`](../ui/PROVIDER_WIZARD_SPEC.md)

---

## 1. Storage layout

Keep **non-secret configuration** and **secrets** in separate files. Both live under `~/.openagent/` (`getHome()`).

| File | Contents | Permissions |
|---|---|---|
| `~/.openagent/profiles.json` | profile list + active pointer, **no secrets** | `0600` (defensive) |
| `~/.openagent/credentials.json` | `{ version, keys: { [profileId]: { apiKey } } }` | `0600` on POSIX; best-effort on Windows |
| `~/.openagent/config.toml` | global defaults (`provider`, `model`, `active_profile`) | existing behavior |

Rationale: users share `profiles.json` in dotfile repos and screenshots; keys must never leak through that path. Splitting also makes "delete profile" a two-file operation with an obvious audit trail.

**Atomic writes:** write `file.tmp` in the same directory, `fs.renameSync` over the target, then `chmodSync(0600)` on POSIX. Never write secrets to `config.toml`.

---

## 2. Schemas (Zod)

```ts
// src/providers/types.ts

export const ApiFormatSchema = z.enum(["chat_completions", "responses", "responses_compat"]);

export const ProviderProfileSchema = z.object({
  id: z.string().min(1),                 // stable slug, e.g. "openrouter-work"
  providerId: z.string().min(1),         // registry id, e.g. "openrouter"
  name: z.string().min(1),               // display name
  baseUrl: z.string().url(),
  model: z.string().min(1),
  apiFormat: ApiFormatSchema.default("chat_completions"),
  authHeader: z.string().optional(),     // default "authorization"
  authScheme: z.enum(["bearer", "raw"]).default("bearer"),
  customHeaders: z.record(z.string(), z.string()).default({}),
  maxContextLength: z.number().int().positive().optional(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type ProviderProfile = z.infer<typeof ProviderProfileSchema>;

export const ProfilesFileSchema = z.object({
  version: z.literal(1),
  activeProfileId: z.string().nullable().default(null),
  profiles: z.array(ProviderProfileSchema).default([]),
}).superRefine((val, ctx) => {
  const ids = new Set<string>();
  for (const p of val.profiles) {
    if (ids.has(p.id)) ctx.addIssue({ code: "custom", message: `duplicate profile id: ${p.id}` });
    ids.add(p.id);
  }
  if (val.activeProfileId && !ids.has(val.activeProfileId)) {
    ctx.addIssue({ code: "custom", message: `activeProfileId not found: ${val.activeProfileId}` });
  }
});
export type ProfilesFile = z.infer<typeof ProfilesFileSchema>;

export const CredentialsFileSchema = z.object({
  version: z.literal(1),
  keys: z.record(z.string(), z.object({ apiKey: z.string() })).default({}),
});
export type CredentialsFile = z.infer<typeof CredentialsFileSchema>;
```

Rules:
- Unknown keys are **stripped** on read (`z.object` default) to avoid persisting junk.
- A profile whose `providerId` is missing from the registry is **kept** but flagged `unavailable` in the UI (do not delete user data).
- `id` is generated as `${providerId}-${slug(name)}` with a `-2`, `-3` suffix on collision.

---

## 3. Resolution order

Resolve the effective provider at startup and on every `/provider` switch:

| Priority | Source | Notes |
|---|---|---|
| 1 | CLI flags `--provider`, `--model`, `--base-url` | explicit user intent |
| 2 | Env `OPENAGENT_PROVIDER`, `OPENAGENT_MODEL`, `OPENAGENT_BASE_URL` | explicit session intent |
| 3 | Active profile (`profiles.json.activeProfileId`) | normal path |
| 4 | Env credential autodetect (see `PROVIDER_MATRIX.md` §4) | first run |
| 5 | `config.toml` `provider` / `model` / `base_url` | legacy fallback |
| 6 | Built-in default (`gemini`) + wizard prompt | last resort |

The resolved profile is a **plain object**; nothing downstream reads files directly.

```ts
export interface ResolvedProvider {
  providerId: string;
  profileId: string | null;
  baseUrl: string;
  model: string;
  apiKey: string;
  apiFormat: ApiFormat;
  customHeaders: Record<string, string>;
  source: "cli" | "env" | "profile" | "detect" | "config" | "default";
}
```

---

## 4. Lifecycle

### Create
1. User picks a preset + enters key + model (wizard).
2. Generate `id`; build a profile.
3. Write profile to `profiles.json`, key to `credentials.json`.
4. Set `activeProfileId`.
5. Apply to the live `Config` (mid-session switch) and print a notice.

### Activate
- Set `activeProfileId`, reload `Config` fields, update the status line.
- Do **not** restart the agent loop. The next request uses the new client.

### Edit
- Update fields, bump `updatedAt`.
- If the key field is left blank, **keep the existing key** (do not erase).
- If the base URL changes, invalidate the session model-discovery cache for that profile.

### Delete
- Confirm first (destructive). Remove from `profiles.json` **and** `credentials.json`.
- If it was active, clear `activeProfileId` and fall back to resolution order.
- The currently running session may keep using the in-memory client until the next switch; document this.

### Migrate from `config.toml`
- If `config.toml` has `provider` + `api_key` and `profiles.json` does not exist, offer a one-click "Import current config as a profile" in the wizard.
- Never auto-write credentials during migration; require an explicit save.

---

## 5. Secret handling

- `maskSecret(key)` → first 3 + `…` + last 4 (e.g. `sk-…a1b2`). Never print full keys, including in debug logs.
- `redactSecrets` from `src/safety.ts` must run over any profile dump shown in `/provider`, `/usage`, or error output.
- Read `credentials.json` lazily; hold keys in memory only for the session.
- If `credentials.json` is unreadable/corrupt: warn once, treat profiles as keyless, and route to the wizard. Do not throw at startup.
- Windows: `chmod` is a no-op; document that file ACLs are the user's responsibility.

---

## 6. `config.toml` deltas

Add (all optional, backward compatible):

```toml
provider = "openrouter"        # registry id (was enum)
model = "openai/gpt-4o"
active_profile = "openrouter-work"
api_format = "chat_completions"

[memory]
user_char_limit = 1375
memory_char_limit = 2200
project_char_limit = 3000
write_approval = false
```

Remove `api_key` from the documented path (still parse it for migration, but warn once and recommend `/provider`).

`ConfigTomlSchema` additions:

```ts
active_profile: z.string().optional(),
api_format: ApiFormatSchema.optional(),
memory: z.object({
  user_char_limit: z.number().int().positive().default(1375),
  memory_char_limit: z.number().int().positive().default(2200),
  project_char_limit: z.number().int().positive().default(3000),
  write_approval: z.boolean().default(false),
}).optional(),
```

Note: `profiles.json` is the source of truth for profiles; `provider`/`model` in TOML are only a fallback + last-used hint.

---

## 7. Public API (`src/providers/profiles.ts`)

```ts
export function loadProfiles(home?: string): ProfilesFile;          // never throws
export function saveProfiles(file: ProfilesFile, home?: string): void;
export function loadCredentials(home?: string): CredentialsFile;    // never throws
export function saveCredentials(file: CredentialsFile, home?: string): void;

export function createProfile(input: ProviderProfileInput, home?: string): ProviderProfile;
export function updateProfile(id: string, patch: Partial<ProviderProfileInput>, home?: string): ProviderProfile;
export function deleteProfile(id: string, home?: string): void;
export function setActiveProfile(id: string | null, home?: string): void;

export function getActiveProfile(home?: string): ProviderProfile | null;
export function resolveProvider(config: Config, home?: string): ResolvedProvider;
```

`ProviderProfileInput` omits `id`/timestamps and includes `apiKey?`.

---

## 8. Acceptance criteria

- [ ] `profiles.json` round-trips through Zod with unknown keys stripped.
- [ ] Duplicate ids and dangling `activeProfileId` are rejected with actionable errors.
- [ ] Keys are never written to `profiles.json` or `config.toml`.
- [ ] `resolveProvider` honours the priority table; each row has a unit test.
- [ ] Deleting the active profile clears the pointer and falls back without crashing.
- [ ] Corrupt `credentials.json` degrades to keyless profiles + a single warning.
- [ ] Editing with a blank key preserves the stored key.
- [ ] Mid-session activation updates the next request's model/provider without restarting.
