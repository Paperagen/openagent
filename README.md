# OpenAgent

[![CI](https://github.com/Paperagen/openagent/actions/workflows/ci.yml/badge.svg)](https://github.com/Paperagen/openagent/actions/workflows/ci.yml)
[![CodeQL](https://github.com/Paperagen/openagent/actions/workflows/codeql.yml/badge.svg)](https://github.com/Paperagen/openagent/actions/workflows/codeql.yml)
[![npm](https://img.shields.io/npm/v/@anirudhmkdev/openagent.svg)](https://www.npmjs.com/package/@anirudhmkdev/openagent)
[![node](https://img.shields.io/node/v/@anirudhmkdev/openagent.svg)](https://www.npmjs.com/package/@anirudhmkdev/openagent)
[![license](https://img.shields.io/github/license/Paperagen/openagent.svg)](LICENSE)

Open-source, terminal-based AI coding agent built with **TypeScript + React 19 + Ink 8** (for **npm / npx** via Node.js `>=22` and standalone binaries via `bun build --compile`), featuring **Hermes-Agent-style persistent memory** across sessions and projects and powered by the **Google Gemini Interactions API** (`@google/genai`), **Anthropic**, or any OpenAI-compatible endpoint (Ollama, OpenRouter, OpenAI, LM Studio).

**Website & Docs:** [openagent-sable.vercel.app](https://openagent-sable.vercel.app)

---

## Features

- **"Nordic Instrument" Ink TUI & Headless Modes**: Durable `<Static>` scrollback with elevated Polar Night user turn blocks (`❯`), vertical frost-slate accent rails (`▌`), compact two-column startup header (`Project`, `Model`, `Memory`, `MCP`, `Shadow-Git`), ping-pong breathing aperture `Spinner` with cosine brightness shimmer and rotating OpenAgent verbs (*Unfolding*, *Wiring*, *Calibrating*, *Indexing*, *Synthesizing*), `marked` + `marked-terminal` Markdown with `cli-highlight` syntax highlighting, side-by-side Split Diff at `>120` columns, live todo checklist panel, flush single-line responsive bottom status bar (`< 72`, `72–120`, `> 120` cols), themes (`nord` default, `dark`, `light`), `NO_COLOR=1`, `OPENAGENT_REDUCED_MOTION=1`, and ASCII console fallbacks.
- **Multi-Provider Registry & `/provider` Wizard**: descriptor-driven support for OpenAI-compatible APIs, local servers (Ollama, LM Studio), Gemini native, and Anthropic native; `/provider` adds, switches, edits, tests, and deletes profiles; keys live in `~/.openagent/credentials.json` (never `config.toml`); the model picker and status bar follow the active provider.
- **Persistent Cross-Session Memory (`~/.openagent/`)**:
  - `memory/USER.md` — who you are, coding style, and preferences.
  - `memory/MEMORY.md` — global facts and reusable lessons.
  - `projects/<project-hash>/MEMORY.md` — per-project stack, commands, decisions, TODOs, and **Last Session Summary**.
  - `sessions.db` — SQLite + FTS5 (`better-sqlite3` on Node.js, `bun:sqlite` in compiled Bun binaries) searchable transcript database (`/sessions`, `session_search` discovery/scroll/browse).
  - Unified `memory` tool with batched `add` / `patch` (span-level) / `remove`; hard char caps from `[memory]` with no silent eviction; duplicate detection; secret/injection/exfiltration/invisible-Unicode scanning.
  - Optional `write_approval` staging in `pending/memory/` with `/memory pending|approve|reject|approval`, plus configurable background curation (`review_enabled`, interval, digest, notification modes) and usage headers in the frozen session-start snapshot.
- **Safe Editing, Approvals & Shadow-Git Undo**:
  - `BUILD` (full tools) and `PLAN` (strictly read-only) modes, toggled anytime with `Tab` or `/mode`.
  - Three approval levels (`suggest`, `auto-edit`, `full-auto`), per-tool/pattern `[permissions]` rules, project-root write containment, destructive-command guard, secret redaction, pre-edit diff previews inside `[y]es / [n]o / [a]lways / [p]roject always / [r]eject with feedback` (bare `Enter` will not accidentally approve), and shadow-git `/undo`, `/redo`, `/timeline`, `/fork`.
- **Developer Tooling Built In**:
  - Post-edit syntax/LSP diagnostics (`pyright`, `ruff`, Python/JSON checks, plus configurable `[lsp]` per-extension tools).
  - `@file` & `@file#start-end` fuzzy file mentions, `@explore` / `@plan` / `@general` subagents, custom `[agents.<name>]`, `!` instant shell mode, `SKILL.md` skills (`/<skill-name>`), stdio JSON-RPC 2.0 MCP servers (`@modelcontextprotocol/sdk`), pre/post tool hooks, and layered `AGENTS.md` (`/init`).
  - Strict TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`), discriminated unions, branded `SessionId`/`ProjectHash` primitives, and Zod runtime validation at config, SQLite, MCP, and tool boundaries.

---

## Requirements & Installation

- **Runtime**: **Node.js `>= 22`** (or **Bun `>= 1.4`** for standalone binary compilation)
- **Tools**: **`git`** (used for shadow-git `/undo` & `/redo` snapshots)

### Install via npm / npx

```bash
# Run directly with npx (no install)
npx @anirudhmkdev/openagent

# Or install globally
npm install -g @anirudhmkdev/openagent
openagent --version
```

### Standalone binary (no Node.js required)

Download the binary for your platform from the
[latest release](https://github.com/Paperagen/openagent/releases/latest), verify
it with the published `.sha256`, and put it on your `PATH`:

```powershell
# Windows
Invoke-WebRequest -Uri "https://github.com/Paperagen/openagent/releases/latest/download/openagent-windows-x64.exe" -OutFile openagent.exe
.\openagent.exe --version
```

```bash
# macOS / Linux
curl -fsSLO "https://github.com/Paperagen/openagent/releases/latest/download/openagent-linux-x64"
chmod +x openagent-linux-x64 && ./openagent-linux-x64 --version
```

### Local Development (from Source)

```powershell
git clone https://github.com/Paperagen/openagent.git OpenAgent_cli
cd OpenAgent_cli

npm install
npm run build
npm test
```

Run directly with Node or link the local `openagent` CLI globally:

```powershell
node dist/cli.js --help
npm link
```

### Standalone Binary (`bun build --compile`)

```powershell
npm run build:bin
.\dist\openagent.exe --help   # macOS/Linux: ./dist/openagent --help
```

> Note: `npm run build` (`tsup`) cleans `dist/`, so run `npm run build:bin` after `npm run build` when producing both artifacts.

---

## Quick Start & API Key Setup

1. Get a Gemini API key at **https://aistudio.google.com/apikey**.
2. Set it in your shell (Windows PowerShell):
   ```powershell
   $env:GEMINI_API_KEY = "AIza..."
   ```
   Or macOS/Linux:
   ```bash
   export GEMINI_API_KEY="AIza..."
   ```
   Or copy `.env.example` to `.env`, or run `openagent` interactively: the first-run wizard opens a provider picker and stores non-secret settings in `~/.openagent/profiles.json`, with keys in `~/.openagent/credentials.json` (never in `config.toml`).

### Running OpenAgent

```bash
openagent                                      # Launch interactive Ink TUI
openagent --version                            # Print version and exit
openagent -p "Explain src/cli.tsx"             # Headless single prompt
openagent -p "hi" --format json                # Headless NDJSON event stream
openagent --continue                           # Continue latest project session
openagent --resume <session-id>                # Resume a saved session by ID
openagent -m gemini-3.5-flash-lite             # Override model
openagent --mode plan --approval suggest       # Start read-only with per-edit confirmation
openagent --theme light                        # Switch theme (nord default, dark, light)
openagent --debug                              # Verbose step-by-step diagnostics (or OPENAGENT_DEBUG=1)
```

---

## Configuration (`~/.openagent/config.toml` or `./.openagent/config.toml`)

```toml
provider = "gemini"                  # or "openai"
model = "gemini-3.5-flash-lite"      # e.g. "gemini-4-hydrogen", "gemini-4-carbon", or local Ollama model
approval = "auto-edit"               # "suggest", "auto-edit", or "full-auto"
theme = "nord"                       # "nord" (default), "dark", or "light"

[permissions]
"bash:git status" = "allow"
"web_fetch" = "ask"

[lsp]
".py" = "pyright --outputjson"
# ".ts" = "npx tsc --noEmit"

[agents.reviewer]
description = "Security & bug reviewer"
prompt = "Focus on edge cases and safety."
read_only = true

[mcp_servers.filesystem]
command = "npx"
args = ["-y", "@modelcontextprotocol/server-filesystem", "."]

[hooks]
pre_tool = []
post_tool = []
```

### Using Ollama, OpenRouter, or any other provider

Run `/provider` to add, switch, edit, test, or delete providers. The wizard covers local servers (Ollama, LM Studio), first-party APIs (OpenAI, Anthropic, Gemini, DeepSeek, Mistral, xAI), and gateways (OpenRouter, Groq, Fireworks, Together, Z.AI, Moonshot, MiniMax, GitHub Models, OpenCode Zen, and more). You can still configure a provider by hand:

```toml
provider = "openai"
model = "qwen2.5-coder:14b"
base_url = "http://localhost:11434/v1"
approval = "auto-edit"
```

---

## All Slash Commands

| Command | Description |
|---|---|
| `/help` | Show all commands and keyboard shortcuts |
| `/palette` | Open interactive Command Palette (`Ctrl+P`) |
| `/mode [build\|plan]` | Switch between `BUILD` and `PLAN` mode (or press `Tab`) |
| `/model [name]` | Interactive model picker or switch model directly |
| `/provider` | Add, switch, edit, test, or delete model providers |
| `/theme [dark\|light\|nord]` | Interactive theme picker or switch color theme immediately |
| `/agents` | List primary (`BUILD`, `PLAN`), subagents (`explore`, `plan`, `general`), and custom agents |
| `/permissions [allow\|ask\|deny\|reset] [rule]` | Inspect or save per-tool / pattern permission rules |
| `/thinking` | Toggle between compact one-line and full reasoning summary display |
| `/expand` | Print full output from the most recent collapsed tool result |
| `/clear` | Clear conversation context and start a fresh session |
| `/compact` | Summarize older turns now to free context budget |
| `/timeline` | View numbered user turns and shadow-git undo snapshots |
| `/fork [turn_n]` | Branch the conversation (up to turn `N`) into a new session |
| `/export [file.md]` | Export current session transcript to Markdown |
| `/memory [view\|save\|edit\|delete\|pending\|approve\|reject\|approval]` | Inspect or edit memory; manage staged writes and write approval |
| `/forget <topic>` | Remove all memory entries matching a topic |
| `/sessions [query]` | List recent sessions or full-text search (FTS5) transcripts |
| `/resume [id]` | Resume a session by ID or pick interactively |
| `/undo` / `/redo` | Revert or re-apply file edit snapshots without touching `.git` |
| `/init` | Scan repository and generate `AGENTS.md` |
| `/skills` | List discovered `SKILL.md` skills (run via `/<skill-name> [args]`) |
| `/mcp` | Show connected stdio MCP servers and tools |
| `/cost` | Print concise token count and estimated cost summary |
| `/usage` | Show detailed panel of turns, context %, input/output/thought tokens, and cost |
| `/exit` (or `/quit`, `/q`) | Save session memory summary and quit |

---

## Keyboard Shortcuts & Input Tricks

| Key / Prefix | Action |
|---|---|
| `Tab` | Toggle `BUILD` / `PLAN` mode (or apply `/` / `@` completion when menu is open) |
| `Enter` | Submit prompt |
| `Alt+Enter` / `Ctrl+J` | Insert newline inside the prompt box |
| `Left` / `Right` / `Home` / `End` | Move cursor inside prompt |
| `Ctrl+A` / `Ctrl+E` / `Ctrl+W` / `Ctrl+U` / `Ctrl+K` | Jump to line start/end, delete word, clear before/after cursor |
| `Up` / `Down` | Navigate completion list or persistent prompt history (preserving unsent draft) |
| `Ctrl+P` | Open searchable Command Palette |
| `!` (on empty prompt) | Toggle instant **Shell mode** (`Esc` or `Backspace` exits; `!cmd` also works inline) |
| `@file` / `@file#10-25` | Fuzzy autocomplete and attach file contents (or line range) |
| `@explore` / `@plan` / `@general` | Delegate directly to an isolated subagent |
| `Ctrl+X m` / `t` / `u` / `r` | Leader chords: model (`m`), theme (`t`), undo (`u`), redo (`r`) |
| `Ctrl+X c` / `n` / `l` / `p` / `o` / `h` | Leader chords: compact (`c`), new (`n`), sessions (`l`), permissions (`p`), expand (`o`), help (`h`) |
| `Ctrl+C` (once) | Stop current running task cleanly without exiting |
| `Ctrl+C` (twice within 2s) / `Ctrl+D` | Exit OpenAgent immediately and restore terminal |

---

## Built-in Tools

Independent read-only tools run in parallel; mutating tools, shell commands, and memory edits run sequentially with permission checks and pre-edit snapshots.

- **Files & Search (parallel-safe)**: `read_file`, `list_dir`, `glob`, `grep`, `web_fetch`
- **Edits & Execution (sequential)**: `write_file`, `edit_file`, `bash` (with timeout + output truncation)
- **Planning & Delegation**: `todo_list` (updates live checklist panel), `task` (isolated `explore`, `plan`, `general`, or custom subagents)
- **Memory & Recall**: `memory` (batched add/patch/remove; deprecated aliases `memory_save`, `memory_update`, `memory_delete`), `session_search` (discovery / scroll / browse)
- **Extensions**: Configured stdio MCP tools (`mcp__<server>__<tool>`) and `pre_tool` / `post_tool` shell hooks

---

## Terminal Compatibility

- **Required**: Interactive TTY (for TUI mode; use `-p` / `--format json` in pipes/CI), minimum ~56×24 grid, UTF-8 or ASCII fallback.
- **Enhanced**: 24-bit color (`dark`, `light`, `nord`), bracketed paste (`usePaste`), Unicode box drawing (`╭─╮│╰╯`), Braille spinner.
- **Fallbacks & Accessibility**:
  - `NO_COLOR=1`: Disables ANSI colors and diff background fills; uses monochrome `inverse` highlights and explicit symbols (`✓`/`+`, `✗`/`x`, `[BUILD]`/`[PLAN]`).
  - `OPENAGENT_ASCII=1` or `TERM=dumb` or `cp1252`/non-UTF-8 `LANG`: Switches to pure ASCII glyphs (`+--+`, `|/-\\`, `[x]`, `[>]`, `[ ]`).
  - `OPENAGENT_REDUCED_MOTION=1` (or `REDUCED_MOTION=1`): Freezes spinner frame animation while keeping elapsed time updates.
- **Limitation**: Ink does not implement custom BiDi/RTL shaping; Arabic/Hebrew display order depends on the host terminal emulator.

---

## Project Architecture & Docs

```text
src/
  cli.tsx          # Commander CLI, Ink <App /> (<Static> scrollback), headless JSON/text, slash router
  index.ts         # Public programmatic exports (OpenAgent, loadConfig)
  types.ts         # Branded primitives (SessionId, ProjectHash), discriminated unions, Zod schemas
  ui/              # Modular React 19 + Ink 8 UI ("The Scrollback Instrument"):
    tokens.tsx     # ThemeContext (dark, light, nord), GlyphSet, NO_COLOR, breakpoints
    primitives.tsx # Spinner, MarkdownView, Toast, responsive Banner
    DiffView.tsx   # UnifiedDiff & side-by-side SplitDiff (>120 cols) with center divider
    ToolViews.tsx  # ExploreGroup, ToolRow, TodoChecklist, ThinkingView, TurnFooter, ExpandedOutputPanel
    Overlays.tsx   # ApprovalPrompt, windowed OptionPicker, responsive SessionsTable, KeyValuePanel
    Composer.tsx   # PromptVariant frame, cursor editing, paste chips, / & @ completion, 3-tier StatusBar
    ProviderWizard.tsx # /provider menu, presets, masked keys, discovery, test, edit/delete
  providers/       # Descriptor-driven provider registry, profiles, credentials, quirks, transports
  agent.ts         # Tool-calling loop, subagents, compaction, async background persistence
  llm.ts           # Gemini native, OpenAI-compatible + Responses adapters, Anthropic native, deadlines, retries
  tools.ts         # 15 built-in tools, Zod arg schemas, parallel/serial dispatcher, diff previews
  safety.ts        # BUILD/PLAN gates, approval levels, [permissions] rules, secret + memory scanning
  memory.ts        # MEMORY.md/USER.md stores, batched patch/remove, caps, background curation
  memoryPending.ts # write-approval staging (~/.openagent/pending/memory)
  sessions.ts      # SQLite + FTS5 (~/.openagent/sessions.db) via better-sqlite3 / bun:sqlite
  undo.ts          # Shadow-git snapshots (~/.openagent/snapshots/<hash>.git)
  lsp.ts           # Post-edit syntax/LSP diagnostics (pyright, ruff, Python/JSON, custom [lsp])
  instructions.ts  # Layered AGENTS.md loader & /init scanner
  skills.ts        # SKILL.md discovery & /<skill-name> prompts
  mcpClient.ts     # Stdio JSON-RPC 2.0 MCP client (@modelcontextprotocol/sdk)
  hooks.ts         # Pre/post tool shell hooks
  config.ts        # Global + project TOML/env/.env config & project permission rules
scripts/
  build-bin.mjs    # Bun standalone binary compiler script (stubs unused dev/Node native hooks)
tests/
  *.test.ts(x)     # 12 Vitest + ink-testing-library suites (77 tests)
```

Architecture notes and research docs live in [`docs/`](docs/):
- `docs/DESIGN_SYSTEM.md` — Visual identity, semantic tokens (`dark`, `light`, `nord`), composition architecture, and polish rules
- `docs/RESEARCH.md` — Design comparison of OpenCode, Codex CLI, and Hermes Agent
- `docs/OPENCODE_TUI_ANALYSIS.md` — Deep-dive analysis of OpenCode's CLI/TUI & ConPTY captures
- `docs/opencode_flow.mermaid` — Sequence diagram of a full user message turn
- `docs/OPENAGENT_TUI_UPGRADE_PLAN.md` — Prioritized TUI upgrade roadmap

---

## Development & Testing

```powershell
npm run typecheck    # tsc --noEmit (strict + noUncheckedIndexedAccess)
npm test             # Run all 15 Vitest suites (99 tests, incl. ink-testing-library)
npm run build        # Bundle dist/cli.js and dist/index.js with tsup
npm run build:bin    # Compile standalone executable dist/openagent(.exe) with Bun
```

---

## Troubleshooting

- **"API key missing"**: Run `/provider` to add a provider and key, set the provider's env var (for example `$env:GEMINI_API_KEY`), or add it to `.env`.
- **"`503 UNAVAILABLE` / model overloaded"**: Temporary demand on newer preview/v4 models; switch with `/model gemini-3.5-flash-lite` or `-m gemini-3.5-flash-lite`.
- **"`Free Tier limit: 0`"**: Paid-only models (`gemini-4-carbon`, `gemini-4-neon`) require a Paid Tier Gemini key; use `gemini-3.5-flash-lite` on Free Tier.
- **"`Request timed out after 30s`"**: OpenAgent aborts hung requests after 30s to first token (60s stream stall) and retries transient failures. Run `openagent --debug` (or `$env:OPENAGENT_DEBUG="1"`) to inspect request timings.
- **No colors / garbled symbols**: Set `NO_COLOR=1` for monochrome output, or `OPENAGENT_ASCII=1` for pure ASCII borders and icons.

---

## Current Status & Scope

- **TypeScript Build & Typecheck**: `npx tsc --noEmit` passes with zero errors; `tsup` bundles `dist/cli.js` and `dist/index.js`; `bun run scripts/build-bin.mjs` compiles standalone `dist/openagent.exe` (verified with `--help` and headless `--format json`).
- **Test Suite (`npm test`)**: **15 Vitest test files / 99 tests passing** covering tools, permissions, compaction, SQLite FTS5 sessions (discovery/scroll/browse), memory parity (batched caps, patch spans, staging, background drops, scanning, frozen snapshots), shadow-git undo/redo, provider registry/transports/wizard, Ink UI Nordic Instrument rendering, keyboard interactions, themes/breakpoints, width-resilient banner/status-bar/wizard layouts, `NO_COLOR`/ASCII fallbacks, and timeout/cancel handling.
- **Not Verified Live**: Live remote Gemini/OpenAI streaming calls and live interactive PTY sessions have not been exercised against remote servers in this environment (verified via mock LLMs and `ink-testing-library`).

---

## Contributing

Contributions are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) first,
and run the full gate before opening a pull request:

```powershell
npm run verify   # typecheck + test + build
```

Bug reports and feature requests use the issue templates; security issues should
go through [private advisories](https://github.com/Paperagen/openagent/security/advisories/new)
instead of a public issue (see [SECURITY.md](SECURITY.md)).

Release history lives in [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE) © 2026 Paperagen

