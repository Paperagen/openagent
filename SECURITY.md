# Security Policy

## Supported versions

OpenAgent is pre-1.0. Security fixes land on `main` and in the newest published
release; older tags are not patched.

| Version | Supported |
|---|---|
| `main` (latest commit) | ✅ |
| newest npm release | ✅ |
| older releases | ❌ |

## Reporting a vulnerability

Please report privately through GitHub's
[security advisories](https://github.com/Paperagen/openagent/security/advisories/new).
Do not open a public issue, discussion, or pull request for a vulnerability.

Helpful details:

- Affected version (`openagent --version`) or commit SHA
- Platform and terminal
- The provider profile involved (never the key itself)
- Reproduction steps or a minimal transcript
- Impact you believe it has

You can expect an acknowledgement within a few days and a status update once the
report is triaged. Please give us a reasonable window to ship a fix before any
public disclosure.

## Scope

In scope:

- Secret handling: leakage of API keys into `config.toml`, `profiles.json`,
  logs, session transcripts, or memory files
- Sandbox escapes: writes outside the project root, path-containment bypasses,
  `PLAN` mode performing mutations
- Command execution: approval bypasses, destructive-command guard bypasses,
  shell injection through tool arguments
- MCP: untrusted server responses driving tool execution or file writes
- Prompt injection that causes credential exfiltration

Out of scope:

- Vulnerabilities in the LLM provider itself (report upstream)
- Issues that require an attacker to already have your shell or `~/.openagent`
- Denial of service from deliberately enormous files or prompts on your own machine

## How OpenAgent handles secrets

- Keys are stored in `~/.openagent/credentials.json` with mode `0600` on POSIX
  systems; `config.toml` and `profiles.json` never contain them.
- Environment variables (`GEMINI_API_KEY`, `OPENAI_API_KEY`, …) are read at
  startup and are never written back to disk.
- Tool output, memory writes, and session transcripts pass through secret
  redaction, and memory writes additionally run injection and invisible-Unicode
  scanning.
- `.env`, `credentials.json`, and session databases are excluded from git by
  default; keep them out of any issue report you file.
