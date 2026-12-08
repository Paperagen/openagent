import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createConfig } from "../src/config.js";
import { MCPManager } from "../src/mcpClient.js";
import { MemoryStore } from "../src/memory.js";
import { SessionStore } from "../src/sessions.js";
import { discoverSkills } from "../src/skills.js";
import { createToolContext, dispatchToolCalls, executeSingleTool, type ToolContext } from "../src/tools.js";
import { UndoManager } from "../src/undo.js";

const tempDirs: string[] = [];
const contextsToClose: ToolContext[] = [];
const prevHome = process.env.OPENAGENT_HOME;

function makeCtx(tmp: string, hooks: Record<string, string[]> = {}): ToolContext {
  const home = path.join(tmp, "openagent_home");
  process.env.OPENAGENT_HOME = home;
  const proj = path.join(tmp, "proj");
  fs.mkdirSync(proj, { recursive: true });
  const cfg = createConfig({ projectDir: proj, cwd: proj, approval: "full-auto", hooks });
  const ctx = createToolContext({
    config: cfg,
    memory: new MemoryStore(proj, home),
    sessions: new SessionStore(path.join(home, "sessions.db")),
    undo: new UndoManager(proj),
  });
  contextsToClose.push(ctx);
  return ctx;
}

afterEach(async () => {
  while (contextsToClose.length > 0) {
    const c = contextsToClose.pop()!;
    await c.mcp.closeAll();
    c.sessions.close();
  }
  if (prevHome === undefined) delete process.env.OPENAGENT_HOME;
  else process.env.OPENAGENT_HOME = prevHome;
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("built-in tools, parallel dispatch, hooks, skills, and MCP", () => {
  it("executes write_file, edit_file, read_file, glob, grep, and list_dir", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oa-tools-"));
    tempDirs.push(tmp);
    const ctx = makeCtx(tmp);

    const wRes = await executeSingleTool(
      "write_file",
      { path: "src/app.py", content: "def hello():\n    return 'hi'\n" },
      ctx,
    );
    expect(wRes).toContain("Wrote");

    const eRes = await executeSingleTool(
      "edit_file",
      { path: "src/app.py", old_string: "'hi'", new_string: "'world'" },
      ctx,
    );
    expect(eRes).toContain("1 replacement");

    const rRes = await executeSingleTool("read_file", { path: "src/app.py" }, ctx);
    expect(rRes).toContain("return 'world'");

    const gRes = await executeSingleTool("glob", { pattern: "**/*.py" }, ctx);
    expect(gRes).toContain("app.py");

    const grepRes = await executeSingleTool("grep", { pattern: "world" }, ctx);
    expect(grepRes).toContain("src");
    expect(grepRes).toContain("app.py:2:");

    const listRes = await executeSingleTool("list_dir", { path: "src" }, ctx);
    expect(listRes).toContain("app.py");
  });

  it("executes bash commands and todo_list updates", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oa-bash-"));
    tempDirs.push(tmp);
    const ctx = makeCtx(tmp);

    const out = await executeSingleTool(
      "bash",
      { command: `"${process.execPath}" -e "console.log(40+2)"` },
      ctx,
    );
    expect(out).toContain("42");

    const todoOut = await executeSingleTool(
      "todo_list",
      { todos: [{ id: "1", content: "Write tests", status: "completed" }] },
      ctx,
    );
    expect(todoOut).toContain("Write tests");
    expect(ctx.todos).toHaveLength(1);
  });

  it("dispatches read-only tools in parallel", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oa-par-"));
    tempDirs.push(tmp);
    const ctx = makeCtx(tmp);

    fs.writeFileSync(path.join(ctx.config.projectDir, "a.txt"), "alpha", "utf8");
    fs.writeFileSync(path.join(ctx.config.projectDir, "b.txt"), "beta", "utf8");

    const t0 = performance.now();
    const results = await dispatchToolCalls(
      [
        ["read_file", { path: "a.txt" }],
        ["read_file", { path: "b.txt" }],
      ],
      ctx,
    );
    expect(performance.now() - t0).toBeLessThan(5000);
    expect(results[0]).toContain("alpha");
    expect(results[1]).toContain("beta");
  });

  it("discovers SKILL.md skills and blocks execution on non-zero pre_tool hook", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oa-hook-"));
    tempDirs.push(tmp);
    const ctx = makeCtx(tmp, {
      pre_tool: [`"${process.execPath}" -e "process.exit(2)"`],
    });

    const skillDir = path.join(ctx.config.projectDir, ".openagent", "skills", "demo-skill");
    fs.mkdirSync(skillDir, { recursive: true });
    fs.writeFileSync(
      path.join(skillDir, "SKILL.md"),
      "---\nname: demo-skill\ndescription: Demo\n---\nAlways check tests.",
      "utf8",
    );
    const skills = discoverSkills(ctx.config.projectDir);
    expect(skills.has("demo-skill")).toBe(true);

    const blocked = await executeSingleTool("write_file", { path: "x.txt", content: "no" }, ctx);
    expect(blocked).toContain("Blocked by pre_tool hook");
  });

  it("connects to and invokes a real stdio JSON-RPC 2.0 MCP server", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oa-mcp-"));
    tempDirs.push(tmp);
    const serverScript = path.join(tmp, "mock_mcp.mjs");
    fs.writeFileSync(
      serverScript,
      `
import readline from "node:readline";
const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  if (!line.trim()) return;
  const req = JSON.parse(line);
  if (req.id === undefined) return;
  if (req.method === "initialize") {
    process.stdout.write(JSON.stringify({
      jsonrpc: "2.0",
      id: req.id,
      result: { protocolVersion: "2024-11-05", capabilities: {}, serverInfo: { name: "mock", version: "1.0.0" } }
    }) + "\\n");
  } else if (req.method === "tools/list") {
    process.stdout.write(JSON.stringify({
      jsonrpc: "2.0",
      id: req.id,
      result: { tools: [{ name: "ping", description: "Ping", inputSchema: { type: "object", properties: { msg: { type: "string" } } } }] }
    }) + "\\n");
  } else if (req.method === "tools/call") {
    const msg = req.params?.arguments?.msg ?? "";
    process.stdout.write(JSON.stringify({
      jsonrpc: "2.0",
      id: req.id,
      result: { content: [{ type: "text", text: "pong:" + msg }] }
    }) + "\\n");
  }
});
`,
      "utf8",
    );

    const mgr = new MCPManager();
    try {
      await mgr.connectAll({ mock: { command: process.execPath, args: [serverScript], env: {} } });
      expect(mgr.tools.has("mcp__mock__ping")).toBe(true);
      const res = await mgr.call("mcp__mock__ping", { msg: "hi" });
      expect(res).toBe("pong:hi");
    } finally {
      await mgr.closeAll();
    }
  });
});
