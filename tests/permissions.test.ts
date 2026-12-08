import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkPermission, containsSecret, redactSecrets, resolveProjectPath } from "../src/safety.js";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("permissions and safety", () => {
  it("PLAN mode blocks writes and mutating bash while allowing safe inspection", async () => {
    const r1 = await checkPermission(
      "write_file",
      { path: "a.py", content: "x" },
      { mode: "PLAN", approval: "full-auto" },
    );
    expect(r1.allowed).toBe(false);
    expect(r1.reason).toContain("PLAN mode");

    const r2 = await checkPermission("bash", { command: "rm -rf build" }, { mode: "PLAN", approval: "full-auto" });
    expect(r2.allowed).toBe(false);

    const r3 = await checkPermission("bash", { command: "git status" }, { mode: "PLAN", approval: "full-auto" });
    expect(r3.allowed).toBe(true);

    const r4 = await checkPermission(
      "task",
      { agent_type: "explore", prompt: "find main" },
      { mode: "PLAN", approval: "full-auto" },
    );
    expect(r4.allowed).toBe(true);

    const r5 = await checkPermission(
      "task",
      { agent_type: "general", prompt: "edit" },
      { mode: "PLAN", approval: "full-auto" },
    );
    expect(r5.allowed).toBe(false);
  });

  it("enforces suggest, auto-edit, and full-auto approval levels", async () => {
    const asked: string[] = [];
    const denyConfirm = (tool: string): boolean => {
      asked.push(tool);
      return false;
    };

    const s1 = await checkPermission(
      "write_file",
      { path: "a.py" },
      { mode: "BUILD", approval: "suggest", confirmFn: denyConfirm },
    );
    expect(s1.allowed).toBe(false);
    expect(asked).toEqual(["write_file"]);

    asked.length = 0;
    const a1 = await checkPermission(
      "write_file",
      { path: "a.py" },
      { mode: "BUILD", approval: "auto-edit", confirmFn: denyConfirm },
    );
    expect(a1.allowed).toBe(true);
    expect(asked).toEqual([]);

    const a2 = await checkPermission(
      "bash",
      { command: "pytest" },
      { mode: "BUILD", approval: "auto-edit", confirmFn: denyConfirm },
    );
    expect(a2.allowed).toBe(false);
    expect(asked).toEqual(["bash"]);

    asked.length = 0;
    const f1 = await checkPermission(
      "bash",
      { command: "pytest" },
      { mode: "BUILD", approval: "full-auto", confirmFn: denyConfirm },
    );
    expect(f1.allowed).toBe(true);
    expect(asked).toEqual([]);

    const f2 = await checkPermission(
      "bash",
      { command: "git reset --hard HEAD~1" },
      { mode: "BUILD", approval: "full-auto", confirmFn: denyConfirm },
    );
    expect(f2.allowed).toBe(false);
    expect(asked).toEqual(["bash"]);
  });

  it("blocks catastrophic commands even in full-auto", async () => {
    const res = await checkPermission("bash", { command: "rm -rf /" }, { mode: "BUILD", approval: "full-auto" });
    expect(res.allowed).toBe(false);
    expect(res.reason.toLowerCase()).toContain("blocked");
  });

  it("enforces write path containment inside project root", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oa-path-"));
    tempDirs.push(tmp);
    const proj = path.join(tmp, "proj");
    fs.mkdirSync(proj, { recursive: true });

    const inside = resolveProjectPath("sub/file.py", proj, proj, true);
    expect(inside).toBe(path.resolve(proj, "sub", "file.py"));

    expect(() => resolveProjectPath("../outside.txt", proj, proj, true)).toThrow(/Write blocked/);
  });

  it("detects and redacts secrets", () => {
    const sample = "my key is AIzaSyDummyKeyValue123456789012345 and token=supersecret12345";
    expect(containsSecret(sample)).toBe(true);
    const cleaned = redactSecrets(sample);
    expect(cleaned).not.toContain("AIzaSyDummyKeyValue");
    expect(cleaned).not.toContain("supersecret12345");
    expect(cleaned).toContain("[REDACTED]");
  });
});
