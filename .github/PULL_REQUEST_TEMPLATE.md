## Summary

<!-- What does this PR change, and why? Link the issue it closes. -->

Closes #

## Type of change

- [ ] Bug fix
- [ ] New feature
- [ ] Provider / model support
- [ ] Refactor (no behaviour change)
- [ ] Docs / packaging / CI

## How was it verified?

<!-- Commands run, plus anything exercised manually (TUI resize, provider, headless). -->

- [ ] `npm run typecheck`
- [ ] `npm test`
- [ ] `npm run build` (and `npm run build:bin` if packaging changed)
- [ ] Manually exercised the affected screen/flow

## Checklist

- [ ] `strict` + `noUncheckedIndexedAccess` still pass with no `any` casts
- [ ] New external boundaries (config, MCP, SQLite rows, tool args) are validated with Zod
- [ ] No provider-specific branching added to `src/agent.ts` or `src/tools.ts`
- [ ] No secrets written to `config.toml` or `profiles.json`
- [ ] TUI changes keep `NO_COLOR`, `OPENAGENT_ASCII`, and `OPENAGENT_REDUCED_MOTION` working
- [ ] Docs updated (`README.md`, `AGENTS.md`, `CHANGELOG.md`) where behaviour changed
