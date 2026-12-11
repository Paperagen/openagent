import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { OpenAgent } from "../src/agent.js";
import { createConfig, loadConfig, saveProjectPermission } from "../src/config.js";
import type { BaseLLM, ChatOptions } from "../src/llm.js";
import { MemoryStore } from "../src/memory.js";
import { checkPermission } from "../src/safety.js";
import { SessionStore } from "../src/sessions.js";
import { createToolContext, executeSingleTool } from "../src/tools.js";
import type { LLMResponse } from "../src/types.js";
import { UndoManager } from "../src/undo.js";

const tempDirs: string[] = [];
const prevHome = process.env.OPENAGENT_HOME;

afterEach(() => {
  if (prevHome === undefined) delete process.env.OPENAGENT_HOME;
  else process.env.OPENAGENT_HOME = prevHome;
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("phase 3 features: LSP, permission rules, custom agents, headless JSON, and cross-launch persistence", () => {
  it("feeds back LSP/syntax diagnostics after write_file", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oa-lsp-"));
    tempDirs.push(tmp);
    const home = path.join(tmp, "home");
    process.env.OPENAGENT_HOME = home;
    const proj = path.join(tmp, "proj");
    fs.mkdirSync(proj, { recursive: true });

    const cfg = createConfig({ projectDir: proj, cwd: proj, approval: "full-auto" });
    const ctx = createToolContext({
      config: cfg,
      memory: new MemoryStore(proj, home),
      sessions: new SessionStore(path.join(home, "sessions.db")),
      undo: new UndoManager(proj),
    });
    try {
      const res = await executeSingleTool(
        "write_file",
        { path: "broken.json", content: "{ invalid json" },
        ctx,
      );
      expect(res).toContain("[LSP diagnostics]:");
      expect(res).toContain("JSON syntax error");
    } finally {
      ctx.sessions.close();
    }
  });

  it("resolves per-tool and pattern permission rules and persists project rules", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oa-rules-"));
    tempDirs.push(tmp);
    const home = path.join(tmp, "home");
    process.env.OPENAGENT_HOME = home;
    const proj = path.join(tmp, "proj");
    fs.mkdirSync(proj, { recursive: true });

    const rules = { "bash:git status": "allow", bash: "deny" };
    const r1 = await checkPermission("bash", { command: "git status" }, { mode: "BUILD", approval: "suggest", rules });
    expect(r1.allowed).toBe(true);

    const r2 = await checkPermission("bash", { command: "echo hi" }, { mode: "BUILD", approval: "full-auto", rules });
    expect(r2.allowed).toBe(false);
    expect(r2.reason).toContain("Denied by permission rule");

    const runtimeRules: Record<string, string> = {};
    const r3 = await checkPermission(
      "write_file",
      { path: "a.py" },
      {
        mode: "BUILD",
        approval: "suggest",
        confirmFn: () => "project",
        rules: runtimeRules,
        projectDir: proj,
      },
    );
    expect(r3.allowed).toBe(true);
    expect(runtimeRules.write_file).toBe("allow");

    const loaded = loadConfig(proj);
    expect(loaded.permissions.write_file).toBe("allow");
    saveProjectPermission(proj, "web_fetch", "deny");
    expect(loadConfig(proj).permissions.web_fetch).toBe("deny");
  });

  it("executes custom config-defined subagent", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oa-agent-"));
    tempDirs.push(tmp);
    process.env.OPENAGENT_HOME = path.join(tmp, "home");
    const proj = path.join(tmp, "proj");
    fs.mkdirSync(path.join(proj, ".openagent"), { recursive: true });
    fs.writeFileSync(
      path.join(proj, ".openagent", "config.toml"),
      '[agents.reviewer]\ndescription = "Security reviewer"\nprompt = "Focus on bugs."\nread_only = true\nmax_iterations = 4\n',
      "utf8",
    );

    const cfg = loadConfig(proj);
    expect("reviewer" in cfg.agents).toBe(true);

    class MockLLM implements BaseLLM {
      readonly seenSystems: string[] = [];
      async chat(opts: ChatOptions): Promise<LLMResponse> {
        this.seenSystems.push(opts.system);
        return {
          text: "No issues found.",
          thoughtSummary: "",
          toolCalls: [],
          inputTokens: 0,
          outputTokens: 0,
          thoughtTokens: 0,
          rawParts: null,
        };
      }
    }

    const llm = new MockLLM();
    const agent = new OpenAgent(cfg, llm);
    try {
      const out = await agent.runSubagent("reviewer", "Audit app.py");
      expect(out).toContain("No issues found.");
      expect(llm.seenSystems[0]).toContain("Focus on bugs.");
    } finally {
      await agent.close(false);
    }
  });

  it("emits valid JSON error in headless --format json when API key is missing", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oa-json-"));
    tempDirs.push(tmp);
    const cliPath = path.resolve("dist/cli.js");
    const env: NodeJS.ProcessEnv = { ...process.env, OPENAGENT_HOME: path.join(tmp, "home") };
    delete env.GEMINI_API_KEY;
    delete env.GOOGLE_API_KEY;

    const res = spawnSync(process.execPath, [cliPath, "-p", "hi", "--format", "json"], {
      cwd: tmp,
      env,
      encoding: "utf8",
    });
    expect(res.status).not.toBe(0);
    const lines = res.stdout.trim().split(/\r?\n/);
    const payload = JSON.parse(lines[lines.length - 1] ?? "{}") as { type?: string; error?: string };
    expect(payload.type).toBe("error");
    expect(payload.error).toContain("API key missing");
  });

  it("persists memory and session history across two separate Node subprocess launches", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oa-sub-"));
    tempDirs.push(tmp);
    const home = path.join(tmp, "home");
    const proj = path.join(tmp, "proj");
    fs.mkdirSync(proj, { recursive: true });
    const repoRoot = path.resolve(".");

    // Run via vitest's ts/esm or built dist? Let's write a small .mjs script importing built or ts via node --experimental-strip-types
    // Node 26 runs TypeScript natively! Let's verify using native Node 26 TS execution on src/ files!
    const script1 = path.join(tmp, "launch1.mjs");
    const script2 = path.join(tmp, "launch2.mjs");
    const distIndexUrl = new URL(`file:///${path.join(repoRoot, "dist", "index.js").replace(/\\/g, "/")}`).href;

    fs.writeFileSync(
      script1,
      `
import { OpenAgent, loadConfig } from "${distIndexUrl}";

let step = 0;
const fakeLlm = {
  async chat() {
    step += 1;
    if (step === 1) {
      return {
        text: "",
        thoughtSummary: "",
        toolCalls: [{ id: "1", name: "memory_save", args: { target: "project", content: "Database engine is PostgreSQL 16" } }],
        inputTokens: 0, outputTokens: 0, thoughtTokens: 0, rawParts: null
      };
    }
    if (step === 2) {
      return {
        text: "Noted PostgreSQL 16.",
        thoughtSummary: "", toolCalls: [], inputTokens: 0, outputTokens: 0, thoughtTokens: 0, rawParts: null
      };
    }
    return {
      text: JSON.stringify({
        user_facts: ["Prefers strict typing"],
        global_facts: [],
        project_facts: [],
        drop_facts: [],
        last_session_summary: "Configured PostgreSQL 16 note."
      }),
      thoughtSummary: "", toolCalls: [], inputTokens: 0, outputTokens: 0, thoughtTokens: 0, rawParts: null
    };
  }
};

const cfg = loadConfig(process.cwd());
cfg.approval = "full-auto";
const a = new OpenAgent(cfg, fakeLlm);
await a.runTurn("Remember we use PostgreSQL 16");
await a.close(true);
a.memory.approvePending("all");
`,
      "utf8",
    );

    fs.writeFileSync(
      script2,
      `
import assert from "node:assert/strict";
import { OpenAgent, loadConfig } from "${distIndexUrl}";

let seenSystem = "";
const fakeLlm = {
  async chat(opts) {
    seenSystem = opts.system;
    return { text: "PostgreSQL 16", thoughtSummary: "", toolCalls: [], inputTokens: 0, outputTokens: 0, thoughtTokens: 0, rawParts: null };
  }
};

const cfg = loadConfig(process.cwd());
const a = new OpenAgent(cfg, fakeLlm);
await a.runTurn("What database?");
assert(seenSystem.includes("PostgreSQL 16"), seenSystem);
assert(seenSystem.includes("Prefers strict typing"), seenSystem);
assert(seenSystem.includes("Configured PostgreSQL 16 note."), seenSystem);
assert(a.sessions.latestSession(cfg.projHash) !== null);
await a.close(false);
console.log("CROSS_LAUNCH_OK");
`,
      "utf8",
    );

    const env = { ...process.env, OPENAGENT_HOME: home };
    const p1 = spawnSync(process.execPath, [script1], { cwd: proj, env, encoding: "utf8" });
    expect(p1.status, p1.stderr).toBe(0);
    const p2 = spawnSync(process.execPath, [script2], { cwd: proj, env, encoding: "utf8" });
    expect(p2.status, p2.stderr).toBe(0);
    expect(p2.stdout).toContain("CROSS_LAUNCH_OK");
  });

  it("includes TypeScript + Ink self-awareness and onboarding hints in buildSystemPrompt", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oa-self-"));
    tempDirs.push(tmp);
    process.env.OPENAGENT_HOME = path.join(tmp, "home");

    const agent = new OpenAgent(createConfig({ projectDir: tmp, cwd: tmp }), null);
    try {
      const sys = agent.buildSystemPrompt();
      expect(sys).toContain("TypeScript, React, and Ink");
      expect(sys).not.toContain("Python");
      expect(sys).toContain("@explore");
      expect(sys).toContain("/init");
      expect(sys).toContain("Ctrl+P");
      expect(sys).toContain("/undo");
      expect(sys).toContain("~/.openagent/");
    } finally {
      await agent.close(false);
    }
  });
});
