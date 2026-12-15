"use client";

import { useState } from "react";
import { motion } from "motion/react";
import { cn } from "cn";

type ModeId = "build" | "plan" | "shell";

interface ModeConfig {
  id: ModeId;
  label: string;
  badge: string;
  accentBorder: string;
  accentText: string;
  summary: string;
  promptHint: string;
  promptCommand: string;
  behavior: readonly string[];
}

const MODES: readonly ModeConfig[] = [
  {
    id: "build",
    label: "BUILD",
    badge: "All tools enabled",
    accentBorder: "border-mode-build/60",
    accentText: "text-mode-build",
    summary:
      "Full coding mode. Reads files in parallel, previews diffs before edits, and runs shell commands under your approval rules.",
    promptHint: "OpenAgent (Enter: send | Alt+Enter: newline)",
    promptCommand: "Refactor auth token check and run npm test",
    behavior: [
      "Pre-edit diff preview with [y]es / [n]o / [a]lways / [p]roject / [r]eject",
      "Shadow-git snapshot captured automatically before file writes",
      "Post-edit checks run configured linters or typecheckers",
    ],
  },
  {
    id: "plan",
    label: "PLAN",
    badge: "Read-only",
    accentBorder: "border-mode-plan/60",
    accentText: "text-mode-plan",
    summary:
      "Strictly read-only exploration mode. Toggle with Tab at any time when you want architecture answers or an implementation plan without edits.",
    promptHint: "PLAN (read-only · Tab switches back to BUILD)",
    promptCommand: "Trace how session search indexes transcripts in SQLite",
    behavior: [
      "write_file, edit_file, and mutating commands are blocked at the safety gate",
      "read_file, list_dir, glob, grep, and session_search run in parallel",
      "Press Tab or run /mode build when ready to apply changes",
    ],
  },
  {
    id: "shell",
    label: "SHELL (!)",
    badge: "Direct command",
    accentBorder: "border-mode-shell/60",
    accentText: "text-mode-shell",
    summary:
      "Press ! on an empty prompt to run a local shell command yourself without spending model turns, or run !cmd inline.",
    promptHint: "SHELL (Esc or Backspace exits shell mode)",
    promptCommand: "!git status --short",
    behavior: [
      "Executes directly in your working directory with timeout protection",
      "Destructive shell command guard screens dangerous patterns",
      "Secret redaction strips sensitive tokens from tool output",
    ],
  },
];

export function ModeSafetyPreview() {
  const [selected, setSelected] = useState<ModeId>("build");
  const active = MODES.find((m) => m.id === selected) ?? MODES[0]!;

  return (
    <div className="terminal-dark rounded-xl border border-[#2a3444] bg-[#11161f] p-5 text-[#eceff4] shadow-xl sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#253041] pb-4">
        <div
          role="tablist"
          aria-label="OpenAgent safety modes"
          className="inline-flex rounded-lg border border-[#263142] bg-[#0b1018] p-1"
        >
          {MODES.map((mode) => {
            const isSelected = mode.id === selected;
            return (
              <button
                key={mode.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                aria-controls={`mode-panel-${mode.id}`}
                id={`mode-tab-${mode.id}`}
                onClick={() => setSelected(mode.id)}
                className={cn(
                  "relative min-h-9 cursor-pointer rounded-md px-3 py-1.5 font-mono text-xs font-semibold transition-colors",
                  isSelected
                    ? "text-[#eceff4]"
                    : "text-[#9fb0c7] hover:text-[#eceff4]"
                )}
              >
                {isSelected ? (
                  <motion.span
                    layoutId="safety-mode-tab"
                    transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                    className="absolute inset-0 rounded-md bg-[#1e2838]"
                    aria-hidden="true"
                  />
                ) : null}
                <span className="relative z-10">{mode.label}</span>
              </button>
            );
          })}
        </div>

        <span
          className={cn(
            "font-mono text-xs font-medium",
            active.accentText
          )}
        >
          {active.badge}
        </span>
      </div>

      <div
        role="tabpanel"
        id={`mode-panel-${active.id}`}
        aria-labelledby={`mode-tab-${active.id}`}
        className="mt-5 space-y-4"
      >
        <p className="text-sm leading-relaxed text-[#b4c2d4]">
          {active.summary}
        </p>

        <div
          className={cn(
            "rounded-lg border bg-[#0b1018] p-3.5 font-mono text-xs sm:text-[13px]",
            active.accentBorder
          )}
        >
          <p className={cn("text-[11px] font-medium", active.accentText)}>
            {active.promptHint}
          </p>
          <p className="mt-1.5 text-[#eceff4]">
            <span className={cn("mr-2", active.accentText)}>&gt;</span>
            {active.promptCommand}
          </p>
        </div>

        <ul className="space-y-2 text-sm text-[#c7d2e0]">
          {active.behavior.map((item) => (
            <li key={item} className="flex items-start gap-2.5">
              <span
                className={cn(
                  "mt-2 size-1.5 shrink-0 rounded-full bg-current",
                  active.accentText
                )}
                aria-hidden="true"
              />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
