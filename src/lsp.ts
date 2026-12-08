import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { type Config, debugLog } from "./config.js";

export const DEFAULT_LSP_TIMEOUT_MS = 8_000;

function which(cmd: string): string | null {
  const probe = process.platform === "win32" ? "where.exe" : "which";
  const res = spawnSync(probe, [cmd], { encoding: "utf8" });
  if (res.status !== 0) return null;
  const first = (res.stdout || "").split(/\r?\n/).find((l) => l.trim().length > 0);
  return first ? first.trim() : null;
}

function pythonSyntaxCheck(filePath: string): string[] {
  const py = which("python") ?? which("python3");
  if (!py) return [];
  const checkCode = [
    "import sys",
    "src = open(sys.argv[1], encoding='utf-8', errors='replace').read()",
    "try:",
    "    compile(src, sys.argv[1], 'exec')",
    "except SyntaxError as e:",
    "    print(f'line {e.lineno or 1}: SyntaxError: {e.msg}')",
  ].join("\n");
  try {
    const res = spawnSync(py, ["-c", checkCode, filePath], {
      encoding: "utf8",
      timeout: DEFAULT_LSP_TIMEOUT_MS,
    });
    const lines = (res.stdout || "")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    return lines.slice(0, 10);
  } catch {
    return [];
  }
}

const PyrightDiagSchema = z.object({
  generalDiagnostics: z
    .array(
      z.object({
        severity: z.string().optional(),
        message: z.string().optional(),
        range: z
          .object({
            start: z.object({ line: z.number().optional() }).optional(),
          })
          .optional(),
      }),
    )
    .optional(),
});

function runPyright(filePath: string, projectDir: string): string[] {
  const exe = which("pyright");
  if (!exe) return [];
  try {
    const res = spawnSync(exe, ["--outputjson", filePath], {
      cwd: projectDir,
      encoding: "utf8",
      timeout: DEFAULT_LSP_TIMEOUT_MS,
    });
    const parsed = PyrightDiagSchema.safeParse(JSON.parse(res.stdout || "{}"));
    if (!parsed.success) return [];
    const out: string[] = [];
    for (const d of (parsed.data.generalDiagnostics ?? []).slice(0, 10)) {
      const sev = d.severity ?? "error";
      const line = (d.range?.start?.line ?? 0) + 1;
      const msg = (d.message ?? "").split(/\r?\n/)[0] ?? "";
      out.push(`${sev} line ${line}: ${msg}`);
    }
    return out;
  } catch (err) {
    debugLog(`pyright diagnostic skipped: ${String(err)}`);
    return [];
  }
}

function runRuff(filePath: string, projectDir: string): string[] {
  const exe = which("ruff");
  if (!exe) return [];
  try {
    const res = spawnSync(exe, ["check", "--output-format", "concise", "--quiet", filePath], {
      cwd: projectDir,
      encoding: "utf8",
      timeout: DEFAULT_LSP_TIMEOUT_MS,
    });
    return (res.stdout || "")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 10);
  } catch {
    return [];
  }
}

function runCustomLsp(cmdTemplate: string, filePath: string, projectDir: string): string[] {
  const cmd = cmdTemplate.includes("{file}")
    ? cmdTemplate.replaceAll("{file}", `"${filePath}"`)
    : `${cmdTemplate} "${filePath}"`;
  try {
    const res = spawnSync(cmd, {
      shell: true,
      cwd: projectDir,
      encoding: "utf8",
      timeout: DEFAULT_LSP_TIMEOUT_MS,
    });
    if (res.status === 0 && !(res.stdout || "").trim()) return [];
    return `${res.stdout || ""}\n${res.stderr || ""}`
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 10);
  } catch (err) {
    debugLog(`Custom LSP '${cmd}' skipped: ${String(err)}`);
    return [];
  }
}

function jsonSyntaxCheck(filePath: string): string[] {
  try {
    JSON.parse(fs.readFileSync(filePath, "utf8"));
    return [];
  } catch (err) {
    return [`JSON syntax error: ${err instanceof Error ? err.message : String(err)}`];
  }
}

export function collectDiagnostics(filePath: string, cfg: Config): string {
  const disabledEnv = (process.env.OPENAGENT_DISABLE_LSP ?? "").trim().toLowerCase();
  if (["1", "true", "yes"].includes(disabledEnv)) return "";
  const cfgEnabled = (cfg.lsp.enabled ?? "true").toLowerCase();
  if (["false", "0", "no"].includes(cfgEnabled)) return "";

  const ext = path.extname(filePath).toLowerCase();
  let diags: string[] = [];

  const customCmd = cfg.lsp[ext];
  if (customCmd) {
    diags = runCustomLsp(customCmd, filePath, cfg.projectDir);
  } else if (ext === ".py") {
    diags = pythonSyntaxCheck(filePath);
    if (diags.length === 0) {
      diags = [...runRuff(filePath, cfg.projectDir), ...runPyright(filePath, cfg.projectDir)].slice(0, 10);
    }
  } else if (ext === ".json") {
    diags = jsonSyntaxCheck(filePath);
  }

  if (diags.length === 0) return "";
  return "\n[LSP diagnostics]:\n" + diags.slice(0, 10).map((d) => `- ${d}`).join("\n");
}
