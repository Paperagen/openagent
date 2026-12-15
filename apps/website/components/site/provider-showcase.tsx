"use client";

import { useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowRight } from "lucide-react";
import { cn } from "cn";

type TransportFilter = "all" | "cloud" | "gateways" | "local";

interface ProviderEntry {
  name: string;
  category: Exclude<TransportFilter, "all">;
  transport: string;
  auth: string;
}

const PROVIDERS: readonly ProviderEntry[] = [
  {
    name: "Gemini",
    category: "cloud",
    transport: "gemini-native",
    auth: "GEMINI_API_KEY",
  },
  {
    name: "Anthropic",
    category: "cloud",
    transport: "anthropic-native",
    auth: "ANTHROPIC_API_KEY",
  },
  {
    name: "OpenAI",
    category: "cloud",
    transport: "openai-compatible",
    auth: "OPENAI_API_KEY",
  },
  {
    name: "DeepSeek",
    category: "cloud",
    transport: "openai-compatible",
    auth: "DEEPSEEK_API_KEY",
  },
  {
    name: "Mistral",
    category: "cloud",
    transport: "openai-compatible",
    auth: "MISTRAL_API_KEY",
  },
  {
    name: "xAI",
    category: "cloud",
    transport: "openai-compatible",
    auth: "XAI_API_KEY",
  },
  {
    name: "OpenRouter",
    category: "gateways",
    transport: "openai-compatible",
    auth: "OPENROUTER_API_KEY",
  },
  {
    name: "Groq",
    category: "gateways",
    transport: "openai-compatible",
    auth: "GROQ_API_KEY",
  },
  {
    name: "Fireworks",
    category: "gateways",
    transport: "openai-compatible",
    auth: "FIREWORKS_API_KEY",
  },
  {
    name: "Together",
    category: "gateways",
    transport: "openai-compatible",
    auth: "TOGETHER_API_KEY",
  },
  {
    name: "Z.AI",
    category: "gateways",
    transport: "openai-compatible",
    auth: "ZAI_API_KEY",
  },
  {
    name: "Moonshot",
    category: "gateways",
    transport: "openai-compatible",
    auth: "MOONSHOT_API_KEY",
  },
  {
    name: "MiniMax",
    category: "gateways",
    transport: "openai-compatible",
    auth: "MINIMAX_API_KEY",
  },
  {
    name: "GitHub Models",
    category: "gateways",
    transport: "openai-compatible",
    auth: "GITHUB_TOKEN",
  },
  {
    name: "OpenCode Zen",
    category: "gateways",
    transport: "openai-compatible",
    auth: "OPENCODE_ZEN_API_KEY",
  },
  {
    name: "Ollama",
    category: "local",
    transport: "local",
    auth: "http://localhost:11434",
  },
  {
    name: "LM Studio",
    category: "local",
    transport: "local",
    auth: "http://localhost:1234",
  },
];

const FILTERS: readonly { id: TransportFilter; label: string }[] = [
  { id: "all", label: "All (17)" },
  { id: "cloud", label: "Cloud Direct" },
  { id: "gateways", label: "Gateways" },
  { id: "local", label: "Local Runtimes" },
];

export function ProviderShowcase() {
  const shouldReduceMotion = useReducedMotion();
  const [filter, setFilter] = useState<TransportFilter>("all");

  const visible =
    filter === "all"
      ? PROVIDERS
      : PROVIDERS.filter((provider) => provider.category === filter);

  return (
    <section
      aria-labelledby="providers-heading"
      className="border-b border-border bg-background"
    >
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2
              id="providers-heading"
              className="text-2xl font-semibold tracking-tight text-foreground sm:text-4xl"
            >
              Use the model you already pay for.
            </h2>
            <p className="mt-3 max-w-2xl text-base leading-relaxed text-muted-foreground">
              Detect API keys automatically from your environment or configure
              named profiles interactively with <code>/provider</code> — stored
              locally in <code>~/.openagent/credentials.json</code> and{" "}
              <code>~/.openagent/profiles.json</code>.
            </p>
          </div>

          <Link
            href="/docs#providers"
            className="inline-flex min-h-10 shrink-0 items-center gap-1.5 font-mono text-sm font-semibold text-link transition-colors hover:text-foreground"
          >
            <span>Configure providers in Docs</span>
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>

        <div className="mt-8 flex flex-wrap items-center justify-between gap-4">
          <div
            role="tablist"
            aria-label="Filter supported model providers"
            className="inline-flex flex-wrap gap-1 rounded-xl border border-border bg-surface-elevated p-1"
          >
            {FILTERS.map((item) => {
              const isSelected = item.id === filter;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setFilter(item.id)}
                  className={cn(
                    "relative min-h-9 cursor-pointer rounded-lg px-3.5 py-1.5 font-mono text-xs font-medium transition-colors",
                    isSelected
                      ? "text-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {isSelected ? (
                    <motion.span
                      layoutId="provider-filter-pill"
                      transition={{
                        duration: 0.22,
                        ease: [0.16, 1, 0.3, 1],
                      }}
                      className="absolute inset-0 rounded-lg border border-border bg-card shadow-xs"
                      aria-hidden="true"
                    />
                  ) : null}
                  <span className="relative z-10">{item.label}</span>
                </button>
              );
            })}
          </div>

          <p className="font-mono text-xs text-muted-foreground">
            Transports: <code>gemini-native</code> ·{" "}
            <code>anthropic-native</code> · <code>openai-compatible</code> ·{" "}
            <code>local</code>
          </p>
        </div>

        <AnimatePresence mode="popLayout">
          <motion.div
            key={filter}
            initial={shouldReduceMotion ? false : { opacity: 0.5, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={shouldReduceMotion ? undefined : { opacity: 0.4, y: -4 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="mt-6 grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-2 lg:grid-cols-4"
          >
            {visible.map((provider) => (
              <div
                key={provider.name}
                className="flex flex-col justify-between gap-2.5 bg-card p-4 transition-colors hover:bg-muted"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-foreground">
                    {provider.name}
                  </span>
                  <span className="rounded border border-border bg-surface-elevated px-2 py-0.5 font-mono text-[10px] text-link">
                    {provider.transport}
                  </span>
                </div>
                <p className="font-mono text-xs text-muted-foreground">
                  {provider.auth}
                </p>
              </div>
            ))}
          </motion.div>
        </AnimatePresence>
      </div>
    </section>
  );
}
