import path from "node:path";
import React from "react";
import { Box, Text, useWindowSize } from "ink";
import type { AgentMode, DiffPayload, TodoItem } from "../types.js";
import { formatTok, shortArg, useTheme } from "./tokens.js";

export interface UserTurnBlockProps {
  readonly text: string;
  readonly mode: AgentMode;
  readonly shell?: boolean;
}

export const UserTurnBlock: React.FC<UserTurnBlockProps> = React.memo(({ text, mode, shell = false }) => {
  const { tokens, glyphs, noColor } = useTheme();
  const badgeColor = noColor
    ? undefined
    : shell
      ? tokens.shell
      : mode === "PLAN"
        ? tokens.plan
        : tokens.build;
  const lines = text.split(/\r?\n/);

  return (
    <Box
      flexDirection="column"
      width="100%"
      marginTop={1}
      paddingX={1}
      backgroundColor={noColor ? undefined : tokens.surfaceElevated}
    >
      {lines.map((ln, idx) => (
        <Box key={idx} flexDirection="row">
          <Text bold={!noColor} color={badgeColor}>
            {idx === 0 ? `${glyphs.promptArrow} ` : "  "}
          </Text>
          <Text bold={!noColor} color={noColor ? undefined : tokens.textPrimary}>
            {ln}
          </Text>
        </Box>
      ))}
    </Box>
  );
});

export interface ExploreSummary {
  readonly files: readonly string[];
  readonly searches: number;
  readonly lists: number;
}

export interface ToolDisplayInfo {
  readonly label: string;
  readonly argPreview: string;
  readonly added: number;
  readonly removed: number;
}

const LABEL_MAP: Record<string, readonly [string, string]> = {
  read_file: ["Read", "path"],
  write_file: ["Write", "path"],
  edit_file: ["Edit", "path"],
  list_dir: ["List", "path"],
  glob: ["Glob", "pattern"],
  grep: ["Grep", "pattern"],
  bash: ["Bash", "command"],
  web_fetch: ["Fetch", "url"],
  todo_list: ["Todos", "todos"],
  task: ["Task", "agent_type"],
  memory_save: ["MemorySave", "target"],
  memory_update: ["MemoryUpdate", "target"],
  memory_delete: ["MemoryDelete", "target"],
  session_search: ["Recall", "query"],
};

export function toolDisplayParts(
  name: string,
  args: Record<string, unknown>,
  diff: DiffPayload | null = null,
): ToolDisplayInfo {
  const mapped = LABEL_MAP[name];
  const label = mapped ? mapped[0] : name;
  const key = mapped ? mapped[1] : "";

  let argPreview = "";
  if (name === "todo_list") {
    const todos = Array.isArray(args.todos) ? args.todos : [];
    argPreview = `${todos.length} items`;
  } else if (name === "list_dir") {
    argPreview = shortArg(args.path ?? ".");
  } else if (key && key in args) {
    argPreview = shortArg(args[key]);
  } else {
    const firstVal = Object.values(args)[0];
    argPreview = firstVal !== undefined ? shortArg(firstVal) : "";
  }

  let added = 0;
  let removed = 0;
  if (diff) {
    for (const ln of diff.diff.split(/\r?\n/)) {
      if (ln.startsWith("+") && !ln.startsWith("+++")) added += 1;
      else if (ln.startsWith("-") && !ln.startsWith("---")) removed += 1;
    }
  }

  return { label, argPreview, added, removed };
}

export function verbForTool(name: string, args: Record<string, unknown>): string {
  if (name === "read_file") return `Reading ${shortArg(args.path ?? "file", 32)}...`;
  if (name === "write_file" || name === "edit_file") return `Editing ${shortArg(args.path ?? "file", 32)}...`;
  if (name === "bash") {
    const cmd = shortArg(args.command ?? "", 28);
    return cmd.includes("pytest") || cmd.includes("vitest") || cmd.includes("test")
      ? "Running tests..."
      : `Running ${cmd}...`;
  }
  if (name === "grep" || name === "glob" || name === "list_dir") return "Searching files...";
  if (name === "web_fetch") return "Fetching web page...";
  if (name === "task") return `Running ${String(args.agent_type ?? "subagent")} subagent...`;
  if (name.startsWith("memory_") || name === "session_search") return "Accessing memory...";
  return `Running ${name}...`;
}

export interface CollapsedResult {
  readonly isError: boolean;
  readonly previewLines: string[];
  readonly wasTruncated: boolean;
}

export function collapseResult(name: string, result: string): CollapsedResult {
  const low = result.toLowerCase();
  let isError =
    low.startsWith("error") ||
    low.startsWith("permission denied") ||
    low.startsWith("blocked by") ||
    low.startsWith("mcp error") ||
    low.startsWith("user declined") ||
    low.startsWith("rejected:");

  const lines = result
    .split(/\r?\n/)
    .map((ln) => ln.trimEnd())
    .filter((ln) => ln.trim().length > 0);

  if (name === "bash" && lines[0]?.startsWith("Exit code:")) {
    const code = (lines[0].split(":", 2)[1] ?? "0").trim();
    isError = isError || code !== "0";
    const body = lines.slice(1);
    if (body.length === 0) {
      return { isError, previewLines: [`exit ${code}`], wasTruncated: false };
    }
    const shown = body.slice(0, 3);
    const trunc = body.length > 3;
    if (trunc) {
      shown.push(`... (+${body.length - 3} more lines)`);
    }
    shown[0] = `exit ${code} - ${shown[0]}`;
    return { isError, previewLines: shown, wasTruncated: trunc };
  }

  if (name === "read_file" && lines[0]) {
    const head = lines[0];
    if (head.includes("(lines ")) {
      const rest = head.split("(lines ", 2)[1]?.replace(/\)$/, "") ?? "";
      return { isError, previewLines: [`lines ${rest}`], wasTruncated: lines.length > 4 };
    }
    return { isError, previewLines: [head], wasTruncated: lines.length > 4 };
  }

  if ((name === "write_file" || name === "edit_file") && lines[0]) {
    let summary = lines[0];
    const toIdx = summary.lastIndexOf(" to ");
    if (toIdx !== -1 && summary.startsWith("Wrote ")) {
      const prefix = summary.slice(0, toIdx);
      const p = summary.slice(toIdx + 4).replace(/\.$/, "");
      summary = `${prefix} to ${path.basename(p)}.`;
    } else if (summary.startsWith("Edited ")) {
      const rest = summary.slice("Edited ".length);
      const parenIdx = rest.indexOf(" (");
      if (parenIdx !== -1) {
        const p = rest.slice(0, parenIdx);
        const tail = rest.slice(parenIdx + 2);
        summary = `Edited ${path.basename(p)} (${tail}`;
      }
    }
    const extra = lines.slice(1, 4).filter((ln) => ln.includes("LSP diagnostics") || ln.includes(":"));
    return { isError, previewLines: [summary, ...extra], wasTruncated: lines.length > 4 };
  }

  if (lines.length <= 3) {
    return { isError, previewLines: lines.length > 0 ? lines : ["done"], wasTruncated: false };
  }
  return {
    isError,
    previewLines: [...lines.slice(0, 3), `... (+${lines.length - 3} more lines)`],
    wasTruncated: true,
  };
}

export const ExploreGroup: React.FC<{ readonly summary: ExploreSummary }> = React.memo(({ summary }) => {
  const { tokens, glyphs, noColor } = useTheme();
  if (summary.files.length === 0 && summary.searches === 0 && summary.lists === 0) {
    return null;
  }

  const parts: string[] = [];
  if (summary.files.length > 0) {
    parts.push(`${summary.files.length} file${summary.files.length === 1 ? "" : "s"}`);
  }
  if (summary.searches > 0) {
    parts.push(`${summary.searches} search${summary.searches === 1 ? "" : "es"}`);
  }
  if (summary.lists > 0) {
    parts.push(`${summary.lists} list${summary.lists === 1 ? "" : "s"}`);
  }

  let preview = summary.files
    .slice(0, 4)
    .map((p) => path.basename(p))
    .join(", ");
  if (summary.files.length > 4) {
    preview += `, +${summary.files.length - 4} more`;
  }

  const railColor = noColor ? undefined : tokens.railAccent;

  return (
    <Box flexDirection="row">
      <Text color={railColor}>{`${glyphs.rail} `}</Text>
      <Text bold={!noColor} color={noColor ? undefined : tokens.primary}>
        {`${glyphs.dot} `}
      </Text>
      <Text>{`Explored ${parts.join(", ")}`}</Text>
      {preview ? <Text color={noColor ? undefined : tokens.muted}>{` (${preview})`}</Text> : null}
    </Box>
  );
});

export interface ToolRowProps {
  readonly name: string;
  readonly args: Record<string, unknown>;
  readonly result: string;
  readonly diff?: DiffPayload | null;
}

export const ToolRow: React.FC<ToolRowProps> = React.memo(({ name, args, result, diff = null }) => {
  const { tokens, glyphs, noColor } = useTheme();
  const display = toolDisplayParts(name, args, diff);
  const collapsed = collapseResult(name, result);
  const mark = collapsed.isError ? glyphs.cross : glyphs.check;
  const markColor = noColor ? undefined : collapsed.isError ? tokens.error : tokens.success;
  const railColor = noColor ? undefined : tokens.railAccent;
  const mutedColor = noColor ? undefined : tokens.muted;

  const branchPrefix = glyphs.isUtf8 ? `${glyphs.boxVt}${glyphs.branch} ` : " +-- ";
  const contIndent = glyphs.isUtf8 ? `${glyphs.boxVt}    ` : "     ";
  return (
    <Box flexDirection="column">
      <Box flexDirection="row">
        <Text color={railColor}>{`${glyphs.rail} `}</Text>
        <Text bold={!noColor} color={noColor ? undefined : tokens.primary}>
          {`${glyphs.dot} `}
        </Text>
        <Text>{`${display.label}(${display.argPreview})`}</Text>
        {diff ? (
          <>
            <Text color={noColor ? undefined : tokens.success}>{` +${display.added}`}</Text>
            <Text color={noColor ? undefined : tokens.error}>{` -${display.removed}`}</Text>
          </>
        ) : null}
      </Box>
      {collapsed.previewLines.map((ln, idx) =>
        idx === 0 ? (
          <Box key={idx} flexDirection="row">
            <Text color={railColor}>{glyphs.rail}</Text>
            <Text color={mutedColor}>{branchPrefix}</Text>
            <Text color={markColor}>{`${mark} `}</Text>
            <Text>{ln}</Text>
          </Box>
        ) : (
          <Box key={idx} flexDirection="row">
            <Text color={railColor}>{glyphs.rail}</Text>
            <Text color={mutedColor}>{`${contIndent}${ln}`}</Text>
          </Box>
        ),
      )}
      {collapsed.wasTruncated ? (
        <Box flexDirection="row">
          <Text color={railColor}>{glyphs.rail}</Text>
          <Text color={mutedColor}>
            {`${contIndent}(use /expand or Ctrl+X o for full output)`}
          </Text>
        </Box>
      ) : null}
    </Box>
  );
});

export interface TodoChecklistProps {
  readonly todos: readonly TodoItem[];
}

export const TodoChecklist: React.FC<TodoChecklistProps> = React.memo(({ todos }) => {
  const { tokens, glyphs, noColor } = useTheme();
  if (todos.length === 0) return null;
  const done = todos.filter((x) => x.status === "completed").length;

  return (
    <Box
      borderStyle={glyphs.borderStyle}
      borderColor={noColor ? undefined : tokens.primary}
      flexDirection="column"
      paddingX={1}
    >
      <Text bold={!noColor}>{`Tasks (${done}/${todos.length})`}</Text>
      {todos.map((item) => {
        const icon =
          item.status === "completed"
            ? glyphs.todoDone
            : item.status === "in_progress"
              ? glyphs.todoDoing
              : glyphs.todoTodo;
        const iconColor = noColor
          ? undefined
          : item.status === "completed"
            ? tokens.success
            : item.status === "in_progress"
              ? tokens.warning
              : tokens.muted;
        return (
          <Box key={item.id}>
            <Text color={iconColor}>{` ${icon} `}</Text>
            <Text
              strikethrough={item.status === "completed" && !noColor}
              color={item.status === "completed" && !noColor ? tokens.muted : undefined}
            >
              {item.content}
            </Text>
          </Box>
        );
      })}
    </Box>
  );
});

export interface ThinkingViewProps {
  readonly text: string;
  readonly elapsedSec: number;
  readonly expanded: boolean;
}

export const ThinkingView: React.FC<ThinkingViewProps> = React.memo(({ text, elapsedSec, expanded }) => {
  const { tokens, glyphs, noColor } = useTheme();
  const { columns } = useWindowSize();
  const trimmed = text.trim();
  if (!trimmed) return null;
  const maxThoughtLen = Math.max(16, (columns || 80) - 46);
  const firstLn = shortArg(trimmed.split(/\r?\n/)[0] ?? "", maxThoughtLen);
  const railColor = noColor ? undefined : tokens.railAccent;

  if (expanded) {
    return (
      <Box
        borderStyle={glyphs.borderStyle}
        borderColor={noColor ? undefined : tokens.railAccent}
        flexDirection="column"
        paddingX={1}
        width="100%"
      >
        <Text bold={!noColor}>{`Thought (${elapsedSec.toFixed(1)}s)`}</Text>
        <Text>{trimmed}</Text>
      </Box>
    );
  }

  return (
    <Box flexDirection="row">
      <Text color={railColor}>{`${glyphs.rail} `}</Text>
      <Text color={noColor ? undefined : tokens.muted}>
        {`+ Thought: ${firstLn} (${elapsedSec.toFixed(1)}s - /thinking for future turns)`}
      </Text>
    </Box>
  );
});

export interface TurnFooterProps {
  readonly mode: string;
  readonly model: string;
  readonly duration: number;
  readonly totalTokens: number;
  readonly costUsd: number;
}

export const TurnFooter: React.FC<TurnFooterProps> = React.memo(
  ({ mode, model, duration, totalTokens, costUsd }) => {
    const { tokens, glyphs, noColor } = useTheme();
    const modeColor = noColor ? undefined : mode === "BUILD" ? tokens.build : tokens.plan;
    const costStr = costUsd >= 0.0001 ? `$${costUsd.toFixed(4)}` : "$0.00";

    return (
      <Box marginTop={0}>
        <Text bold={!noColor} color={modeColor}>
          {`${glyphs.footerMark} ${mode}`}
        </Text>
        <Text color={noColor ? undefined : tokens.muted}>
          {` · ${model} · ${duration.toFixed(1)}s · ${formatTok(totalTokens)} tok · ${costStr}`}
        </Text>
      </Box>
    );
  },
);

export interface ExpandedOutputPanelProps {
  readonly label: string;
  readonly body: string;
}

export const ExpandedOutputPanel: React.FC<ExpandedOutputPanelProps> = React.memo(({ label, body }) => {
  const { tokens, glyphs, noColor } = useTheme();
  return (
    <Box
      borderStyle={glyphs.borderStyle}
      borderColor={noColor ? undefined : tokens.primary}
      flexDirection="column"
      paddingX={1}
    >
      <Text bold={!noColor}>{`Full Output: ${label}`}</Text>
      <Text>{body || "(empty)"}</Text>
    </Box>
  );
});
