import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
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

describe("undo and redo shadow-git", () => {
  it("supports undo and redo on a non-git project without creating .git", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oa-undo-"));
    tempDirs.push(tmp);
    process.env.OPENAGENT_HOME = path.join(tmp, "home");
    const proj = path.join(tmp, "nongit");
    fs.mkdirSync(proj, { recursive: true });

    const f = path.join(proj, "hello.py");
    fs.writeFileSync(f, "v1\n", "utf8");

    const mgr = new UndoManager(proj);
    mgr.beforeEdit("before edit 1");
    fs.writeFileSync(f, "v2\n", "utf8");
    mgr.afterEdit("edit hello.py to v2");

    const newFile = path.join(proj, "extra.py");
    mgr.beforeEdit("before create extra");
    fs.writeFileSync(newFile, "created\n", "utf8");
    mgr.afterEdit("create extra.py");

    expect(fs.readFileSync(f, "utf8")).toBe("v2\n");
    expect(fs.existsSync(newFile)).toBe(true);

    expect(mgr.undo()[0]).toBe(true);
    expect(fs.existsSync(newFile)).toBe(false);

    expect(mgr.undo()[0]).toBe(true);
    expect(fs.readFileSync(f, "utf8")).toBe("v1\n");

    expect(mgr.redo()[0]).toBe(true);
    expect(fs.readFileSync(f, "utf8")).toBe("v2\n");

    expect(mgr.redo()[0]).toBe(true);
    expect(fs.existsSync(newFile)).toBe(true);
    expect(fs.existsSync(path.join(proj, ".git"))).toBe(false);
  });

  it("does not touch existing git repo HEAD", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oa-undo-git-"));
    tempDirs.push(tmp);
    process.env.OPENAGENT_HOME = path.join(tmp, "home");
    const proj = path.join(tmp, "gitproj");
    fs.mkdirSync(proj, { recursive: true });

    const run = (args: string[]) => spawnSync("git", args, { cwd: proj, encoding: "utf8" });
    expect(run(["init"]).status).toBe(0);
    run(["config", "user.email", "u@test"]);
    run(["config", "user.name", "User"]);
    fs.writeFileSync(path.join(proj, "main.py"), "orig\n", "utf8");
    run(["add", "."]);
    run(["commit", "-m", "user commit"]);
    const beforeHead = run(["rev-parse", "HEAD"]).stdout;

    const mgr = new UndoManager(proj);
    mgr.beforeEdit("before");
    fs.writeFileSync(path.join(proj, "main.py"), "edited\n", "utf8");
    mgr.afterEdit("edit main.py");

    const [ok] = mgr.undo();
    expect(ok).toBe(true);
    expect(fs.readFileSync(path.join(proj, "main.py"), "utf8")).toBe("orig\n");
    const afterHead = run(["rev-parse", "HEAD"]).stdout;
    expect(afterHead).toBe(beforeHead);
  });
});
