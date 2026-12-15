# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.0] - 2026-12-15

### Added

- **Nordic Instrument TUI** (React 19 + Ink 8): durable `<Static>` scrollback,
  two-column banner, aperture spinner with reduced-motion fallback, Markdown
  rendering with syntax highlighting, split diff above 120 columns, live todo
  panel, and a responsive single-line status bar.
- **Multi-provider registry**: descriptor-driven support for Gemini native,
  Anthropic native, OpenAI-compatible APIs, and local servers (Ollama, LM Studio),
  plus the `/provider` wizard for add/switch/edit/test/delete.
- **Persistent memory**: `USER.md`, global `MEMORY.md`, and per-project memory
  with batched `add`/`patch`/`remove`, caps, duplicate detection, secret
  scanning, and optional write-approval staging in `pending/memory/`.
- **Sessions**: SQLite + FTS5 transcript store with `/sessions`,
  `session_search` discovery/scroll/browse, and resumable sessions.
- **Safety**: `BUILD`/`PLAN` modes, three approval levels, `[permissions]`
  rules, project-root containment, destructive-command guard, secret redaction,
  and shadow-git `/undo`/`/redo`/`/timeline`.
- **Developer tooling**: `@file` mentions, `@explore`/`@plan`/`@general`
  subagents, MCP stdio servers, pre/post tool hooks, layered `AGENTS.md`,
  skills, and post-edit LSP diagnostics.
- **Headless mode**: `-p/--prompt` with `--format json` NDJSON event stream.
- **Accessibility fallbacks**: `NO_COLOR`, `OPENAGENT_ASCII`,
  `OPENAGENT_REDUCED_MOTION`.

[Unreleased]: https://github.com/Paperagen/openagent/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/Paperagen/openagent/releases/tag/v0.1.0
