import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Callout } from "@/components/site/callout";
import { CodeBlock } from "@/components/site/code-block";
import {
  DocsShell,
  type SidebarGroup,
  type TocItem,
} from "@/components/site/docs-shell";

export const metadata: Metadata = {
  title: "Documentation",
  description:
    "Learn how to start OpenAgent, connect model providers, manage persistent memory, configure safety approvals, and extend with subagents, skills, MCP, and hooks.",
};

const DOCS_SIDEBAR: readonly SidebarGroup[] = [
  {
    title: "Guides",
    links: [
      { href: "#overview", label: "Overview" },
      { href: "#quick-start", label: "Quick start" },
      { href: "#providers", label: "Providers" },
      { href: "#memory", label: "Memory" },
      { href: "#safety", label: "Safety and undo" },
      { href: "#extend", label: "Subagents, skills & MCP" },
      { href: "#headless", label: "Headless mode" },
    ],
  },
  {
    title: "Related pages",
    links: [
      { href: "/reference", label: "Reference" },
      { href: "/install", label: "Install guide" },
      { href: "/troubleshooting", label: "Troubleshooting" },
    ],
  },
];

const DOCS_TOC: readonly TocItem[] = [
  { id: "overview", label: "Overview" },
  { id: "quick-start", label: "Quick start" },
  { id: "providers", label: "Set up a provider" },
  { id: "memory", label: "How memory works" },
  { id: "safety", label: "Modes, approvals, and undo" },
  { id: "extend", label: "Extend OpenAgent" },
  { id: "headless", label: "Use OpenAgent in scripts" },
];

const DOC_CARDS = [
  {
    href: "#quick-start",
    title: "Quick Start",
    description: "Start your first session and learn the basic keys.",
  },
  {
    href: "#providers",
    title: "Providers",
    description: "Connect Gemini, Anthropic, OpenAI, Ollama, and more.",
  },
  {
    href: "#memory",
    title: "Memory",
    description: "See how OpenAgent remembers across sessions.",
  },
  {
    href: "#safety",
    title: "Safety and Undo",
    description: "Modes, approvals, and snapshots.",
  },
  {
    href: "#extend",
    title: "Subagents, Skills, and MCP",
    description: "Extend what OpenAgent can do.",
  },
  {
    href: "/reference",
    title: "Reference",
    description: "Every command, flag, shortcut, and setting.",
  },
] as const;

export default function DocsPage() {
  return (
    <DocsShell
      pageTitle="Documentation"
      pageLead="Learn how to run OpenAgent, connect a provider, use memory, and change the settings."
      sidebarGroups={DOCS_SIDEBAR}
      toc={DOCS_TOC}
      currentPath="/docs"
    >
      {/* 5.1 Docs Hub Cards */}
      <section id="overview" className="scroll-mt-24 space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          {DOC_CARDS.map((card) => (
            <Link
              key={card.title}
              href={card.href}
              className="group rounded-xl border border-border bg-card p-5 transition-colors hover:border-primary/50 hover:bg-accent/50"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-foreground group-hover:text-primary">
                  {card.title}
                </h2>
                <ArrowRight
                  className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary"
                  aria-hidden="true"
                />
              </div>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                {card.description}
              </p>
            </Link>
          ))}
        </div>
      </section>

      {/* 5.2 Quick Start */}
      <section id="quick-start" className="scroll-mt-24 space-y-5">
        <h2 className="text-2xl font-semibold tracking-tight text-foreground">
          Quick start
        </h2>

        <ol className="space-y-5">
          <li className="space-y-2">
            <p className="text-sm leading-relaxed text-foreground sm:text-base">
              <span className="mr-2 font-mono font-semibold text-primary">
                1.
              </span>
              Install OpenAgent or run <code>npx @anirudhmkdev/openagent</code>.
            </p>
          </li>

          <li className="space-y-3">
            <p className="text-sm leading-relaxed text-foreground sm:text-base">
              <span className="mr-2 font-mono font-semibold text-primary">
                2.
              </span>
              Set a key or wait for the first-run wizard. Example for Gemini:
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <CodeBlock
                code='export GEMINI_API_KEY="AIza..."'
                language="bash"
                title="macOS / Linux"
              />
              <CodeBlock
                code='$env:GEMINI_API_KEY = "AIza..."'
                language="powershell"
                title="Windows PowerShell"
              />
            </div>
            <p className="text-sm text-muted-foreground">
              You can also copy <code>.env.example</code> to <code>.env</code>.
            </p>
          </li>

          <li className="space-y-2">
            <p className="text-sm leading-relaxed text-foreground sm:text-base">
              <span className="mr-2 font-mono font-semibold text-primary">
                3.
              </span>
              Start the app:
            </p>
            <CodeBlock code="openagent" language="bash" />
          </li>

          <li>
            <p className="text-sm leading-relaxed text-foreground sm:text-base">
              <span className="mr-2 font-mono font-semibold text-primary">
                4.
              </span>
              Type a request. Example: <code>Explain what this project does.</code>
            </p>
          </li>

          <li>
            <p className="text-sm leading-relaxed text-foreground sm:text-base">
              <span className="mr-2 font-mono font-semibold text-primary">
                5.
              </span>
              Approve or reject edits when asked. Press <kbd>Tab</kbd> to
              switch to PLAN mode when you only want answers.
            </p>
          </li>

          <li>
            <p className="text-sm leading-relaxed text-foreground sm:text-base">
              <span className="mr-2 font-mono font-semibold text-primary">
                6.
              </span>
              Exit with <code>/exit</code>, or press <kbd>Ctrl+C</kbd> twice.
            </p>
          </li>
        </ol>

        <div className="rounded-xl border border-border bg-card p-5">
          <h3 className="text-sm font-semibold text-foreground">Basic keys</h3>
          <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
            <div className="flex items-center justify-between gap-3 border-b border-border/60 pb-2">
              <dt>
                <kbd>Tab</kbd>
              </dt>
              <dd className="text-muted-foreground">Switch BUILD / PLAN</dd>
            </div>
            <div className="flex items-center justify-between gap-3 border-b border-border/60 pb-2">
              <dt>
                <kbd>Ctrl+P</kbd>
              </dt>
              <dd className="text-muted-foreground">Command menu</dd>
            </div>
            <div className="flex items-center justify-between gap-3 border-b border-border/60 pb-2">
              <dt>
                <code>@file</code>
              </dt>
              <dd className="text-muted-foreground">Attach a file</dd>
            </div>
            <div className="flex items-center justify-between gap-3 border-b border-border/60 pb-2">
              <dt>
                <code>!</code>
              </dt>
              <dd className="text-muted-foreground">Shell mode</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt>
                <kbd>Ctrl+C</kbd> once
              </dt>
              <dd className="text-muted-foreground">Stop the current task</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt>
                <kbd>Ctrl+C</kbd> twice
              </dt>
              <dd className="text-muted-foreground">Exit</dd>
            </div>
          </dl>
        </div>
      </section>

      {/* 5.3 Providers */}
      <section id="providers" className="scroll-mt-24 space-y-5">
        <h2 className="text-2xl font-semibold tracking-tight text-foreground">
          Set up a provider
        </h2>
        <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
          Run <code>/provider</code> to add, switch, edit, test, or delete
          providers. OpenAgent supports Gemini, Anthropic, and any
          OpenAI-compatible endpoint. That includes local models and many hosted
          gateways.
        </p>

        <div className="rounded-xl border border-border bg-card p-5">
          <h3 className="text-sm font-semibold text-foreground">
            The wizard covers
          </h3>
          <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
            <li>
              <strong className="text-foreground">Local servers:</strong>{" "}
              Ollama, LM Studio
            </li>
            <li>
              <strong className="text-foreground">First-party APIs:</strong>{" "}
              OpenAI, Anthropic, Gemini, DeepSeek, Mistral, xAI
            </li>
            <li>
              <strong className="text-foreground">Gateways:</strong> OpenRouter,
              Groq, Fireworks, Together, Z.AI, Moonshot, MiniMax, GitHub Models,
              OpenCode Zen, and more
            </li>
          </ul>
        </div>

        <Callout tone="info" title="Credential storage">
          Keys go in <code>~/.openagent/credentials.json</code>. They are never
          written to <code>config.toml</code>. Other settings go in{" "}
          <code>~/.openagent/profiles.json</code>.
        </Callout>

        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-foreground">
            Manual example for Ollama
          </h3>
          <CodeBlock
            code={`provider = "openai"\nmodel = "qwen2.5-coder:14b"\nbase_url = "http://localhost:11434/v1"\napproval = "auto-edit"`}
            language="toml"
            title="~/.openagent/config.toml"
          />
        </div>
      </section>

      {/* 5.4 Memory */}
      <section id="memory" className="scroll-mt-24 space-y-5">
        <h2 className="text-2xl font-semibold tracking-tight text-foreground">
          How memory works
        </h2>
        <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
          OpenAgent keeps three Markdown memory files and one session database.
          It loads a snapshot at session start. It updates memory as you work.
        </p>

        <div className="space-y-3 rounded-xl border border-border bg-card p-5">
          <h3 className="text-sm font-semibold text-foreground">Files</h3>
          <ul className="space-y-2 text-sm text-muted-foreground">
            <li>
              <code>~/.openagent/memory/USER.md</code>: who you are, coding
              style, preferences
            </li>
            <li>
              <code>~/.openagent/memory/MEMORY.md</code>: global facts and
              reusable lessons
            </li>
            <li>
              <code>~/.openagent/projects/&lt;project-hash&gt;/MEMORY.md</code>:
              project stack, commands, decisions, TODOs, Last Session Summary
            </li>
            <li>
              <code>~/.openagent/sessions.db</code>: searchable session history
            </li>
          </ul>
        </div>

        <div className="space-y-3 rounded-xl border border-border bg-card p-5">
          <h3 className="text-sm font-semibold text-foreground">Commands</h3>
          <ul className="space-y-2 text-sm text-muted-foreground">
            <li>
              <code>/memory view|save|edit|delete</code>: inspect or edit memory
            </li>
            <li>
              <code>/memory pending|approve|reject|approval</code>: manage staged
              writes and write approval
            </li>
            <li>
              <code>/forget &lt;topic&gt;</code>: remove entries about a topic
            </li>
            <li>
              <code>/sessions [query]</code>: list or search sessions
            </li>
            <li>
              <code>/resume [id]</code>: resume a session
            </li>
          </ul>
        </div>

        <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
          Memory writes are checked for secrets, injection, data exfiltration,
          and hidden Unicode characters. Optional limits in{" "}
          <code>[memory]</code> keep files small. OpenAgent never removes
          entries silently.
        </p>
      </section>

      {/* 5.5 Safety and Undo */}
      <section id="safety" className="scroll-mt-24 space-y-5">
        <h2 className="text-2xl font-semibold tracking-tight text-foreground">
          Modes, approvals, and undo
        </h2>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-border bg-card p-5">
            <h3 className="text-sm font-semibold text-foreground">Modes</h3>
            <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
              <li>
                <span className="font-mono font-semibold text-mode-build">
                  BUILD
                </span>
                : all tools available
              </li>
              <li>
                <span className="font-mono font-semibold text-mode-plan">
                  PLAN
                </span>
                : read-only, for planning and questions
              </li>
            </ul>
          </div>

          <div className="rounded-xl border border-border bg-card p-5">
            <h3 className="text-sm font-semibold text-foreground">
              Approval levels
            </h3>
            <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
              <li>
                <code>suggest</code>: ask before edits and shell commands
              </li>
              <li>
                <code>auto-edit</code>: allow edits, ask before shell commands
              </li>
              <li>
                <code>full-auto</code>: run without prompts
              </li>
            </ul>
          </div>
        </div>

        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-foreground">
            Permission rules
          </h3>
          <CodeBlock
            code={`[permissions]\n"bash:git status" = "allow"\n"web_fetch" = "ask"`}
            language="toml"
            title="~/.openagent/config.toml"
          />
          <p className="text-sm text-muted-foreground">
            Use <code>/permissions [allow|ask|deny|reset] [rule]</code> to
            change rules in the app.
          </p>
        </div>

        <Callout tone="plan" title="Approval choices">
          Choose between <strong>yes</strong>, <strong>no</strong>,{" "}
          <strong>always</strong>, <strong>always for this project</strong>, or{" "}
          <strong>reject with feedback</strong>. Pressing <kbd>Enter</kbd> alone
          does nothing.
        </Callout>

        <div className="rounded-xl border border-border bg-card p-5">
          <h3 className="text-sm font-semibold text-foreground">Undo</h3>
          <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
            <li>
              <code>/undo</code> and <code>/redo</code> revert or re-apply edit
              snapshots
            </li>
            <li>
              <code>/timeline</code> lists turns and snapshots
            </li>
            <li>
              <code>/fork [turn]</code> branches the conversation
            </li>
            <li>
              Snapshots use a hidden git folder in{" "}
              <code>~/.openagent/snapshots/</code>, separate from your
              project&apos;s <code>.git</code>
            </li>
          </ul>
        </div>
      </section>

      {/* 5.6 Subagents, Skills, MCP, and Hooks */}
      <section id="extend" className="scroll-mt-24 space-y-6">
        <h2 className="text-2xl font-semibold tracking-tight text-foreground">
          Extend OpenAgent
        </h2>

        <div className="space-y-2">
          <h3 className="text-base font-semibold text-foreground">Subagents</h3>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Mention <code>@explore</code>, <code>@plan</code>, or{" "}
            <code>@general</code> to send a task to an isolated subagent. Add
            your own in config, and list agents with <code>/agents</code>:
          </p>
          <CodeBlock
            code={`[agents.reviewer]\ndescription = "Security & bug reviewer"\nprompt = "Focus on edge cases and safety."\nread_only = true`}
            language="toml"
          />
        </div>

        <div className="space-y-2">
          <h3 className="text-base font-semibold text-foreground">Skills</h3>
          <p className="text-sm leading-relaxed text-muted-foreground">
            OpenAgent finds <code>SKILL.md</code> files. Run one with{" "}
            <code>/&lt;skill-name&gt; [args]</code>. List them with{" "}
            <code>/skills</code>.
          </p>
        </div>

        <div className="space-y-2">
          <h3 className="text-base font-semibold text-foreground">MCP</h3>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Connect external tools through stdio JSON-RPC servers. Check
            connections with <code>/mcp</code>:
          </p>
          <CodeBlock
            code={`[mcp_servers.filesystem]\ncommand = "npx"\nargs = ["-y", "@modelcontextprotocol/server-filesystem", "."]`}
            language="toml"
          />
        </div>

        <div className="space-y-2">
          <h3 className="text-base font-semibold text-foreground">Hooks</h3>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Run shell commands before or after tools:
          </p>
          <CodeBlock
            code={`[hooks]\npre_tool = []\npost_tool = []`}
            language="toml"
          />
        </div>

        <div className="space-y-2">
          <h3 className="text-base font-semibold text-foreground">
            Code checks
          </h3>
          <p className="text-sm leading-relaxed text-muted-foreground">
            After edits, OpenAgent can run checks. Built-in checks cover
            pyright, ruff, and Python/JSON. Add your own per extension:
          </p>
          <CodeBlock
            code={`[lsp]\n".py" = "pyright --outputjson"`}
            language="toml"
          />
        </div>

        <div className="space-y-2">
          <h3 className="text-base font-semibold text-foreground">
            Project rules
          </h3>
          <p className="text-sm leading-relaxed text-muted-foreground">
            OpenAgent reads layered <code>AGENTS.md</code> files. Run{" "}
            <code>/init</code> to scan the repo and generate one.
          </p>
        </div>
      </section>

      {/* 5.7 Headless Mode */}
      <section id="headless" className="scroll-mt-24 space-y-4">
        <h2 className="text-2xl font-semibold tracking-tight text-foreground">
          Use OpenAgent in scripts
        </h2>
        <CodeBlock
          code={`openagent -p "Explain src/cli.tsx"\nopenagent -p "hi" --format json\nopenagent --continue\nopenagent --resume <session-id>`}
          language="bash"
        />
        <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
          <code>-p</code> runs one prompt and exits. <code>--format json</code>{" "}
          prints one JSON event per line (NDJSON). Use these modes in pipes and
          CI, where there is no interactive terminal.
        </p>
      </section>
    </DocsShell>
  );
}
