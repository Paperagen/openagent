# Hermes Memory Parity Spec

> **Clean-room specification.** Behavioral parity with Hermes Agent's persistent memory (MIT, © Nous Research). Hermes is Python; OpenAgent is TypeScript, so this is a reimplementation of behavior, not a code port. OpenClaude is not involved in this document.

Status: **implemented (Phase 4–5)**
Related: [`../providers/PROFILE_SCHEMA.md`](../providers/PROFILE_SCHEMA.md) · `src/memory.ts` · `src/memoryPending.ts` · `src/memoryTypes.ts` · `src/tools.ts` · `src/agent.ts` · `src/sessions.ts`

---

## 1. What OpenAgent already has

| Capability | Location | Status |
|---|---|---|
| Three stores: `user`, `global`, `project` | `MemoryStore` (`src/memory.ts`) | ✅ |
| Char caps (1500 / 2500 / 3000) | `USER_CAP`, `GLOBAL_CAP`, `PROJECT_CAP` | ✅ (hardcoded) |
| Dedupe by normalized text + 85% token overlap | `dedupeAndCap` | ✅ |
| Secret refusal | `containsSecret` | ✅ |
| Frozen session-start snapshot | `agent.ts:182` | ✅ |
| Background curation every 10 turns + exit | `runMemoryReview` | ✅ |
| FTS5 session search | `SessionStore.searchSessions` | ✅ (single shape) |
| Project "Last Session Summary" | `project MEMORY.md` | ✅ (better than Hermes) |

**Keep the three-store model.** Hermes has two stores (`MEMORY.md`, `USER.md`); OpenAgent's per-project store is a genuine improvement for a coding agent and should not be removed.

---

## 2. Target parity matrix

| Hermes behavior | OpenAgent implementation | Priority | Status |
|---|---|---|---|
| Single `memory` tool with top-level `target` + batched `operations` | `memory` in `src/tools.ts`; aliases retained | P1 | ✅ |
| `patch` replaces a **span** inside an entry | `MemoryStore.patch` / `applyOperations({action:"patch"})` | P1 | ✅ |
| `remove` by unique substring | `applyOperations({action:"remove"})`; `delete()` whole-entry | P1 | ✅ |
| Hard cap → **error** with usage + current entries + closest matches | `applyOperations` failure payload; no eviction | P1 | ✅ |
| Duplicate → explicit "no duplicate added" | duplicate op result | P2 | ✅ |
| `write_approval` staging + `/memory pending/approve/reject` | `src/memoryPending.ts` + CLI commands | P2 | ✅ |
| Injection/exfiltration + invisible-Unicode scan | `scanMemoryContent` in `src/safety.ts` | P2 | ✅ |
| `session_search` shapes: discovery / scroll / browse | `SessionStore.scrollSession` / `browseSession` | P2 | ✅ |
| `memory_notifications` off/on/verbose | `Config.memory.notifications` + `OpenAgent.onMemoryNotice` | P3 | ✅ |
| Configurable caps | `[memory] *_char_limit` | P1 | ✅ |
| `/journey` learning timeline | None | P4 | deferred |
| Frozen snapshot | already correct; usage headers added | — | ✅ |

Implementation notes:
- Defaults remain the previous hardcoded caps (1500 / 2500 / 3000) when no `[memory]` section exists.
- Background review writes always go through the staging queue, even when `write_approval = false`; inspect them with `/memory pending`.
- The only internal `replace` action exists for the deprecated whole-entry `memory_update` alias; the public `memory` tool has no `replace`.

---

## 3. Unified `memory` tool

Replace the three tools with one, and keep the old three as deprecated aliases for one release.

### JSON schema (tool definition)

```json
{
  "name": "memory",
  "description": "Curate persistent memory. target: 'user' (profile), 'memory' (global notes), or 'project' (this repo). Batch related edits in one call.",
  "parameters": {
    "type": "object",
    "properties": {
      "target": { "type": "string", "enum": ["user", "memory", "project"] },
      "operations": {
        "type": "array",
        "minItems": 1,
        "items": {
          "oneOf": [
            { "type": "object", "properties": { "action": { "const": "add" }, "content": { "type": "string" } }, "required": ["action", "content"] },
            { "type": "object", "properties": { "action": { "const": "patch" }, "old_text": { "type": "string" }, "content": { "type": "string" } }, "required": ["action", "old_text", "content"] },
            { "type": "object", "properties": { "action": { "const": "remove" }, "old_text": { "type": "string" } }, "required": ["action", "old_text"] }
          ]
        }
      }
    },
    "required": ["target", "operations"]
  }
}
```

Mapping to existing stores:

| Hermes target | OpenAgent store | File |
|---|---|---|
| `user` | user | `~/.openagent/memory/USER.md` |
| `memory` | global | `~/.openagent/memory/MEMORY.md` |
| `project` (extension) | project | `~/.openagent/projects/<hash>/MEMORY.md` |

### Zod validation

```ts
export const MemoryOperationSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("add"), content: z.string().min(1) }),
  z.object({ action: z.literal("patch"), old_text: z.string().min(1), content: z.string().min(1) }),
  z.object({ action: z.literal("remove"), old_text: z.string().min(1) }),
]);

export const MemoryToolArgs = z.object({
  target: z.enum(["user", "memory", "project"]),
  operations: z.array(MemoryOperationSchema).min(1).max(20),
});
```

Reject wrong types before any write. If an operation carries its own `target`, reject it (one target per call).

### Batch semantics

1. Load current entries for `target`.
2. Apply operations **in order** to an in-memory copy.
3. Validate the final result once (caps, duplicates, secrets).
4. Write atomically; on any failure, write nothing.
5. Return a per-operation result list.

This is the key Hermes behavior: the limit is checked on the **batch result**, so the agent can remove/shorten and add in the same call.

---

## 4. Caps and errors

### Config

```toml
[memory]
user_char_limit = 1500      # default; previously hardcoded
memory_char_limit = 2500
project_char_limit = 3000
write_approval = false
notifications = "on"        # off | on | verbose
review_enabled = true
review_interval_turns = 10
review_max_input_tokens = 0 # 0 = unlimited
```

`Config` gains `memory: MemoryConfig`. `MemoryStore` takes caps from config, not constants.

### Accounting

- Count the **entry payload**, not the Markdown header, when comparing to the cap.
- A batch is valid when `sum(entries) + header <= cap`.
- `usage` string is `"<used>/<cap>"`.

### Failure payload (returned to the model)

```json
{
  "success": false,
  "error": "Memory at 2300/2500 chars; this batch would exceed the limit by 153 chars. Reissue ONE batch that removes or shortens stale entries to free at least 153 chars and adds this entry.",
  "usage": "2300/2500",
  "current_entries": ["…"],
  "closest_entries": ["…"]
}
```

Rules:
- **Never** silently drop the oldest entry. (This is the main behavior change in `dedupeAndCap`.)
- `closest_entries` is populated for `patch`/`remove` misses, by token overlap.
- Duplicate `add` returns `success: true` with `message: "no duplicate added"`.
- Secret-laden content returns `success: false` with the existing refusal text.

---

## 5. `patch` span semantics

Given entries stored as discrete strings:

- `old_text` must match **exactly one** entry (substring, case-insensitive).
- An exact whole-entry match wins over substring matches.
- Multiple substring matches → error listing candidates; the agent retries with more context.
- `patch` replaces only the matched span inside the entry, keeping the rest:
  - entry: `User prefers dark mode in all editors`
  - `old_text: "dark mode in all editors"`, `content: "light mode in VS Code, dark mode in terminal"`
  - result: `User prefers light mode in VS Code, dark mode in terminal`
- The span must occur once **within** the entry; otherwise reject.
- There is **no** `replace` action (it caused whole-entry wipes upstream).

Update `MemoryStore`:
- `patch(target, oldText, newText)`
- `delete` keeps whole-entry removal (rename to `remove` in the unified tool)
- `update()` stays as a deprecated alias that maps to whole-entry replacement.

---

## 6. Write approval (`write_approval`)

| Setting | Behavior |
|---|---|
| `false` (default) | Write immediately. |
| `true` | Stage all `memory` writes for review. Interactive CLI may also prompt inline. |

### Staging

- Path: `~/.openagent/pending/memory/<id>.json`
- `id`: `<timestamp>-<random8>`
- Payload:

```json
{
  "id": "20261208-a1b2c3d4",
  "target": "user",
  "operations": [{ "action": "add", "content": "User prefers terse replies" }],
  "origin": "background",
  "createdAt": "2026-12-08T10:00:00.000Z",
  "targetHash": "<sha256 of the store file before staging>"
}
```

- Approval applies only if `targetHash` still matches. If the file changed, refuse and keep the item pending.
- `patch`/`remove` staged items record the full target entry text for display.

### Commands

```
/memory pending            # list staged writes, mark [auto]
/memory approve <id|all>
/memory reject <id|all>
/memory approval on|off    # persist to config
```

Background review stages even when the gate is off (its writes are the riskiest).

---

## 7. Security scanning

Before accepting any entry:

1. **Secrets** — reuse `containsSecret`.
2. **Prompt injection** — lines matching `ignore (all )?(previous|prior) instructions`, `you are now`, `system prompt`, `developer message`.
3. **Exfiltration** — `curl`/`wget`/`fetch` combined with env vars, `~/.ssh`, tokens, or `process.env`.
4. **Backdoors** — `authorized_keys`, `crontab`, `LaunchAgents`, `systemd` unit writes.
5. **Invisible Unicode** — zero-width (`U+200B–U+200D`), bidi controls (`U+202A–U+202E`), BOM in the middle of text.

Blocked content returns a generic refusal (do not echo the payload back verbatim) and logs a debug line with the pattern id only.

---

## 8. System prompt rendering

Keep the frozen snapshot, but add a usage header per store (Hermes-style):

```
=== PERSISTENT MEMORY (session-start snapshot) ===
[Project: myrepo]
Last Session Summary: …

[USER PROFILE] 44% — 660/1500 chars
- Prefers TypeScript over JavaScript
- Uses Windows + PowerShell

[GLOBAL MEMORY] 27% — 682/2500 chars
- …

[PROJECT MEMORY] 12% — 360/3000 chars
- …
```

Rules:
- Rendered once at session start (`agent.ts:182`); never mutated mid-session (prefix-cache safety).
- Tool responses always show live state.
- Truncate the whole block at 6500 chars (existing behavior).
- If a store is disabled, omit its section.

---

## 9. `session_search` shapes

Extend the existing FTS5 query into three modes:

```ts
type SessionSearchArgs =
  | { mode?: "discovery"; query: string; current_project_only?: boolean; limit?: number }
  | { mode: "scroll"; session_id: string; around_message_id?: number; direction: "before" | "after"; limit?: number }
  | { mode: "browse"; session_id: string; offset?: number; limit?: number };
```

- `discovery` — current behavior; return message snippets with session id, role, timestamp.
- `scroll` — return contiguous messages around a hit; no LLM summarization.
- `browse` — paginate a session oldest→newest.

`SessionStore` additions: `scrollSession(sessionId, opts)`, `browseSession(sessionId, opts)`. FTS5 already exists (`src/sessions.ts:140`).

---

## 10. Background review parity

Implemented: `runMemoryReview` every `review_interval_turns` (default 10) + on exit, with `effectiveReviewModel`.

- `[memory] review_enabled = true` and `review_interval_turns = 10`.
- When the review model differs from the chat model, replay a **digest** (recent turns verbatim + summary of older) instead of the full transcript.
- `review_max_input_tokens` cap (0 = unlimited); default derived from the model window.
- Review writes (facts **and** drops) always stage in `pending/memory/` so background work never mutates memory directly.
- Notifications: `💾 Memory updated` (`on`), or `💾 Memory ➕ <preview>` (`verbose`), or nothing (`off`); staged writes always point to `/memory pending`.

---

## 11. Migration & compatibility

- Keep `memory_save` / `memory_update` / `memory_delete` as thin aliases for one release; mark deprecated in their descriptions.
- Existing `MEMORY.md` / `USER.md` / project files remain valid; no format migration needed because entries are bullet lines.
- Existing hardcoded caps become defaults; reading old config with no `[memory]` keeps current values.
- Do not auto-merge entries; leave curation to the agent.

---

## 12. Acceptance tests

- [x] `memory` tool batches add+remove+add; cap checked on the final result.
- [x] Overflow returns `success: false` with `usage`, `current_entries`, `closest_entries`; file unchanged.
- [x] Duplicate `add` returns success with `no duplicate added`; no duplicate line written.
- [x] `patch` with a unique span edits only that span; ambiguous span errors with candidates.
- [x] Exact whole-entry `old_text` wins over a substring match.
- [x] `write_approval: true` stages; `/memory approve` applies only if `targetHash` matches.
- [x] Injection/exfil/invisible-Unicode entries are rejected.
- [x] Snapshot is frozen at session start; a mid-session add appears only next session.
- [x] `session_search` discovery/scroll/browse each return correct rows.
- [x] Caps come from config; changing them changes behavior without code edits.
- [x] `npm test` covers the above with an isolated temp home directory (`tests/memoryParity.test.ts`).

---

## 13. Non-goals (this phase)

- `/journey` visual timeline and memory graph.
- External memory providers (Honcho, Mem0, Hindsight).
- Vector/semantic index over memories.
- Team-shared memory.

These are additive later; none block the parity work above.
