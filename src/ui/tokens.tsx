import React, { createContext, use, useMemo, type ReactNode } from "react";
import type { ThemeName } from "../types.js";

export interface ThemeTokens {
  readonly name: ThemeName;
  readonly surfaceBase: string;
  readonly surfaceElevated: string;
  readonly borderSubtle: string;
  readonly railAccent: string;
  readonly shimmerPeak: string;
  readonly shimmerMid: string;
  readonly shimmerBase: string;
  readonly primary: string;
  readonly accent: string;
  readonly build: string;
  readonly plan: string;
  readonly shell: string;
  readonly textPrimary: string;
  readonly muted: string;
  readonly success: string;
  readonly warning: string;
  readonly error: string;
  readonly toolbarBg: string;
  readonly toolbarFg: string;
  readonly menuBg: string;
  readonly menuFg: string;
  readonly menuCurBg: string;
  readonly menuCurFg: string;
  readonly metaFg: string;
  readonly diffAddFg: string;
  readonly diffAddBg: string;
  readonly diffDelFg: string;
  readonly diffDelBg: string;
  readonly diffHunk: string;
  readonly syntaxKeyword: string;
  readonly syntaxFunc: string;
  readonly syntaxString: string;
  readonly syntaxComment: string;
  readonly syntaxNumber: string;
}

export const THEME_TOKENS: Record<ThemeName, ThemeTokens> = {
  nord: {
    name: "nord",
    surfaceBase: "#2E3440",
    surfaceElevated: "#3B4252",
    borderSubtle: "#4C566A",
    railAccent: "#616E88",
    shimmerPeak: "#ECEFF4",
    shimmerMid: "#88C0D0",
    shimmerBase: "#81A1C1",
    primary: "#88C0D0",
    accent: "#5E81AC",
    build: "#A3BE8C",
    plan: "#EBCB8B",
    shell: "#D08770",
    textPrimary: "#ECEFF4",
    muted: "#9AA7BD",
    success: "#A3BE8C",
    warning: "#EBCB8B",
    error: "#E07A82",
    toolbarBg: "#2E3440",
    toolbarFg: "#D8DEE9",
    menuBg: "#3B4252",
    menuFg: "#ECEFF4",
    menuCurBg: "#3B5998",
    menuCurFg: "#FFFFFF",
    metaFg: "#9AA7BD",
    diffAddFg: "#A3BE8C",
    diffAddBg: "#24382C",
    diffDelFg: "#E07A82",
    diffDelBg: "#3F2226",
    diffHunk: "#88C0D0",
    syntaxKeyword: "#B48EAD",
    syntaxFunc: "#88C0D0",
    syntaxString: "#EBCB8B",
    syntaxComment: "#A3B2C9",
    syntaxNumber: "#B48EAD",
  },
  dark: {
    name: "dark",
    surfaceBase: "#0F172A",
    surfaceElevated: "#1E293B",
    borderSubtle: "#334155",
    railAccent: "#475569",
    shimmerPeak: "#F8FAFC",
    shimmerMid: "#38BDF8",
    shimmerBase: "#94A3B8",
    primary: "#38BDF8",
    accent: "#0284C7",
    build: "#22C55E",
    plan: "#EAB308",
    shell: "#F97316",
    textPrimary: "#F8FAFC",
    muted: "#94A3B8",
    success: "#22C55E",
    warning: "#EAB308",
    error: "#EF4444",
    toolbarBg: "#0F172A",
    toolbarFg: "#CBD5E1",
    menuBg: "#1E293B",
    menuFg: "#E2E8F0",
    menuCurBg: "#0369A1",
    menuCurFg: "#FFFFFF",
    metaFg: "#94A3B8",
    diffAddFg: "#4ADE80",
    diffAddBg: "#052E16",
    diffDelFg: "#F87171",
    diffDelBg: "#450A0A",
    diffHunk: "#38BDF8",
    syntaxKeyword: "#C084FC",
    syntaxFunc: "#38BDF8",
    syntaxString: "#FACC15",
    syntaxComment: "#94A3B8",
    syntaxNumber: "#60A5FA",
  },
  light: {
    name: "light",
    surfaceBase: "#F8FAFC",
    surfaceElevated: "#F1F5F9",
    borderSubtle: "#CBD5E1",
    railAccent: "#94A3B8",
    shimmerPeak: "#0284C7",
    shimmerMid: "#0369A1",
    shimmerBase: "#475569",
    primary: "#0369A1",
    accent: "#0284C7",
    build: "#14532D",
    plan: "#854D0E",
    shell: "#9A3412",
    textPrimary: "#0F172A",
    muted: "#475569",
    success: "#14532D",
    warning: "#854D0E",
    error: "#DC2626",
    toolbarBg: "#E2E8F0",
    toolbarFg: "#0F172A",
    menuBg: "#F1F5F9",
    menuFg: "#0F172A",
    menuCurBg: "#0369A1",
    menuCurFg: "#FFFFFF",
    metaFg: "#475569",
    diffAddFg: "#14532D",
    diffAddBg: "#DCFCE7",
    diffDelFg: "#B91C1C",
    diffDelBg: "#FEE2E2",
    diffHunk: "#0369A1",
    syntaxKeyword: "#7E22CE",
    syntaxFunc: "#0369A1",
    syntaxString: "#9A3412",
    syntaxComment: "#475569",
    syntaxNumber: "#1D4ED8",
  },
};

export interface GlyphSet {
  readonly isUtf8: boolean;
  readonly bullet: string;
  readonly dot: string;
  readonly check: string;
  readonly cross: string;
  readonly branch: string;
  readonly rail: string;
  readonly todoDone: string;
  readonly todoDoing: string;
  readonly todoTodo: string;
  readonly footerMark: string;
  readonly spinner: readonly string[];
  readonly logoTop: string;
  readonly logoBottom: string;
  readonly boxTl: string;
  readonly boxTr: string;
  readonly boxBl: string;
  readonly boxBr: string;
  readonly boxHz: string;
  readonly boxVt: string;
  readonly promptArrow: string;
  readonly borderStyle: "round" | "classic";
}

export const APERTURE_UTF8: readonly string[] = ["·", "∘", "○", "◎", "◉", "◈", "◉", "◎", "○", "∘", "·"];
export const APERTURE_ASCII: readonly string[] = [".", "o", "O", "*", "O", "o", "."];

export const UTF8_GLYPHS: GlyphSet = {
  isUtf8: true,
  bullet: "•",
  dot: "●",
  check: "✓",
  cross: "✗",
  branch: "└",
  rail: "▌",
  todoDone: "☑",
  todoDoing: "▶",
  todoTodo: "☐",
  footerMark: "■",
  spinner: APERTURE_UTF8,
  logoTop: "▛▀  ▀▜",
  logoBottom: "▙▄  ▄▟",
  boxTl: "╭",
  boxTr: "╮",
  boxBl: "╰",
  boxBr: "╯",
  boxHz: "─",
  boxVt: "│",
  promptArrow: "❯",
  borderStyle: "round",
};

export const ASCII_GLYPHS: GlyphSet = {
  isUtf8: false,
  bullet: "*",
  dot: "*",
  check: "+",
  cross: "x",
  branch: "\\_",
  rail: "|",
  todoDone: "[x]",
  todoDoing: "[>]",
  todoTodo: "[ ]",
  footerMark: "#",
  spinner: APERTURE_ASCII,
  logoTop: "+----+",
  logoBottom: "| OA |",
  boxTl: "+",
  boxTr: "+",
  boxBl: "+",
  boxBr: "+",
  boxHz: "-",
  boxVt: "|",
  promptArrow: ">",
  borderStyle: "classic",
};

export function noColorEnabled(): boolean {
  return Boolean((process.env.NO_COLOR ?? "").trim());
}

export function reducedMotionEnabled(): boolean {
  const val = (process.env.OPENAGENT_REDUCED_MOTION ?? process.env.REDUCED_MOTION ?? "").trim().toLowerCase();
  return ["1", "true", "yes"].includes(val);
}

export function isUtf8Console(): boolean {
  if ((process.env.OPENAGENT_ASCII ?? "").trim() === "1") return false;
  if ((process.env.TERM ?? "").trim().toLowerCase() === "dumb") return false;
  const lang = `${process.env.LC_ALL ?? ""}${process.env.LC_CTYPE ?? ""}${process.env.LANG ?? ""}`.toLowerCase();
  if (lang.includes("cp1252") || lang.includes("ascii") || lang === "c") return false;
  return true;
}

export function getGlyphs(forceAscii = false): GlyphSet {
  return !forceAscii && isUtf8Console() ? UTF8_GLYPHS : ASCII_GLYPHS;
}

export function resolveTheme(themeName?: string): ThemeTokens {
  const key = (themeName ?? "nord").toLowerCase().trim();
  if (key === "dark") return THEME_TOKENS.dark;
  if (key === "light") return THEME_TOKENS.light;
  return THEME_TOKENS.nord;
}

export type BreakpointTier = "compact" | "standard" | "wide";

export function getBreakpoint(columns: number): BreakpointTier {
  if (columns < 72) return "compact";
  if (columns <= 120) return "standard";
  return "wide";
}

export function formatTok(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
}

export function shortArg(value: unknown, maxLen = 48): string {
  const s = String(value ?? "").replace(/\r?\n/g, " ").trim();
  return s.length <= maxLen ? s : s.slice(0, Math.max(4, maxLen - 3)) + "...";
}

export function middleTruncate(text: string, maxLen: number): string {
  if (maxLen < 5 || text.length <= maxLen) return text;
  const keep = Math.floor((maxLen - 3) / 2);
  return text.slice(0, keep) + "..." + text.slice(-(maxLen - 3 - keep));
}

export interface ThemeContextValue {
  readonly tokens: ThemeTokens;
  readonly glyphs: GlyphSet;
  readonly noColor: boolean;
  readonly reducedMotion: boolean;
}

const defaultThemeContext: ThemeContextValue = {
  tokens: THEME_TOKENS.nord,
  glyphs: UTF8_GLYPHS,
  noColor: false,
  reducedMotion: false,
};

export const ThemeContext = createContext<ThemeContextValue>(defaultThemeContext);

export interface ThemeProviderProps {
  readonly theme?: string;
  readonly noColor?: boolean;
  readonly ascii?: boolean;
  readonly reducedMotion?: boolean;
  readonly children: ReactNode;
}

export function ThemeProvider({
  theme = "nord",
  noColor,
  ascii = false,
  reducedMotion,
  children,
}: ThemeProviderProps): React.JSX.Element {
  const resolvedNoColor = noColor ?? noColorEnabled();
  const resolvedReduced = reducedMotion ?? reducedMotionEnabled();
  const value = useMemo<ThemeContextValue>(
    () => ({
      tokens: resolveTheme(theme),
      glyphs: getGlyphs(ascii),
      noColor: resolvedNoColor,
      reducedMotion: resolvedReduced,
    }),
    [theme, ascii, resolvedNoColor, resolvedReduced],
  );
  return <ThemeContext value={value}>{children}</ThemeContext>;
}

export function useTheme(): ThemeContextValue {
  return use(ThemeContext);
}
