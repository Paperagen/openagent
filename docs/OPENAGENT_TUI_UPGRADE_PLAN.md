# OpenAgent TUI Upgrade Plan (Prioritized, Max 12 Items)

## Framework Recommendation: Stay on Rich + `prompt_toolkit` (Do Not Switch to Textual)

Keep **Rich + `prompt_toolkit`** for OpenAgent's main CLI and invest in targeted upgrades instead of migrating to Textual:
1. **Scrollback & Copy-Paste Preservation**: OpenCode itself discovered that full-screen alternate-buffer TUIs (`@opentui/core`) break native terminal scrollback and OS text selection—forcing them to build complex selection-copy workarounds and a second scrollback-native `--mini` interface. Rich + `prompt_toolkit` keeps native scrollback, easy mouse copy-paste, and crisp piped/headless `-p` output.
2. **Low Maintenance & High ROI**: OpenAgent is a clean Python codebase (`~2,000` LOC). Switching to Textual would require rewriting every output handler, async event loop, and test harness while adding a much heavier framework layer.
3. **What OpenTUI Actually Teaches Us**: OpenCode feels premium not because of alternate-screen widgets, but because of **information hierarchy, semantic diff/tool grouping, smooth live status feedback, keyboard ergonomics (`@` mentions, `/` palette, `Tab` switching, double-Esc interrupt), and theme discipline**—all achievable in Rich + `prompt_toolkit`. *(Only reconsider Textual later if you specifically want a permanent side-by-side persistent file/context sidebar like VS Code in the terminal.)*

---

## Prioritized 12-Item Build Prompt for Next Session

Paste the numbered list below as your next build prompt to upgrade OpenAgent:

1. **Semantic Tool Grouping & Collapsed History**: Group consecutive read/search/list calls (`Read`, `Glob`, `Grep`, `List`) into a single expandable summary line (e.g., `● Explored 4 files, 2 searches`) instead of spamming one block per call, while keeping `Edit`/`Write`/`Bash` visible.
2. **File-Type Syntax Highlighted Inline Diffs**: Upgrade `show_diff` to detect the target file language (`.py`, `.ts`, `.json`, etc.) and render line numbers + green/red gutter markers and subtle background/foreground contrast, plus split vs unified selection based on terminal width (`>120` cols).
3. **`@file` and `@agent` Fuzzy Mention Autocomplete**: Add an `@` trigger in `prompt_toolkit`'s completer that fuzzy-searches project files (excluding `.git`, `.venv`, `node_modules`) and attaches selected file contents or `@explore`/`@plan` subagent tags directly to the prompt.
4. **In-Prompt `!` Shell Mode**: Pressing `!` on an empty prompt toggles `Shell` mode (amber border + `Run a command...` placeholder), executes commands directly in `cwd` without an LLM round-trip, and prints collapsed output + `Esc` to return to normal mode.
5. **Large-Paste Summary Chips**: Detect multi-line pastes (`>= 3` lines or `> 150` chars) in `prompt_toolkit` and collapse them into `[Pasted ~N lines]` placeholders in the input buffer while expanding the full text on submit.
6. **Leader-Key Shortcut System & `/help` Modal**: Add a configurable `Ctrl+X` leader key (e.g., `Ctrl+X m` models, `Ctrl+X u` undo, `Ctrl+X r` redo, `Ctrl+X c` compact, `Ctrl+X n` new session) and a formatted keybinding table in `/help`.
7. **Rich Assistant Turn Footer**: After every assistant reply finishes, print a single muted footer line matching OpenCode's polish: `■ BUILD · gemini-3.5-flash-lite · 4.2s · 1.5k tok`.
8. **Diff Preview Inside Approval Prompts**: When `write_file` or `edit_file` triggers an approval prompt (`suggest` mode), pre-compute and display the colored diff *inside* the `Approval Required` box before asking `[y]es / [n]o / [a]lways / [r]eject with feedback` (allowing the user to type why they rejected so the agent adjusts immediately).
9. **Interactive Pickers for `/models`, `/sessions`, `/themes`, `/memory`**: Replace plain table prints with arrow-key searchable `prompt_toolkit` selection lists for switching models, resuming sessions (showing preview/timestamp), toggling dark/light themes, and deleting memory entries.
10. **Reasoning / Thinking Collapsible Indicator**: When models emit thinking/thought parts, render a compact live spinner line (`Thinking: <first-heading>... (2.1s)`) instead of hiding all progress or dumping walls of thought text.
11. **Session Timeline & Forking (`/timeline`, `/fork`)**: Let users view numbered turn checkpoints from `sessions.db` + shadow-git snapshots and jump back or fork a conversation from any earlier turn without losing the original branch.
12. **Terminal Capability & Theme Detection**: Auto-detect dark vs light terminal palette/background on startup (falling back safely on Windows `cp1252` or `NO_COLOR`) and sync the terminal window title (`OA | <session title>`) while working.
