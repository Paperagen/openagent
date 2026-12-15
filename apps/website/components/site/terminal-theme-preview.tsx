"use client";

import { useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowRight } from "lucide-react";
import { cn } from "cn";

type PreviewTheme = "nord" | "dark" | "light" | "no_color" | "ascii";

interface ThemePreset {
  id: PreviewTheme;
  label: string;
  envHint: string;
  shellBg: string;
  shellBorder: string;
  textPrimary: string;
  textMuted: string;
  accentText: string;
  modeBuildText: string;
  diffAddBg: string;
  diffAddText: string;
  diffDelBg: string;
  diffDelText: string;
  bulletGlyph: string;
  arrowGlyph: string;
  footerRule: string;
}

const THEME_PRESETS: readonly ThemePreset[] = [
  {
    id: "nord",
    label: "nord",
    envHint: "Default · OPENAGENT_THEME=nord",
    shellBg: "bg-[#1a1d24]",
    shellBorder: "border-[#3b4252]",
    textPrimary: "text-[#eceff4]",
    textMuted: "text-[#9fb0c7]",
    accentText: "text-[#88c0d0]",
    modeBuildText: "text-[#a3be8c]",
    diffAddBg: "bg-[#22352c]",
    diffAddText: "text-[#a3be8c]",
    diffDelBg: "bg-[#3b2328]",
    diffDelText: "text-[#e06c75]",
    bulletGlyph: "◈",
    arrowGlyph: "›",
    footerRule: "BUILD · openagent · gemini-2.5-pro · 1.4k tok",
  },
  {
    id: "dark",
    label: "dark",
    envHint: "OPENAGENT_THEME=dark",
    shellBg: "bg-[#121212]",
    shellBorder: "border-[#2a2f3a]",
    textPrimary: "text-[#f3f4f6]",
    textMuted: "text-[#9ca3af]",
    accentText: "text-[#60a5fa]",
    modeBuildText: "text-[#34d399]",
    diffAddBg: "bg-[#0f2922]",
    diffAddText: "text-[#34d399]",
    diffDelBg: "bg-[#2d161b]",
    diffDelText: "text-[#f87171]",
    bulletGlyph: "◈",
    arrowGlyph: "›",
    footerRule: "BUILD · openagent · claude-sonnet-4 · 1.4k tok",
  },
  {
    id: "light",
    label: "light",
    envHint: "OPENAGENT_THEME=light",
    shellBg: "bg-[#f8fafc]",
    shellBorder: "border-[#cbd5e1]",
    textPrimary: "text-[#0f172a]",
    textMuted: "text-[#475569]",
    accentText: "text-[#0369a1]",
    modeBuildText: "text-[#15803d]",
    diffAddBg: "bg-[#dcfce7]",
    diffAddText: "text-[#15803d]",
    diffDelBg: "bg-[#fee2e2]",
    diffDelText: "text-[#b91c1c]",
    bulletGlyph: "◈",
    arrowGlyph: "›",
    footerRule: "BUILD · openagent · gpt-5 · 1.4k tok",
  },
  {
    id: "no_color",
    label: "NO_COLOR=1",
    envHint: "NO_COLOR=1 · Monochrome attribute styling",
    shellBg: "bg-[#141414]",
    shellBorder: "border-[#525252]",
    textPrimary: "text-[#f5f5f5]",
    textMuted: "text-[#b3b3b3]",
    accentText: "text-[#ffffff] font-semibold",
    modeBuildText: "text-[#ffffff] font-semibold",
    diffAddBg: "bg-transparent",
    diffAddText: "text-[#f5f5f5] font-semibold",
    diffDelBg: "bg-transparent",
    diffDelText: "text-[#b3b3b3]",
    bulletGlyph: "◈",
    arrowGlyph: "›",
    footerRule: "[BUILD] · openagent · local/qwen2.5-coder · 1.4k tok",
  },
  {
    id: "ascii",
    label: "ASCII",
    envHint: "OPENAGENT_ASCII=1 / cp1252 fallback",
    shellBg: "bg-[#1a1d24]",
    shellBorder: "border-[#3b4252]",
    textPrimary: "text-[#eceff4]",
    textMuted: "text-[#9fb0c7]",
    accentText: "text-[#88c0d0]",
    modeBuildText: "text-[#a3be8c]",
    diffAddBg: "bg-[#22352c]",
    diffAddText: "text-[#a3be8c]",
    diffDelBg: "bg-[#3b2328]",
    diffDelText: "text-[#e06c75]",
    bulletGlyph: "*",
    arrowGlyph: ">",
    footerRule: "BUILD | openagent | deepseek-chat | 1.4k tok",
  },
];

const TERMINAL_FEATURES: readonly string[] = [
  "Side-by-side diffs with collapsible explore summaries",
  "Live todo checklist for multi-step work",
  "Markdown responses with syntax highlighting",
  "Three built-in themes (nord, dark, light)",
  "No-color, ASCII, and reduced-motion accessibility modes",
  "Headless scripting mode with -p and --format json",
];

export function TerminalThemePreview() {
  const shouldReduceMotion = useReducedMotion();
  const [selected, setSelected] = useState<PreviewTheme>("nord");
  const preset =
    THEME_PRESETS.find((t) => t.id === selected) ?? THEME_PRESETS[0]!;

  return (
    <section
      aria-labelledby="terminal-ui-heading"
      className="bg-drafting-alt border-b border-border"
    >
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24">
        <div className="grid gap-10 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-5">
            <h2
              id="terminal-ui-heading"
              className="text-2xl font-semibold tracking-tight text-foreground sm:text-4xl"
            >
              A terminal UI that stays out of your way.
            </h2>
            <p className="mt-3 text-base leading-relaxed text-muted-foreground">
              Built with React 19 and Ink 8 using a static scrollback log so
              completed turns stay clean in your terminal history.
            </p>

            <ul className="mt-6 space-y-2.5 text-sm text-secondary-foreground">
              {TERMINAL_FEATURES.map((item) => (
                <li key={item} className="flex items-start gap-2.5">
                  <span
                    className="mt-2 size-1.5 shrink-0 rounded-full bg-link"
                    aria-hidden="true"
                  />
                  <span>{item}</span>
                </li>
              ))}
            </ul>

            <div className="mt-6">
              <Link
                href="/features"
                className="inline-flex min-h-10 items-center gap-1.5 font-mono text-sm font-semibold text-link transition-colors hover:text-foreground"
              >
                <span>Explore all features</span>
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </div>
          </div>

          <div className="lg:col-span-7">
            <div className="rounded-xl border border-border bg-card p-4 shadow-lg sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
                <div
                  role="tablist"
                  aria-label="OpenAgent terminal theme and fallback previews"
                  className="inline-flex flex-wrap gap-1 rounded-lg border border-border bg-surface-elevated p-1"
                >
                  {THEME_PRESETS.map((theme) => {
                    const isSelected = theme.id === selected;
                    return (
                      <button
                        key={theme.id}
                        type="button"
                        role="tab"
                        aria-selected={isSelected}
                        onClick={() => setSelected(theme.id)}
                        className={cn(
                          "relative min-h-9 cursor-pointer rounded-md px-3 py-1.5 font-mono text-xs font-medium transition-colors",
                          isSelected
                            ? "text-foreground"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        {isSelected ? (
                          <motion.span
                            layoutId="theme-preview-tab"
                            transition={{
                              duration: 0.2,
                              ease: [0.16, 1, 0.3, 1],
                            }}
                            className="absolute inset-0 rounded-md border border-border bg-card shadow-xs"
                            aria-hidden="true"
                          />
                        ) : null}
                        <span className="relative z-10">{theme.label}</span>
                      </button>
                    );
                  })}
                </div>
                <span className="font-mono text-[11px] text-muted-foreground">
                  {preset.envHint}
                </span>
              </div>

              <AnimatePresence mode="wait">
                <motion.div
                  key={preset.id}
                  initial={shouldReduceMotion ? false : { opacity: 0.5, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={shouldReduceMotion ? undefined : { opacity: 0.5, y: -4 }}
                  transition={{ duration: 0.16 }}
                  className={cn(
                    "mt-4 overflow-hidden rounded-lg border p-4 font-mono text-xs leading-relaxed sm:text-[13px]",
                    preset.shellBg,
                    preset.shellBorder,
                    preset.textPrimary
                  )}
                >
                  <div className="flex items-center justify-between gap-2 border-b border-current/15 pb-2.5">
                    <span className={preset.accentText}>
                      {preset.bulletGlyph} OpenAgent
                    </span>
                    <span className={preset.textMuted}>
                      Explore (3 read calls · 142ms)
                    </span>
                  </div>

                  <div className="mt-3 space-y-1">
                    <div className={cn("rounded px-2 py-1", preset.diffDelBg, preset.diffDelText)}>
                      - const mode = &quot;legacy&quot;;
                    </div>
                    <div className={cn("rounded px-2 py-1", preset.diffAddBg, preset.diffAddText)}>
                      + const mode = resolveSafeMode(config.approval);
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-current/15 pt-2.5 text-[11px]">
                    <span className={preset.modeBuildText}>
                      {preset.arrowGlyph} [y]es · [n]o · [a]lways · [p]roject · [r]eject
                    </span>
                    <span className={preset.textMuted}>{preset.footerRule}</span>
                  </div>
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
