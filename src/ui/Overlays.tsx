import React, { useMemo, useState } from "react";
import { Box, Text, useInput, usePaste, useWindowSize } from "ink";
import type { ApprovalDecision, DiffPayload } from "../types.js";
import { DiffPanel } from "./DiffView.js";
import { getBreakpoint, middleTruncate, shortArg, useTheme } from "./tokens.js";

export interface ApprovalPromptProps {
  readonly toolName: string;
  readonly detail: string;
  readonly diffPreview?: DiffPayload | null;
  readonly isActive?: boolean;
  readonly widthOverride?: number;
  readonly onResolve: (decision: ApprovalDecision) => void;
}

export const ApprovalPrompt: React.FC<ApprovalPromptProps> = ({
  toolName,
  detail,
  diffPreview = null,
  isActive = true,
  widthOverride,
  onResolve,
}) => {
  const { tokens, glyphs, noColor } = useTheme();
  const { columns } = useWindowSize();
  const cols = widthOverride ?? columns ?? 80;

  const [phase, setPhase] = useState<"choice" | "feedback">("choice");
  const [feedback, setFeedback] = useState("");
  const feedbackRef = React.useRef("");

  usePaste(
    (pasted) => {
      if (phase !== "feedback") return;
      const clean = pasted.replace(/[\r\n]+/g, " ");
      feedbackRef.current += clean;
      setFeedback(feedbackRef.current);
    },
    { isActive: isActive && phase === "feedback" },
  );

  useInput(
    (input, key) => {
      if (phase === "feedback") {
        if (key.escape) {
          setPhase("choice");
          return;
        }
        if (key.ctrl && input === "c") {
          onResolve({ kind: "deny" });
          return;
        }
        if (key.return) {
          onResolve({
            kind: "reject",
            reason: feedbackRef.current.trim() || "User rejected this action.",
          });
          return;
        }
        if (key.backspace || key.delete) {
          feedbackRef.current = feedbackRef.current.slice(0, -1);
          setFeedback(feedbackRef.current);
          return;
        }
        if (input && !key.ctrl && !key.meta) {
          feedbackRef.current += input;
          setFeedback(feedbackRef.current);
        }
        return;
      }

      if (key.escape || (key.ctrl && input === "c")) {
        onResolve({ kind: "deny" });
        return;
      }
      const ch = input.toLowerCase();
      if (ch === "y") {
        onResolve({ kind: "allow" });
      } else if (ch === "n") {
        onResolve({ kind: "deny" });
      } else if (ch === "a") {
        onResolve({ kind: "always" });
      } else if (ch === "p") {
        onResolve({ kind: "project" });
      } else if (ch === "r") {
        setPhase("feedback");
      }
    },
    { isActive },
  );

  const shortDetail = shortArg(detail, Math.max(16, Math.min(84, cols - 18)));
  const isCompact = cols < 72;

  return (
    <Box flexDirection="column" gap={1}>
      {diffPreview ? (
        <DiffPanel
          filePath={diffPreview.path}
          diff={diffPreview.diff}
          titlePrefix="Preview Diff"
          widthOverride={cols}
          borderColor={tokens.warning}
        />
      ) : null}
      <Box
        borderStyle={glyphs.borderStyle}
        borderColor={noColor ? undefined : tokens.warning}
        flexDirection="column"
        paddingX={1}
      >
        <Text bold={!noColor} color={noColor ? undefined : tokens.warning}>
          {"Approval Required"}
        </Text>
        <Box marginTop={0}>
          <Text bold={!noColor}>{"Allow "}</Text>
          <Text bold={!noColor} color={noColor ? undefined : tokens.primary}>
            {toolName}
          </Text>
          <Text bold={!noColor}>{` (${shortDetail})?`}</Text>
        </Box>

        <Box flexDirection={isCompact ? "column" : "row"} marginTop={0}>
          <Box>
            <Text bold={!noColor} color={noColor ? undefined : tokens.success}>
              {"  [y]"}
            </Text>
            <Text>{"es"}</Text>
            <Text bold={!noColor} color={noColor ? undefined : tokens.error}>
              {"  [n]"}
            </Text>
            <Text>{"o"}</Text>
            <Text bold={!noColor} color={noColor ? undefined : tokens.warning}>
              {"  [a]"}
            </Text>
            <Text>{"lways this session"}</Text>
          </Box>
          <Box>
            <Text bold={!noColor} color={noColor ? undefined : tokens.primary}>
              {"  [p]"}
            </Text>
            <Text>{"roject always"}</Text>
            <Text bold={!noColor} color={noColor ? undefined : tokens.syntaxKeyword}>
              {"  [r]"}
            </Text>
            <Text>{"eject with feedback"}</Text>
          </Box>
        </Box>

        {phase === "feedback" ? (
          <Box marginTop={1}>
            <Text bold={!noColor} color={noColor ? undefined : tokens.syntaxKeyword}>
              {"Tell OpenAgent what to do differently: "}
            </Text>
            <Text>{feedback}</Text>
            <Text inverse>{isActive ? " " : ""}</Text>
          </Box>
        ) : (
          <Box marginTop={1}>
            <Text bold={!noColor} color={noColor ? undefined : tokens.warning}>
              {"Choice [y/n/a/p/r]: "}
            </Text>
          </Box>
        )}
      </Box>
    </Box>
  );
};

export interface PickerOption {
  readonly id: string;
  readonly label: string;
}

export interface OptionPickerProps {
  readonly title: string;
  readonly options: readonly PickerOption[];
  readonly isActive?: boolean;
  readonly searchable?: boolean;
  readonly onSelect: (id: string | null) => void;
}

export const OptionPicker: React.FC<OptionPickerProps> = ({
  title,
  options,
  isActive = true,
  searchable = true,
  onSelect,
}) => {
  const { tokens, glyphs, noColor } = useTheme();
  const { columns } = useWindowSize();
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const cursorRef = React.useRef(0);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => o.label.toLowerCase().includes(q) || o.id.toLowerCase().includes(q));
  }, [options, query]);

  const safeCursor = filtered.length > 0 ? Math.min(cursor, filtered.length - 1) : 0;
  cursorRef.current = safeCursor;
  const windowSize = 14;
  const winStart = Math.max(0, Math.min(safeCursor - Math.floor(windowSize / 2), Math.max(0, filtered.length - windowSize)));
  const visible = filtered.slice(winStart, winStart + windowSize);

  useInput(
    (input, key) => {
      if (key.escape || (key.ctrl && input === "c")) {
        onSelect(null);
        return;
      }
      if (key.return) {
        const idx = filtered.length > 0 ? Math.min(cursorRef.current, filtered.length - 1) : 0;
        onSelect(filtered[idx]?.id ?? null);
        return;
      }
      if (key.upArrow || (!searchable && input === "k")) {
        const next = filtered.length > 0 ? (cursorRef.current - 1 + filtered.length) % filtered.length : 0;
        cursorRef.current = next;
        setCursor(next);
        return;
      }
      if (key.downArrow || (!searchable && input === "j")) {
        const next = filtered.length > 0 ? (cursorRef.current + 1) % filtered.length : 0;
        cursorRef.current = next;
        setCursor(next);
        return;
      }
      if (!searchable && input === "q") {
        onSelect(null);
        return;
      }
      if (searchable) {
        if (key.backspace || key.delete) {
          setQuery((q) => q.slice(0, -1));
          cursorRef.current = 0;
          setCursor(0);
          return;
        }
        if (input && !key.ctrl && !key.meta) {
          setQuery((q) => q + input);
          cursorRef.current = 0;
          setCursor(0);
        }
      }
    },
    { isActive },
  );

  const maxLabel = Math.max(32, (columns || 80) - 10);

  return (
    <Box
      borderStyle={glyphs.borderStyle}
      borderColor={noColor ? undefined : tokens.primary}
      flexDirection="column"
      paddingX={1}
    >
      <Box>
        <Text bold={!noColor} color={noColor ? undefined : tokens.primary}>
          {title}
        </Text>
        <Text color={noColor ? undefined : tokens.muted}>
          {" (Up/Down, Enter to pick, Esc to cancel)"}
        </Text>
      </Box>
      {searchable ? (
        <Box marginBottom={1}>
          <Text color={noColor ? undefined : tokens.muted}>{"Filter: "}</Text>
          {query ? (
            <>
              <Text>{query}</Text>
              <Text inverse>{isActive ? " " : ""}</Text>
            </>
          ) : (
            <>
              <Text inverse>{isActive ? " " : ""}</Text>
              <Text color={noColor ? undefined : tokens.muted}>{" (type to filter)"}</Text>
            </>
          )}
        </Box>
      ) : null}
      {visible.length === 0 ? (
        <Text color={noColor ? undefined : tokens.muted}>{"  (no matching options)"}</Text>
      ) : (
        visible.map((opt, vIdx) => {
          const idx = winStart + vIdx;
          const isCurrent = idx === safeCursor;
          const label = middleTruncate(opt.label, maxLabel);
          if (isCurrent) {
            return (
              <Box
                key={opt.id}
                backgroundColor={noColor ? undefined : tokens.menuCurBg}
              >
                <Text
                  bold
                  inverse={noColor}
                  color={noColor ? undefined : tokens.menuCurFg}
                >
                  {` > ${label} `}
                </Text>
              </Box>
            );
          }
          return (
            <Box key={opt.id}>
              <Text>{`   ${label}`}</Text>
            </Box>
          );
        })
      )}
      {filtered.length > windowSize ? (
        <Box marginTop={0}>
          <Text color={noColor ? undefined : tokens.muted}>
            {`  Showing ${winStart + 1}-${winStart + visible.length} of ${filtered.length}`}
          </Text>
        </Box>
      ) : null}
    </Box>
  );
};

export interface SessionTableRow {
  readonly id?: string;
  readonly session_id?: string;
  readonly updated_at?: string;
  readonly message_count?: number;
  readonly title?: string | null;
  readonly summary?: string | null;
}

export const SessionsTable: React.FC<{ readonly rows: readonly SessionTableRow[] }> = React.memo(({ rows }) => {
  const { tokens, glyphs, noColor } = useTheme();
  const { columns } = useWindowSize();
  const cols = columns || 80;
  const isCompact = getBreakpoint(cols) === "compact";
  const maxTitle = Math.max(18, cols - (isCompact ? 6 : 52));

  return (
    <Box
      borderStyle={glyphs.borderStyle}
      borderColor={noColor ? undefined : tokens.primary}
      flexDirection="column"
      paddingX={1}
    >
      <Text bold={!noColor} color={noColor ? undefined : tokens.primary}>
        {"Saved Sessions"}
      </Text>
      {!isCompact ? (
        <Box marginTop={1}>
          <Box width={24} flexShrink={0}>
            <Text bold={!noColor}>{"ID"}</Text>
          </Box>
          <Box width={21} flexShrink={0}>
            <Text bold={!noColor}>{"Updated"}</Text>
          </Box>
          <Box width={6} flexShrink={0}>
            <Text bold={!noColor}>{"Msgs"}</Text>
          </Box>
          <Box flexGrow={1}>
            <Text bold={!noColor}>{"Title / Summary"}</Text>
          </Box>
        </Box>
      ) : null}
      {rows.length === 0 ? (
        <Text color={noColor ? undefined : tokens.muted}>{"(no saved sessions)"}</Text>
      ) : (
        rows.map((r, i) => {
          const sid = String(r.id ?? r.session_id ?? "");
          const title = String(r.title || r.summary || "(untitled)").slice(0, maxTitle);
          const msgs = r.message_count !== undefined ? String(r.message_count) : "-";
          if (isCompact) {
            return (
              <Box key={`${sid}-${i}`} flexDirection="column" marginTop={1}>
                <Box>
                  <Text color={noColor ? undefined : tokens.primary}>{sid}</Text>
                  <Text color={noColor ? undefined : tokens.muted}>{` · ${msgs}m · ${String(r.updated_at ?? "")}`}</Text>
                </Box>
                <Text>{`  ${title}`}</Text>
              </Box>
            );
          }
          return (
            <Box key={`${sid}-${i}`}>
              <Box width={24} flexShrink={0}>
                <Text color={noColor ? undefined : tokens.primary}>{sid}</Text>
              </Box>
              <Box width={21} flexShrink={0}>
                <Text color={noColor ? undefined : tokens.muted}>{String(r.updated_at ?? "")}</Text>
              </Box>
              <Box width={6} flexShrink={0}>
                <Text>{msgs}</Text>
              </Box>
              <Box flexGrow={1}>
                <Text>{title}</Text>
              </Box>
            </Box>
          );
        })
      )}
    </Box>
  );
});

export interface KeyValuePanelProps {
  readonly title: string;
  readonly rows: ReadonlyArray<readonly [string, string]>;
  readonly borderColor?: string;
}

export const KeyValuePanel: React.FC<KeyValuePanelProps> = React.memo(({ title, rows, borderColor }) => {
  const { tokens, glyphs, noColor } = useTheme();
  const { columns } = useWindowSize();
  const keyW = (columns || 80) < 72 ? 14 : 18;
  const color = noColor ? undefined : (borderColor ?? tokens.primary);
  return (
    <Box borderStyle={glyphs.borderStyle} borderColor={color} flexDirection="column" paddingX={1}>
      <Text bold={!noColor} color={color}>
        {title}
      </Text>
      {rows.map(([k, v], i) => (
        <Box key={`${k}-${i}`}>
          <Box width={keyW} flexShrink={0}>
            <Text color={noColor ? undefined : tokens.muted}>{k}</Text>
          </Box>
          <Box flexGrow={1}>
            <Text>{v}</Text>
          </Box>
        </Box>
      ))}
    </Box>
  );
});

export const TextBoxPanel: React.FC<{
  readonly title: string;
  readonly body: string;
  readonly borderColor?: string;
}> = React.memo(({ title, body, borderColor }) => {
  const { tokens, glyphs, noColor } = useTheme();
  const color = noColor ? undefined : (borderColor ?? tokens.primary);
  return (
    <Box borderStyle={glyphs.borderStyle} borderColor={color} flexDirection="column" paddingX={1}>
      <Text bold={!noColor} color={color}>
        {title}
      </Text>
      <Text>{body || "(empty)"}</Text>
    </Box>
  );
});
