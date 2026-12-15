# OpenAgent Website Plan

This plan defines the pages, sections, and copy for the OpenAgent website.
It is based on the product feature and install list. It does not build the site.

---

## 1. Site Map

| Page | Path | Purpose |
|---|---|---|
| Home | `/` | Explain the product fast and send visitors to Install or Docs |
| Features | `/features` | Show every capability in detail |
| Install | `/install` | Give every install method with exact commands |
| Docs | `/docs` | Guide hub: quick start, providers, memory, safety, extensions |
| Reference | `/reference` | CLI flags, config, slash commands, shortcuts, env vars, data files |
| Troubleshooting | `/troubleshooting` | Fix common errors |
| Contribute | `/contribute` | Source build, tests, links to repo and license |

### Global Navigation
- Logo: OpenAgent
- Links: Features, Install, Docs, Reference, Troubleshooting
- Right side: GitHub, npm
- Mobile: compact menu button

### Global Footer
- Tagline: "The open-source AI coding agent for your terminal."
- Columns: Product (Features, Install, Docs), Reference (Commands, Config, Shortcuts), Community (GitHub, Issues, Contributing, License)
- Bottom line: "MIT License © 2026 Paperagen"

---

## 2. Page: Home (`/`)

### Section 2.1 — Hero
**Headline:** Your terminal, with a coding agent that remembers.

**Subheadline:** OpenAgent is an open-source AI coding agent. It reads, searches, edits, and runs code from your terminal. It remembers your preferences, your projects, and past sessions.

**Buttons:** Get Started (→ `/install`) | View on GitHub

**Command block:**
```bash
npx @anirudhmkdev/openagent
```

**Trust strip:** Open source · MIT License · Runs on Node.js 22+ or as a single binary · Works with Gemini, Anthropic, OpenAI, Ollama, OpenRouter, and more

### Section 2.2 — What It Does
**Heading:** One agent for the whole coding loop.

Four cards:
1. **Reads your code.** Searches files, greps code, and fetches web pages. Read-only tools run in parallel.
2. **Edits safely.** Shows a diff before every change. Asks for approval. Keeps a snapshot so you can undo.
3. **Runs commands.** Executes shell commands with timeouts and output limits. You can also run `!command` yourself.
4. **Remembers.** Keeps your style, project facts, and session history across restarts.

### Section 2.3 — Memory
**Heading:** Memory that survives the next session.

**Copy:** Most agents forget you when you close the window. OpenAgent keeps three memory files: who you are, global lessons, and per-project facts. It also saves every session to a searchable local database.

Bullets:
- `USER.md`: your coding style and preferences
- `MEMORY.md`: reusable facts and lessons
- Project `MEMORY.md`: stack, commands, decisions, TODOs, and the last session summary
- Searchable session history with full-text search
- Memory writes can wait for your approval
- Secrets and prompt injection are scanned before memory is saved

### Section 2.4 — Safety
**Heading:** Built for real codebases.

Bullets:
- BUILD mode for full work. PLAN mode is read-only. Toggle with Tab.
- Three approval levels: suggest, auto-edit, full-auto
- File writes stay inside the project folder
- Dangerous shell commands are blocked
- Secret redaction in tool output
- Shadow-git undo: `/undo`, `/redo`, `/timeline`, `/fork`. It never touches your real `.git` folder.

### Section 2.5 — Providers
**Heading:** Use the model you already pay for.

**Copy:** Pick a provider on first run, or run `/provider` at any time. Keys are stored in a separate file, never in your main config.

Provider groups:
- **Cloud:** Gemini, Anthropic, OpenAI, DeepSeek, Mistral, xAI
- **Gateways:** OpenRouter, Groq, Fireworks, Together, Z.AI, Moonshot, MiniMax, GitHub Models, OpenCode Zen
- **Local:** Ollama, LM Studio

### Section 2.6 — Terminal Experience
**Heading:** A terminal UI that stays out of your way.

Bullets:
- Side-by-side diffs on wide terminals
- Live todo checklist
- Markdown with syntax highlighting
- Three themes: nord, dark, light
- No-color, ASCII, and reduced-motion modes
- Headless mode with `-p` and machine-readable JSON output

### Section 2.7 — Get Started Strip
**Heading:** Ready in one command.

```bash
npx @anirudhmkdev/openagent
```
**Button:** Full install guide (→ `/install`)

---

## 3. Page: Features (`/features`)

Each section has a short heading, one paragraph, and a bullet list.

### Section 3.1 — Terminal Interface
**Copy:** OpenAgent runs a calm, readable interface in your terminal. History stays in scrollback. A live checklist shows progress. The status bar adapts to your window width.

Bullets:
- Startup header shows Project, Model, Memory, MCP, and Shadow-Git
- Animated spinner with status words: Unfolding, Wiring, Calibrating, Indexing, Synthesizing
- Diffs show side by side when the terminal is wider than 120 columns
- Three themes: nord (default), dark, light
- Three layout widths: under 72, 72 to 120, over 120 columns
- Accessibility: `NO_COLOR=1`, `OPENAGENT_ASCII=1`, `OPENAGENT_REDUCED_MOTION=1`
- Minimum terminal size: about 56×24. Uses Unicode when available, ASCII otherwise.

### Section 3.2 — Model Providers
**Copy:** Connect the model you want. Add, test, and switch providers without editing files by hand.

Bullets:
- Gemini native, Anthropic native, and OpenAI-compatible transport
- OpenAI Responses support
- `/provider` wizard: add, switch, edit, test, delete
- Local servers: Ollama, LM Studio
- Gateways and hosts: OpenRouter, Groq, Fireworks, Together, Z.AI, Moonshot, MiniMax, GitHub Models, OpenCode Zen, DeepSeek, Mistral, xAI
- Keys saved in `~/.openagent/credentials.json`, never in `config.toml`
- Model picker and status bar follow the active provider
- First-run setup wizard

### Section 3.3 — Persistent Memory
**Copy:** OpenAgent learns how you work and keeps that knowledge across sessions and projects.

Bullets:
- `USER.md` for personal preferences
- Global `MEMORY.md` for reusable facts and lessons
- Project `MEMORY.md` for stack, commands, decisions, TODOs, and the Last Session Summary
- Batched add, patch, and remove in one `memory` tool
- Patch edits a span of text instead of rewriting the whole entry
- Character caps from config. No silent removal of old entries.
- Duplicate detection
- Scans for secrets, injection, data exfiltration, and hidden Unicode characters
- Optional write approval: staged writes in `pending/memory/`, managed with `/memory pending|approve|reject|approval`
- Optional background cleanup at a set interval, with digest and notifications
- Frozen memory snapshot at session start for stable behavior
- `/forget <topic>` removes entries about a topic

### Section 3.4 — Sessions
**Copy:** Every conversation is saved and easy to find again.

Bullets:
- SQLite database with full-text search (FTS5)
- `/sessions`: list recent sessions or search transcripts
- `/resume`: pick a session from a list or resume by ID
- `--continue` resumes the latest session for the project
- `--resume <session-id>` resumes a specific session
- `session_search` tool lets the agent browse old sessions itself
- `/fork [turn]` copies a conversation up to a turn into a new session
- `/export [file.md]` saves the transcript as Markdown

### Section 3.5 — Safety, Approvals, and Undo
**Copy:** You stay in control of every change.

Bullets:
- BUILD mode: all tools allowed
- PLAN mode: read-only. Toggle with Tab or `/mode`
- Approval levels: suggest, auto-edit, full-auto
- Per-tool and per-pattern rules in `[permissions]`
- Writes are limited to the project root
- Destructive command guard
- Secret redaction
- Pre-edit diff preview with choices: yes, no, always, always for this project, reject with feedback
- Pressing Enter alone never approves an edit
- Shadow-git snapshots for `/undo`, `/redo`, `/timeline`, `/fork`
- Snapshots live in `~/.openagent/snapshots/` and never touch your `.git`

### Section 3.6 — Built-in Tools
**Copy:** Fifteen tools cover reading, searching, editing, running commands, planning, delegation, memory, and history.

| Group | Tools | Runs |
|---|---|---|
| Read and search | `read_file`, `list_dir`, `glob`, `grep`, `web_fetch` | In parallel |
| Edit and run | `write_file`, `edit_file`, `bash` | One at a time |
| Plan and delegate | `todo_list`, `task` | One at a time |
| Memory and history | `memory`, `session_search` | One at a time |
| Extensions | MCP tools (`mcp__<server>__<tool>`) | Per tool |

Notes:
- `bash` has a timeout and output truncation
- `todo_list` updates the live checklist panel
- `task` starts subagents
- All tool arguments are checked with Zod schemas

### Section 3.7 — Developer Workflow
**Copy:** Small tools that save steps every day.

Bullets:
- `@file` fuzzy mentions and `@file#10-25` line ranges
- Subagents: `@explore`, `@plan`, `@general`, plus custom agents in `[agents.<name>]`
- `!` shell mode runs commands instantly
- `SKILL.md` skills run as `/<skill-name>`
- Layered `AGENTS.md` files (`/init` generates one)
- Post-edit checks with pyright, ruff, and Python/JSON checks
- Custom checkers per file extension in `[lsp]`
- MCP servers over stdio JSON-RPC
- Pre-tool and post-tool shell hooks
- Automatic context compaction
- `/thinking` toggles reasoning detail
- `/expand` shows the last folded tool output

### Section 3.8 — Headless and Automation
**Copy:** Run OpenAgent from scripts, CI, or other tools.

Bullets:
- `-p "prompt"` runs one prompt and exits
- `--format json` streams NDJSON events
- `-m`, `--mode`, `--approval`, `--theme` override settings for one run
- `--debug` prints step-by-step logs
- Works in pipes and CI (use `-p` or `--format json` when there is no interactive terminal)

### Section 3.9 — Reliability and Cost
**Copy:** Slow networks and long tasks are handled for you.

Bullets:
- Request aborts after 30s with no first token
- Stream aborts after 60s with no new output
- Automatic retries for temporary failures
- `/cost` and `/usage` show tokens, context use, turns, and estimated cost

---

## 4. Page: Install (`/install`)

### Section 4.1 — Header
**Heading:** Install OpenAgent
**Copy:** OpenAgent needs Node.js 22 or newer, or you can use the standalone binary with no Node.js at all. Install `git` too: undo snapshots use it.

**Requirements box:**
- Node.js 22 or newer (or Bun 1.4 or newer to build a binary)
- git

### Section 4.2 — Option 1: Run Without Installing
**Copy:** Try it now with npx.

```bash
npx @anirudhmkdev/openagent
```

### Section 4.3 — Option 2: Install with npm
**Copy:** Install it once and run `openagent` from any folder.

```bash
npm install -g @anirudhmkdev/openagent
openagent --version
```

### Section 4.4 — Option 3: Standalone Binary
**Copy:** Download one file. No Node.js needed. Check the published `.sha256` file, then put the binary on your PATH.

macOS / Linux:
```bash
curl -fsSLO "https://github.com/Paperagen/openagent/releases/latest/download/openagent-linux-x64"
chmod +x openagent-linux-x64 && ./openagent-linux-x64 --version
```

Windows:
```powershell
Invoke-WebRequest -Uri "https://github.com/Paperagen/openagent/releases/latest/download/openagent-windows-x64.exe" -OutFile openagent.exe
.\openagent.exe --version
```

**Link:** Latest release on GitHub

### Section 4.5 — Option 4: Build from Source
**Copy:** Clone the repo and build it yourself.

```bash
git clone https://github.com/Paperagen/openagent.git OpenAgent_cli
cd OpenAgent_cli
npm install
npm run build
npm test
node dist/cli.js --help
npm link
```

### Section 4.6 — Option 5: Build Your Own Binary
**Copy:** Bun compiles OpenAgent into one executable file. Run `build:bin` after `build`, because `build` clears the `dist/` folder.

```bash
npm run build
npm run build:bin
./dist/openagent --help
```

**Note:** On Windows the file is `dist\openagent.exe`.

### Section 4.7 — Next Step: API Key
**Heading:** Connect a provider
**Copy:** On first start, OpenAgent opens a provider picker. Enter your key there and it is saved in `~/.openagent/credentials.json`. You can also set an environment variable or edit your config by hand.

**Button:** Provider setup guide (→ `/docs/providers`)
**Button:** Quick start (→ `/docs/quick-start`)

---

## 5. Page: Docs (`/docs`)

### Section 5.1 — Docs Hub Header
**Heading:** Documentation
**Copy:** Learn how to run OpenAgent, connect a provider, use memory, and change the settings.

**Cards:**
1. **Quick Start**: start your first session and learn the basic keys
2. **Providers**: connect Gemini, Anthropic, OpenAI, Ollama, and more
3. **Memory**: see how OpenAgent remembers across sessions
4. **Safety and Undo**: modes, approvals, and snapshots
5. **Subagents, Skills, and MCP**: extend what OpenAgent can do
6. **Reference**: every command, flag, shortcut, and setting

### Section 5.2 — Quick Start
**Heading:** Quick start

Steps:
1. Install OpenAgent or run `npx @anirudhmkdev/openagent`.
2. Set a key or wait for the first-run wizard. Example for Gemini:
   ```bash
   export GEMINI_API_KEY="AIza..."
   ```
   PowerShell:
   ```powershell
   $env:GEMINI_API_KEY = "AIza..."
   ```
   You can also copy `.env.example` to `.env`.
3. Start the app:
   ```bash
   openagent
   ```
4. Type a request. Example: `Explain what this project does.`
5. Approve or reject edits when asked. Press Tab to switch to PLAN mode when you only want answers.
6. Exit with `/exit`, or press Ctrl+C twice.

**Basic keys:**
- `Tab`: switch BUILD / PLAN
- `Ctrl+P`: command menu
- `@file`: attach a file
- `!`: shell mode
- `Ctrl+C` once: stop the current task
- `Ctrl+C` twice: exit

### Section 5.3 — Providers
**Heading:** Set up a provider

**Copy:** Run `/provider` to add, switch, edit, test, or delete providers. OpenAgent supports Gemini, Anthropic, and any OpenAI-compatible endpoint. That includes local models and many hosted gateways.

**Wizard covers:**
- Local servers: Ollama, LM Studio
- First-party APIs: OpenAI, Anthropic, Gemini, DeepSeek, Mistral, xAI
- Gateways: OpenRouter, Groq, Fireworks, Together, Z.AI, Moonshot, MiniMax, GitHub Models, OpenCode Zen, and more

**Copy:** Keys go in `~/.openagent/credentials.json`. They are never written to `config.toml`. Other settings go in `~/.openagent/profiles.json`.

Manual example for Ollama:
```toml
provider = "openai"
model = "qwen2.5-coder:14b"
base_url = "http://localhost:11434/v1"
approval = "auto-edit"
```

### Section 5.4 — Memory
**Heading:** How memory works

**Copy:** OpenAgent keeps three Markdown memory files and one session database. It loads a snapshot at session start. It updates memory as you work.

**Files:**
- `~/.openagent/memory/USER.md`: who you are, coding style, preferences
- `~/.openagent/memory/MEMORY.md`: global facts and reusable lessons
- `~/.openagent/projects/<project-hash>/MEMORY.md`: project stack, commands, decisions, TODOs, Last Session Summary
- `~/.openagent/sessions.db`: searchable session history

**Commands:**
- `/memory view|save|edit|delete`: inspect or edit memory
- `/memory pending|approve|reject|approval`: manage staged writes and write approval
- `/forget <topic>`: remove entries about a topic
- `/sessions [query]`: list or search sessions
- `/resume [id]`: resume a session

**Copy:** Memory writes are checked for secrets, injection, data exfiltration, and hidden Unicode characters. Optional limits in `[memory]` keep files small. OpenAgent never removes entries silently.

### Section 5.5 — Safety and Undo
**Heading:** Modes, approvals, and undo

**Modes:**
- BUILD: all tools available
- PLAN: read-only, for planning and questions

**Approval levels:**
- suggest: ask before edits and shell commands
- auto-edit: allow edits, ask before shell commands
- full-auto: run without prompts

**Permission rules:**
```toml
[permissions]
"bash:git status" = "allow"
"web_fetch" = "ask"
```
Use `/permissions [allow|ask|deny|reset] [rule]` to change rules in the app.

**Approval choices:** yes, no, always, always for this project, reject with feedback. Pressing Enter alone does nothing.

**Undo:**
- `/undo` and `/redo` revert or re-apply edit snapshots
- `/timeline` lists turns and snapshots
- `/fork [turn]` branches the conversation
- Snapshots use a hidden git folder in `~/.openagent/snapshots/`, separate from your project's `.git`

### Section 5.6 — Subagents, Skills, MCP, and Hooks
**Heading:** Extend OpenAgent

**Subagents:** Mention `@explore`, `@plan`, or `@general` to send a task to an isolated subagent. Add your own in config:
```toml
[agents.reviewer]
description = "Security & bug reviewer"
prompt = "Focus on edge cases and safety."
read_only = true
```
List agents with `/agents`.

**Skills:** OpenAgent finds `SKILL.md` files. Run one with `/<skill-name> [args]`. List them with `/skills`.

**MCP:** Connect external tools through stdio JSON-RPC servers:
```toml
[mcp_servers.filesystem]
command = "npx"
args = ["-y", "@modelcontextprotocol/server-filesystem", "."]
```
Check connections with `/mcp`.

**Hooks:** Run shell commands before or after tools:
```toml
[hooks]
pre_tool = []
post_tool = []
```

**Code checks:** After edits, OpenAgent can run checks. Built-in checks cover pyright, ruff, and Python/JSON. Add your own per extension:
```toml
[lsp]
".py" = "pyright --outputjson"
```

**Project rules:** OpenAgent reads layered `AGENTS.md` files. Run `/init` to scan the repo and generate one.

### Section 5.7 — Headless Mode
**Heading:** Use OpenAgent in scripts
```bash
openagent -p "Explain src/cli.tsx"
openagent -p "hi" --format json
openagent --continue
openagent --resume <session-id>
```
**Copy:** `-p` runs one prompt and exits. `--format json` prints one JSON event per line (NDJSON). Use these modes in pipes and CI, where there is no interactive terminal.

---

## 6. Page: Reference (`/reference`)

### Section 6.1 — CLI Flags
| Flag | What it does |
|---|---|
| `openagent` | Start the interactive app |
| `--version` | Print the version and exit |
| `-p "prompt"` | Run one prompt without the interactive app |
| `--format json` | Print a JSON event stream (NDJSON) |
| `--continue` | Continue the latest session for this project |
| `--resume <id>` | Resume a saved session by ID |
| `-m <model>` | Use a different model for this run |
| `--mode plan` | Start in PLAN (read-only) mode |
| `--approval suggest` | Start with an approval level |
| `--theme light` | Choose nord, dark, or light |
| `--debug` | Print step-by-step logs |

### Section 6.2 — Config File
**Copy:** Edit `~/.openagent/config.toml` for all projects, or `./.openagent/config.toml` for one project.
```toml
provider = "gemini"
model = "gemini-3.5-flash-lite"
approval = "auto-edit"
theme = "nord"

[permissions]
"bash:git status" = "allow"
"web_fetch" = "ask"

[lsp]
".py" = "pyright --outputjson"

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

### Section 6.3 — Slash Commands
Full table from the product list: `/help`, `/palette`, `/mode`, `/model`, `/provider`, `/theme`, `/agents`, `/permissions`, `/thinking`, `/expand`, `/clear`, `/compact`, `/timeline`, `/fork`, `/export`, `/memory`, `/forget`, `/sessions`, `/resume`, `/undo`, `/redo`, `/init`, `/skills`, `/mcp`, `/cost`, `/usage`, `/exit` (also `/quit`, `/q`). One line each, same wording as the README.

### Section 6.4 — Keyboard Shortcuts
Full table from the product list: Tab, Enter, Alt+Enter / Ctrl+J, arrow keys, Home/End, Ctrl+A/E/W/U/K, Up/Down, Ctrl+P, `!` shell mode, `@file`, `@file#10-25`, `@explore`/`@plan`/`@general`, Ctrl+X chords (m, t, u, r, c, n, l, p, o, h), Ctrl+C once and twice, Ctrl+D.

### Section 6.5 — Environment Variables
| Variable | What it does |
|---|---|
| `GEMINI_API_KEY` (and matching key per provider) | API key for the provider |
| `OPENAGENT_DEBUG=1` | Verbose debug logs |
| `NO_COLOR=1` | No colors; uses symbols instead |
| `OPENAGENT_ASCII=1` | ASCII borders and icons |
| `OPENAGENT_REDUCED_MOTION=1` or `REDUCED_MOTION=1` | Stop spinner animation |

### Section 6.6 — Data Files
**Copy:** OpenAgent keeps all local data in `~/.openagent/`.
- `config.toml`: settings you edit
- `profiles.json`: provider profiles, no secrets
- `credentials.json`: API keys
- `memory/USER.md` and `memory/MEMORY.md`: memory files
- `projects/<project-hash>/MEMORY.md`: project memory
- `sessions.db`: session history
- `snapshots/<hash>.git`: undo snapshots
- `pending/memory/`: memory writes waiting for approval

---

## 7. Page: Troubleshooting (`/troubleshooting`)

**Heading:** Fix common problems
**Copy:** Each item shows the error, the cause, and the fix.

1. **"API key missing"**
   Cause: no key was found for the active provider.
   Fix: Run `/provider`, or set the provider's environment variable, or add the key to `.env`.
2. **"503 UNAVAILABLE" / model overloaded**
   Cause: the model is busy.
   Fix: Switch models with `/model gemini-3.5-flash-lite` or start with `-m gemini-3.5-flash-lite`.
3. **"Free Tier limit: 0"**
   Cause: some models need a paid key. Example: `gemini-4-carbon`, `gemini-4-neon`.
   Fix: Use `gemini-3.5-flash-lite` on the free tier.
4. **"Request timed out after 30s"**
   Cause: the request was slow or the connection stalled.
   Fix: OpenAgent stops after 30s with no first token, or 60s with no new output, and retries temporary failures. Run `openagent --debug` or set `OPENAGENT_DEBUG=1` to see timings.
5. **No colors or broken symbols**
   Cause: the terminal does not support colors or Unicode.
   Fix: Set `NO_COLOR=1` for plain output, or `OPENAGENT_ASCII=1` for ASCII borders and icons.
6. **Right-to-left text looks wrong**
   Cause: the terminal app controls text direction.
   Fix: Use a terminal that supports RTL text shaping.

---

## 8. Page: Contribute (`/contribute`)

### Section 8.1 — Header
**Heading:** Build OpenAgent with us
**Copy:** OpenAgent is open source under the MIT License. Bug reports, feature ideas, and pull requests are welcome.

### Section 8.2 — Development Commands
```bash
npm run typecheck    # Type check
npm test             # Run the test suite
npm run build        # Build dist/cli.js and dist/index.js
npm run build:bin    # Build the standalone executable
npm run verify       # typecheck + test + build
```

### Section 8.3 — Project Status
**Copy:** The test suite has 15 test files and 99 tests. It covers tools, permissions, memory, sessions, undo, providers, and the terminal UI. Live calls to remote model servers were not tested in the build environment. They were tested with mock models and automated UI tests.

### Section 8.4 — Links
- GitHub repository
- Issue tracker
- Contributing guide (`CONTRIBUTING.md`)
- Code of Conduct (`CODE_OF_CONDUCT.md`)
- Security policy (`SECURITY.md`) and private advisories
- Changelog (`CHANGELOG.md`)
- License (`LICENSE`)

---

## 9. Content Rules for Build

- Use simple English. Short sentences. Active voice.
- Put commands in copyable code blocks with the correct shell label.
- Show Windows PowerShell and macOS/Linux commands where they differ.
- Do not claim live remote calls were verified. Say what was tested with mock models.
- Do not show real API keys in examples. Use placeholders like `AIza...`.
- Keep all product names and commands exactly as written in this plan.
- Each feature page section links back to the matching Reference entry.
