import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Box } from "ink";
import { render } from "ink-testing-library";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OpenAgent } from "../src/agent.js";
import { OpenAgentApp } from "../src/cli.js";
import { createConfig } from "../src/config.js";
import type { BaseLLM, ChatOptions } from "../src/llm.js";
import { checkPermission } from "../src/safety.js";
import type { ApprovalDecision, LLMResponse } from "../src/types.js";
import {
  Composer,
  expandPromptReferences,
  getCompletions,
  MODE_VARIANTS,
  scanProjectFiles,
  StatusBar,
} from "../src/ui/Composer.js";
import { DiffPanel } from "../src/ui/DiffView.js";
import { ApprovalPrompt, OptionPicker } from "../src/ui/Overlays.js";
import { Banner, MarkdownView, OPENAGENT_VERBS, Spinner } from "../src/ui/primitives.js";
import { APERTURE_UTF8, getGlyphs, middleTruncate, resolveTheme, ThemeProvider } from "../src/ui/tokens.js";
import {
  ExploreGroup,
  ExpandedOutputPanel,
  ThinkingView,
  TodoChecklist,
  ToolRow,
  TurnFooter,
  UserTurnBlock,
} from "../src/ui/ToolViews.js";

const tempDirs: string[] = [];
const prevHome = process.env.OPENAGENT_HOME;

afterEach(() => {
  if (prevHome === undefined) delete process.env.OPENAGENT_HOME;
  else process.env.OPENAGENT_HOME = prevHome;
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("Ink TUI components, tokens, completer, overlays, and interactions", () => {
  it("renders Banner, ToolRow, DiffPanel, TodoChecklist, and TurnFooter", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oa-ui1-"));
    tempDirs.push(tmp);
    const cfg = createConfig({
      projectDir: tmp,
      cwd: tmp,
      model: "gemini-3.5-flash-lite",
      mode: "BUILD",
      approval: "auto-edit",
    });

    const diffStr = "--- a/src/app.py\n+++ b/src/app.py\n@@ -1 +1 @@\n-old\n+new\n";
    const view = render(
      <ThemeProvider theme="dark">
        <Box flexDirection="column">
          <Banner config={cfg} sessionId="20261208-demo" skillCount={1} mcpCount={2} widthOverride={90} />
          <ToolRow
            name="edit_file"
            args={{ path: "src/app.py" }}
            result="Edited src/app.py (1 replacement)."
            diff={{ path: "src/app.py", diff: diffStr }}
          />
          <DiffPanel filePath="src/app.py" diff={diffStr} widthOverride={90} />
          <TodoChecklist
            todos={[
              { id: "1", content: "Run pytest", status: "completed" },
              { id: "2", content: "Ship UI", status: "in_progress" },
            ]}
          />
          <TurnFooter mode="BUILD" model="gemini-3.5-flash-lite" duration={1.2} totalTokens={420} costUsd={0.0005} />
        </Box>
      </ThemeProvider>,
    );

    try {
      const out = view.lastFrame() ?? "";
      expect(out).toContain("v0.1.0");
      expect(out).toContain("/help");
      expect(out).toContain("/init");
      expect(out).toContain("Tab");
      expect(out).toContain("Edit(src/app.py)");
      expect(out).toContain("+1");
      expect(out).toContain("-1");
      expect(out).toContain("Diff: src/app.py");
      expect(out).toContain("Run pytest");
      expect(out).toContain("Ship UI");
      expect(out).toContain("BUILD");
      expect(out).toContain("1.2s");
    } finally {
      view.unmount();
      view.cleanup();
    }
  });

  it("renders ExploreGroup, ThinkingView, SplitDiff (>120 cols), and ExpandedOutputPanel", () => {
    const diffStr = "--- a/a.py\n+++ b/a.py\n@@ -1 +1 @@\n-x = 1\n+x = 2\n";
    const view = render(
      <ThemeProvider theme="nord">
        <Box flexDirection="column" width={132}>
          <ThinkingView text="Inspecting configuration first." elapsedSec={0.5} expanded={false} />
          <ExploreGroup summary={{ files: ["a.py", "b.py"], searches: 1, lists: 0 }} />
          <DiffPanel filePath="a.py" diff={diffStr} widthOverride={132} />
          <ExpandedOutputPanel label="Grep(hello)" body="a.py:1: hello" />
        </Box>
      </ThemeProvider>,
    );
    try {
      const out = view.lastFrame() ?? "";
      expect(out).toContain("Thought: Inspecting configuration first.");
      expect(out).toContain("Explored 2 files, 1 search");
      expect(out).toContain("Full Output: Grep(hello)");
    } finally {
      view.unmount();
      view.cleanup();
    }
  });

  it("completes slash commands and @mentions and expands paste chips + @file#line ranges", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oa-comp-"));
    tempDirs.push(tmp);
    fs.mkdirSync(path.join(tmp, "src"));
    fs.writeFileSync(path.join(tmp, "src", "main.py"), "line1\nline2\nline3\n", "utf8");

    const files = scanProjectFiles(tmp);
    const slashItems = getCompletions("/m", [["/custom", "Custom skill"]], files, []);
    const names = new Set(slashItems.map((c) => c.text));
    expect(names.has("/mode")).toBe(true);
    expect(names.has("/model")).toBe(true);
    expect(names.has("/memory")).toBe(true);
    expect(slashItems.every((c) => Boolean(c.meta))).toBe(true);

    const atItems = getCompletions("check @main", [], files, [["@explore", "Fast search"]]);
    expect(atItems.some((c) => c.text === "@src/main.py")).toBe(true);

    const expanded = expandPromptReferences(
      "Review [Pasted ~3 lines #1] and @src/main.py#2-3",
      { "[Pasted ~3 lines #1]": "def f():\n    pass\n    return 1" },
      tmp,
    );
    expect(expanded).toContain("def f():");
    expect(expanded).toContain('<attached_file path="src/main.py#L2-L3">');
    expect(expanded).toContain("line2");
    expect(expanded).toContain("line3");
    expect(expanded).not.toContain("line1");
  });

  it("respects NO_COLOR and ASCII glyph fallbacks", () => {
    const view = render(
      <ThemeProvider theme="dark" noColor={true} ascii={true}>
        <TodoChecklist todos={[{ id: "1", content: "Check NO_COLOR", status: "completed" }]} />
      </ThemeProvider>,
    );
    try {
      const out = view.lastFrame() ?? "";
      expect(out).not.toContain("\x1b[");
      expect(out).toContain("Check NO_COLOR");
      expect(out).toContain("[x]");
      expect(getGlyphs(true).check).toBe("+");
    } finally {
      view.unmount();
      view.cleanup();
    }
  });

  it("drives ApprovalPrompt interactively with always, deny, and reject-with-feedback", async () => {
    const decisions: ApprovalDecision[] = [];
    const view = render(
      <ThemeProvider theme="dark">
        <ApprovalPrompt
          toolName="write_file"
          detail="c.py"
          diffPreview={{ path: "c.py", diff: "--- a/c.py\n+++ b/c.py\n@@ -0,0 +1 @@\n+x = 1\n" }}
          onResolve={(d) => decisions.push(d)}
        />
      </ThemeProvider>,
    );

    try {
      const initial = view.lastFrame() ?? "";
      expect(initial).toContain("Preview Diff: c.py");
      expect(initial).toContain("Approval Required");

      // Bare Enter must not accidentally approve destructive actions
      view.stdin.write("\r");
      await new Promise((r) => setTimeout(r, 25));
      expect(decisions).toHaveLength(0);

      view.stdin.write("a");
      await vi.waitFor(() => expect(decisions).toHaveLength(1));
      expect(decisions[0]).toEqual({ kind: "always" });

      view.stdin.write("r");
      await vi.waitFor(() => expect(view.lastFrame()).toContain("Tell OpenAgent what to do differently:"));
      view.stdin.write("use pathlib instead");
      await vi.waitFor(() => expect(view.lastFrame()).toContain("use pathlib instead"));
      view.stdin.write("\r");
      await vi.waitFor(() => expect(decisions).toHaveLength(2));
      expect(decisions[1]).toEqual({ kind: "reject", reason: "use pathlib instead" });
    } finally {
      view.unmount();
      view.cleanup();
    }

    // Verify safety.checkPermission integrates sessionAlways + reject reason
    const sessionAlways = new Set<string>();
    const ok1 = await checkPermission(
      "edit_file",
      { path: "a.py" },
      { mode: "BUILD", approval: "suggest", confirmFn: () => "always", sessionAlways },
    );
    expect(ok1.allowed).toBe(true);
    expect(sessionAlways.has("edit_file")).toBe(true);

    const ok2 = await checkPermission(
      "edit_file",
      { path: "b.py" },
      { mode: "BUILD", approval: "suggest", confirmFn: () => false, sessionAlways },
    );
    expect(ok2.allowed).toBe(true);

    const ok3 = await checkPermission(
      "write_file",
      { path: "c.py" },
      { mode: "BUILD", approval: "suggest", confirmFn: () => ["reject", "use pathlib instead"] as const },
    );
    expect(ok3.allowed).toBe(false);
    expect(ok3.reason).toContain("use pathlib instead");
  });

  it("drives OptionPicker arrow navigation and Composer Tab/!/Enter/Ctrl+P/Ctrl+X interactions", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oa-comp-ui-"));
    tempDirs.push(tmp);
    process.env.OPENAGENT_HOME = path.join(tmp, "home");

    let picked: string | null = null;
    const pickerView = render(
      <ThemeProvider theme="dark">
        <OptionPicker
          title="Select Theme"
          searchable={false}
          options={[
            { id: "dark", label: "dark" },
            { id: "light", label: "light" },
            { id: "nord", label: "nord" },
          ]}
          onSelect={(id) => {
            picked = id;
          }}
        />
      </ThemeProvider>,
    );
    try {
      pickerView.stdin.write("\x1b[B");
      await new Promise((r) => setTimeout(r, 30));
      pickerView.stdin.write("\r");
      await vi.waitFor(() => expect(picked).toBe("light"));
    } finally {
      pickerView.unmount();
      pickerView.cleanup();
    }

    let mode: "BUILD" | "PLAN" = "BUILD";
    const submitted: Array<{ text: string; shell: boolean }> = [];
    const shortcuts: string[] = [];

    const compView = render(
      <ThemeProvider theme="dark">
        <Composer
          mode={mode}
          model="gemini-3.5-flash-lite"
          tokensText="10/128k (0%)"
          costText="$0.0000"
          projectName="proj"
          approval="auto-edit"
          isActive={true}
          projectDir={tmp}
          onToggleMode={() => {
            mode = mode === "BUILD" ? "PLAN" : "BUILD";
          }}
          onSubmit={(text, shell) => submitted.push({ text, shell })}
          onSlashShortcut={(cmd) => shortcuts.push(cmd)}
        />
      </ThemeProvider>,
    );
    try {
      expect(compView.lastFrame()).toContain("[BUILD]");
      compView.stdin.write("\t");
      await vi.waitFor(() => expect(mode).toBe("PLAN"));

      compView.stdin.write("!");
      await vi.waitFor(() => expect(compView.lastFrame()).toContain("[SHELL]"));
      compView.stdin.write("ls");
      await vi.waitFor(() => expect(compView.lastFrame()).toContain("ls"));
      compView.stdin.write("\r");
      await vi.waitFor(() => expect(submitted).toHaveLength(1));
      expect(submitted[0]).toEqual({ text: "ls", shell: true });

      compView.stdin.write("\x10"); // Ctrl+P
      await vi.waitFor(() => expect(shortcuts).toContain("/palette"));

      compView.stdin.write("\x18"); // Ctrl+X
      await vi.waitFor(() => expect(compView.lastFrame()).toContain("Leader (Ctrl+X)"));
      compView.stdin.write("t");
      await vi.waitFor(() => expect(shortcuts).toContain("/theme"));
    } finally {
      compView.unmount();
      compView.cleanup();
    }
  });

  it("verifies design tokens, non-double-spaced DiffPanel rows, compact banner, and OpenAgentApp slash commands", async () => {
    const dark = resolveTheme("dark");
    const light = resolveTheme("light");
    const nord = resolveTheme("nord");
    expect(dark.diffAddBg).not.toBe(light.diffAddBg);
    expect(light.diffAddBg).not.toBe(nord.diffAddBg);
    expect(light.syntaxString.toLowerCase()).toBe("#9a3412");
    expect(new Set(Object.keys(MODE_VARIANTS))).toEqual(new Set(["BUILD", "PLAN", "SHELL"]));

    const diffView = render(
      <ThemeProvider theme="dark">
        <DiffPanel
          filePath="app.py"
          diff={"--- a/app.py\n+++ b/app.py\n@@ -1,2 +1,2 @@\n def greet():\n-    return 'hi'\n+    return 'hello'\n"}
          widthOverride={90}
        />
      </ThemeProvider>,
    );
    try {
      const frame = diffView.lastFrame() ?? "";
      const diffLines = frame.split(/\r?\n/).filter((ln) => ln.includes("return") || ln.includes("greet"));
      expect(diffLines).toHaveLength(3);
    } finally {
      diffView.unmount();
      diffView.cleanup();
    }

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oa-narrow-"));
    tempDirs.push(tmp);
    process.env.OPENAGENT_HOME = path.join(tmp, "home");
    const deep = path.join(tmp, "very_long_segment_alpha", "very_long_segment_beta", "proj_name");
    fs.mkdirSync(deep, { recursive: true });

    const narrowView = render(
      <ThemeProvider theme="dark">
        <Banner config={createConfig({ projectDir: deep, cwd: deep })} sessionId="20261208-narrow" skillCount={0} mcpCount={0} widthOverride={56} />
      </ThemeProvider>,
    );
    try {
      const out = narrowView.lastFrame() ?? "";
      expect(out).toContain("OpenAgent");
      expect(out).not.toContain("___");
      expect(middleTruncate(deep, 36)).toContain("...");
    } finally {
      narrowView.unmount();
      narrowView.cleanup();
    }

    // End-to-end OpenAgentApp render + slash command (/theme light, /fork 1, /export transcript.md)
    const proj = path.join(tmp, "app_proj");
    fs.mkdirSync(proj, { recursive: true });
    class SimpleLLM implements BaseLLM {
      async chat(_opts: ChatOptions): Promise<LLMResponse> {
        return {
          text: "ok",
          thoughtSummary: "",
          toolCalls: [],
          inputTokens: 0,
          outputTokens: 0,
          thoughtTokens: 0,
          rawParts: null,
        };
      }
    }
    const agent = new OpenAgent(createConfig({ projectDir: proj, cwd: proj, apiKey: "dummy", approval: "full-auto" }), new SimpleLLM());
    agent.messages = [
      { role: "user", content: "turn one" },
      { role: "assistant", content: "answer one" },
      { role: "user", content: "turn two" },
      { role: "assistant", content: "answer two" },
    ];
    const origSid = agent.sessionId;
    const appView = render(<OpenAgentApp agent={agent} />);
    try {
      await vi.waitFor(() => expect(appView.lastFrame()).toContain("OpenAgent"));
      appView.stdin.write("/theme light");
      await vi.waitFor(() => expect(appView.lastFrame()).toContain("/theme light"));
      appView.stdin.write("\r");
      await vi.waitFor(() => expect(appView.lastFrame()).toContain("Theme switched to light"));
      appView.stdin.write("/fork 1");
      await vi.waitFor(() => expect(appView.lastFrame()).toContain("/fork 1"));
      appView.stdin.write("\r");
      await vi.waitFor(() => expect(appView.lastFrame()).toContain("Forked into new session"));
      expect(agent.sessionId).not.toBe(origSid);
      expect(agent.messages).toHaveLength(2);
      appView.stdin.write("/export transcript.md");
      await vi.waitFor(() => expect(appView.lastFrame()).toContain("/export transcript.md"));
      appView.stdin.write("\r");
      await vi.waitFor(() => expect(fs.existsSync(path.join(proj, "transcript.md"))).toBe(true));
      const exported = fs.readFileSync(path.join(proj, "transcript.md"), "utf8");
      expect(exported).toContain("turn one");
      expect(exported).not.toContain("turn two");

      // Unknown slash command shows warning instead of calling LLM
      appView.stdin.write("/hlp");
      await vi.waitFor(() => expect(appView.lastFrame()).toContain("/hlp"));
      appView.stdin.write("\r");
      await vi.waitFor(() => expect(appView.lastFrame()).toContain("Unknown command '/hlp'"));

      // Draft survives Command Palette (Ctrl+P -> Esc)
      appView.stdin.write("keep my draft");
      await vi.waitFor(() => expect(appView.lastFrame()).toContain("keep my draft"));
      appView.stdin.write("\x10");
      await vi.waitFor(() => expect(appView.lastFrame()).toContain("Command Palette"));
      appView.stdin.write("\x1b");
      await vi.waitFor(() => expect(appView.lastFrame()).toContain("keep my draft"));
    } finally {
      appView.unmount();
      appView.cleanup();
      await agent.close(false);
    }
  });

  it("renders Nordic Instrument defaults, two-column header, aperture Spinner, UserTurnBlock, rails, and 1-line StatusBar", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oa-nordic-"));
    tempDirs.push(tmp);
    const prevTerm = process.env.TERM;
    process.env.TERM = "xterm-256color";
    try {
      const defaultCfg = createConfig({ projectDir: tmp, cwd: tmp, model: "gemini-3.5-flash" });
      expect(defaultCfg.theme).toBe("nord");

      const nord = resolveTheme(undefined);
      expect(nord.name).toBe("nord");
      expect(nord.surfaceBase).toBe("#2E3440");
      expect(nord.surfaceElevated).toBe("#3B4252");
      expect(nord.borderSubtle).toBe("#4C566A");
      expect(nord.primary).toBe("#88C0D0");
      expect(nord.build).toBe("#A3BE8C");
      expect(nord.plan).toBe("#EBCB8B");
      expect(nord.shell).toBe("#D08770");

      for (const width of [80, 120]) {
        const view = render(
          <ThemeProvider>
            <Box flexDirection="column" width={width}>
              <Banner
                config={defaultCfg}
                sessionId="20261208-nord"
                skillCount={2}
                mcpCount={1}
                memoryLabel="loaded"
                shadowGitLabel="active"
                widthOverride={width}
              />
              <UserTurnBlock text="Inspect tokens" mode="BUILD" />
              <ExploreGroup summary={{ files: ["src/ui/tokens.tsx"], searches: 1, lists: 0 }} />
              <ToolRow name="read_file" args={{ path: "src/ui/tokens.tsx" }} result="Read 40 lines" />
              <MarkdownView content={"Updated **Nordic** tokens."} withRail={true} width={width} />
              <Spinner verb="Thinking..." startedAtMs={Date.now() - 1500} tokensCount={320} />
              <StatusBar
                mode="BUILD"
                shellMode={false}
                model="gemini-3.5-flash"
                tokensText="12k/1.0M (1%)"
                costText="$0.0010"
                projectName="OpenAgent_cli"
                approval="auto-edit"
                widthOverride={width}
              />
            </Box>
          </ThemeProvider>,
        );
        try {
          const out = view.lastFrame() ?? "";
          expect(out).toContain("▛▀  ▀▜");
          expect(out).toContain("▙▄  ▄▟");
          expect(out).toContain("OpenAgent v0.1.0");
          expect(out).toContain("Project");
          expect(out).toContain("Model");
          expect(out).toContain("Memory");
          expect(out).toContain("MCP");
          expect(out).toContain("Shadow-Git");
          expect(out).toContain("❯ Inspect tokens");
          expect(out).toContain("▌");
          expect(out).toContain("▌│└");
          expect(out).toContain(OPENAGENT_VERBS[0]);
          expect(APERTURE_UTF8.some((g) => out.includes(g))).toBe(true);
          expect(out).toContain("320 tok");
          const statusLines = out.split(/\r?\n/).filter((ln) => ln.includes("[BUILD]"));
          expect(statusLines).toHaveLength(1);
          expect(statusLines[0]?.length ?? 0).toBeLessThanOrEqual(width);
        } finally {
          view.unmount();
          view.cleanup();
        }
      }
    } finally {
      if (prevTerm === undefined) delete process.env.TERM;
      else process.env.TERM = prevTerm;
    }
  });
});
