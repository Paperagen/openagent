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
import { createProfile } from "../src/providers/profiles.js";
import type { BaseLLM, ChatOptions } from "../src/llm.js";
import type { LLMResponse } from "../src/types.js";
import { Composer } from "../src/ui/Composer.js";
import { DiffPanel } from "../src/ui/DiffView.js";
import { Banner, MarkdownView, Spinner } from "../src/ui/primitives.js";
import { ProviderWizard } from "../src/ui/ProviderWizard.js";
import { ThemeProvider } from "../src/ui/tokens.js";
import { ExploreGroup, TodoChecklist, ToolRow, TurnFooter, UserTurnBlock } from "../src/ui/ToolViews.js";

const outDir = path.join(os.tmpdir(), "openagent-tui-preview");
fs.mkdirSync(outDir, { recursive: true });

const tempDirs: string[] = [];
const prevHome = process.env.OPENAGENT_HOME;

afterEach(() => {
  if (prevHome === undefined) delete process.env.OPENAGENT_HOME;
  else process.env.OPENAGENT_HOME = prevHome;
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

function save(name: string, frame: string | undefined): string {
  const clean = (frame ?? "").replace(/\x1b\[[0-9;]*m/g, "");
  fs.writeFileSync(path.join(outDir, name), clean, "utf8");
  return clean;
}

class FakeLLM implements BaseLLM {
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

function makeProject(): string {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oa-tui-preview-"));
  tempDirs.push(tmp);
  process.env.OPENAGENT_HOME = path.join(tmp, "home");
  return tmp;
}

const diffStr =
  "--- a/src/agent.ts\n+++ b/src/agent.ts\n@@ -476,3 +476,4 @@\n-      await runMemoryReview(llm, model, snapshot);\n+      const result = await runMemoryReview(llm, model, snapshot);\n+      this.notifyMemory(result);\n";

function Conversation({ width }: { readonly width: number }) {
  const cfg = createConfig({
    projectDir: "C:\\Users\\Anirudh\\Desktop\\Projects\\OpenAgent_cli",
    cwd: "C:\\Users\\Anirudh\\Desktop\\Projects\\OpenAgent_cli",
    model: "claude-sonnet-4-5",
    mode: "BUILD",
    approval: "auto-edit",
  });
  return (
    <ThemeProvider theme="nord">
      <Box flexDirection="column" width={width}>
        <Banner
          config={cfg}
          sessionId="20261215-preview"
          skillCount={2}
          mcpCount={1}
          memoryLabel="loaded"
          shadowGitLabel="active"
          widthOverride={width}
        />
        <UserTurnBlock text="Add provider-aware memory notices and show the diff" mode="BUILD" />
        <ExploreGroup summary={{ files: ["src/agent.ts", "src/memory.ts"], searches: 2, lists: 0 }} />
        <ToolRow
          name="edit_file"
          args={{ path: "src/agent.ts" }}
          result="Edited src/agent.ts (2 replacements)."
          diff={{ path: "src/agent.ts", diff: diffStr }}
        />
        <DiffPanel filePath="src/agent.ts" diff={diffStr} widthOverride={width} />
        <MarkdownView
          content={
            "Memory notices now route through **onMemoryNotice**.\n\n" +
            "- staged writes point at `/memory pending`\n" +
            "- approvals verify `targetHash`"
          }
          withRail={true}
          width={width}
        />
        <TodoChecklist
          todos={[
            { id: "1", content: "Wire notification callback", status: "completed" },
            { id: "2", content: "Verify approval chain", status: "in_progress" },
            { id: "3", content: "Rebuild binary", status: "pending" },
          ]}
        />
        <Spinner verb="Verifying..." startedAtMs={Date.now() - 1500} tokensCount={512} />
        <TurnFooter mode="BUILD" model="claude-sonnet-4-5" duration={2.4} totalTokens={1840} costUsd={0.0021} />
        <Composer
          mode="BUILD"
          model="claude-sonnet-4-5"
          tokensText="18k/200k (9%)"
          costText="$0.0021"
          projectName="OpenAgent_cli"
          approval="auto-edit"
          isActive={true}
          projectDir={process.cwd()}
          onToggleMode={() => {}}
          onSubmit={() => {}}
          onSlashShortcut={() => {}}
        />
      </Box>
    </ThemeProvider>
  );
}

describe("TUI preview (ink-testing-library frames, no VHS)", () => {
  it("captures the real OpenAgentApp start screen", async () => {
    const proj = makeProject();
    const cfg = createConfig({ projectDir: proj, cwd: proj, apiKey: "dummy", approval: "full-auto" });
    const agent = new OpenAgent(cfg, new FakeLLM());
    const view = render(<OpenAgentApp agent={agent} />);
    try {
      await vi.waitFor(() => expect(view.lastFrame()).toContain("OpenAgent"));
      const frame = save("app-start.txt", view.lastFrame());
      expect(frame).toContain("OpenAgent v0.1.0");
      expect(frame).toContain("[BUILD]");
    } finally {
      view.unmount();
      view.cleanup();
      await agent.close(false);
    }
  });

  it("captures a representative conversation at 72, 100, and 132 columns", () => {
    for (const width of [72, 100, 132]) {
      const view = render(<Conversation width={width} />);
      try {
        const frame = save(`conversation-${width}.txt`, view.lastFrame());
        expect(frame).toContain("OpenAgent v0.1.0");
        expect(frame).toContain("Add provider-aware memory notices");
      } finally {
        view.unmount();
        view.cleanup();
      }
    }
  });

  it("captures /memory view inside the app", async () => {
    const proj = makeProject();
    const cfg = createConfig({ projectDir: proj, cwd: proj, apiKey: "dummy", approval: "full-auto" });
    const agent = new OpenAgent(cfg, new FakeLLM());
    const view = render(<OpenAgentApp agent={agent} />);
    try {
      await vi.waitFor(() => expect(view.lastFrame()).toContain("OpenAgent"));
      view.stdin.write("/memory");
      await vi.waitFor(() => expect(view.lastFrame()).toContain("/memory"));
      view.stdin.write("\r");
      await vi.waitFor(() => expect(view.lastFrame()).toContain("Memory: user"));
      const frame = save("memory-view.txt", view.lastFrame());
      expect(frame).toContain("approval on|off");
    } finally {
      view.unmount();
      view.cleanup();
      await agent.close(false);
    }
  });

  it("captures the saved provider list with an over-long profile name", async () => {
    const proj = makeProject();
    const home = path.join(proj, "home");
    createProfile(
      { providerId: "cloudflare-workers-ai", name: "Cloudflare Workers AI (work account)", model: "meta-llama/llama-4-scout-17b-16e-instruct" },
      home,
    );
    createProfile({ providerId: "openai", name: "OpenAI", model: "gpt-5" }, home);
    createProfile({ providerId: "gemini", name: "Gemini", model: "gemini-3.5-flash-lite" }, home);

    const view = render(
      <ThemeProvider theme="nord">
        <ProviderWizard isActive={true} initialStep="menu" onClose={() => {}} />
      </ThemeProvider>,
    );
    try {
      await vi.waitFor(() => expect(view.lastFrame()).toContain("Cloudfl"));
      save("provider-list-long-names.txt", view.lastFrame());
    } finally {
      view.unmount();
      view.cleanup();
    }
  });

  it("captures the ASCII / NO_COLOR fallback", async () => {
    const proj = makeProject();
    process.env.OPENAGENT_ASCII = "1";
    process.env.NO_COLOR = "1";
    try {
      const cfg = createConfig({ projectDir: proj, cwd: proj, apiKey: "dummy", approval: "full-auto" });
      const agent = new OpenAgent(cfg, new FakeLLM());
      const view = render(<OpenAgentApp agent={agent} />);
      try {
        await vi.waitFor(() => expect(view.lastFrame()).toContain("OpenAgent"));
        save("app-start-ascii.txt", view.lastFrame());
      } finally {
        view.unmount();
        view.cleanup();
        await agent.close(false);
      }
    } finally {
      delete process.env.OPENAGENT_ASCII;
      delete process.env.NO_COLOR;
    }
  });

  it("captures the /provider wizard menu", async () => {
    makeProject();
    const view = render(
      <ThemeProvider theme="nord">
        <ProviderWizard isActive={true} initialStep="menu" onClose={() => {}} />
      </ThemeProvider>,
    );
    try {
      await vi.waitFor(() => expect(view.lastFrame()).toContain("Provider"));
      const frame = save("provider-wizard.txt", view.lastFrame());
      expect(frame.toLowerCase()).toContain("provider");

      view.stdin.write("a");
      await vi.waitFor(() => expect(view.lastFrame()).toContain("Showing 1-10 of"));
      save("provider-wizard-preset.txt", view.lastFrame());

      view.stdin.write("\r");
      await vi.waitFor(() => expect(view.lastFrame()).toContain("Choose a model"));
      save("provider-wizard-model.txt", view.lastFrame());
    } finally {
      view.unmount();
      view.cleanup();
    }
  });
});
