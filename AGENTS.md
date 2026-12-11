# OpenAgent Coding Agent Guide

OpenAgent is a **pure TypeScript + React 19 + Ink 8** codebase targeting Node.js `>=22` (ESM) and standalone binaries via `bun build --compile`. Legacy Python source files have been removed — there are zero Python modules in `src/` or `tests/`.

## Essential Commands

```powershell
npm run typecheck   # npx tsc --noEmit (strict: true, noUncheckedIndexedAccess: true)
npm test            # npx vitest run (13 test suites across tests/*.test.ts(x))
npm run build       # tsup -> dist/cli.js and dist/index.js (cleans dist/ first)
npm run build:bin   # bun run scripts/build-bin.mjs -> dist/openagent(.exe)
```

> Always run `npm run build:bin` **after** `npm run build` if both Node bundles and the compiled binary are needed, since `tsup` cleans `dist/`.

## Architecture Map

- `src/cli.tsx` — Commander CLI entrypoint, `<OpenAgentApp />` Ink root with `<Static>` scrollback, slash command router, headless `--format json` mode
- `src/agent.ts` — `OpenAgent` loop, `buildSystemPrompt`, `@explore`/`@plan`/`@general` subagents, auto-compaction, async session & memory persistence
- `src/llm.ts` — `@google/genai` Interactions API & `openai` adapter with 30s TTFT / 60s stall deadlines and retries
- `src/tools.ts` — 15 built-in tools with Zod argument validation, parallel read-only dispatch, sequential mutating execution, and diff previews
- `src/safety.ts` — `BUILD`/`PLAN` mode gates, `suggest`/`auto-edit`/`full-auto` approvals, `[permissions]` rules, path containment, secret redaction
- `src/memory.ts` — Hermes-style persistent memory (`USER.md`, global `MEMORY.md`, project `MEMORY.md` with Last Session Summary), batched `add`/`patch`/`remove`, config caps, background curation
- `src/memoryPending.ts` — `write_approval` staging under `~/.openagent/pending/memory/` (target-hash guarded)
- `src/sessions.ts` — SQLite + FTS5 `~/.openagent/sessions.db` (`better-sqlite3` on Node, `bun:sqlite` under Bun)
- `src/undo.ts` — Shadow-git snapshots (`~/.openagent/snapshots/<hash>.git`) for `/undo`, `/redo`, `/timeline`
- `src/providers/` — Descriptor-driven multi-provider registry: profiles/credentials storage, env detection, quirks, OpenAI-compatible + Responses + Anthropic + Gemini transports, model discovery and connection tests
- `src/ui/` — Ink 8 TUI (**Nordic Instrument**): `tokens.tsx` (`nord` default, `dark`, `light`, `NO_COLOR`, ASCII), `primitives.tsx` (two-column `Banner`, aperture `Spinner`, `MarkdownView` with rail), `DiffView.tsx`, `ToolViews.tsx` (`UserTurnBlock`, `ExploreGroup`, `ToolRow`, `TodoChecklist`, `TurnFooter`), `Overlays.tsx`, `Composer.tsx`, `ProviderWizard.tsx` (`/provider` CRUD + discovery + test)
- `scripts/build-bin.mjs` — Standalone Bun binary build script (`NODE_ENV="production"` + `react-devtools-core` stub)

## Conventions

- Enforce `strict: true` and `noUncheckedIndexedAccess: true`; zero `any` casts.
- Validate all external boundaries (`config.toml`, MCP JSON-RPC, SQLite rows, LLM payloads, tool args) with `zod`.
- Preserve `NO_COLOR=1`, `OPENAGENT_ASCII=1` / `cp1252` fallbacks, `OPENAGENT_REDUCED_MOTION=1`, and non-TTY/Ink test behavior (`stdin.write("\r")` sent separately in `ink-testing-library`).
