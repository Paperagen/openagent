# Provider Wizard UI Spec

> **Clean-room specification.** UX behavior derived from observed product patterns. No OpenClaude or Claude Code source or assets are reproduced. Wireframes are original.

Status: **implemented in Phase 3** (`src/ui/ProviderWizard.tsx`)
Related: [`../providers/PROFILE_SCHEMA.md`](../providers/PROFILE_SCHEMA.md) · [`../providers/PROVIDER_MATRIX.md`](../providers/PROVIDER_MATRIX.md) · [`../DESIGN_SYSTEM.md`](../DESIGN_SYSTEM.md)

---

## 1. Goals

- A first-run user reaches a working model in **under 60 seconds**.
- A returning user can add, switch, edit, test, and delete providers without reading docs.
- The wizard obeys the existing "Nordic Instrument" rules: content owns the canvas, chrome frames action only, quiet utility copy, three responsive tiers.

Non-goals: OAuth device flows, billing/top-up, enterprise SSO, and a provider marketplace. Defer them.

---

## 2. Entry points

| Trigger | Behavior |
|---|---|
| `/provider` | Open the provider menu (add/activate/edit/delete/test). |
| First run, no key detected | Open the wizard at **preset picker**, with a one-line intro. |
| First run, key detected | Show a pre-filled `Confirm` step first; never auto-save. |
| `/model` with no profile | Open the wizard at **preset picker**. |
| Provider error (401/404) | Inline action: `Run /provider` (never auto-open). |

---

## 3. State machine

```ts
type WizardStep =
  | { kind: "menu"; selected: number }
  | { kind: "preset"; query: string; selected: number }
  | { kind: "credential"; providerId: string; value: string; error?: string }
  | { kind: "model"; providerId: string; status: "loading" | "ready" | "error"; models: string[]; query: string; selected: number; manual: boolean }
  | { kind: "confirm"; draft: ProviderProfileDraft; testing: boolean; testResult?: "ok" | "fail" }
  | { kind: "edit"; profileId: string }
  | { kind: "delete"; profileId: string }
  | { kind: "done"; message: string };
```

Transition rules:
- `Esc` always goes **back one step**; from `menu` it closes the wizard.
- `Ctrl+C` closes immediately; no partial save.
- State is local to the wizard; only `confirm` writes to disk.
- Validation happens on submit, not on every keystroke (except non-empty checks).

---

## 4. Flows

### 4.1 Add a provider

```
menu → preset → credential → model → confirm → done
```

1. **Preset**: searchable list grouped as `Local`, `Direct`, `Gateways`. Badges: `Local`, `Free tier`, `Recommended`.
2. **Credential**: masked input. For local providers, show `No key needed` and skip to model. Validate non-empty for keyed providers; offer "Paste" via `Ctrl+V`.
3. **Model**: discovery in the background. Show a spinner; on success list models with a filter; on failure show curated fallbacks + `Enter manually`.
4. **Confirm**: summary panel; `Test connection` optional; `Save` writes profile + key and activates.
5. **Done**: toast `Provider saved: <name> · <model>`; status line updates.

### 4.2 Activate an existing profile

```
menu → [select row] Enter → done
```

No re-entry of keys. Apply to the live config and print:
`Switched to <profile> · <model>. Subsequent requests use this provider.`

### 4.3 Edit

`menu → e → select → form pre-filled → confirm`. Blank key field means "keep existing". Show `Key: sk-…a1b2 (unchanged)`.

### 4.4 Delete

`menu → d → select → confirm`. Destructive copy:
`Delete profile "work"? This removes its saved key. [y]es / [n]o` — default **No**.

### 4.5 Test connection

Available on `confirm` and on a saved profile. Performs:
1. `GET {baseUrl}/models` (or native equivalent) with auth.
2. If discovery is unsupported, a minimal chat ping with `max_tokens: 1`.
3. Report `Reachable · key accepted` or a specific reason (`401`, `404`, `timeout`).

Never send the real conversation as a test payload.

---

## 5. Wireframes

### 5.1 Menu (wide, `> 120` cols)

```
┌ Providers ───────────────────────────────────────────────────────────────┐
│  ● openrouter-work      openrouter     openai/gpt-4o        active       │
│    deepseek-local       deepseek       deepseek-chat                     │
│    ollama-qwen          ollama         qwen2.5-coder:7b     local        │
│                                                                           │
│  [a] Add   [Enter] Activate   [e] Edit   [d] Delete   [t] Test   [Esc]    │
└───────────────────────────────────────────────────────────────────────────┘
```

### 5.2 Preset picker (standard, `72–120` cols)

```
┌ Choose a provider ───────────────────────────────────────────────────────┐
│  Search: ───────────────────────────────────────────────────────────────  │
│                                                                           │
│  LOCAL                                                                    │
│  › Ollama                  Local models via localhost:11434              │
│    LM Studio               Local models via localhost:1234               │
│  DIRECT                                                                   │
│    OpenAI                  api.openai.com                                 │
│    DeepSeek                api.deepseek.com                               │
│    Google Gemini           generativelanguage.googleapis.com              │
│  GATEWAYS                                                                 │
│    OpenRouter              100+ models, one key                           │
│    Groq · Mistral · xAI · Fireworks · Together · Z.AI · Moonshot …        │
│                                                                           │
│  ↑/↓ move   Enter select   / search   Esc back                            │
└───────────────────────────────────────────────────────────────────────────┘
```

### 5.3 Credential

```
┌ OpenRouter ──────────────────────────────────────────────────────────────┐
│  API key                                                                  │
│  › sk-••••••••••••••••••a1b2                                              │
│                                                                           │
│  Stored in ~/.openagent/credentials.json (never in config.toml).          │
│  Enter save   Esc back                                                    │
└───────────────────────────────────────────────────────────────────────────┘
```

### 5.4 Model

```
┌ Choose a model ──────────────────────────────────────────────────────────┐
│  ● Discovering models…                                                    │
│    (or, on failure)                                                       │
│  ○ Discovery unavailable. Curated models:                                 │
│                                                                           │
│  › openai/gpt-4o                              128k ctx · tools · vision   │
│    anthropic/claude-sonnet-4                   200k ctx · tools           │
│    deepseek/deepseek-chat                      64k ctx · tools            │
│    Enter manually…                                                        │
│                                                                           │
│  ↑/↓ move   Enter select   Esc back                                       │
└───────────────────────────────────────────────────────────────────────────┘
```

### 5.5 Confirm

```
┌ Save provider ───────────────────────────────────────────────────────────┐
│  Name      work                                                           │
│  Provider  OpenRouter                                                     │
│  Base URL  https://openrouter.ai/api/v1                                   │
│  Model     openai/gpt-4o                                                  │
│  Key       sk-…a1b2                                                       │
│                                                                           │
│  [t] Test connection   [Enter] Save   [Esc] back                          │
└───────────────────────────────────────────────────────────────────────────┘
```

### 5.6 Compact (`< 72` cols)

Drop the description column, keep one row per item, collapse hints to `↑↓ · Enter · Esc`. Never truncate the model id; wrap or middle-truncate the base URL.

---

## 6. Copy (quiet utility)

| Context | Copy |
|---|---|
| Intro (first run) | `Connect a model provider to start. You can change this anytime with /provider.` |
| No key detected | `No API key found. Pick a provider, or use a local model.` |
| Key detected | `Found OPENROUTER_API_KEY. Use it with OpenRouter?` |
| Discovery loading | `Discovering models…` |
| Discovery failed | `Couldn't list models for this provider. Pick one below or enter an id.` |
| Test ok | `Reachable · key accepted` |
| Test 401 | `Key rejected. Check the key and try again.` |
| Test timeout | `No response. Check the base URL and your connection.` |
| Save | `Provider saved: work · openai/gpt-4o` |
| Switch | `Switched to work · openai/gpt-4o.` |
| Delete | `Delete profile "work"? This removes its saved key. [y]es / [n]o` |

No exclamation marks, no marketing verbs, no emoji in the wizard.

---

## 7. Components

| Component | Reuses | Responsibility |
|---|---|---|
| `ProviderWizard` | — | Owns step state, key handling, write-on-confirm |
| `ProviderMenu` | `OptionPicker` | Row list + action keys |
| `PresetPicker` | `OptionPicker` | Search, grouping, badges |
| `SecretInput` | Ink `TextInput` pattern | Masked entry, paste, no history persistence |
| `ModelPicker` | `OptionPicker` | Async discovery, filter, manual entry |
| `ConfirmCard` | `KeyValuePanel` | Summary + test + save |
| `StatusLine` (extend existing) | `tokens.tsx` | `provider · model · mode · ctx% · tok · cost` |

Rules:
- Use `ThemeTokens` only; no raw hex.
- Respect `NO_COLOR`, `OPENAGENT_ASCII`, `OPENAGENT_REDUCED_MOTION`.
- Spinners use the existing aperture `Spinner`, not a new animation.
- Every list supports `j`/`k` in addition to arrows.
- Type-to-filter starts on any printable key in picker steps.

---

## 8. Status line

Segments, in order, hidden by breakpoint:

| Segment | Compact | Standard | Wide |
|---|---|---|---|
| mode badge (`BUILD`/`PLAN`) | ✓ | ✓ | ✓ |
| provider · model | model only | ✓ | ✓ |
| context `ctx 42%` | — | ✓ | ✓ |
| tokens `12.3k tok` | — | ✓ | ✓ |
| cost `$0.004` | — | — | ✓ |
| cwd (middle-truncated) | — | — | ✓ |

Color: mode badge uses `mode_build` / `mode_plan`; provider is `muted`; context turns `warning` at 80% and `error` at 95%.

---

## 9. Accessibility & fallbacks

- `NO_COLOR=1`: rely on labels and glyph positions; never encode state in color alone.
- `OPENAGENT_ASCII=1`: replace `›`, `●`, `○` with `>`, `*`, `-`.
- Screen reader enabled: skip the spinner animation, announce `Discovering models` once.
- Reduced motion: static spinner frame.
- Keyboard-only: every action has a key; no mouse assumption.

---

## 10. Acceptance script (manual)

1. Fresh home dir, no env keys → launch → wizard opens at preset picker with intro copy.
2. Pick OpenRouter → enter a bad key → model step fails gracefully → `Enter manually` works.
3. Confirm with a good key → toast + status line shows `openrouter · <model>`.
4. `/provider` → add a second profile → activate → next message uses it (verify debug log).
5. Edit profile, leave key blank → key preserved; model changes persist.
6. Delete active profile → fallback applies; no crash; status line updates.
7. Local provider with no key → credential step skipped; discovery hits `localhost`.
8. Resize to `< 72`, `72–120`, `> 120` → layout matches §5/§8.
9. `NO_COLOR=1` + `OPENAGENT_ASCII=1` → no color codes, ASCII glyphs, readable.
10. Corrupt `credentials.json` → one warning, wizard offers re-entry, no crash.

---

## 11. Implementation notes (Phase 3)

- Entry points: `/provider` opens the menu; `/model` routes to the wizard when no
  client is configured; the first TTY launch opens the preset picker.
- `ProviderWizard` owns step state and writes only on confirm. Activation,
  edit, delete, and test all run through `src/providers/profiles.ts`.
- Model discovery and the connection test share `src/providers/models.ts`;
  Anthropic uses `GET /v1/models` with `x-api-key`. Test connection performs a
  single discovery request and never sends conversation content.
- The confirm step doubles as the edit form: `n` name, `b` base URL, `m` model,
  `k` key (blank keeps the saved key).
- The status bar shows `provider · model` at standard/wide widths and model
  only at compact width. Provider switching re-resolves config from disk and
  swaps `agent.llm` in place.
- Deviations: first-run with an already-detected env key continues without a
  confirmation step; the wizard does not change a profile's provider id.
