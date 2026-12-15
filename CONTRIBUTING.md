# Contributing to OpenAgent

Thanks for taking the time to contribute. This guide covers the local setup,
the rules the codebase enforces, and what a reviewable pull request looks like.

## Getting started

```powershell
git clone https://github.com/Paperagen/openagent.git
cd openagent
npm install
npm run typecheck
npm test
```

Requires **Node.js >= 22** (see `.nvmrc`) and `git` on `PATH`. Bun is only needed
for the standalone binary (`npm run build:bin`).

## The gate

Every pull request must pass:

```powershell
npm run verify   # tsc --noEmit, vitest run, tsup build
```

| Command | What it enforces |
|---|---|
| `npm run typecheck` | `strict: true`, `noUncheckedIndexedAccess: true`, zero errors |
| `npm test` | 15 Vitest suites, including `ink-testing-library` TUI renders |
| `npm run build` | `dist/cli.js` and `dist/index.js` bundle cleanly |

If you changed packaging, also run `npm run build:bin` **after** `npm run build`
(`tsup` cleans `dist/`).

## Code rules

- **Strict TypeScript, no escape hatches.** No `any`, no `@ts-ignore`, no
  non-null assertions used to silence real control-flow problems.
- **Zod at every external boundary.** `config.toml`, MCP JSON-RPC payloads,
  SQLite rows, LLM responses, and tool arguments are parsed, not cast.
- **Providers are data, not branches.** Callers use the descriptor registry in
  `src/providers/`; provider-specific `if`/`switch` blocks do not belong in
  `src/agent.ts` or `src/tools.ts`.
- **Secrets never touch disk in plaintext config.** `config.toml` and
  `profiles.json` hold non-secret settings only; keys live in
  `~/.openagent/credentials.json` (mode `0600`) or environment variables.
- **Memory stays three stores.** `USER.md`, global `MEMORY.md`, and per-project
  `projects/<hash>/MEMORY.md`. Do not collapse or reorder them.
- **Terminal fallbacks are non-negotiable.** TUI changes must keep
  `NO_COLOR=1`, `OPENAGENT_ASCII=1`, and `OPENAGENT_REDUCED_MOTION=1` working,
  and must not overflow at 72, 80, 100, or 120 columns.

## TUI changes

Layout work is verified with `ink-testing-library` rather than by eyeballing a
terminal:

- `tests/tuiPreview.test.tsx` renders full screens and writes frames to
  `%TEMP%\openagent-tui-preview\` for review.
- `tests/tuiLayout.test.tsx` sweeps widths and asserts geometry (gutter width,
  no overflow, no clipped labels).

Add a case to `tests/tuiLayout.test.tsx` for any layout regression you fix.
`ink-testing-library` always reports `columns = 100`, so pass the `widthOverride`
prop to exercise other widths.

## Commits and pull requests

- Keep commits focused; one logical change per commit, imperative subject line.
- Run `npm run verify` before pushing.
- Fill in the pull request template, including how the change was verified.
- Note user-visible behaviour changes in `CHANGELOG.md` under `[Unreleased]`.
- Update `README.md` and `AGENTS.md` when commands, flags, or layout counts change.

## Reporting bugs

Use the bug report template and include the `openagent --version` output, your
OS/terminal, the active provider/model, and the `openagent --debug` tail. Redact
keys, tokens, and private paths.

## Security

Please do **not** open a public issue for a vulnerability. Use
[private security advisories](https://github.com/Paperagen/openagent/security/advisories/new)
— see [SECURITY.md](SECURITY.md).

## License

By contributing you agree that your contributions are licensed under the
project's [MIT License](LICENSE).
