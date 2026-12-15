import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { BUILTIN_TOOLS_GROUPS } from "@/lib/site-data";

export const metadata: Metadata = {
  title: "Features",
  description:
    "Explore OpenAgent's Nordic Instrument terminal UI, multi-provider registry, persistent memory, SQLite session search, approvals, shadow-git undo, and 15 built-in tools.",
};

interface FeatureSection {
  id: string;
  title: string;
  copy: string;
  bullets?: readonly string[];
  refLink: { href: string; label: string };
}

const FEATURE_SECTIONS: readonly FeatureSection[] = [
  {
    id: "terminal-interface",
    title: "Terminal interface",
    copy: "OpenAgent runs a calm, readable interface in your terminal. History stays in scrollback. A live checklist shows progress. The status bar adapts to your window width.",
    bullets: [
      "Startup header shows Project, Model, Memory, MCP, and Shadow-Git",
      "Animated spinner with status words: Unfolding, Wiring, Calibrating, Indexing, Synthesizing",
      "Diffs show side by side when the terminal is wider than 120 columns",
      "Three themes: nord (default), dark, light",
      "Three layout widths: under 72, 72 to 120, over 120 columns",
      "Accessibility: NO_COLOR=1, OPENAGENT_ASCII=1, OPENAGENT_REDUCED_MOTION=1",
      "Minimum terminal size: about 56x24. Uses Unicode when available, ASCII otherwise.",
    ],
    refLink: {
      href: "/reference#env-vars",
      label: "Environment variables & theme flags",
    },
  },
  {
    id: "model-providers",
    title: "Model providers",
    copy: "Connect the model you want. Add, test, and switch providers without editing files by hand.",
    bullets: [
      "Gemini native, Anthropic native, and OpenAI-compatible transport",
      "OpenAI Responses support",
      "/provider wizard: add, switch, edit, test, delete",
      "Local servers: Ollama, LM Studio",
      "Gateways and hosts: OpenRouter, Groq, Fireworks, Together, Z.AI, Moonshot, MiniMax, GitHub Models, OpenCode Zen, DeepSeek, Mistral, xAI",
      "Keys saved in ~/.openagent/credentials.json, never in config.toml",
      "Model picker and status bar follow the active provider",
      "First-run setup wizard",
    ],
    refLink: {
      href: "/reference#data-files",
      label: "Provider profile and credential file locations",
    },
  },
  {
    id: "persistent-memory",
    title: "Persistent memory",
    copy: "OpenAgent learns how you work and keeps that knowledge across sessions and projects.",
    bullets: [
      "USER.md for personal preferences",
      "Global MEMORY.md for reusable facts and lessons",
      "Project MEMORY.md for stack, commands, decisions, TODOs, and the Last Session Summary",
      "Batched add, patch, and remove in one memory tool",
      "Patch edits a span of text instead of rewriting the whole entry",
      "Character caps from config. No silent removal of old entries.",
      "Duplicate detection",
      "Scans for secrets, injection, data exfiltration, and hidden Unicode characters",
      "Optional write approval: staged writes in pending/memory/, managed with /memory pending|approve|reject|approval",
      "Optional background cleanup at a set interval, with digest and notifications",
      "Frozen memory snapshot at session start for stable behavior",
      "/forget <topic> removes entries about a topic",
    ],
    refLink: {
      href: "/reference#commands",
      label: "Memory slash commands in Reference",
    },
  },
  {
    id: "sessions",
    title: "Sessions",
    copy: "Every conversation is saved and easy to find again.",
    bullets: [
      "SQLite database with full-text search (FTS5)",
      "/sessions: list recent sessions or search transcripts",
      "/resume: pick a session from a list or resume by ID",
      "--continue resumes the latest session for the project",
      "--resume <session-id> resumes a specific session",
      "session_search tool lets the agent browse old sessions itself",
      "/fork [turn] copies a conversation up to a turn into a new session",
      "/export [file.md] saves the transcript as Markdown",
    ],
    refLink: {
      href: "/reference#flags",
      label: "Session CLI flags in Reference",
    },
  },
  {
    id: "safety-approvals-undo",
    title: "Safety, approvals, and undo",
    copy: "You stay in control of every change.",
    bullets: [
      "BUILD mode: all tools allowed",
      "PLAN mode: read-only. Toggle with Tab or /mode",
      "Approval levels: suggest, auto-edit, full-auto",
      "Per-tool and per-pattern rules in [permissions]",
      "Writes are limited to the project root",
      "Destructive command guard",
      "Secret redaction",
      "Pre-edit diff preview with choices: yes, no, always, always for this project, reject with feedback",
      "Pressing Enter alone never approves an edit",
      "Shadow-git snapshots for /undo, /redo, /timeline, /fork",
      "Snapshots live in ~/.openagent/snapshots/ and never touch your .git",
    ],
    refLink: {
      href: "/reference#config",
      label: "[permissions] configuration in Reference",
    },
  },
  {
    id: "builtin-tools",
    title: "Built-in tools",
    copy: "Fifteen tools cover reading, searching, editing, running commands, planning, delegation, memory, and history.",
    refLink: {
      href: "/reference#commands",
      label: "Related slash commands in Reference",
    },
  },
  {
    id: "developer-workflow",
    title: "Developer workflow",
    copy: "Small tools that save steps every day.",
    bullets: [
      "@file fuzzy mentions and @file#10-25 line ranges",
      "Subagents: @explore, @plan, @general, plus custom agents in [agents.<name>]",
      "! shell mode runs commands instantly",
      "SKILL.md skills run as /<skill-name>",
      "Layered AGENTS.md files (/init generates one)",
      "Post-edit checks with pyright, ruff, and Python/JSON checks",
      "Custom checkers per file extension in [lsp]",
      "MCP servers over stdio JSON-RPC",
      "Pre-tool and post-tool shell hooks",
      "Automatic context compaction",
      "/thinking toggles reasoning detail",
      "/expand shows the last folded tool output",
    ],
    refLink: {
      href: "/reference#shortcuts",
      label: "Input prefixes and keyboard shortcuts",
    },
  },
  {
    id: "headless-automation",
    title: "Headless and automation",
    copy: "Run OpenAgent from scripts, CI, or other tools.",
    bullets: [
      '-p "prompt" runs one prompt and exits',
      "--format json streams NDJSON events",
      "-m, --mode, --approval, --theme override settings for one run",
      "--debug prints step-by-step logs",
      "Works in pipes and CI (use -p or --format json when there is no interactive terminal)",
    ],
    refLink: {
      href: "/reference#flags",
      label: "All headless CLI flags in Reference",
    },
  },
  {
    id: "reliability-cost",
    title: "Reliability and cost",
    copy: "Slow networks and long tasks are handled for you.",
    bullets: [
      "Request aborts after 30s with no first token",
      "Stream aborts after 60s with no new output",
      "Automatic retries for temporary failures",
      "/cost and /usage show tokens, context use, turns, and estimated cost",
    ],
    refLink: {
      href: "/reference#commands",
      label: "/cost and /usage commands in Reference",
    },
  },
];

export default function FeaturesPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
      <header className="max-w-3xl border-b border-border pb-8">
        <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
          Features
        </h1>
        <p className="mt-3 text-base leading-relaxed text-muted-foreground sm:text-lg">
          Every capability in OpenAgent, from the terminal interface and provider
          registry to persistent memory, safety gates, and headless automation.
        </p>

        <nav aria-label="Feature sections" className="mt-6 flex flex-wrap gap-2">
          {FEATURE_SECTIONS.map((section) => (
            <a
              key={section.id}
              href={`#${section.id}`}
              className="inline-flex min-h-9 items-center rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-link/50 hover:text-link"
            >
              {section.title}
            </a>
          ))}
        </nav>
      </header>

      <div className="mt-10 divide-y divide-border">
        {FEATURE_SECTIONS.map((section) => (
          <section
            key={section.id}
            id={section.id}
            className="scroll-mt-24 py-10 first:pt-2"
          >
            <div className="grid gap-6 lg:grid-cols-[320px_minmax(0,1fr)] lg:gap-12">
              <div className="space-y-3">
                <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                  {section.title}
                </h2>
                <p className="text-sm leading-relaxed text-muted-foreground sm:text-[15px]">
                  {section.copy}
                </p>
                <div className="pt-1">
                  <Link
                    href={section.refLink.href}
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-link hover:underline"
                  >
                    <span>{section.refLink.label}</span>
                    <ArrowRight className="size-3.5" aria-hidden="true" />
                  </Link>
                </div>
              </div>

              <div className="min-w-0">
                {section.id === "builtin-tools" ? (
                  <div className="space-y-4">
                    <div className="overflow-x-auto rounded-xl border border-border bg-card">
                      <table className="w-full border-collapse text-left text-sm">
                        <thead>
                          <tr className="border-b border-border bg-surface-table-head">
                            <th
                              scope="col"
                              className="px-4 py-3 font-semibold text-foreground"
                            >
                              Group
                            </th>
                            <th
                              scope="col"
                              className="px-4 py-3 font-semibold text-foreground"
                            >
                              Tools
                            </th>
                            <th
                              scope="col"
                              className="px-4 py-3 font-semibold text-foreground"
                            >
                              Runs
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {BUILTIN_TOOLS_GROUPS.map((row) => (
                            <tr key={row.group} className="align-top">
                              <td className="px-4 py-3 font-medium text-foreground whitespace-nowrap">
                                {row.group}
                              </td>
                              <td className="px-4 py-3">
                                <div className="flex flex-wrap gap-1.5">
                                  {row.tools.map((tool) => (
                                    <code key={tool}>{tool}</code>
                                  ))}
                                </div>
                              </td>
                              <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">
                                {row.runs}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <ul className="space-y-2 text-sm text-muted-foreground">
                      <li>
                        <code>bash</code> has a timeout and output truncation.
                      </li>
                      <li>
                        <code>todo_list</code> updates the live checklist panel.
                      </li>
                      <li>
                        <code>task</code> starts subagents.
                      </li>
                      <li>All tool arguments are checked with Zod schemas.</li>
                    </ul>
                  </div>
                ) : (
                  <ul className="space-y-2.5 rounded-xl border border-border bg-card p-5 sm:p-6">
                    {section.bullets?.map((bullet) => (
                      <li
                        key={bullet}
                        className="flex items-start gap-2.5 text-sm leading-relaxed text-muted-foreground sm:text-[15px]"
                      >
                        <span
                          className="mt-2 size-1.5 shrink-0 rounded-full bg-primary"
                          aria-hidden="true"
                        />
                        <span>{bullet}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
