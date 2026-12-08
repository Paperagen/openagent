import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { getHome, projectHash } from "./config.js";

const EXCLUDES = `
.git/
.venv/
venv/
node_modules/
__pycache__/
.pytest_cache/
dist/
build/
.openagent/
`;

export interface SnapshotEntry {
  readonly sha: string;
  readonly label: string;
}

export class UndoManager {
  readonly projectDir: string;
  readonly gitDir: string;
  timeline: SnapshotEntry[] = [];
  cursor = -1;
  private initialized = false;

  constructor(projectDir: string) {
    this.projectDir = path.resolve(projectDir);
    this.gitDir = path.join(getHome(), "snapshots", `${projectHash(this.projectDir)}.git`);
  }

  private env(): NodeJS.ProcessEnv {
    return {
      ...process.env,
      GIT_DIR: this.gitDir,
      GIT_WORK_TREE: this.projectDir,
      GIT_AUTHOR_NAME: "OpenAgent",
      GIT_AUTHOR_EMAIL: "openagent@local",
      GIT_COMMITTER_NAME: "OpenAgent",
      GIT_COMMITTER_EMAIL: "openagent@local",
    };
  }

  private git(args: string[], check = true): SpawnSyncReturns<string> {
    const res = spawnSync("git", args, {
      cwd: this.projectDir,
      env: this.env(),
      encoding: "utf8",
      maxBuffer: 10 * 1024 * 1024,
    });
    if (check && res.status !== 0) {
      throw new Error(`git ${args.join(" ")} failed: ${(res.stderr || res.stdout || "").trim()}`);
    }
    return res;
  }

  ensureInit(): void {
    if (this.initialized) return;
    if (!fs.existsSync(this.gitDir)) {
      fs.mkdirSync(this.gitDir, { recursive: true });
      const initRes = spawnSync("git", ["init", "--bare", this.gitDir], { encoding: "utf8" });
      if (initRes.status !== 0) {
        throw new Error(`git init --bare failed: ${(initRes.stderr || "").trim()}`);
      }
      const infoDir = path.join(this.gitDir, "info");
      fs.mkdirSync(infoDir, { recursive: true });
      fs.writeFileSync(path.join(infoDir, "exclude"), EXCLUDES.trim() + "\n", "utf8");
    }
    this.git(["config", "core.autocrlf", "false"], false);

    const head = this.git(["rev-parse", "--verify", "HEAD"], false);
    const sha = head.status !== 0 ? this.commit("initial snapshot") : (head.stdout || "").trim();
    if (this.timeline.length === 0) {
      this.timeline.push({ sha, label: "initial snapshot" });
      this.cursor = 0;
    }
    this.initialized = true;
  }

  private commit(label: string): string {
    this.git(["add", "-A", "--", "."]);
    this.git(["commit", "-m", label, "--allow-empty"]);
    return (this.git(["rev-parse", "HEAD"]).stdout || "").trim();
  }

  private isDirty(): boolean {
    this.git(["add", "-A", "--", "."]);
    const diff = this.git(["diff", "--cached", "--quiet"], false);
    return diff.status !== 0;
  }

  beforeEdit(label = "before edit"): void {
    this.ensureInit();
    if (this.isDirty()) {
      const sha = this.commit(label);
      this.timeline = this.timeline.slice(0, this.cursor + 1);
      this.timeline.push({ sha, label });
      this.cursor = this.timeline.length - 1;
    }
  }

  afterEdit(label: string): string {
    this.ensureInit();
    const sha = this.commit(label);
    this.timeline = this.timeline.slice(0, this.cursor + 1);
    this.timeline.push({ sha, label });
    this.cursor = this.timeline.length - 1;
    return sha;
  }

  private applyDelta(fromSha: string, toSha: string): string[] {
    const diff = this.git(["diff", "--name-status", "-z", fromSha, toSha]);
    const tokens = (diff.stdout || "").split("\0").filter((t) => t.length > 0);
    const changed: string[] = [];
    const toCheckout: string[] = [];
    let i = 0;
    while (i < tokens.length) {
      const status = tokens[i] ?? "";
      if (status.startsWith("R") || status.startsWith("C")) {
        const oldP = tokens[i + 1] ?? "";
        const newP = tokens[i + 2] ?? "";
        i += 3;
        const oldFull = path.join(this.projectDir, oldP);
        if (fs.existsSync(oldFull)) {
          fs.unlinkSync(oldFull);
        }
        if (newP) toCheckout.push(newP);
        changed.push(`${status}: ${oldP} -> ${newP}`);
      } else {
        const filePath = tokens[i + 1] ?? "";
        i += 2;
        if (status === "D") {
          const target = path.join(this.projectDir, filePath);
          if (fs.existsSync(target)) {
            fs.unlinkSync(target);
          }
          changed.push(`removed ${filePath}`);
        } else {
          if (filePath) toCheckout.push(filePath);
          changed.push(`restored ${filePath}`);
        }
      }
    }

    if (toCheckout.length > 0) {
      this.git(["checkout", toSha, "--", ...toCheckout]);
    }
    this.git(["reset", "--soft", toSha], false);
    return changed;
  }

  undo(): [boolean, string] {
    this.ensureInit();
    if (this.cursor <= 0) {
      return [false, "Nothing to undo."];
    }
    const curSnap = this.timeline[this.cursor];
    const prevSnap = this.timeline[this.cursor - 1];
    if (!curSnap || !prevSnap) {
      return [false, "Nothing to undo."];
    }
    const changes = this.applyDelta(curSnap.sha, prevSnap.sha);
    this.cursor -= 1;
    let summary = changes.length > 0 ? changes.slice(0, 5).join(", ") : "no file changes";
    if (changes.length > 5) {
      summary += ` (+${changes.length - 5} more)`;
    }
    return [true, `Undid '${curSnap.label}' (${summary}).`];
  }

  redo(): [boolean, string] {
    this.ensureInit();
    if (this.cursor >= this.timeline.length - 1) {
      return [false, "Nothing to redo."];
    }
    const curSnap = this.timeline[this.cursor];
    const nextSnap = this.timeline[this.cursor + 1];
    if (!curSnap || !nextSnap) {
      return [false, "Nothing to redo."];
    }
    const changes = this.applyDelta(curSnap.sha, nextSnap.sha);
    this.cursor += 1;
    const summary = changes.length > 0 ? changes.slice(0, 5).join(", ") : "no file changes";
    return [true, `Redid '${nextSnap.label}' (${summary}).`];
  }
}
