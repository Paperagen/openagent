"use client";

import { useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowRight, GitBranch, RotateCcw, RotateCw } from "lucide-react";
import { cn } from "cn";
import { ModeSafetyPreview } from "@/components/site/mode-safety-preview";

interface SnapshotNode {
  id: number;
  label: string;
  action: string;
  fileState: string;
}

const SNAPSHOTS: readonly SnapshotNode[] = [
  {
    id: 0,
    label: "Base",
    action: "Session start · clean working tree",
    fileState: "src/safety.ts (HEAD)",
  },
  {
    id: 1,
    label: "Turn 1",
    action: "edit_file src/safety.ts · path containment guard",
    fileState: "src/safety.ts (+14 / -3)",
  },
  {
    id: 2,
    label: "Turn 2",
    action: "edit_file src/tools.ts · redaction check",
    fileState: "src/tools.ts (+9 / -2) · post-edit lint ok",
  },
];

const SAFETY_CAPABILITIES: readonly { title: string; detail: string }[] = [
  {
    title: "Three explicit modes",
    detail:
      "BUILD enables edits and commands, Tab switches to read-only PLAN, and ! enters direct SHELL.",
  },
  {
    title: "Approval presets + diff previews",
    detail:
      "Choose suggest, auto-edit, or full-auto, with [y]es / [n]o / [a]lways / [p]roject / [r]eject and no bare Enter approval.",
  },
  {
    title: "Path containment & command guards",
    detail:
      "Blocks escapes outside your project root, flags destructive shell patterns, and redacts secrets from tool output.",
  },
  {
    title: "Shadow-git snapshots",
    detail:
      "Captures automatic checkpoints in ~/.openagent/snapshots/ so /undo, /redo, /timeline, and /fork never touch your git history.",
  },
  {
    title: "Post-edit verification",
    detail:
      "Runs configured linters or typecheckers after edits before handing control back to the model.",
  },
  {
    title: "Per-directory permissions",
    detail:
      "Lock down sensitive folders or shell commands using [permissions] rules in .openagent/config.toml.",
  },
];

export function SafetyShadowSection() {
  const shouldReduceMotion = useReducedMotion();
  const [cursor, setCursor] = useState(2);
  const [forkedFrom, setForkedFrom] = useState<number | null>(null);

  const active = SNAPSHOTS[cursor] ?? SNAPSHOTS[2]!;

  return (
    <section
      aria-labelledby="safety-heading"
      className="bg-drafting-paper surface-paper border-b border-slate-300/90 text-slate-900"
    >
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24">
        <div className="grid gap-10 lg:grid-cols-12 lg:items-start">
          <div className="lg:col-span-6">
            <h2
              id="safety-heading"
              className="text-2xl font-semibold tracking-tight text-slate-950 sm:text-4xl"
            >
              Built for real codebases.
            </h2>
            <p className="mt-3 max-w-xl text-base leading-relaxed text-slate-700">
              Every file edit passes through diff approval, project-root path
              containment, secret redaction, and an isolated shadow-git
              repository you can rewind at any turn.
            </p>

            {/* Interactive Shadow-Git Snapshot Track */}
            <div className="mt-6 rounded-xl border border-slate-300 bg-white p-4 shadow-xs sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                <div className="flex items-center gap-2 font-mono text-xs font-semibold text-slate-900">
                  <GitBranch
                    className="size-3.5 text-[#0369a1]"
                    aria-hidden="true"
                  />
                  <span>~/.openagent/snapshots/</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    disabled={cursor <= 0}
                    onClick={() => {
                      setForkedFrom(null);
                      setCursor((c) => Math.max(0, c - 1));
                    }}
                    className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-md border border-slate-300 bg-slate-50 px-2.5 py-1 font-mono text-[11px] font-medium text-slate-800 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <RotateCcw className="size-3" aria-hidden="true" />
                    <span>/undo</span>
                  </button>
                  <button
                    type="button"
                    disabled={cursor >= SNAPSHOTS.length - 1}
                    onClick={() => {
                      setForkedFrom(null);
                      setCursor((c) => Math.min(SNAPSHOTS.length - 1, c + 1));
                    }}
                    className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-md border border-slate-300 bg-slate-50 px-2.5 py-1 font-mono text-[11px] font-medium text-slate-800 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <RotateCw className="size-3" aria-hidden="true" />
                    <span>/redo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setForkedFrom(cursor)}
                    className="inline-flex min-h-8 cursor-pointer items-center rounded-md border border-slate-300 bg-slate-50 px-2.5 py-1 font-mono text-[11px] font-medium text-[#0369a1] transition-colors hover:border-[#0369a1] hover:bg-sky-50"
                  >
                    /fork {cursor}
                  </button>
                </div>
              </div>

              <div
                role="group"
                aria-label="Shadow-git turn checkpoints"
                className="mt-4 grid grid-cols-3 gap-2"
              >
                {SNAPSHOTS.map((node) => {
                  const isCurrent = node.id === cursor;
                  const isApplied = node.id <= cursor;
                  return (
                    <button
                      key={node.id}
                      type="button"
                      onClick={() => {
                        setForkedFrom(null);
                        setCursor(node.id);
                      }}
                      className={cn(
                        "relative flex min-h-11 cursor-pointer flex-col items-start justify-center rounded-lg border px-3 py-2 text-left transition-colors",
                        isCurrent
                          ? "border-[#0369a1] bg-sky-50/80 text-slate-950"
                          : isApplied
                            ? "border-slate-300 bg-slate-50 text-slate-800 hover:border-slate-400"
                            : "border-dashed border-slate-300 bg-white text-slate-500 hover:border-slate-400"
                      )}
                    >
                      {isCurrent ? (
                        <motion.span
                          layoutId="shadow-git-node"
                          transition={{
                            duration: 0.22,
                            ease: [0.16, 1, 0.3, 1],
                          }}
                          className="absolute inset-0 rounded-lg border-2 border-[#0369a1]"
                          aria-hidden="true"
                        />
                      ) : null}
                      <span className="relative z-10 font-mono text-[11px] font-semibold">
                        {node.label}
                      </span>
                      <span className="relative z-10 mt-0.5 font-mono text-[10px] opacity-80">
                        {isApplied ? "active" : "undone"}
                      </span>
                    </button>
                  );
                })}
              </div>

              <AnimatePresence mode="wait">
                <motion.div
                  key={`${cursor}-${String(forkedFrom)}`}
                  initial={shouldReduceMotion ? false : { opacity: 0.4, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={shouldReduceMotion ? undefined : { opacity: 0, y: -4 }}
                  transition={{ duration: 0.16 }}
                  className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-800"
                >
                  <span>{active.action}</span>
                  <span className="text-[#0369a1]">
                    {forkedFrom !== null
                      ? `branched conversation from ${active.label}`
                      : active.fileState}
                  </span>
                </motion.div>
              </AnimatePresence>
            </div>

            <ul className="mt-6 grid gap-3 sm:grid-cols-2">
              {SAFETY_CAPABILITIES.map((item) => (
                <li
                  key={item.title}
                  className="rounded-lg border border-slate-300/90 bg-white/90 p-3.5"
                >
                  <p className="text-sm font-semibold text-slate-950">
                    {item.title}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-700">
                    {item.detail}
                  </p>
                </li>
              ))}
            </ul>

            <div className="mt-6">
              <Link
                href="/docs#safety"
                className="inline-flex min-h-10 items-center gap-1.5 font-mono text-sm font-semibold text-[#0369a1] transition-colors hover:text-slate-950"
              >
                <span>Read the safety model</span>
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </div>
          </div>

          <div className="lg:col-span-6 lg:sticky lg:top-24">
            <ModeSafetyPreview />
          </div>
        </div>
      </div>
    </section>
  );
}
