import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

let ensured = false;

export interface DistPaths {
  readonly cli: string;
  readonly index: string;
}

/**
 * Several tests exercise the bundled CLI in a subprocess (`node dist/cli.js`),
 * but `dist/` is a build artifact and is not committed. On a fresh clone or in
 * CI the bundle does not exist yet, so build it once per test run instead of
 * failing with "Cannot find module". Tests that only import from `src/` never
 * pay this cost.
 */
export function ensureDist(): DistPaths {
  const cli = path.resolve("dist/cli.js");
  const index = path.resolve("dist/index.js");
  if (ensured || (fs.existsSync(cli) && fs.existsSync(index))) {
    ensured = true;
    return { cli, index };
  }

  // npm is a .cmd shim on Windows, and Node refuses to spawn .cmd files without
  // a shell, so go through cmd.exe explicitly instead of shell: true (which
  // concatenates arguments and trips DEP0190).
  const res =
    process.platform === "win32"
      ? spawnSync(process.env.ComSpec ?? "cmd.exe", ["/d", "/s", "/c", "npm run build"], {
          cwd: path.resolve("."),
          encoding: "utf8",
        })
      : spawnSync("npm", ["run", "build"], {
          cwd: path.resolve("."),
          encoding: "utf8",
        });
  if (res.status !== 0 || !fs.existsSync(cli) || !fs.existsSync(index)) {
    throw new Error(
      `failed to build dist/ for subprocess tests (status ${String(res.status)})\n${res.stdout ?? ""}\n${res.stderr ?? ""}`,
    );
  }
  ensured = true;
  return { cli, index };
}

/** `file:///` URL for a built ESM bundle, usable inside generated .mjs scripts. */
export function distIndexUrl(): string {
  const { index } = ensureDist();
  return new URL(`file:///${index.replace(/\\/g, "/")}`).href;
}
