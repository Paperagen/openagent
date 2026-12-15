"use client";

import { useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowRight, Check, Database, ShieldAlert } from "lucide-react";
import { cn } from "cn";

interface MemoryLayer {
  id: string;
  label: string;
  path: string;
  summary: string;
  sampleTitle: string;
  sampleBody: string;
}

const MEMORY_LAYERS: readonly MemoryLayer[] = [
  {
    id: "user",
    label: "USER.md",
    path: "~/.openagent/memory/USER.md",
    summary: "Your coding style, formatting rules, and workflow preferences.",
    sampleTitle: "Personal preferences snapshot",
    sampleBody: `- Prefer TypeScript strict mode with no any casts
- Use vitest and concise error messages
- Run typecheck before test suites`,
  },
  {
    id: "global",
    label: "Global MEMORY.md",
    path: "~/.openagent/memory/MEMORY.md",
    summary: "Reusable engineering facts and lessons across repositories.",
    sampleTitle: "Cross-project lessons",
    sampleBody: `- Windows PowerShell 5.1 does not support && chaining
- Run npm run build:bin after npm run build (tsup cleans dist/)
- Base UI buttons use render prop instead of asChild`,
  },
  {
    id: "project",
    label: "Project MEMORY.md",
    path: "~/.openagent/projects/<hash>/MEMORY.md",
    summary:
      "Per-project stack, commands, decisions, TODOs, and Last Session Summary.",
    sampleTitle: "Project facts + Last Session Summary",
    sampleBody: `Stack: TypeScript, React 19, Ink 8, better-sqlite3
Commands: npm run typecheck | npm test | npm run build
Last Session Summary: Verified /provider wizard state machine`,
  },
  {
    id: "sessions",
    label: "sessions.db (FTS5)",
    path: "~/.openagent/sessions.db",
    summary:
      "Searchable SQLite transcript database queried via /sessions and session_search.",
    sampleTitle: "Full-text session recall",
    sampleBody: `> /sessions provider wizard
#14  2026-12-14  Added GET /models discovery to ProviderWizard
#09  2026-12-12  Fixed split diff wrapping at >120 columns`,
  },
];

const MEMORY_GUARDS = [
  "Memory writes can wait for your approval in pending/memory/",
  "Secrets, prompt injection, exfiltration, and hidden Unicode are scanned before saving",
  "Hard character caps from [memory] prevent silent eviction of old entries",
] as const;

export function MemoryInspector() {
  const [selectedId, setSelectedId] = useState<string>("user");
  const shouldReduceMotion = useReducedMotion();
  const active =
    MEMORY_LAYERS.find((item) => item.id === selectedId) ?? MEMORY_LAYERS[0]!;

  return (
    <section className="bg-drafting-grid border-b border-border">
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
        <div className="grid gap-10 lg:grid-cols-[0.95fr_1.15fr] lg:items-start lg:gap-12">
          <div className="space-y-5">
            <h2 className="text-3xl font-semibold tracking-[-0.03em] text-foreground sm:text-4xl">
              Memory that survives the next session.
            </h2>
            <p className="text-base leading-relaxed text-muted-foreground">
              Most agents forget you when you close the window. OpenAgent keeps
              three memory files: who you are, global lessons, and per-project
              facts. It also saves every session to a searchable local database.
            </p>

            <ul className="space-y-3 pt-1">
              {MEMORY_GUARDS.map((guard) => (
                <li
                  key={guard}
                  className="flex items-start gap-2.5 text-sm leading-relaxed text-foreground"
                >
                  <Check
                    className="mt-0.5 size-4 shrink-0 text-mode-build"
                    aria-hidden="true"
                  />
                  <span>{guard}</span>
                </li>
              ))}
            </ul>

            <div className="pt-1">
              <Link
                href="/docs#memory"
                className="inline-flex min-h-10 items-center gap-1.5 font-mono text-sm font-semibold text-link transition-colors hover:text-foreground"
              >
                <span>Read the memory guide</span>
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </div>
          </div>

          <div className="min-w-0 rounded-xl border border-border bg-card p-4 sm:p-5">
            {/* Layer selector tabs */}
            <div
              role="tablist"
              aria-label="OpenAgent memory stores"
              className="grid grid-cols-2 gap-1.5 rounded-lg border border-border bg-surface-elevated p-1 sm:grid-cols-4"
            >
              {MEMORY_LAYERS.map((layer) => {
                const isSelected = layer.id === selectedId;
                return (
                  <button
                    key={layer.id}
                    type="button"
                    role="tab"
                    id={`mem-tab-${layer.id}`}
                    aria-selected={isSelected}
                    aria-controls={`mem-panel-${layer.id}`}
                    onClick={() => setSelectedId(layer.id)}
                    className={cn(
                      "relative min-h-10 cursor-pointer rounded-md px-2.5 py-1.5 text-left font-mono text-xs font-medium transition-colors",
                      isSelected
                        ? "text-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {isSelected ? (
                      <motion.span
                        layoutId="memory-layer-tab"
                        transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                        className="absolute inset-0 rounded-md border border-link/40 bg-card shadow-xs"
                        aria-hidden="true"
                      />
                    ) : null}
                    <span className="relative z-10 block truncate">
                      {layer.label}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Active layer inspector panel */}
            <AnimatePresence mode="wait">
              <motion.div
                key={active.id}
                role="tabpanel"
                id={`mem-panel-${active.id}`}
                aria-labelledby={`mem-tab-${active.id}`}
                initial={shouldReduceMotion ? false : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={shouldReduceMotion ? undefined : { opacity: 0, y: -4 }}
                transition={{ duration: 0.18, ease: "easeOut" }}
                className="mt-4 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                  <div className="flex items-center gap-2 font-mono text-xs text-link">
                    <Database className="size-3.5 shrink-0" aria-hidden="true" />
                    <span className="break-all">{active.path}</span>
                  </div>
                  <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-mode-build">
                    <ShieldAlert className="size-3" aria-hidden="true" />
                    <span>Scanned on write</span>
                  </span>
                </div>

                <p className="text-sm leading-relaxed text-muted-foreground">
                  {active.summary}
                </p>

                <div className="terminal-dark overflow-hidden rounded-lg border border-border bg-[#0d0d0d]">
                  <div className="border-b border-border bg-[#121212] px-3.5 py-2 font-mono text-[11px] text-muted-foreground">
                    {active.sampleTitle}
                  </div>
                  <pre className="overflow-x-auto p-4 font-mono text-xs leading-relaxed text-[#f4f4f6] sm:text-[13px]">
                    <code>{active.sampleBody}</code>
                  </pre>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>
                    Commands: <code>/memory</code> · <code>/forget</code> ·{" "}
                    <code>/sessions</code> · <code>/resume</code>
                  </span>
                  <span className="font-mono text-[11px] text-link">
                    Frozen snapshot at start
                  </span>
                </div>
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </div>
    </section>
  );
}
