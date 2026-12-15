"use client";

import { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowDown } from "lucide-react";
import { cn } from "cn";
import { CopyButton } from "@/components/site/copy-button";

type MethodId = "npx" | "npm" | "binary" | "source" | "compile-binary";

interface InstallMethodOption {
  id: MethodId;
  label: string;
  anchor: string;
  note: string;
  command: string;
}

const METHODS: readonly InstallMethodOption[] = [
  {
    id: "npx",
    label: "npx",
    anchor: "#npx",
    note: "Run once without installing permanently (Node.js 22+).",
    command: "npx @anirudhmkdev/openagent",
  },
  {
    id: "npm",
    label: "npm -g",
    anchor: "#npm",
    note: "Install globally and run openagent from any project folder.",
    command: "npm install -g @anirudhmkdev/openagent\nopenagent --version",
  },
  {
    id: "binary",
    label: "Binary",
    anchor: "#binary",
    note: "Zero Node.js required. macOS / Linux binary (Windows PowerShell below).",
    command:
      'curl -fsSLO "https://github.com/Paperagen/openagent/releases/latest/download/openagent-linux-x64"\nchmod +x openagent-linux-x64 && ./openagent-linux-x64 --version',
  },
  {
    id: "source",
    label: "Source",
    anchor: "#source",
    note: "Clone, install, build with tsup, and run the 15-suite test check.",
    command:
      "git clone https://github.com/Paperagen/openagent.git OpenAgent_cli\ncd OpenAgent_cli\nnpm install\nnpm run build",
  },
  {
    id: "compile-binary",
    label: "Bun compile",
    anchor: "#compile-binary",
    note: "Compile a standalone executable with Bun 1.4+ after npm run build.",
    command: "npm run build\nnpm run build:bin",
  },
];

export function InstallMethodSwitcher() {
  const shouldReduceMotion = useReducedMotion();
  const [selected, setSelected] = useState<MethodId>("npx");
  const active = METHODS.find((m) => m.id === selected) ?? METHODS[0]!;

  return (
    <div className="mt-6 rounded-2xl border border-border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3.5">
        <div
          role="tablist"
          aria-label="Quick install method selector"
          className="inline-flex flex-wrap gap-1 rounded-lg border border-border bg-surface-elevated p-1"
        >
          {METHODS.map((method) => {
            const isSelected = method.id === selected;
            return (
              <button
                key={method.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setSelected(method.id)}
                className={cn(
                  "relative min-h-9 cursor-pointer rounded-md px-3 py-1.5 font-mono text-xs font-medium transition-colors",
                  isSelected
                    ? "text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {isSelected ? (
                  <motion.span
                    layoutId="install-method-pill"
                    transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                    className="absolute inset-0 rounded-md border border-border bg-card shadow-xs"
                    aria-hidden="true"
                  />
                ) : null}
                <span className="relative z-10">{method.label}</span>
              </button>
            );
          })}
        </div>

        <a
          href={active.anchor}
          className="inline-flex min-h-8 items-center gap-1 font-mono text-xs text-link hover:underline"
        >
          <span>Jump to details</span>
          <ArrowDown className="size-3.5" aria-hidden="true" />
        </a>
      </div>

      <AnimatePresence mode="wait">
        <motion.div
          key={active.id}
          initial={shouldReduceMotion ? false : { opacity: 0.5, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={shouldReduceMotion ? undefined : { opacity: 0.5, y: -4 }}
          transition={{ duration: 0.16 }}
          className="mt-4 space-y-2.5"
        >
          <p className="text-xs text-muted-foreground">{active.note}</p>
          <div className="terminal-dark flex items-start justify-between gap-3 rounded-lg border border-border bg-[#07080a] px-3.5 py-2.5">
            <pre className="min-w-0 overflow-x-auto font-mono text-xs leading-relaxed text-[#f4f4f6] sm:text-sm">
              <code>{active.command}</code>
            </pre>
            <CopyButton
              value={active.command}
              label={`Copy ${active.label} command`}
              className="shrink-0"
            />
          </div>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
