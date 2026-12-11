import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { OpenAgent } from "../src/agent.js";
import { createConfig } from "../src/config.js";
import type { BaseLLM, ChatOptions } from "../src/llm.js";
import { MemoryStore } from "../src/memory.js";
import type { LLMResponse } from "../src/types.js";

class FakeLLM implements BaseLLM {
  private readonly responses: LLMResponse[];
  readonly seenSystems: string[] = [];

  constructor(responses: LLMResponse[]) {
    this.responses = [...responses];
  }

  async chat(opts: ChatOptions): Promise<LLMResponse> {
    this.seenSystems.push(opts.system);
    const resp = this.responses.shift()!;
    if (opts.onChunk && resp.text) opts.onChunk(resp.text);
    return resp;
  }
}

const tempDirs: string[] = [];
const prevHome = process.env.OPENAGENT_HOME;

afterEach(() => {
  if (prevHome === undefined) delete process.env.OPENAGENT_HOME;
  else process.env.OPENAGENT_HOME = prevHome;
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("memory", () => {
  it("supports CRUD, deduplication, and secret blocking", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oa-mem-"));
    tempDirs.push(tmp);
    const home = path.join(tmp, "home");
    process.env.OPENAGENT_HOME = home;
    const proj = path.join(tmp, "proj");
    fs.mkdirSync(proj, { recursive: true });

    const mem = new MemoryStore(proj, home);
    expect(mem.save("user", "User prefers concise TypeScript answers.")[0]).toBe(true);
    expect(mem.save("user", "User prefers concise TypeScript answers.")[0]).toBe(true);
    expect(mem.listEntries("user")).toHaveLength(1);

    const [okSecret, msgSecret] = mem.save("global", "api_key=sk-proj-1234567890abcdefghij123456");
    expect(okSecret).toBe(false);
    expect(msgSecret).toContain("Refused");

    expect(mem.update("user", "TypeScript", "User prefers concise Python answers.")[0]).toBe(true);
    expect(mem.listEntries("user")[0]).toContain("Python");

    expect(mem.forget("Python")).toBe(1);
    expect(mem.listEntries("user")).toEqual([]);
  });

  it("persists memory across two simulated sessions", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oa-mem2-"));
    tempDirs.push(tmp);
    const home = path.join(tmp, "home");
    process.env.OPENAGENT_HOME = home;
    const proj = path.join(tmp, "sample_proj");
    fs.mkdirSync(proj, { recursive: true });

    const cfg = createConfig({ projectDir: proj, cwd: proj, apiKey: "dummy", approval: "full-auto" });
    const reviewJson = JSON.stringify({
      user_facts: ["Prefers pytest over unittest"],
      global_facts: [],
      project_facts: ["Run tests with pytest -q"],
      drop_facts: [],
      last_session_summary: "Built calculator module and verified with pytest.",
    });

    const mkResp = (partial: Partial<LLMResponse>): LLMResponse => ({
      text: "",
      thoughtSummary: "",
      toolCalls: [],
      inputTokens: 0,
      outputTokens: 0,
      thoughtTokens: 0,
      rawParts: null,
      ...partial,
    });

    const llm1 = new FakeLLM([
      mkResp({
        toolCalls: [
          {
            id: "1",
            name: "memory_save",
            args: { target: "project", content: "Project uses FastAPI + SQLite" },
          },
        ],
      }),
      mkResp({ text: "Saved project architecture to memory." }),
      mkResp({ text: reviewJson }),
    ]);

    const agent1 = new OpenAgent(cfg, llm1);
    const reply1 = await agent1.runTurn("Remember that this project uses FastAPI + SQLite.");
    expect(reply1).toContain("Saved");
    await agent1.close(true);
    // Background review stages its writes even when the approval gate is off
    // (HERMES_PARITY.md §6); approving applies them for the next session.
    expect(agent1.memory.listPending().length).toBeGreaterThan(0);
    const approvals = agent1.memory.approvePending("all");
    expect(approvals.every((r) => r.ok)).toBe(true);

    const llm2 = new FakeLLM([mkResp({ text: "Yes, this project uses FastAPI + SQLite and pytest -q." })]);
    const agent2 = new OpenAgent(cfg, llm2);
    try {
      const reply2 = await agent2.runTurn("What stack and test command does this project use?");
      expect(reply2).toContain("FastAPI");
      const injected = llm2.seenSystems[0] ?? "";
      expect(injected).toContain("FastAPI + SQLite");
      expect(injected).toContain("Prefers pytest over unittest");
      expect(injected).toContain("Built calculator module");
    } finally {
      await agent2.close(false);
    }
  });
});
