export const SITE_LINKS = {
  github: "https://github.com/Paperagen/openagent",
  issues: "https://github.com/Paperagen/openagent/issues",
  releases: "https://github.com/Paperagen/openagent/releases/latest",
  npm: "https://www.npmjs.com/package/@anirudhmkdev/openagent",
  contributing:
    "https://github.com/Paperagen/openagent/blob/main/CONTRIBUTING.md",
  codeOfConduct:
    "https://github.com/Paperagen/openagent/blob/main/CODE_OF_CONDUCT.md",
  security: "https://github.com/Paperagen/openagent/blob/main/SECURITY.md",
  advisories:
    "https://github.com/Paperagen/openagent/security/advisories/new",
  changelog: "https://github.com/Paperagen/openagent/blob/main/CHANGELOG.md",
  license: "https://github.com/Paperagen/openagent/blob/main/LICENSE",
  geminiKey: "https://aistudio.google.com/apikey",
} as const;

export const NAV_ITEMS = [
  { href: "/features", label: "Features" },
  { href: "/install", label: "Install" },
  { href: "/docs", label: "Docs" },
  { href: "/reference", label: "Reference" },
  { href: "/troubleshooting", label: "Troubleshooting" },
] as const;

export const CLI_FLAGS = [
  { flag: "openagent", description: "Start the interactive app" },
  { flag: "--version", description: "Print the version and exit" },
  {
    flag: '-p "prompt"',
    description: "Run one prompt without the interactive app",
  },
  { flag: "--format json", description: "Print a JSON event stream (NDJSON)" },
  {
    flag: "--continue",
    description: "Continue the latest session for this project",
  },
  { flag: "--resume <id>", description: "Resume a saved session by ID" },
  { flag: "-m <model>", description: "Use a different model for this run" },
  { flag: "--mode plan", description: "Start in PLAN (read-only) mode" },
  {
    flag: "--approval suggest",
    description: "Start with an approval level",
  },
  { flag: "--theme light", description: "Choose nord, dark, or light" },
  { flag: "--debug", description: "Print step-by-step logs" },
] as const;

export const SLASH_COMMANDS = [
  { command: "/help", description: "Show all commands and keyboard shortcuts" },
  {
    command: "/palette",
    description: "Open interactive Command Palette (Ctrl+P)",
  },
  {
    command: "/mode [build|plan]",
    description: "Switch between BUILD and PLAN mode (or press Tab)",
  },
  {
    command: "/model [name]",
    description: "Interactive model picker or switch model directly",
  },
  {
    command: "/provider",
    description: "Add, switch, edit, test, or delete model providers",
  },
  {
    command: "/theme [dark|light|nord]",
    description: "Interactive theme picker or switch color theme immediately",
  },
  {
    command: "/agents",
    description:
      "List primary (BUILD, PLAN), subagents (explore, plan, general), and custom agents",
  },
  {
    command: "/permissions [allow|ask|deny|reset] [rule]",
    description: "Inspect or save per-tool / pattern permission rules",
  },
  {
    command: "/thinking",
    description:
      "Toggle between compact one-line and full reasoning summary display",
  },
  {
    command: "/expand",
    description: "Print full output from the most recent collapsed tool result",
  },
  {
    command: "/clear",
    description: "Clear conversation context and start a fresh session",
  },
  {
    command: "/compact",
    description: "Summarize older turns now to free context budget",
  },
  {
    command: "/timeline",
    description: "View numbered user turns and shadow-git undo snapshots",
  },
  {
    command: "/fork [turn_n]",
    description: "Branch the conversation (up to turn N) into a new session",
  },
  {
    command: "/export [file.md]",
    description: "Export current session transcript to Markdown",
  },
  {
    command:
      "/memory [view|save|edit|delete|pending|approve|reject|approval]",
    description:
      "Inspect or edit memory; manage staged writes and write approval",
  },
  {
    command: "/forget <topic>",
    description: "Remove all memory entries matching a topic",
  },
  {
    command: "/sessions [query]",
    description: "List recent sessions or full-text search (FTS5) transcripts",
  },
  {
    command: "/resume [id]",
    description: "Resume a session by ID or pick interactively",
  },
  {
    command: "/undo / /redo",
    description: "Revert or re-apply file edit snapshots without touching .git",
  },
  {
    command: "/init",
    description: "Scan repository and generate AGENTS.md",
  },
  {
    command: "/skills",
    description: "List discovered SKILL.md skills (run via /<skill-name> [args])",
  },
  {
    command: "/mcp",
    description: "Show connected stdio MCP servers and tools",
  },
  {
    command: "/cost",
    description: "Print concise token count and estimated cost summary",
  },
  {
    command: "/usage",
    description:
      "Show detailed panel of turns, context %, input/output/thought tokens, and cost",
  },
  {
    command: "/exit (or /quit, /q)",
    description: "Save session memory summary and quit",
  },
] as const;

export const KEYBOARD_SHORTCUTS = [
  {
    keys: "Tab",
    action:
      "Toggle BUILD / PLAN mode (or apply / or @ completion when menu is open)",
  },
  { keys: "Enter", action: "Submit prompt" },
  {
    keys: "Alt+Enter / Ctrl+J",
    action: "Insert newline inside the prompt box",
  },
  {
    keys: "Left / Right / Home / End",
    action: "Move cursor inside prompt",
  },
  {
    keys: "Ctrl+A / Ctrl+E / Ctrl+W / Ctrl+U / Ctrl+K",
    action:
      "Jump to line start/end, delete word, clear before/after cursor",
  },
  {
    keys: "Up / Down",
    action:
      "Navigate completion list or persistent prompt history (preserving unsent draft)",
  },
  { keys: "Ctrl+P", action: "Open searchable Command Palette" },
  {
    keys: "! (on empty prompt)",
    action:
      "Toggle instant Shell mode (Esc or Backspace exits; !cmd also works inline)",
  },
  {
    keys: "@file / @file#10-25",
    action: "Fuzzy autocomplete and attach file contents (or line range)",
  },
  {
    keys: "@explore / @plan / @general",
    action: "Delegate directly to an isolated subagent",
  },
  {
    keys: "Ctrl+X m / t / u / r",
    action: "Leader chords: model (m), theme (t), undo (u), redo (r)",
  },
  {
    keys: "Ctrl+X c / n / l / p / o / h",
    action:
      "Leader chords: compact (c), new (n), sessions (l), permissions (p), expand (o), help (h)",
  },
  {
    keys: "Ctrl+C (once)",
    action: "Stop current running task cleanly without exiting",
  },
  {
    keys: "Ctrl+C (twice within 2s) / Ctrl+D",
    action: "Exit OpenAgent immediately and restore terminal",
  },
] as const;

export const ENV_VARS = [
  {
    name: "GEMINI_API_KEY",
    note: "API key for the provider (and matching key per provider)",
  },
  { name: "OPENAGENT_DEBUG=1", note: "Verbose debug logs" },
  { name: "NO_COLOR=1", note: "No colors; uses symbols instead" },
  { name: "OPENAGENT_ASCII=1", note: "ASCII borders and icons" },
  {
    name: "OPENAGENT_REDUCED_MOTION=1 or REDUCED_MOTION=1",
    note: "Stop spinner animation",
  },
] as const;

export const DATA_FILES = [
  { path: "~/.openagent/config.toml", description: "Settings you edit" },
  {
    path: "~/.openagent/profiles.json",
    description: "Provider profiles, no secrets",
  },
  { path: "~/.openagent/credentials.json", description: "API keys" },
  {
    path: "~/.openagent/memory/USER.md & MEMORY.md",
    description: "Personal and global memory files",
  },
  {
    path: "~/.openagent/projects/<project-hash>/MEMORY.md",
    description: "Project memory and Last Session Summary",
  },
  { path: "~/.openagent/sessions.db", description: "Session history (SQLite + FTS5)" },
  {
    path: "~/.openagent/snapshots/<hash>.git",
    description: "Shadow-git undo snapshots",
  },
  {
    path: "~/.openagent/pending/memory/",
    description: "Memory writes waiting for approval",
  },
] as const;

export const BUILTIN_TOOLS_GROUPS = [
  {
    group: "Read and search",
    tools: ["read_file", "list_dir", "glob", "grep", "web_fetch"],
    runs: "In parallel",
  },
  {
    group: "Edit and run",
    tools: ["write_file", "edit_file", "bash"],
    runs: "One at a time",
  },
  {
    group: "Plan and delegate",
    tools: ["todo_list", "task"],
    runs: "One at a time",
  },
  {
    group: "Memory and history",
    tools: ["memory", "session_search"],
    runs: "One at a time",
  },
  {
    group: "Extensions",
    tools: ["mcp__<server>__<tool>"],
    runs: "Per tool",
  },
] as const;

export const TROUBLESHOOTING_ITEMS = [
  {
    id: "api-key-missing",
    error: '"API key missing"',
    cause: "No key was found for the active provider.",
    fix: "Run /provider, or set the provider's environment variable, or add the key to .env.",
    command: "openagent\n# inside the app, run:\n/provider",
    shell: "bash",
  },
  {
    id: "503-unavailable",
    error: '"503 UNAVAILABLE" / model overloaded',
    cause: "The model is busy.",
    fix: "Switch models with /model gemini-3.5-flash-lite or start with -m gemini-3.5-flash-lite.",
    command: "openagent -m gemini-3.5-flash-lite",
    shell: "bash",
  },
  {
    id: "free-tier-limit",
    error: '"Free Tier limit: 0"',
    cause: "Some models need a paid key. Example: gemini-4-carbon, gemini-4-neon.",
    fix: "Use gemini-3.5-flash-lite on the free tier.",
    command: "openagent -m gemini-3.5-flash-lite",
    shell: "bash",
  },
  {
    id: "request-timed-out",
    error: '"Request timed out after 30s"',
    cause: "The request was slow or the connection stalled.",
    fix: "OpenAgent stops after 30s with no first token, or 60s with no new output, and retries temporary failures. Run openagent --debug or set OPENAGENT_DEBUG=1 to see timings.",
    command:
      "# macOS / Linux\nOPENAGENT_DEBUG=1 openagent --debug\n\n# Windows PowerShell\n$env:OPENAGENT_DEBUG = \"1\"; openagent --debug",
    shell: "bash",
  },
  {
    id: "no-colors-symbols",
    error: "No colors or broken symbols",
    cause: "The terminal does not support colors or Unicode.",
    fix: "Set NO_COLOR=1 for plain output, or OPENAGENT_ASCII=1 for ASCII borders and icons.",
    command:
      "# macOS / Linux\nNO_COLOR=1 OPENAGENT_ASCII=1 openagent\n\n# Windows PowerShell\n$env:NO_COLOR = \"1\"; $env:OPENAGENT_ASCII = \"1\"; openagent",
    shell: "bash",
  },
  {
    id: "rtl-text",
    error: "Right-to-left text looks wrong",
    cause: "The terminal app controls text direction.",
    fix: "Use a terminal that supports RTL text shaping.",
    command: null,
    shell: null,
  },
] as const;

export const CONFIG_TOML_EXAMPLE = `provider = "gemini"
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
post_tool = []`;
