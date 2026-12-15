import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Database,
  FileSearch,
  History,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { CodeBlock } from "@/components/site/code-block";
import { HeroVideo } from "@/components/site/hero-video";
import { ModeSafetyPreview } from "@/components/site/mode-safety-preview";
import { SITE_LINKS } from "@/lib/site-data";
import { cn } from "cn";

const WHAT_IT_DOES = [
  {
    title: "Reads your code.",
    description:
      "Searches files, greps code, and fetches web pages. Read-only tools run in parallel.",
    icon: FileSearch,
  },
  {
    title: "Edits safely.",
    description:
      "Shows a diff before every change. Asks for approval. Keeps a snapshot so you can undo.",
    icon: ShieldCheck,
  },
  {
    title: "Runs commands.",
    description:
      "Executes shell commands with timeouts and output limits. You can also run !command yourself.",
    icon: Terminal,
  },
  {
    title: "Remembers.",
    description:
      "Keeps your style, project facts, and session history across restarts.",
    icon: History,
  },
] as const;

const MEMORY_LAYERS = [
  {
    file: "~/.openagent/memory/USER.md",
    title: "USER.md",
    detail: "Your coding style and preferences.",
  },
  {
    file: "~/.openagent/memory/MEMORY.md",
    title: "MEMORY.md",
    detail: "Reusable facts and lessons.",
  },
  {
    file: "~/.openagent/projects/<hash>/MEMORY.md",
    title: "Project MEMORY.md",
    detail: "Stack, commands, decisions, TODOs, and the last session summary.",
  },
  {
    file: "~/.openagent/sessions.db",
    title: "SQLite FTS5 sessions",
    detail: "Searchable session history with full-text search.",
  },
] as const;

const MEMORY_GUARDS = [
  "Memory writes can wait for your approval",
  "Secrets and prompt injection are scanned before memory is saved",
] as const;

const SAFETY_ITEMS = [
  "BUILD mode for full work. PLAN mode is read-only. Toggle with Tab.",
  "Three approval levels: suggest, auto-edit, full-auto.",
  "File writes stay inside the project folder.",
  "Dangerous shell commands are blocked.",
  "Secret redaction in tool output.",
  "Shadow-git undo: /undo, /redo, /timeline, /fork. It never touches your real .git folder.",
] as const;

const PROVIDER_GROUPS = [
  {
    name: "Cloud",
    providers: ["Gemini", "Anthropic", "OpenAI", "DeepSeek", "Mistral", "xAI"],
  },
  {
    name: "Gateways",
    providers: [
      "OpenRouter",
      "Groq",
      "Fireworks",
      "Together",
      "Z.AI",
      "Moonshot",
      "MiniMax",
      "GitHub Models",
      "OpenCode Zen",
    ],
  },
  {
    name: "Local",
    providers: ["Ollama", "LM Studio"],
  },
] as const;

const TERMINAL_FEATURES = [
  {
    title: "Side-by-side diffs on wide terminals",
    detail:
      "Switches automatically from unified diffs to split diffs above 120 columns.",
  },
  {
    title: "Live todo checklist",
    detail:
      "Tracks multi-step agent tasks inline without cluttering scrollback history.",
  },
  {
    title: "Markdown with syntax highlighting",
    detail:
      "Renders structured prose, tables, and highlighted code blocks directly in the terminal.",
  },
  {
    title: "Three themes: nord, dark, light",
    detail:
      "Calibrated contrast pairs across Polar Night, dark, and daylight terminals.",
  },
  {
    title: "No-color, ASCII, and reduced-motion modes",
    detail:
      "Honors NO_COLOR=1, OPENAGENT_ASCII=1, and OPENAGENT_REDUCED_MOTION=1.",
  },
  {
    title: "Headless mode with -p and JSON output",
    detail:
      "Stream NDJSON events with --format json for scripts, pipes, and CI.",
  },
] as const;

export default function HomePage() {
  return (
    <div>
      {/* 2.1 Hero */}
      <section className="border-b border-border bg-[#11161f]">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-14 sm:px-6 md:py-20 lg:grid-cols-[1.05fr_1.15fr] lg:items-center lg:gap-12 lg:px-8">
          <div className="min-w-0 space-y-6">
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant="outline"
                className="border-primary/40 bg-primary/10 font-mono text-[11px] text-primary"
              >
                Open source · MIT
              </Badge>
              <Badge
                variant="outline"
                className="border-border bg-card font-mono text-[11px] text-muted-foreground"
              >
                Node.js 22+ or single binary
              </Badge>
            </div>

            <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-5xl sm:leading-[1.08]">
              Your terminal, with a coding agent that remembers.
            </h1>

            <p className="max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
              OpenAgent is an open-source AI coding agent. It reads, searches,
              edits, and runs code from your terminal. It remembers your
              preferences, your projects, and past sessions.
            </p>

            <div className="flex flex-wrap items-center gap-3">
              <Link
                href="/install"
                className={cn(
                  buttonVariants({ size: "lg" }),
                  "min-h-11 gap-2 px-5 font-semibold"
                )}
              >
                <span>Get Started</span>
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
              <a
                href={SITE_LINKS.github}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(
                  buttonVariants({ variant: "outline", size: "lg" }),
                  "min-h-11 gap-1.5 px-5 font-medium"
                )}
              >
                <span>View on GitHub</span>
                <ArrowUpRight className="size-4" aria-hidden="true" />
              </a>
            </div>

            <CodeBlock
              code="npx @anirudhmkdev/openagent"
              language="bash"
              title="Run without installing"
            />

            <p className="text-xs leading-relaxed text-muted-foreground">
              Open source · MIT License · Runs on Node.js 22+ or as a single
              binary · Works with Gemini, Anthropic, OpenAI, Ollama,
              OpenRouter, and more
            </p>
          </div>

          <div className="min-w-0">
            <HeroVideo />
          </div>
        </div>
      </section>

      {/* 2.2 What It Does */}
      <section className="border-b border-border bg-[#131924]">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
          <div className="max-w-2xl">
            <h2 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              One agent for the whole coding loop.
            </h2>
          </div>

          <div className="mt-8 grid gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-2">
            {WHAT_IT_DOES.map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.title} className="bg-card p-6 sm:p-7">
                  <div className="flex items-center gap-3">
                    <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-[#11161f] text-primary">
                      <Icon className="size-4" aria-hidden="true" />
                    </div>
                    <h3 className="text-lg font-semibold text-foreground">
                      {item.title}
                    </h3>
                  </div>
                  <p className="mt-3 text-sm leading-relaxed text-muted-foreground sm:text-[15px]">
                    {item.description}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 2.3 Memory */}
      <section className="border-b border-border bg-[#11161f]">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-16 sm:px-6 lg:grid-cols-[1fr_1.1fr] lg:items-start lg:gap-12 lg:px-8 lg:py-20">
          <div className="space-y-5">
            <h2 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              Memory that survives the next session.
            </h2>
            <p className="text-base leading-relaxed text-muted-foreground">
              Most agents forget you when you close the window. OpenAgent keeps
              three memory files: who you are, global lessons, and per-project
              facts. It also saves every session to a searchable local database.
            </p>

            <ul className="space-y-2.5 pt-1">
              {MEMORY_GUARDS.map((guard) => (
                <li
                  key={guard}
                  className="flex items-start gap-2.5 text-sm text-foreground"
                >
                  <Check
                    className="mt-0.5 size-4 shrink-0 text-mode-build"
                    aria-hidden="true"
                  />
                  <span>{guard}</span>
                </li>
              ))}
            </ul>

            <div className="pt-2">
              <Link
                href="/docs#memory"
                className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
              >
                <span>Read the memory guide</span>
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </div>
          </div>

          <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
            {MEMORY_LAYERS.map((layer) => (
              <div
                key={layer.title}
                className="flex flex-col gap-1.5 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-5"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    <Database
                      className="size-3.5 shrink-0 text-primary"
                      aria-hidden="true"
                    />
                    <span className="text-sm font-semibold text-foreground">
                      {layer.title}
                    </span>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {layer.detail}
                  </p>
                </div>
                <code className="shrink-0 self-start text-xs sm:self-center">
                  {layer.file}
                </code>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 2.4 Safety */}
      <section className="border-b border-border bg-[#131924]">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-16 sm:px-6 lg:grid-cols-[1.05fr_1fr] lg:items-start lg:gap-12 lg:px-8 lg:py-20">
          <div className="space-y-5">
            <h2 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              Built for real codebases.
            </h2>

            <ul className="space-y-3">
              {SAFETY_ITEMS.map((item) => (
                <li
                  key={item}
                  className="flex items-start gap-2.5 text-sm leading-relaxed text-muted-foreground sm:text-[15px]"
                >
                  <Check
                    className="mt-1 size-4 shrink-0 text-mode-build"
                    aria-hidden="true"
                  />
                  <span>{item}</span>
                </li>
              ))}
            </ul>

            <div className="pt-2">
              <Link
                href="/docs#safety"
                className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
              >
                <span>See modes, approvals, and undo</span>
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </div>
          </div>

          <ModeSafetyPreview />
        </div>
      </section>

      {/* 2.5 Providers */}
      <section className="border-b border-border bg-[#11161f]">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
          <div className="max-w-2xl space-y-3">
            <h2 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              Use the model you already pay for.
            </h2>
            <p className="text-base leading-relaxed text-muted-foreground">
              Pick a provider on first run, or run <code>/provider</code> at
              any time. Keys are stored in a separate file, never in your main
              config.
            </p>
          </div>

          <div className="mt-8 grid gap-6 md:grid-cols-3">
            {PROVIDER_GROUPS.map((group) => (
              <div
                key={group.name}
                className="rounded-xl border border-border bg-card p-5"
              >
                <h3 className="text-sm font-semibold text-foreground">
                  {group.name}
                </h3>
                <ul className="mt-4 flex flex-wrap gap-2">
                  {group.providers.map((provider) => (
                    <li key={provider}>
                      <span className="inline-flex items-center rounded-md border border-border bg-[#11161f] px-2.5 py-1 text-xs font-medium text-foreground">
                        {provider}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>

          <div className="mt-6">
            <Link
              href="/docs#providers"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
            >
              <span>Configure a provider</span>
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      {/* 2.6 Terminal Experience */}
      <section className="border-b border-border bg-[#131924]">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <h2 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              A terminal UI that stays out of your way.
            </h2>
            <Link
              href="/features"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
            >
              <span>Explore all features</span>
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </div>

          <dl className="mt-8 grid gap-x-8 gap-y-6 border-t border-border pt-8 sm:grid-cols-2 lg:grid-cols-3">
            {TERMINAL_FEATURES.map((item) => (
              <div key={item.title} className="space-y-1.5">
                <dt className="text-base font-semibold text-foreground">
                  {item.title}
                </dt>
                <dd className="text-sm leading-relaxed text-muted-foreground">
                  {item.detail}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* 2.7 Get Started Strip */}
      <section className="bg-[#11161f]">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
          <div className="flex flex-col justify-between gap-6 rounded-2xl border border-border bg-card p-6 sm:p-8 lg:flex-row lg:items-center">
            <div className="space-y-2">
              <h2 className="text-2xl font-semibold tracking-tight text-foreground">
                Ready in one command.
              </h2>
              <p className="text-sm text-muted-foreground">
                Requires Node.js 22+ and git, or download the standalone binary.
              </p>
            </div>

            <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center">
              <CodeBlock
                code="npx @anirudhmkdev/openagent"
                language="bash"
                className="sm:min-w-80"
              />
              <Link
                href="/install"
                className={cn(
                  buttonVariants({ size: "lg" }),
                  "min-h-11 shrink-0 gap-2 px-5 font-semibold"
                )}
              >
                <span>Full install guide</span>
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
