import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { OpenAgent, compactMessages } from "../src/agent.js";
import { createConfig } from "../src/config.js";
import type { BaseLLM, ChatOptions } from "../src/llm.js";
import type { ChatMessage, LLMResponse } from "../src/types.js";

class SummaryLLM implements BaseLLM {
  async chat(_opts: ChatOptions): Promise<LLMResponse> {
    return {
      text: "Summary: discussed auth.py and ran pytest.",
      thoughtSummary: "",
      toolCalls: [],
      inputTokens: 0,
      outputTokens: 0,
      thoughtTokens: 0,
      rawParts: null,
    };
  }
}

const tempDirs: string[] = [];
const prevHome = process.env.OPENAGENT_HOME;

afterEach(() => {
  if (prevHome === undefined) delete process.env.OPENAGENT_HOME;
  else process.env.OPENAGENT_HOME = prevHome;
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("compaction", () => {
  it("preserves tail and tool pairs without orphaned tool messages", async () => {
    const msgs: ChatMessage[] = [
      { role: "user", content: "Read auth.py " + "x".repeat(1000) },
      {
        role: "assistant",
        content: "",
        tool_calls: [{ id: "1", name: "read_file", args: { path: "auth.py" } }],
      },
      { role: "tool", tool_call_id: "1", name: "read_file", content: "line\n".repeat(500) },
      { role: "assistant", content: "Read auth.py." },
      { role: "user", content: "Now fix line 10" },
      {
        role: "assistant",
        content: "",
        tool_calls: [{ id: "2", name: "edit_file", args: {} }],
      },
      { role: "tool", tool_call_id: "2", name: "edit_file", content: "Edited auth.py" },
      { role: "assistant", content: "Fixed line 10." },
    ];

    const { compacted, before, after } = await compactMessages(msgs, new SummaryLLM(), "test-model", 3);
    expect(after).toBeLessThan(before);
    expect(compacted[0]?.content).toContain("[COMPACTED CONVERSATION SUMMARY]");
    expect(compacted[1]?.role).not.toBe("tool");
  });

  it("triggers auto-compaction near context limit", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oa-compact-"));
    tempDirs.push(tmp);
    process.env.OPENAGENT_HOME = path.join(tmp, "home");
    const proj = path.join(tmp, "proj");
    fs.mkdirSync(proj, { recursive: true });

    const cfg = createConfig({
      projectDir: proj,
      cwd: proj,
      apiKey: "dummy",
      contextLimit: 500,
      compactThreshold: 0.5,
    });
    const agent = new OpenAgent(cfg, new SummaryLLM());
    try {
      for (let i = 0; i < 10; i += 1) {
        agent.messages.push({ role: "user", content: `Message ${i}: ` + "abc ".repeat(60) });
      }
      const { compacted, before, after } = await agent.maybeAutoCompact();
      expect(compacted).toBe(true);
      expect(after).toBeLessThan(before);
    } finally {
      await agent.close(false);
    }
  });
});
