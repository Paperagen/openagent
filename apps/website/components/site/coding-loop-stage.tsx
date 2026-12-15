"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  Check,
  FileSearch,
  History,
  Play,
  RotateCcw,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { cn } from "cn";

type StageId = "read" | "edit" | "run" | "remember";

const STAGES = [
  {
    id: "read" as const,
    title: "Reads your code.",
    description:
      "Searches files, greps code, and fetches web pages. Read-only tools run in parallel.",
    icon: FileSearch,
  },
  {
    id: "edit" as const,
    title: "Edits safely.",
    description:
      "Shows a diff before every change. Asks for approval. Keeps a snapshot so you can undo.",
    icon: ShieldCheck,
  },
  {
    id: "run" as const,
    title: "Runs commands.",
    description:
      "Executes shell commands with timeouts and output limits. You can also run !command yourself.",
    icon: Terminal,
  },
  {
    id: "remember" as const,
    title: "Remembers.",
    description:
      "Keeps your style, project facts, and session history across restarts.",
    icon: History,
  },
] as const;

const PARALLEL_CALLS = [
  { tool: "read_file", target: "src/agent.ts#1-90", ms: "14ms", delay: 0 },
  { tool: "grep", target: '"loadMemory"', ms: "19ms", delay: 0.04 },
  { tool: "glob", target: "src/providers/*.ts", ms: "11ms", delay: 0.08 },
  { tool: "web_fetch", target: "docs reference", ms: "84ms", delay: 0.12 },
] as const;

type DiffDecision = "pending" | "approved" | "rejected";

export function CodingLoopStage() {
  const [activeStage, setActiveStage] = useState<StageId>("read");
  const [traceRun, setTraceRun] = useState(0);
  const [diffDecision, setDiffDecision] = useState<DiffDecision>("pending");
  const [shellRan, setShellRan] = useState(false);

  const shouldReduceMotion = useReducedMotion();
  const stageRefs = useRef<Record<StageId, HTMLElement | null>>({
    read: null,
    edit: null,
    run: null,
    remember: null,
  });

  useEffect(() => {
    const entriesMap = new Map<StageId, boolean>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = entry.target.getAttribute("data-stage-id") as StageId | null;
          if (id) entriesMap.set(id, entry.isIntersecting);
        }
        const firstVisible = STAGES.find((s) => entriesMap.get(s.id));
        if (firstVisible) {
          setActiveStage(firstVisible.id);
        }
      },
      { rootMargin: "-25% 0px -45% 0px", threshold: 0.1 }
    );

    for (const stage of STAGES) {
      const el = stageRefs.current[stage.id];
      if (el) observer.observe(el);
    }

    return () => observer.disconnect();
  }, []);

  function jumpToStage(id: StageId) {
    setActiveStage(id);
    const el = stageRefs.current[id];
    if (el) {
      el.scrollIntoView({
        behavior: shouldReduceMotion ? "auto" : "smooth",
        block: "center",
      });
    }
  }

  return (
    <section className="bg-drafting-alt border-b border-border">
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
        <div className="grid gap-10 lg:grid-cols-[0.82fr_1.18fr] lg:items-start lg:gap-14">
          {/* Left Sticky Capability Rail */}
          <div className="lg:sticky lg:top-24">
            <h2 className="text-3xl font-semibold tracking-[-0.03em] text-foreground sm:text-4xl">
              One agent for the whole coding loop.
            </h2>
            <p className="mt-3 max-w-md text-base leading-relaxed text-muted-foreground">
              Parallel exploration, diff-gated writes, bounded shell runs, and
              persistent recall work together inside one terminal session.
            </p>

            <nav
              aria-label="Coding loop stages"
              className="mt-8 space-y-2"
            >
              {STAGES.map((stage) => {
                const active = activeStage === stage.id;
                const Icon = stage.icon;
                return (
                  <button
                    key={stage.id}
                    type="button"
                    onClick={() => jumpToStage(stage.id)}
                    aria-current={active ? "step" : undefined}
                    className={cn(
                      "relative flex w-full cursor-pointer items-start gap-3.5 rounded-xl border p-3.5 text-left transition-colors",
                      active
                        ? "border-link/50 bg-card shadow-xs"
                        : "border-border bg-card/70 hover:border-input hover:bg-card"
                    )}
                  >
                    {active ? (
                      <motion.span
                        layoutId="coding-loop-rail"
                        transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                        className="pointer-events-none absolute inset-0 rounded-xl border-2 border-link"
                        aria-hidden="true"
                      />
                    ) : null}

                    <span
                      className={cn(
                        "relative z-10 mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border transition-colors",
                        active
                          ? "border-link/35 bg-[var(--surface-badge-tint)] text-link"
                          : "border-border bg-surface-elevated text-muted-foreground"
                      )}
                    >
                      <Icon className="size-4" aria-hidden="true" />
                    </span>

                    <span className="relative z-10 min-w-0">
                      <span
                        className={cn(
                          "block text-base font-semibold",
                          active ? "text-foreground" : "text-secondary-foreground"
                        )}
                      >
                        {stage.title}
                      </span>
                      <span className="mt-1 block text-sm leading-relaxed text-muted-foreground">
                        {stage.description}
                      </span>
                    </span>
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Right Interactive Instrument Vignettes */}
          <div className="min-w-0 space-y-6">
            {/* Stage 1: Parallel Reads */}
            <article
              ref={(el) => {
                stageRefs.current.read = el;
              }}
              data-stage-id="read"
              className="rounded-xl border border-border bg-card p-5 shadow-xs sm:p-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
                <div>
                  <h3 className="text-lg font-semibold text-foreground">
                    Reads your code.
                  </h3>
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    <code>read_file</code>, <code>list_dir</code>,{" "}
                    <code>glob</code>, <code>grep</code>, and{" "}
                    <code>web_fetch</code> dispatch concurrently.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setTraceRun((n) => n + 1)}
                  className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-surface-elevated px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-link hover:bg-accent"
                >
                  <RotateCcw className="size-3.5" aria-hidden="true" />
                  <span>Replay parallel trace</span>
                </button>
              </div>

              <div key={traceRun} className="mt-4 space-y-2.5 font-mono text-xs">
                {PARALLEL_CALLS.map((call) => (
                  <motion.div
                    key={call.tool}
                    initial={
                      shouldReduceMotion ? false : { opacity: 0.4, x: -8 }
                    }
                    animate={{ opacity: 1, x: 0 }}
                    transition={{
                      duration: 0.28,
                      delay: call.delay,
                      ease: [0.16, 1, 0.3, 1],
                    }}
                    className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted px-3 py-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="size-2 shrink-0 rounded-full bg-link" />
                      <span className="font-semibold text-foreground">
                        {call.tool}
                      </span>
                      <span className="truncate text-muted-foreground">
                        {call.target}
                      </span>
                    </div>
                    <span className="shrink-0 text-link tabular-nums">
                      parallel · {call.ms}
                    </span>
                  </motion.div>
                ))}
              </div>
            </article>

            {/* Stage 2: Edits Safely */}
            <article
              ref={(el) => {
                stageRefs.current.edit = el;
              }}
              data-stage-id="edit"
              className="rounded-xl border border-border bg-card p-5 shadow-xs sm:p-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
                <div>
                  <h3 className="text-lg font-semibold text-foreground">
                    Edits safely.
                  </h3>
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    Pre-edit diff preview + explicit approval + shadow-git
                    snapshot. Bare <kbd>Enter</kbd> never approves.
                  </p>
                </div>
                <span className="rounded-md border border-border bg-surface-elevated px-2.5 py-1 font-mono text-[11px] font-medium text-muted-foreground">
                  edit_file · src/safety.ts
                </span>
              </div>

              <div className="mt-4 overflow-hidden rounded-lg border border-border font-mono text-xs">
                <div className="flex items-center justify-between border-b border-border bg-surface-elevated px-3 py-2 text-muted-foreground">
                  <span>Unified diff preview</span>
                  <span>~/.openagent/snapshots/</span>
                </div>
                <div className="divide-y divide-border/70 bg-card leading-relaxed">
                  <div className="flex gap-3 px-3 py-1.5 text-muted-foreground">
                    <span className="w-11 shrink-0 whitespace-nowrap select-none tabular-nums">
                      42
                    </span>
                    <span className="min-w-0 overflow-x-auto">
                      const root = path.resolve(projectRoot);
                    </span>
                  </div>
                  <div className="flex gap-3 bg-[var(--diff-del-bg)] px-3 py-1.5 text-[var(--diff-del-fg)]">
                    <span className="w-11 shrink-0 whitespace-nowrap font-semibold select-none tabular-nums">
                      43 -
                    </span>
                    <span className="min-w-0 overflow-x-auto">
                      return fs.writeFileSync(targetPath, content);
                    </span>
                  </div>
                  <div className="flex gap-3 bg-[var(--diff-add-bg)] px-3 py-1.5 text-[var(--diff-add-fg)]">
                    <span className="w-11 shrink-0 whitespace-nowrap font-semibold select-none tabular-nums">
                      43 +
                    </span>
                    <span className="min-w-0 overflow-x-auto">
                      assertInsideProjectRoot(targetPath, root);
                    </span>
                  </div>
                  <div className="flex gap-3 bg-[var(--diff-add-bg)] px-3 py-1.5 text-[var(--diff-add-fg)]">
                    <span className="w-11 shrink-0 whitespace-nowrap font-semibold select-none tabular-nums">
                      44 +
                    </span>
                    <span className="min-w-0 overflow-x-auto">
                      return writeWithSnapshot(targetPath, content);
                    </span>
                  </div>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setDiffDecision("approved")}
                    className={cn(
                      "inline-flex min-h-9 cursor-pointer items-center rounded-md border px-3 py-1 font-mono text-xs font-semibold transition-colors",
                      diffDecision === "approved"
                        ? "border-mode-build bg-[var(--diff-add-bg)] text-[var(--diff-add-fg)]"
                        : "border-border bg-surface-elevated text-foreground hover:bg-accent"
                    )}
                  >
                    [y]es
                  </button>
                  <button
                    type="button"
                    onClick={() => setDiffDecision("rejected")}
                    className={cn(
                      "inline-flex min-h-9 cursor-pointer items-center rounded-md border px-3 py-1 font-mono text-xs font-semibold transition-colors",
                      diffDecision === "rejected"
                        ? "border-mode-error bg-[var(--diff-del-bg)] text-[var(--diff-del-fg)]"
                        : "border-border bg-surface-elevated text-foreground hover:bg-accent"
                    )}
                  >
                    [r]eject with feedback
                  </button>
                  {diffDecision !== "pending" ? (
                    <button
                      type="button"
                      onClick={() => setDiffDecision("pending")}
                      className="inline-flex min-h-9 cursor-pointer items-center rounded-md px-2.5 py-1 text-xs font-medium text-muted-foreground hover:text-foreground"
                    >
                      Reset
                    </button>
                  ) : null}
                </div>

                <AnimatePresence mode="wait">
                  <motion.span
                    key={diffDecision}
                    initial={shouldReduceMotion ? false : { opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={shouldReduceMotion ? undefined : { opacity: 0, y: -4 }}
                    transition={{ duration: 0.16 }}
                    className={cn(
                      "font-mono text-xs font-medium",
                      diffDecision === "approved"
                        ? "text-mode-build"
                        : diffDecision === "rejected"
                          ? "text-mode-error"
                          : "text-muted-foreground"
                    )}
                  >
                    {diffDecision === "approved"
                      ? "Snapshot saved · /undo ready"
                      : diffDecision === "rejected"
                        ? "Edit blocked · awaiting instruction"
                        : "Waiting for explicit choice"}
                  </motion.span>
                </AnimatePresence>
              </div>
            </article>

            {/* Stage 3: Runs Commands */}
            <article
              ref={(el) => {
                stageRefs.current.run = el;
              }}
              data-stage-id="run"
              className="rounded-xl border border-border bg-card p-5 shadow-xs sm:p-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
                <div>
                  <h3 className="text-lg font-semibold text-foreground">
                    Runs commands.
                  </h3>
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    Sequential <code>bash</code> tool with timeouts, output
                    truncation, dangerous-command guard, and secret redaction.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShellRan((prev) => !prev)}
                  className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-surface-elevated px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-mode-shell hover:bg-accent"
                >
                  <Play className="size-3.5 text-mode-shell" aria-hidden="true" />
                  <span>{shellRan ? "Reset output" : "Simulate !npm test"}</span>
                </button>
              </div>

              <div className="terminal-dark mt-4 rounded-lg border border-border bg-[#0d0d0d] p-4 font-mono text-xs text-[#f4f4f6]">
                <p className="text-[#ff8f5c]">SHELL · !npm test</p>
                <p className="mt-2 text-[#59d499]">
                  ✓ 15 test files · 99 tests passed (mock LLM + Ink TUI)
                </p>
                {shellRan ? (
                  <motion.div
                    initial={shouldReduceMotion ? false : { opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.2 }}
                    className="mt-2 space-y-1 border-t border-white/10 pt-2 text-[#9c9c9d]"
                  >
                    <p>
                      [secret-guard] GEMINI_API_KEY=&quot;***redacted***&quot;
                    </p>
                    <p>
                      [safety-gate] destructive pattern check passed · exit 0
                    </p>
                  </motion.div>
                ) : null}
              </div>
            </article>

            {/* Stage 4: Remembers */}
            <article
              ref={(el) => {
                stageRefs.current.remember = el;
              }}
              data-stage-id="remember"
              className="rounded-xl border border-border bg-card p-5 shadow-xs sm:p-6"
            >
              <div className="border-b border-border pb-4">
                <h3 className="text-lg font-semibold text-foreground">
                  Remembers.
                </h3>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  Session-start frozen snapshot loads preferences, reusable
                  lessons, and your Last Session Summary.
                </p>
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                {[
                  {
                    file: "USER.md",
                    note: "Style & preferences",
                  },
                  {
                    file: "MEMORY.md",
                    note: "Global reusable facts",
                  },
                  {
                    file: "sessions.db",
                    note: "SQLite + FTS5 recall",
                  },
                ].map((item) => (
                  <div
                    key={item.file}
                    className="rounded-lg border border-border bg-muted p-3"
                  >
                    <div className="flex items-center gap-1.5 font-mono text-xs font-semibold text-foreground">
                      <Check
                        className="size-3.5 text-mode-build"
                        aria-hidden="true"
                      />
                      <span>{item.file}</span>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {item.note}
                    </p>
                  </div>
                ))}
              </div>
            </article>
          </div>
        </div>
      </div>
    </section>
  );
}
