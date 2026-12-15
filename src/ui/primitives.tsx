import path from "node:path";
import React, { useMemo } from "react";
import { Box, Text, useAnimation, useIsScreenReaderEnabled, useWindowSize } from "ink";
import { Marked } from "marked";
import { markedTerminal } from "marked-terminal";
import { APP_VERSION, type Config } from "../config.js";
import { formatTok, getBreakpoint, middleTruncate, useTheme } from "./tokens.js";

export const OPENAGENT_VERBS = [
  "Unfolding",
  "Wiring",
  "Calibrating",
  "Indexing",
  "Synthesizing",
] as const;

const GENERIC_WAIT_VERBS = new Set(["", "thinking...", "reasoning...", "analyzing..."]);

interface ShimmerSpan {
  readonly text: string;
  readonly color: string;
  readonly bold: boolean;
}

function buildCosineShimmerSpans(
  label: string,
  frame: number,
  shimmerPeak: string,
  shimmerMid: string,
  shimmerBase: string,
): ShimmerSpan[] {
  const waveWidth = 4;
  const cycleLen = Math.max(1, label.length + waveWidth * 2);
  const wavePos = (frame % cycleLen) - waveWidth;
  const spans: ShimmerSpan[] = [];

  for (let i = 0; i < label.length; i += 1) {
    const ch = label[i] ?? "";
    const dist = (i - wavePos) / waveWidth;
    const intensity = Math.abs(dist) >= 1 ? 0 : 0.5 * (1 + Math.cos(dist * Math.PI));
    const color =
      intensity >= 0.72 ? shimmerPeak : intensity >= 0.3 ? shimmerMid : shimmerBase;
    const bold = intensity >= 0.72;

    const prev = spans[spans.length - 1];
    if (prev && prev.color === color && prev.bold === bold) {
      spans[spans.length - 1] = { text: prev.text + ch, color, bold };
    } else {
      spans.push({ text: ch, color, bold });
    }
  }
  return spans;
}

export interface SpinnerProps {
  readonly verb: string;
  readonly startedAtMs: number;
  readonly tokensCount?: number;
}

export const Spinner: React.FC<SpinnerProps> = ({ verb, startedAtMs, tokensCount = 0 }) => {
  const { tokens, glyphs, noColor, reducedMotion } = useTheme();
  const screenReader = useIsScreenReaderEnabled();
  const animate = !reducedMotion && !screenReader;
  const { frame } = useAnimation({ interval: 90, isActive: animate });

  const frames = glyphs.spinner;
  const apertureIdx = animate ? frame % frames.length : 0;
  const apertureGlyph = frames[apertureIdx] ?? "*";
  const midIdx = Math.max(1, Math.floor(frames.length / 2));
  const apertureIntensity = 1 - Math.abs(apertureIdx - midIdx) / midIdx;
  const apertureColor = noColor
    ? undefined
    : apertureIntensity >= 0.7
      ? tokens.shimmerPeak
      : apertureIntensity >= 0.35
        ? tokens.shimmerMid
        : tokens.railAccent;

  const isGenericVerb = GENERIC_WAIT_VERBS.has(verb.trim().toLowerCase());
  const verbIdx = animate ? Math.floor(frame / 16) % OPENAGENT_VERBS.length : 0;
  const activeVerb = isGenericVerb ? `${OPENAGENT_VERBS[verbIdx] ?? "Unfolding"}...` : verb;
  const elapsedSec = Math.max(0, (Date.now() - startedAtMs) / 1000);

  const spans =
    noColor || !animate
      ? null
      : buildCosineShimmerSpans(
          activeVerb,
          frame,
          tokens.shimmerPeak,
          tokens.shimmerMid,
          tokens.shimmerBase,
        );

  return (
    <Box flexDirection="row">
      <Text bold={!noColor && apertureIntensity >= 0.7} color={apertureColor}>
        {`${apertureGlyph} `}
      </Text>
      {spans ? (
        spans.map((sp, i) => (
          <Text key={i} bold={sp.bold} color={sp.color}>
            {sp.text}
          </Text>
        ))
      ) : (
        <Text color={noColor ? undefined : tokens.primary}>{activeVerb}</Text>
      )}
      <Text dimColor={!noColor} color={noColor ? undefined : tokens.muted}>
        {`  (${elapsedSec.toFixed(1)}s`}
        {tokensCount > 0 ? ` · ${formatTok(tokensCount)} tok` : ""}
        {" · Ctrl+C to stop)"}
      </Text>
    </Box>
  );
};

function stripAnsi(text: string): string {
  // Strip CSI/OSC ANSI escape sequences when NO_COLOR=1
  return text.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "").replace(/\x1b\]8;;[^\x07]*\x07/g, "");
}

export interface MarkdownViewProps {
  readonly content: string;
  readonly width?: number;
  readonly withRail?: boolean;
}

export const MarkdownView: React.FC<MarkdownViewProps> = React.memo(({ content, width, withRail = false }) => {
  const { tokens, glyphs, noColor } = useTheme();
  const { columns } = useWindowSize();
  const effectiveWidth = Math.max(16, (width ?? columns ?? 80) - (withRail ? 4 : 2));

  const rendered = useMemo(() => {
    if (!content) return "";
    try {
      const m = new Marked(
        markedTerminal({
          width: effectiveWidth,
          reflowText: true,
          showSectionPrefix: false,
          unescape: true,
        }),
      );
      const out = String(m.parse(content)).trimEnd();
      return noColor ? stripAnsi(out) : out;
    } catch {
      return noColor ? stripAnsi(content) : content;
    }
  }, [content, effectiveWidth, noColor]);

  if (!rendered) return null;

  if (withRail) {
    const lines = rendered.split("\n");
    const railColor = noColor ? undefined : tokens.railAccent;
    return (
      <Box marginTop={1} flexDirection="column">
        {lines.map((ln, idx) => (
          <Box key={idx} flexDirection="row">
            <Text color={railColor}>{`${glyphs.rail} `}</Text>
            <Text>{ln}</Text>
          </Box>
        ))}
      </Box>
    );
  }

  return (
    <Box marginTop={1} flexDirection="column">
      <Text>{rendered}</Text>
    </Box>
  );
});

export type ToastKind = "info" | "success" | "warning" | "error";

export interface ToastProps {
  readonly message: string;
  readonly kind?: ToastKind;
}

export const Toast: React.FC<ToastProps> = ({ message, kind = "info" }) => {
  const { tokens, glyphs, noColor } = useTheme();
  const icon =
    kind === "success"
      ? glyphs.check
      : kind === "error"
        ? glyphs.cross
        : kind === "warning"
          ? "!"
          : glyphs.dot;
  const color = noColor
    ? undefined
    : kind === "success"
      ? tokens.success
      : kind === "error"
        ? tokens.error
        : kind === "warning"
          ? tokens.warning
          : tokens.primary;

  return (
    <Box>
      <Text bold={!noColor && kind === "error"} color={color}>
        {icon}{" "}
      </Text>
      <Text color={kind === "error" && !noColor ? tokens.error : undefined}>{message}</Text>
    </Box>
  );
};

export interface BannerProps {
  readonly config: Config;
  readonly sessionId: string;
  readonly skillCount: number;
  readonly mcpCount: number;
  readonly widthOverride?: number;
  readonly memoryLabel?: string;
  readonly shadowGitLabel?: string;
}

export const Banner: React.FC<BannerProps> = React.memo(
  ({
    config,
    sessionId,
    skillCount,
    mcpCount,
    widthOverride,
    memoryLabel,
    shadowGitLabel,
  }) => {
    const { tokens, glyphs, noColor } = useTheme();
    const { columns } = useWindowSize();
    const cols = widthOverride ?? columns ?? 80;
    const tier = getBreakpoint(cols);
    const projName = path.basename(config.projectDir) || config.projectDir;
    const innerWidth = Math.max(30, cols - 4);
    const memVal = memoryLabel ?? "ready";
    const shadowVal = shadowGitLabel ?? "armed";

    // Two-column layout budget. Every row of both columns is measured so the
    // gutter is reserved before any text is truncated, which keeps the left
    // and right blocks from colliding on narrow terminals.
    const GUTTER = 2;
    const leftStatic = Math.max(
      `${glyphs.logoTop}  OpenAgent v${APP_VERSION}`.length,
      `${" ".repeat(glyphs.logoBottom.length + 2)}/help · /init · Tab · ^P`.length,
    );
    const leftRowsWidth = (sessionLen: number): number =>
      Math.max(
        leftStatic,
        `${glyphs.logoBottom}  ${config.mode} · ${config.approval} · `.length + sessionLen,
      );
    const longRow2 = `Memory ${memVal}  MCP ${mcpCount}  Shadow-Git ${shadowVal}`;
    const shortRow2 = `Mem ${memVal}  MCP ${mcpCount}  Git ${shadowVal}`;
    const rightRow3 = `Theme ${tokens.name} · Skills ${skillCount}`;
    const rightFloor = 31;
    const denseLayout = { dense: true, session: 4, row2: shortRow2 } as const;
    const layouts = [
      { dense: false, session: cols >= 100 ? 13 : 8, row2: longRow2 },
      { dense: false, session: 6, row2: longRow2 },
      { dense: true, session: cols >= 100 ? 13 : 8, row2: shortRow2 },
      { dense: true, session: 6, row2: shortRow2 },
      denseLayout,
    ] as const;
    const layout =
      layouts.find(
        (opt) =>
          leftRowsWidth(opt.session) +
            GUTTER +
            Math.max(opt.row2.length, rightRow3.length, rightFloor) <=
          innerWidth,
      ) ?? denseLayout;
    const leftWidth = leftRowsWidth(layout.session);
    const rightWidth = Math.max(rightFloor, innerWidth - leftWidth - GUTTER);
    const textBudget = Math.max(10, rightWidth - "Project ".length - "  Model ".length);
    const projDisp = middleTruncate(projName, Math.max(5, Math.round(textBudget * 0.4)));
    const modelDisp = middleTruncate(config.model, Math.max(5, textBudget - projDisp.length));
    const sessionShort = middleTruncate(sessionId, layout.session);
    const memLabel = layout.dense ? "Mem " : "Memory ";
    const gitLabel = layout.dense ? "  Git " : "  Shadow-Git ";

    const modeColor = noColor ? undefined : config.mode === "BUILD" ? tokens.build : tokens.plan;
    const priColor = noColor ? undefined : tokens.primary;
    const peakColor = noColor ? undefined : tokens.shimmerPeak;
    const mutedColor = noColor ? undefined : tokens.muted;
    const textColor = noColor ? undefined : tokens.textPrimary;
    const borderColor = noColor ? undefined : tokens.borderSubtle;
    const bgColor = noColor ? undefined : tokens.surfaceBase;
    const shadowColor = noColor ? undefined : shadowVal === "off" ? tokens.muted : tokens.success;

    if (tier === "compact") {
      return (
        <Box
          borderStyle={glyphs.borderStyle}
          borderColor={borderColor}
          backgroundColor={bgColor}
          paddingX={1}
          flexDirection="column"
          width={widthOverride ?? "100%"}
        >
          <Box>
            <Text bold={!noColor} color={priColor}>
              {glyphs.logoTop}
            </Text>
            <Text bold={!noColor} color={peakColor}>{` OpenAgent `}</Text>
            <Text color={mutedColor}>{`v${APP_VERSION}`}</Text>
          </Box>
          <Box>
            <Text bold={!noColor} color={modeColor}>
              {config.mode}
            </Text>
            <Text color={mutedColor}>
              {` · ${middleTruncate(projName, 12)} · ${middleTruncate(config.model, Math.max(10, cols - 32))}`}
            </Text>
          </Box>
          <Box>
            <Text color={mutedColor}>{`/help · /init · Tab · MCP ${mcpCount} · Git ${shadowVal}`}</Text>
          </Box>
        </Box>
      );
    }

    return (
      <Box
        borderStyle={glyphs.borderStyle}
        borderColor={borderColor}
        backgroundColor={bgColor}
        paddingX={1}
        flexDirection="row"
        justifyContent="space-between"
        width={widthOverride ?? "100%"}
      >
        <Box flexDirection="column" flexShrink={0} marginRight={2}>
          <Box>
            <Text bold={!noColor} color={priColor}>
              {glyphs.logoTop}
            </Text>
            <Text bold={!noColor} color={peakColor}>
              {"  OpenAgent "}
            </Text>
            <Text color={mutedColor}>{`v${APP_VERSION}`}</Text>
          </Box>
          <Box>
            <Text bold={!noColor} color={priColor}>
              {glyphs.logoBottom}
            </Text>
            <Text>{"  "}</Text>
            <Text bold={!noColor} color={modeColor}>
              {config.mode}
            </Text>
            <Text color={mutedColor}>{` · ${config.approval} · ${sessionShort}`}</Text>
          </Box>
          <Box>
            <Text color={mutedColor}>{"        /help · /init · Tab · ^P"}</Text>
          </Box>
        </Box>

        <Box flexDirection="column" alignItems="flex-end" flexShrink={1}>
          <Box>
            <Text color={mutedColor}>{"Project "}</Text>
            <Text color={textColor}>{projDisp}</Text>
            <Text color={mutedColor}>{"  Model "}</Text>
            <Text bold={!noColor} color={textColor}>
              {modelDisp}
            </Text>
          </Box>
          <Box>
            <Text color={mutedColor}>{memLabel}</Text>
            <Text color={textColor}>{memVal}</Text>
            <Text color={mutedColor}>{"  MCP "}</Text>
            <Text color={textColor}>{String(mcpCount)}</Text>
            <Text color={mutedColor}>{gitLabel}</Text>
            <Text color={shadowColor}>{shadowVal}</Text>
          </Box>
          <Box>
            <Text color={mutedColor}>{rightRow3}</Text>
          </Box>
        </Box>
      </Box>
    );
  },
);
