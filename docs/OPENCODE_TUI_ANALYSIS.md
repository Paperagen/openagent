# OpenCode CLI & TUI Deep-Dive Analysis

## One-Page Executive Summary

OpenCode is a **client-server AI coding platform** written in **TypeScript on Bun** (`bun@1.4.4`), packaged as a single standalone native binary via `bun build --compile`. Its terminal interface (`@opencode/tui`) runs on **OpenTUI** (`@opentui/core` + `@opentui/solid`) — a native-accelerated terminal renderer driven by **SolidJS** reactive signals at 60 FPS inside an alternate screen buffer, paired with a scrollback-first **`mini`** mode (`--mini` / `opencode mini`) for users who prefer native terminal scrollback.

### Key Architectural Takeaways
1. **Strict Client-Server Split**: The TUI never imports or invokes LLM SDKs directly. The CLI starts or discovers a shared local Effect-TS HTTP/SSE server (`opencode serve`), sends prompts over REST (`POST`), and receives streamed tokens, tool progress, and permission prompts over an **SSE feed** (`/api/event` with 15s heartbeats). This lets multiple clients (TUI, `--mini`, Web UI, Desktop, `opencode attach`, `opencode run`) share the same live sessions.
2. **Fine-Grained Reactive Rendering + Virtual Mounting**: SolidJS (`createStore` + `reconcile`) ensures a streamed token updates only the single affected Markdown text node, while `mount-budget.ts` caps mounted rows near the viewport and groups consecutive read/search tools (`SessionGroupView`) so long coding sessions never lag.
3. **Composable Prompt & Rich Inline Feedback**: The prompt composer (`Prompt`) combines a left-accented border, `TextareaRenderable` extmark chips for `@file` / `@agent` / `/skill` / `[Pasted ~N lines]`, inline `!` shell mode, persistent draft stashing, fuzzy autocomplete, and double-`Esc` interrupt arming (`PromptInterruptStatus`).
4. **Adaptive Terminal Engineering**: OpenCode handles dark/light terminals via OSC 4/10/11 palette queries (`generateSystem`), scales colors in OKLCH space, normalizes Windows ConPTY CRLF pastes, falls back when Unicode/animations are off, and pairs inline tool rows with syntax-highlighted split/unified diffs (`<PatchDiff>`) and inline permission prompts (`Allow once` / `Always allow` / `Reject` with feedback).
5. **What OpenAgent Should Adopt**: Stay on **Rich + `prompt_toolkit`** (preserving scrollback like OpenCode's `--mini` mode avoids alternate-screen copy/paste friction) and focus on **tool-call grouping, syntax-highlighted diffs inside approval prompts, `@file` mentions, `!` shell mode, paste collapsing, leader shortcuts, and rich turn footers**.

---

## Step 1 — Pinned Source, Installed Binary & TUI History

| Artifact | Value / Evidence |
|---|---|
| **Official Repository** | `https://github.com/anomalyco/opencode` (formerly `sst/opencode`) |
| **Analyzed Commit & Version** | Commit `5ddb4ca8` — `refactor(codemode): harden REPL lifecycle state and fix suspend/resume races (#68913)` (`package.json:4` `"version": "2.4.5"`, `"packageManager": "bun@1.4.4"`) |
| **Installed Local CLI** | `C:\Users\Anirudh\AppData\Roaming\npm\opencode.cmd` -> `opencode-ai` **v1.19.5** (`C:\Users\Anirudh\AppData\Roaming\npm\node_modules\opencode-ai\package.json:8`) |
| **Shipped Windows Binary (REA)** | `opencode-windows-x64\bin\opencode.exe` (`sha256: d7b473388cb62555970e400ce54cdfb6d6573608beea6f8fdf382cd1a698a3fa`), **211.56 MB PE64**, Bun `1.3.9` standalone carrier embedding **1,356 modules / 96.28 MB payload**, entry point `B:/~BUN/root/opencode` |

### TUI Implementations & Evolution
1. **OpenCode v1 (Go / Bubble Tea — Retired)**: Legacy v1 theme/config migration helpers survive in the codebase (`packages/theme/src/tui/v1.ts`, `packages/theme/src/tui/v1-migrate.ts`, `packages/tui/src/config/v1/index.tsx`, `packages/cli/src/config/migrate.ts:100` migrating `tui.json`). *Note: Because this checkout is a v2 shallow clone (`CHANGELOG.md:3`: "Release notes for OpenCode V2, newest first"), historical Go v1 internals beyond the migration schemas are UNVERIFIED.*
2. **OpenCode v2 Full TUI (Current Shipping Default)**: Rewritten in TypeScript + Bun + SolidJS on OpenTUI (`packages/tui/src/app.tsx`, `packages/cli/src/commands/handlers/default.ts:109`). Runs in alternate screen buffer (`\x1b[?1049h`) with mouse support and full multi-pane layout.
3. **OpenCode Mini Mode (Current Scrollback Alternative)**: `packages/tui/src/mini/index.ts:1-7`, invoked via `opencode --mini` (v1.19.5) or `opencode mini` (v2.4.5 `commands.ts:384-418`). Stays in native terminal scrollback (verified via ConPTY capture: no `\x1b[?1049h`) with a split-footer prompt and activity spinner.
4. **OpenCode Native Rust CLI (`packages/cli-rs`, Unreleased)**: Built on OpenTUI's Rust crates as an alternate client to the TypeScript server (`packages/cli-rs/README.md:1-5`: *"Its binary is `opencode-native`, and it does not ship yet."*). Held to byte/cell parity against the TypeScript TUI via `packages/cli-rs/parity/`.

---

## Step 2 — Technical Analysis

### A. Tech Stack

| Layer | Technology / Library | Evidence (Source & REA) |
|---|---|---|
| **Runtime & Pkg Manager** | **Bun `1.4.4`** (dev & bundler), TypeScript + Effect-TS | `package.json:6-7`; REA `bun-standalone` `bun-1.3.9` (`opencode.exe`) |
| **CLI Parser & Prompts** | **Effect CLI** (`effect/cli`) + `@clack/prompts` (for setup/lists) | `packages/cli/src/commands/commands.ts:1-14`; `packages/cli/package.json:30-31`; live `opencode mcp list` output |
| **TUI Renderer** | **`@opentui/core`** + **`@opentui/solid`** (native Zig/C ABI DLL + SolidJS reconciler) | `packages/tui/package.json:62-70`; `packages/tui/src/app.tsx:3-24`; REA shipped `B:/~BUN/root/opentui-ttvz57kd.dll` (3.78 MB) |
| **Why OpenTUI + SolidJS** | Native terminal cell diffing at 60 FPS (`targetFps: 60`), native `<markdown>` + `<code filetype>` + `<textarea>` extmarks + `<scrollbox>` without React VDOM diff overhead; Solid's fine-grained signals update only changed cells | `packages/tui/src/app.tsx:257-269`, `message-parts.tsx:228-242`, `component/shimmer-text.tsx:25`; `cli-rs` shares the same OpenTUI native core (`packages/cli-rs/README.md:3`) |
| **Markdown & Syntax** | OpenTUI native `<markdown>` + **Tree-sitter WASM** (`web-tree-sitter`, grammars for TS/JS/Bash/PowerShell/Markdown/Zig) + custom `@opencode/latex` & `@opencode/merman` plugins | `packages/tui/src/app.tsx:531-538`; REA shipped `tree-sitter-*.wasm` (Bash 1.38 MB, PowerShell 983 KB, TS 1.41 MB, Markdown 421 KB) |
| **Diffing** | `diff` package + OpenTUI `<PatchDiff>` (unified & side-by-side split views) | `packages/cli/package.json:45`; `packages/tui/src/routes/session/permission.tsx:55-74` |
| **Input & Autocomplete** | `@opentui/core` `TextareaRenderable` with virtual extmarks + **`fuzzysort`** + custom `Keymap` layers | `packages/tui/src/component/prompt/index.tsx:4,1942`; `packages/tui/src/component/prompt/autocomplete.tsx:9` |
| **State & Transport** | **SolidJS Stores** (`createStore`, `reconcile`) + Effect HTTP/OpenAPI client (`@opencode/client`) + **SSE (`/api/event`)** + **WebSockets** (`ws`, PTY & client MCP) | `packages/tui/src/context/data.tsx:1-27`; `packages/server/src/handlers/event.ts:8-43`; `packages/cli/package.json:52` |
| **Native Helpers (REA)** | Native fuzzy file finder (`fff_c-*.dll`, 13.9 MB), Rust PTY (`rust_pty-*.dll`, 492 KB), `@parcel/watcher` (`watcher-*.node`, 518 KB), `photon_rs` WASM (1.88 MB), bundled `ripgrep` | REA `inspect_artifact` inventory on `opencode.exe`; `packages/cli/script/build.ts:15-16` |
| **Config & Theming** | `cli.json` (JSON/JSONC via `jsonc-parser` + Effect `Schema`) + **OKLCH color math** (`packages/theme/src/tui/color.ts`) + OSC terminal palette probing | `packages/cli/src/config/config.ts:31`; `packages/cli/package.json:48`; `packages/tui/src/theme/system.ts:11-99` |
| **Build & Distribution** | `bun build --compile` producing 12 OS/arch/libc/AVX2 single binaries + embedded Web UI archive (`virtual:opencode-app-assets`), published to npm via `opencode-ai` wrapper + `postinstall.mjs` CPU/AVX2 selector | `packages/cli/script/build.ts:43-95`; `opencode-ai/package.json:16-30`; `opencode-ai/postinstall.mjs:31-189` |

---

### B. Architecture and Process Flow

#### 1. CLI Entry, Arg Parsing, and Modes
- **Entry point**: `packages/cli/src/index.ts:1-200` sets `NO_PROXY` for loopback addresses (`lines 24-33`), strips internal pane resume tokens (`line 36`), redacts secret CLI args (`lines 49-52`), registers lazy command handlers (`lines 54-116`), installs heap/CPU/shutdown handlers (`lines 119-125`), and runs Effect CLI.
- **Arg parsing & flags**: `packages/cli/src/commands/commands.ts:1-654` defines `Root` (`opencode [directory]`) with global flags `--print-logs`, `--log-level`, `--standalone`, `--server <url>`, `-c/--continue`, `-s/--session`, `-p/--prompt`, `--auto` (alias `--yolo`), plus subcommands (`run`, `serve`, `attach` in v1.19.5 / `--server` in v2.4.5, `mini`, `acp`, `session`, `service`, `mcp`, `plugin`, `stats`, etc.).
- **Headless / Server Modes**:
  - `opencode run`: (`packages/cli/src/commands/handlers/run.ts:6-44`) resolves a running service or private server (`autostart: false`), creates/continues a session, streams text or `--format json` events, and cancels cleanly on `SIGINT`/`SIGTERM`.
  - `opencode serve`: (`commands.ts:634-650`) starts the HTTP/SSE/WebSocket server (`--port`, `--hostname`, `--service`, `--stdio`).
  - `opencode attach <url>` / `--server <url>`: (`server-connection.ts:34-50`) connects a local TUI to a remote or local running OpenCode server with HTTP Basic auth (`OPENCODE_PASSWORD`).

#### 2. Client-Server Split
- **Server (`packages/server/src/routes.ts`, `packages/core`)**: Owns SQLite storage (`Database.node`), sessions, git worktrees, `SessionPrompt` & LLM streaming, tool execution, permission evaluation (`PermissionSaved.node`), MCP clients, LSP servers, `Watcher`, and `PersistentPty`. Exposes typed OpenAPI HTTP routes and `GET /api/event` SSE (`packages/server/src/handlers/event.ts:11-41`) which emits `server.connected`, `Bus` events (`message.updated`, `message.part.delta`, `permission.asked`, `session.status`), and a 15-second `: heartbeat\n\n`.
- **TUI Client (`packages/tui/src/app.tsx`)**: Starts or connects to the server via `ServerConnection.resolve` (`default.ts:48-65`). Holds zero direct LLM/DB logic; syncs state via `DataProvider` (`context/data.tsx:18-27`) using HTTP fetches + SSE deltas + `reconcile`, and runs client-local features (clipboard, editor selection, TUI plugins, keymaps, prompt history/frecency, theme probing, optional client-side MCP over WebSocket `ClientMcp`).
- **Project Scoping**: The TUI resolves the server `location` (`api.file.list({ location: { directory: process.cwd() } })`, `app.tsx:229-233`). Every session is bound to a `projectID` + `location.directory` (`SessionCreate`), and `/cd` or worktree moves switch the `LocationProvider` so one background service serves multiple projects concurrently.

#### 3. Full Path of One User Message (Numbered Flow + Mermaid)

See [opencode_flow.mermaid](file:///c:/Users/Anirudh/Desktop/Projects/OpenAgent_cli/docs/opencode_flow.mermaid) for the full diagram:

1. **Keypresses**: `TextareaRenderable` (`prompt/index.tsx:1942`) captures keystrokes, `@` mentions (creating virtual extmarks at `lines 891-907`), or `/` commands.
2. **Submit**: `Enter` fires `onSubmit` -> double-deferred `submit()` (`prompt/index.tsx:1240,1969`) for IME flush safety.
3. **Dispatch**: `submitInner` (`prompt/index.tsx:1257`) checks: (a) local exit words (`exit`/`quit`), (b) local TUI `argumentSlash` commands (`/models`, `/undo`, `/themes`), (c) `!` shell mode -> `client.api.session.shell()`, (d) server slash command (`/init`, `/review`) -> `client.api.session.command()`, or (e) normal chat prompt -> optimistic admission via `data.session.prompt(...)` (`lines 1465-1534`) and immediate navigation to the `session` route (`line 1550`).
4. **Server Prep & Turn Loop**: Server runs `SessionPrompt.prepare()` (`packages/core/src/session/prompt.ts:34-91`), fires `session.prompt` plugin hooks, materializes file/image/skill attachments, enqueues into `SessionInbox`, and runs the LLM turn loop.
5. **Streaming Tokens**: Model chunks emit `Bus` deltas -> SSE `/api/event` (`event.ts:11-40`) -> TUI `DataProvider` updates the SolidJS store (`data.tsx:18-27`) -> OpenTUI `<markdown streaming={...}>` (`message-parts.tsx:228-238`) repaints at 60 FPS.
6. **Tool Call & Permission**: When the model invokes a tool (`read`, `edit`, `shell`, etc.), `PermissionPolicy` evaluates `allow` / `ask` / `deny`. On `ask`, the server emits a `permission.asked` SSE event, pausing tool execution.
7. **Permission Prompt & Reply**: `Session` mounts `<PermissionPrompt>` (`routes/session/index.tsx:1841-1850`, `permission.tsx:113-266`) replacing the composer temporarily. User chooses `Allow once`, `Always allow`, or `Reject` (optionally typing guidance), sending `POST /api/permission/.../reply` (`permission.tsx:136-140`).
8. **Tool Result & UI Update**: Tool runs, emits `tool` part state (`running` -> `completed`/`error`, plus diffs/diagnostics), and the assistant finishes with `AssistantFooter` (agent badge, model, duration).

#### 4. State, Re-Rendering, Performance, Resizing & Cleanup
- **Re-rendering**: SolidJS signals/memos (`createMemo`, `createStore`, `reconcile`) avoid whole-tree re-renders; OpenTUI's native buffer diffs changed cells at `targetFps: 60` (`app.tsx:257`).
- **Transcript Performance**: `mount-budget.ts:10-38` computes row weights (`rowWeight`) and mounts only a bounded window around the scroll position (`rowsBefore` / `rowsAfter`), with collapsed exploration groups costing `1` unit; `scrollbox` uses `layoutMode: "list"` (`routes/session/index.tsx:1768`) so resizing or updating one row lays out only that row. Live tool images (`base64`) are omitted from store memory unless previews are enabled (`data.tsx:26`).
- **Resizing**: `useTerminalDimensions()` provides reactive `width` and `height`; layouts memoize width and height separately (`routes/session/index.tsx:1678-1679`) to avoid re-running horizontal breakpoints (`<44` narrow, `>120` split diff + auto sidebar) on vertical-only resizes.
- **Cleanup on Exit / Crash**: `app.tsx:253-320` wraps `CliRenderer` and clipboard inside `Effect.scoped` (`acquireRelease`) plus `SIGHUP` listeners (`line 315`) and `ErrorBoundary` fallback (`lines 342-347`), calling `destroyRenderer(renderer)` and awaiting `renderer.closed` so alternate screen, mouse tracking, and raw TTY mode always restore cleanly. `ShutdownDeadline.install()` (`packages/cli/src/index.ts:121`) bounds teardown time.

---

### C. TUI Design

#### 1. Screen Layout
- **Home Screen** (`packages/tui/src/routes/home.tsx:84-126`): Centered vertical flex container with responsive `<Logo />` (3 sizes based on terminal width `<22`, `<44`, `>=44`; `logo.tsx:54-76`), `<UpdateNotification />` (`/update to install ...`), centered `<Prompt maxWidth={75} />`, random startup tip, and bottom `<home.footer>` (`home/footer.tsx:77-105`) showing MCP connection count, failed plugins, and app version.
- **Session Screen** (`routes/session/index.tsx:1737-1903`, `component/session-frame.tsx:29-120`):
  - **Tabs Rail (`SessionTabs`)**: Horizontal strip or draggable vertical left sidebar (`app.tsx:564-578,1457-1465`) when multiple sessions are open.
  - **Main Transcript (`scrollbox`)**: Sticky bottom scroll (`stickyScroll`, `routes/session/index.tsx:1765`), `Jump to latest ↓` button when scrolled up (`lines 1803-1817`), and bottom prompt/composer dock (`lines 1824-1900`).
  - **Right Sidebar (`Sidebar`)** (`routes/session/sidebar.tsx:13-80`): Auto-shown when width `>120` cols (`session-frame.tsx:106-111`) or toggled via `<leader>b`; shows shimmering session title, `Context` (tokens, %, `$cost`), collapsible `Todo` list, `MCP` status, and `LSP` status.
  - **Right Side Panels / Terminal Pane**: `SessionFrame` (`session-frame.tsx:112-117`) swaps the right pane between `sidebar`, `panel` (diff viewer), or interactive PTY `terminal` (`<leader>t`), with mouse-draggable resize handle.
- **Dialogs, Command Palette & Toasts**: Centered modal stack (`DialogProvider`), fuzzy searchable Command Palette (`ctrl+p`, `command-palette.tsx:24-159`, which also jumps directly to pasted session IDs!), and corner `Toast` notifications (`app.tsx:1507`).

#### 2. Input & Composer
- **Prompt Box** (`prompt/index.tsx:1839-2078`): Styled with a **left vertical border** (`SplitBorder` `┃` + bottom `╹▀▀▀...` cap) whose color tints dynamically (`borderHighlight`, `line 1766`) to the active agent's color (or amber in Shell mode). Below the textarea sits `PromptMetadataRow` (agent name, `model`, provider, reasoning variant, `auto` badge), and below the cap sits `prompt.footer` (cwd + git branch on left, `shift+tab agents` & `ctrl+p commands` hints on right).
- **Multi-line & Editing**: `TextareaRenderable` (`minHeight=1`, `maxHeight=terminalHeight/3`), `shift+return`, `ctrl+return`, `alt+return`, `ctrl+j` insert newlines (`keybind.ts:213`).
- **Large Paste Collapsing**: Pastes `>= 3` lines or `> 150` chars collapse into `[Pasted ~N lines]` extmark chips (`prompt/index.tsx:1623-1635`) and expand automatically on submit (`line 1271`) or click (`line 2027`).
- **History & Draft Stashing**: Up/Down arrows navigate persistent prompt history when cursor is at start/end (`prompt/index.tsx:1164-1220`). Unsubmitted drafts >=20 chars or attachments stash across session switches.
- **`@` Mentions & `/` Autocomplete** (`autocomplete.tsx:47-160`): Typing `@` fuzzy-searches files (plus `@file#7` or `#7-12` line ranges!), agents, and skills, inserting styled virtual extmark chips. Typing `/` opens the slash-command + skill dropdown with fuzzy matching and descriptions.
- **Shell Mode (`!`) & Agent Cycling**: Pressing `!` at offset 0 switches into `Shell` mode (`prompt/index.tsx:1107-1113`), `Esc`/leading `Backspace` exits it. `shift+tab` (`tab` in v1.19.5) cycles primary agents (`build` <-> `plan`).
- **Leader Key**: Default `ctrl+x` (`keybind.ts:41`) prefixes two-key chords (`<leader>b` sidebar, `<leader>m` models, `<leader>u`/`r` undo/redo, `<leader>c` compact, `<leader>n` new session, etc.).

#### 3. Rendering Messages & Parts
- **User Messages**: Left-accented blocks with inline file/agent chips.
- **Assistant Text**: OpenTUI native `<markdown streaming={...} conceal={...}>` with grid-bordered tables and Tree-sitter syntax highlighting (`message-parts.tsx:228-242`).
- **Reasoning (`ReasoningPart`)**: Collapsible in `hide` mode (`+ Thought: <summary> · 1.2s`) or live bordered `<markdown>` block with muted warning tint (`message-parts.tsx:51-205`).
- **Tools (`InlineToolRow` & `SessionGroupView`)**:
  - Compact single-line rows (`icon` + label + optional muted status) for `read`, `glob`, `grep`, `webfetch`, `websearch`, `skill` (`message-parts.tsx:277-354`).
  - Consecutive read/search steps auto-group into an expandable exploration block (`SessionGroupView`, `grouping/session.ts`).
  - Long outputs truncate via `collapseToolOutput` / `collapseShellOutput` (`util/collapse-tool-output.ts:4-49`).
  - File edits (`edit`, `patch`, `write`) render `<PatchDiff>` with line numbers, auto-switching between `split` (`width > 120`) and `unified` (`width <= 120`), or `+N -M lines` summary when huge (`message-parts.tsx:4011-4095`).
  - Todos render as `TodoItem` checklist rows both inline (`# Todos`) and in the right sidebar (`sidebar/todo.tsx`).
  - **Assistant Turn Footer**: `▣ Agent · model · duration` (verified in live ConPTY capture line 26: `▣  Sisyphus - Ultraworker · deepseek-v4-flash-free · 1m 37s`).

#### 4. Permission Prompts (`routes/session/permission.tsx:113-266`)
- Mounted inline in place of the prompt composer when `permission.asked` fires.
- Header: `△ Permission required` + action icon (`→ Edit ...`, `# Shell command`, `✱ Grep ...`, `⟳ Continue after repeated failures` for `doom_loop`).
- Body: Shows full `<PatchDiff>` for edits, `$ <command>` for bash, patterns for external directory access.
- Options (`util/permission.ts:162-168`): **`Allow once`**, **`Always allow`** (previews the exact wildcard/project patterns that will be saved, `lines 154-160`), and **`Reject`** (in subagents/rejection flow, transitions to `RejectPrompt` asking *"Tell OpenCode what to do differently"*, `permission.tsx:272-360`).

#### 5. Themes, Colors, Widths & Windows Support
- **Theme System**: Built-in themes + user custom themes + `"system"` theme (`theme/system.ts:11-99`), which probes the terminal's own 16-color ANSI palette & bg/fg via OSC 4/10/11 after first paint (`theme.tsx:218-242`), classifies dark vs light luminance (`0.299r + 0.587g + 0.114b > 0.5`), and computes grays & diff tints in **OKLCH** color space (`theme/color.ts:25-77`) so colors stay perceptually uniform across themes.
- **Unicode & Width**: Abstracts `stringWidth` (`util/string-width.bun.ts` using `Bun.stringWidth` vs Node fallback) and `Locale.graphemes` so CJK/emoji widths don't misalign borders.
- **Windows Terminal Handling**:
  - `prompt/index.tsx:1977-1987`: Normalizes Windows ConPTY CR-only newlines in bracketed paste (`replace(/\r\n/g, "\n").replace(/\r/g, "\n")`) and handles Windows Terminal <1.25 empty bracketed paste fallback for clipboard images.
  - `app.tsx:611`: Defaults `terminal.copy` to `"manual"` (right-click copy) on `win32` vs `"select"` on POSIX.
  - `app.tsx:220,1232`: Disables `terminal.suspend` (`ctrl+z` SIGTSTP) on `win32`.
  - `postinstall.mjs:55-74`: Probes AVX2 via `kernel32.dll!IsProcessorFeaturePresent(40)` to pick `opencode-windows-x64` vs `-baseline`.

#### 6. Keyboard Shortcut Map & Config Files
- **Config Files**: `cli.json` (TUI & CLI UI settings, migrating legacy `tui.json`, `packages/cli/src/config/config.ts:31`, `migrate.ts:100`) and `opencode.json` / `.opencode/opencode.json` (providers, MCP, agents, permissions, plugins — verified via `opencode debug config`).
- **Key Shortcuts** (`packages/tui/src/config/keybind.ts:41-313`):
  - `ctrl+p` Command palette · `ctrl+x` (`<leader>`) leader prefix · `shift+tab` (v2.4.5) / `tab` (v1.19.5) cycle agent · `f2` / `shift+f2` cycle recent models · `ctrl+t` cycle reasoning variant · `esc` (x2 when running) interrupt · `ctrl+c` clear input / exit on empty · `ctrl+d` exit on empty · `<leader>b` toggle sidebar · `<leader>t` toggle terminal · `<leader>u` / `<leader>r` undo/redo · `<leader>c` compact · `<leader>n` new session · `<leader>l` sessions · `<leader>m` models · `<leader>a` agents · `<leader>e` external editor · `<leader>f` find in session · `<leader>g` timeline · `ctrl+alt+k` which-key.

#### 7. Small Details That Create the "Real Coding Agent" Feel
1. **Braille & Block Spinners + Shimmer** (`spinner-frames.ts:1`, `shimmer-text.tsx:11-48`): 80ms Braille `⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏` spinners on tools and 40ms directional block shimmer inside the running prompt footer.
2. **Smooth Border Fade-In** (`prompt/index.tsx:1754-1766`): `createFadeIn` smoothly tweens the left border tint toward the agent's color on first mount.
3. **Live Shimmering Auto-Title** (`sidebar.tsx:33-48`): Shows timestamped fallback (`withTimestampedFallback`) with `<title_shimmer>` while the hidden `title` agent generates a 3–5 word title in the background.
4. **Double-`Esc` Interrupt Ignition** (`prompt/index.tsx:137-160`): First `Esc` flashes warning tint on the status text (*arming* interrupt), second `Esc` aborts the turn cleanly — preventing accidental cancellations.
5. **Optimistic Message Admission** (`prompt/index.tsx:1375-1538`): User message appears instantly in the transcript before the HTTP round-trip completes, rolling back cleanly on error.
6. **Subagent & Shell Composer Dock** (`composer/index.tsx`): Live tab bar above the prompt showing running subagents, background shells, and PTY terminals (`1 subagent · ctrl+x down`).
7. **Attention Sounds & OSC 99 Notifications** (`attention.ts`, `app.tsx` ConPTY probe `\x1b]99;i=opentui-notifications...`): Terminal notifications + optional sound cues on `permission`, `question`, `error`, `done`.

#### Verified Live ConPTY Captures (`opencode.exe` v1.19.5)
Captured directly on this machine via Windows ConPTY (`scratch/capture_opencode.py`):
- **`--mini --pure` Home**:
  ```text
  █▀▀█  OpenCode
  █  █  ~/Desktop/Projects/OpenAgent_cli
  ▀▀▀▀

  Ask anything... "Fix a TODO in the codebase"
   BUILD                                                 ctrl+p cmd
  ```
- **Full TUI Home** (`100x30`):
  ```text
                                 █▀▀█ █▀▀█ █▀▀█ █▀▀▄ █▀▀▀ █▀▀█ █▀▀█ █▀▀█
                                 █  █ █  █ █▀▀▀ █  █ █    █  █ █  █ █▀▀▀
                                 ▀▀▀▀ █▀▀▀ ▀▀▀▀ ▀▀▀▀ ▀▀▀▀ ▀▀▀▀ ▀▀▀▀ ▀▀▀▀
                                       /update to install v1.19.6
               ┃
               ┃  Ask anything… "What is the tech stack of this project?"
               ┃
               ┃  Build · TheDrummer: UnslopNemo 12B Kilo Gateway
               ╹▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀
                                                                tab agents  ctrl+p commands
                       ● Tip Permission doom_loop prevents infinite tool call loops
    ~\Desktop\Projects\OpenAgent_cli  ⊙ 3 MCP /status                                   1.19.5
  ```
- **Full TUI Session + Auto-Sidebar** (`132x34`): Left pane renders grid Markdown tables and `▣  Agent · model · 1m 37s` footers; right sidebar displays session title, `Context` (`115,478 tokens`, `0% used`, `$0.00 spent`), collapsible `▼ MCP` list (`• Astro docs Connected`, `• gitnexus Connected`, `• playwright Connected`), and `LSP`; bottom shows prompt bar and `C:\Users\Anirudh  115.5K  ctrl+p commands  • OpenCode 1.19.5`.

---

### D. Feature Inventory & Code Locations

#### 1. CLI Commands
Defined in `packages/cli/src/commands/commands.ts:73-652` (v2.4.5) and verified against `opencode --help` (v1.19.5):
- **Default TUI**: `opencode [project]` (`handlers/default.ts`) — flags `-c/--continue`, `-s/--session`, `-p/--prompt`, `--auto`, `--server`, `--standalone` (plus `--mini`, `--fork`, `--agent`, `-m/--model` in v1.19.5).
- **Execution & Servers**: `run` (headless/JSON), `serve` (headless HTTP/SSE), `web` (v1.19.5), `attach <url>` (v1.19.5; `--server` in v2.4.5), `acp` (Agent Client Protocol), `mini` (v2.4.5 subcommand), `service start|restart|status|stop|get|set|unset`.
- **Sessions & Data**: `session list|delete|export|import` (`export`/`import` top-level in v1.19.5), `stats`, `models`, `db` (v1.19.5).
- **Integrations & Ops**: `auth list|login|logout|export|import|switch` (alias `providers` in v1.19.5), `mcp list|add|auth|logout`, `plugin list|add|check|update|remove`, `agent` (v1.19.5), `machine add|list|remove|update`, `pair`, `api`, `debug agents|config|heap-dump|paths`, `upgrade`, `uninstall`, `reload`, `completion`/`github`/`pr` (v1.19.5).

#### 2. TUI Slash Commands
- **App / Global** (`packages/tui/src/app.tsx:794-1204`): `/sessions` (`resume`, `continue`), `/new`, `/clear`, `/open` (`projects`, `project`), `/models`, `/agents`, `/usage`, `/mcps`, `/variants` (`thinking`, `effort`), `/connect` (`login`, `auth`), `/highlights`, `/settings`, `/status`, `/update`, `/pair` (`web`), `/restart`, `/reload`, `/debug`, `/themes`, `/help`, `/exit` (`quit`, `q`).
- **Prompt & Frame** (`prompt/index.tsx:302,646,679,718`, `session-frame.tsx:250`, `feature-plugins/`): `/cd <dir>`, `/editor`, `/skills`, `/worktrees`, `/terminal`, `/btw <question>`, `/diff`, `/plugins`, `/stats`.
- **Session-Scoped** (`routes/session/index.tsx:1235-1541`): `/rename`, `/timeline`, `/find`, `/fork`, `/compact`, `/undo`, `/redo`, `/copy`, `/export`.
- **Server-Registered & Skills** (`packages/core/src/plugin/command.ts:30-90`): `/init` (guided `AGENTS.md`), `/review`, plus dynamic MCP prompts and discovered `SKILL.md` skills.

#### 3. Core Capabilities Matrix

| Feature | How It Works | Primary Code Location |
|---|---|---|
| **Agents** | Primary: `build` (full access), `plan` (read-only except `.opencode/plan/*`). Subagents: `explore` (read-only search), `general` (parallel multi-step). Hidden: `compaction`, `title`, `summary`. | `packages/core/src/plugin/agent.ts:55-118`, `packages/core/src/plugin/plan.ts:11-50` |
| **Sessions** | SQLite + Drizzle ORM (`session`, `message`, `part`), SSE live sync, optimistic create, fork, export/import, FTS/search. | `packages/core/src/session/session.ts`, `sql.ts`, `search.ts` |
| **Undo / Redo** | Git tree snapshot capture (`Snapshot.Service`) staged at message boundaries via `SessionRevert.stage` / `clear` / `commit`. | `packages/core/src/session/revert.ts:22-114` |
| **Compaction** | Background precomputation & manual/auto trigger (`buffer` reserve default 15% / >=16k) keeping recent verbatim tail and summarizing older turns via hidden `compaction` agent. | `packages/core/src/session/compaction.ts:44-90`, `compaction-background.ts` |
| **LSP** | Auto-spawns language servers per project/filetype, feeds diagnostics into edit/patch tool results and sidebar `LSP` section. | `packages/core/src/lsp/`, `routes/session/index.tsx:3941-3965` |
| **MCP** | Local stdio & remote HTTP/OAuth MCP servers, tool/prompt/resource discovery, automatic reconnect resilience, per-client WebSocket MCP bridge. | `packages/core/src/mcp/index.ts`, `packages/tui/src/context/client-mcp.tsx` |
| **Skills** | `SKILL.md` folders + remote/MCP skill discovery, prepared into prompt context on `/skill` or `skill` tool call. | `packages/core/src/skill/`, `packages/core/src/session/prompt.ts:56-79` |
| **Plugins** | Both server-side Effect plugins (`ctx.tool.hook`, `session.prompt`, `session.http.request`) and TUI feature plugins using `<Slot path="...">` injection. | `packages/core/src/plugin/service.ts`, `packages/tui/src/plugin/context.tsx` |
| **Config** | Layered global/project JSONC validated by Effect `Schema`: `cli.json` (TUI) + `opencode.json` (core/server). | `packages/cli/src/config/config.ts`, `packages/core/src/config.ts` |
| **`AGENTS.md`** | Walks ancestor directories up to project root, reading `AGENTS.md` / `AGENTS.override.md` up to `MAX_BYTES = 512 KiB`. | `packages/core/src/session/instructions.ts:23-80` |

---

## Step 3 — Lessons for OpenAgent

Comparing OpenCode against our Python OpenAgent project (`src/openagent/ui.py`, `cli.py`, `tools.py`, `agent.py`, `safety.py`), ranked by impact on the "real coding agent" experience:

| Rank | Gap / Weakness in OpenAgent | Why OpenCode Feels Better | Impact |
|---|---|---|---|
| **1** | **No grouping of consecutive read/search tools** (`tools.py`/`ui.py` prints one full `● Read`/`● Glob`/`● Grep` + `└` block per call) | OpenCode collapses exploration streaks into one compact group (`SessionGroupView`), keeping transcripts scannable. | **Very High** |
| **2** | **No diff preview or rejection-with-feedback inside approvals** (`ui.confirm` asks `Allow edit_file (app.py)?` without showing the diff first or letting `r` give feedback) | OpenCode renders the full `<PatchDiff>` inside `PermissionPrompt` and lets `Reject` explain what to do instead. | **Very High** |
| **3** | **No `@file` / `@agent` mention fuzzy autocomplete** (`SlashCompleter` only completes `/` commands) | Typing `@` in OpenCode attaches files, line ranges (`#7-12`), and subagents as clean extmark chips. | **High** |
| **4** | **No `!` shell mode in prompt** (user must ask the LLM to run a quick `git status` or `pytest`) | Typing `!` toggles instant amber Shell mode directly in the composer (`prompt/index.tsx:1107`). | **High** |
| **5** | **No syntax-aware line-numbered diffs or split diff mode** (`ui.show_diff` colors `+`/`-` only without language tokens or line numbers) | OpenCode `<PatchDiff>` highlights target language syntax, line numbers, and auto-switches split vs unified at `>120` cols. | **High** |
| **6** | **Plain table output for `/sessions`, `/models`, `/themes`** (no interactive arrow-key pickers) | OpenCode opens searchable fuzzy `DialogSelect` modals for models, sessions, agents, and themes. | **Medium-High** |
| **7** | **No large-paste placeholder chips** (pasting 50 lines floods the prompt box) | OpenCode collapses >=3 lines or >150 chars into `[Pasted ~N lines]` and expands on submit. | **Medium** |
| **8** | **No turn completion footer or collapsible thinking display** | OpenCode prints `▣ Agent · model · duration` and collapses thinking into `+ Thought: <summary> · 1.2s`. | **Medium** |
| **9** | **Limited shortcuts (only `Tab` + `Alt+Enter` + `Ctrl+C`)** | OpenCode's `ctrl+x` leader chords and `Esc`x2 interrupt feel crisp and fast. | **Medium** |
| **10** | **No session timeline / fork navigation** | `/timeline` and `/fork` let users jump back or branch any turn cleanly. | **Medium-Low** |

### Recommendation: Rich + `prompt_toolkit` vs. Textual
**Stay with Rich + `prompt_toolkit`.** See [OPENAGENT_TUI_UPGRADE_PLAN.md](file:///c:/Users/Anirudh/Desktop/Projects/OpenAgent_cli/docs/OPENAGENT_TUI_UPGRADE_PLAN.md) for the complete rationale and the **12-item prioritized build prompt** ready to paste for your next build session.
