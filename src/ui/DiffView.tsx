import path from "node:path";
import React, { useMemo } from "react";
import { Box, Text, useWindowSize } from "ink";
import { highlight } from "cli-highlight";
import { middleTruncate, type ThemeTokens, useTheme } from "./tokens.js";

export type DiffRow =
  | { readonly kind: "hdr"; readonly oldNo: null; readonly newNo: null; readonly body: string }
  | { readonly kind: "hunk"; readonly oldNo: null; readonly newNo: null; readonly body: string }
  | { readonly kind: "+"; readonly oldNo: null; readonly newNo: number; readonly body: string }
  | { readonly kind: "-"; readonly oldNo: number; readonly newNo: null; readonly body: string }
  | { readonly kind: " "; readonly oldNo: number; readonly newNo: number; readonly body: string };

export function parseDiffRows(diffText: string): DiffRow[] {
  const rows: DiffRow[] = [];
  let oldN = 0;
  let newN = 0;
  const hunkRe = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

  for (const raw of diffText.split(/\r?\n/)) {
    if (raw === "" && rows.length === 0) continue;
    if (raw.startsWith("+++") || raw.startsWith("---")) {
      rows.push({ kind: "hdr", oldNo: null, newNo: null, body: raw });
    } else if (raw.startsWith("@@")) {
      const m = raw.match(hunkRe);
      if (m && m[1] && m[2]) {
        oldN = Number.parseInt(m[1], 10);
        newN = Number.parseInt(m[2], 10);
      }
      rows.push({ kind: "hunk", oldNo: null, newNo: null, body: raw });
    } else if (raw.startsWith("+")) {
      rows.push({ kind: "+", oldNo: null, newNo: newN, body: raw.slice(1) });
      newN += 1;
    } else if (raw.startsWith("-")) {
      rows.push({ kind: "-", oldNo: oldN, newNo: null, body: raw.slice(1) });
      oldN += 1;
    } else if (raw.length > 0) {
      const body = raw.startsWith(" ") ? raw.slice(1) : raw;
      rows.push({ kind: " ", oldNo: oldN, newNo: newN, body });
      oldN += 1;
      newN += 1;
    }
  }
  return rows;
}

function langFromPath(filePath: string): string | undefined {
  const ext = path.extname(filePath).toLowerCase().replace(/^\./, "");
  const map: Record<string, string> = {
    py: "python",
    ts: "typescript",
    tsx: "typescript",
    js: "javascript",
    jsx: "javascript",
    json: "json",
    md: "markdown",
    sh: "bash",
    toml: "ini",
    yml: "yaml",
    yaml: "yaml",
    rs: "rust",
    go: "go",
    css: "css",
    html: "xml",
  };
  return map[ext];
}

function highlightCodeLine(
  code: string,
  lang: string | undefined,
  tokens: ThemeTokens,
  noColor: boolean,
): string {
  const clean = code.replace(/[\r\n]+$/g, "");
  if (noColor || !clean) return clean;
  try {
    // Strip trailing newlines emitted by highlighters to prevent double-spaced rows
    const out = highlight(clean, {
      language: lang,
      ignoreIllegals: true,
      theme: {
        keyword: (s: string) => `\x1b[38;2;${hexRgb(tokens.syntaxKeyword)}m${s}\x1b[39m`,
        built_in: (s: string) => `\x1b[38;2;${hexRgb(tokens.syntaxFunc)}m${s}\x1b[39m`,
        function: (s: string) => `\x1b[38;2;${hexRgb(tokens.syntaxFunc)}m${s}\x1b[39m`,
        title: (s: string) => `\x1b[38;2;${hexRgb(tokens.syntaxFunc)}m${s}\x1b[39m`,
        string: (s: string) => `\x1b[38;2;${hexRgb(tokens.syntaxString)}m${s}\x1b[39m`,
        comment: (s: string) => `\x1b[38;2;${hexRgb(tokens.syntaxComment)}m${s}\x1b[39m`,
        number: (s: string) => `\x1b[38;2;${hexRgb(tokens.syntaxNumber)}m${s}\x1b[39m`,
      },
    });
    return out.replace(/[\r\n]+$/g, "");
  } catch {
    return clean;
  }
}

function hexRgb(hex: string): string {
  const h = hex.replace("#", "");
  const r = Number.parseInt(h.slice(0, 2), 16) || 200;
  const g = Number.parseInt(h.slice(2, 4), 16) || 200;
  const b = Number.parseInt(h.slice(4, 6), 16) || 200;
  return `${r};${g};${b}`;
}

export interface DiffBodyProps {
  readonly rows: readonly DiffRow[];
  readonly filePath: string;
}

export const UnifiedDiff: React.FC<DiffBodyProps> = ({ rows, filePath }) => {
  const { tokens, noColor } = useTheme();
  const lang = langFromPath(filePath);
  const maxLineNo = rows.reduce((acc, r) => Math.max(acc, r.oldNo ?? 0, r.newNo ?? 0), 0);
  const gutterW = Math.max(4, String(maxLineNo).length);

  return (
    <Box flexDirection="column">
      {rows.map((r, idx) => {
        if (r.kind === "hdr") {
          return (
            <Box key={idx}>
              <Text bold={!noColor} color={noColor ? undefined : tokens.muted}>
                {r.body}
              </Text>
            </Box>
          );
        }
        if (r.kind === "hunk") {
          return (
            <Box key={idx}>
              <Text bold={!noColor} color={noColor ? undefined : tokens.diffHunk}>
                {r.body}
              </Text>
            </Box>
          );
        }
        if (r.kind === "+") {
          const ln = String(r.newNo).padStart(gutterW);
          const code = highlightCodeLine(r.body, lang, tokens, noColor);
          return (
            <Box key={idx} backgroundColor={noColor ? undefined : tokens.diffAddBg}>
              <Text bold={!noColor} color={noColor ? undefined : tokens.diffAddFg}>
                {`${ln} + `}
              </Text>
              <Text color={noColor ? undefined : tokens.textPrimary}>{code}</Text>
            </Box>
          );
        }
        if (r.kind === "-") {
          const ln = String(r.oldNo).padStart(gutterW);
          const code = highlightCodeLine(r.body, lang, tokens, noColor);
          return (
            <Box key={idx} backgroundColor={noColor ? undefined : tokens.diffDelBg}>
              <Text bold={!noColor} color={noColor ? undefined : tokens.diffDelFg}>
                {`${ln} - `}
              </Text>
              <Text color={noColor ? undefined : tokens.textPrimary}>{code}</Text>
            </Box>
          );
        }
        const ln = String(r.newNo).padStart(gutterW);
        const code = highlightCodeLine(r.body, lang, tokens, noColor);
        return (
          <Box key={idx}>
            <Text color={noColor ? undefined : tokens.muted}>{`${ln}   `}</Text>
            <Text color={noColor ? undefined : tokens.muted}>{code}</Text>
          </Box>
        );
      })}
    </Box>
  );
};

type SplitPair =
  | { readonly kind: "meta"; readonly metaKind: "hdr" | "hunk"; readonly body: string }
  | {
      readonly kind: "pair";
      readonly left: (DiffRow & { kind: "-" | " " }) | null;
      readonly right: (DiffRow & { kind: "+" | " " }) | null;
    };

function pairSplitRows(rows: readonly DiffRow[]): SplitPair[] {
  const out: SplitPair[] = [];
  let i = 0;
  while (i < rows.length) {
    const cur = rows[i]!;
    if (cur.kind === "hdr" || cur.kind === "hunk") {
      out.push({ kind: "meta", metaKind: cur.kind, body: cur.body });
      i += 1;
    } else if (cur.kind === " ") {
      out.push({ kind: "pair", left: cur, right: cur });
      i += 1;
    } else {
      const dels: Array<DiffRow & { kind: "-" }> = [];
      const adds: Array<DiffRow & { kind: "+" }> = [];
      while (i < rows.length) {
        const row = rows[i]!;
        if (row.kind === "-") {
          dels.push(row);
        } else if (row.kind === "+") {
          adds.push(row);
        } else {
          break;
        }
        i += 1;
      }
      const len = Math.max(dels.length, adds.length);
      for (let k = 0; k < len; k += 1) {
        out.push({ kind: "pair", left: dels[k] ?? null, right: adds[k] ?? null });
      }
    }
  }
  return out;
}

export const SplitDiff: React.FC<DiffBodyProps> = ({ rows, filePath }) => {
  const { tokens, glyphs, noColor } = useTheme();
  const lang = langFromPath(filePath);
  const pairs = useMemo(() => pairSplitRows(rows), [rows]);
  const maxLineNo = rows.reduce((acc, r) => Math.max(acc, r.oldNo ?? 0, r.newNo ?? 0), 0);
  const gutterW = Math.max(4, String(maxLineNo).length);

  return (
    <Box flexDirection="column" width="100%">
      {pairs.map((p, idx) => {
        if (p.kind === "meta") {
          return (
            <Box key={idx} width="100%">
              <Text
                bold={p.metaKind === "hunk" && !noColor}
                color={noColor ? undefined : p.metaKind === "hunk" ? tokens.diffHunk : tokens.muted}
              >
                {p.body}
              </Text>
            </Box>
          );
        }
        const left = p.left;
        const right = p.right;
        return (
          <Box key={idx} flexDirection="row" width="100%">
            <Box
              flexGrow={1}
              flexBasis={0}
              backgroundColor={!noColor && left?.kind === "-" ? tokens.diffDelBg : undefined}
            >
              {left ? (
                left.kind === "-" ? (
                  <>
                    <Text bold={!noColor} color={noColor ? undefined : tokens.diffDelFg}>
                      {`${String(left.oldNo).padStart(gutterW)} - `}
                    </Text>
                    <Text color={noColor ? undefined : tokens.textPrimary}>
                      {highlightCodeLine(left.body, lang, tokens, noColor)}
                    </Text>
                  </>
                ) : (
                  <Text color={noColor ? undefined : tokens.muted}>
                    {`${String(left.oldNo).padStart(gutterW)}   ${highlightCodeLine(left.body, lang, tokens, noColor)}`}
                  </Text>
                )
              ) : (
                <Text>{""}</Text>
              )}
            </Box>
            <Box width={3} flexShrink={0} justifyContent="center">
              <Text color={noColor ? undefined : tokens.muted}>{` ${glyphs.boxVt} `}</Text>
            </Box>
            <Box
              flexGrow={1}
              flexBasis={0}
              backgroundColor={!noColor && right?.kind === "+" ? tokens.diffAddBg : undefined}
            >
              {right ? (
                right.kind === "+" ? (
                  <>
                    <Text bold={!noColor} color={noColor ? undefined : tokens.diffAddFg}>
                      {`${String(right.newNo).padStart(gutterW)} + `}
                    </Text>
                    <Text color={noColor ? undefined : tokens.textPrimary}>
                      {highlightCodeLine(right.body, lang, tokens, noColor)}
                    </Text>
                  </>
                ) : (
                  <Text color={noColor ? undefined : tokens.muted}>
                    {`${String(right.newNo).padStart(gutterW)}   ${highlightCodeLine(right.body, lang, tokens, noColor)}`}
                  </Text>
                )
              ) : (
                <Text>{""}</Text>
              )}
            </Box>
          </Box>
        );
      })}
    </Box>
  );
};

export interface DiffPanelProps {
  readonly filePath: string;
  readonly diff: string;
  readonly titlePrefix?: string;
  readonly splitThreshold?: number;
  readonly widthOverride?: number;
  readonly borderColor?: string;
}

export const DiffPanel: React.FC<DiffPanelProps> = React.memo(
  ({ filePath, diff, titlePrefix = "Diff", splitThreshold = 120, widthOverride, borderColor }) => {
    const { tokens, glyphs, noColor } = useTheme();
    const { columns } = useWindowSize();
    const cols = widthOverride ?? columns ?? 80;

    const { rows, added, removed } = useMemo(() => {
      const parsed = parseDiffRows(diff);
      return {
        rows: parsed,
        added: parsed.filter((r) => r.kind === "+").length,
        removed: parsed.filter((r) => r.kind === "-").length,
      };
    }, [diff]);

    const useSplit = cols > splitThreshold;
    const displayPath =
      titlePrefix === "Preview Diff"
        ? path.basename(filePath)
        : middleTruncate(filePath, Math.max(16, cols - 28));
    const resolvedBorder = noColor ? undefined : (borderColor ?? tokens.primary);

    return (
      <Box
        borderStyle={glyphs.borderStyle}
        borderColor={resolvedBorder}
        flexDirection="column"
        paddingX={1}
        width="100%"
      >
        <Box>
          <Text bold={!noColor}>{`${titlePrefix}: ${displayPath} `}</Text>
          <Text color={noColor ? undefined : tokens.success}>{`+${added}`}</Text>
          <Text>{" "}</Text>
          <Text color={noColor ? undefined : tokens.error}>{`-${removed}`}</Text>
        </Box>
        {useSplit ? (
          <SplitDiff rows={rows} filePath={filePath} />
        ) : (
          <UnifiedDiff rows={rows} filePath={filePath} />
        )}
      </Box>
    );
  },
);
