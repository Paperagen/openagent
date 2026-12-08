import { spawnSync } from "node:child_process";

export interface RunHooksOptions {
  readonly commands: string[];
  readonly event: "pre_tool" | "post_tool";
  readonly toolName: string;
  readonly toolArgs: Record<string, unknown>;
  readonly projectDir: string;
  readonly toolResult?: string;
}

export function runHooks(opts: RunHooksOptions): { ok: boolean; message: string } {
  if (opts.commands.length === 0) {
    return { ok: true, message: "" };
  }

  const payload = JSON.stringify({
    event: opts.event,
    tool: opts.toolName,
    args: opts.toolArgs,
    result: opts.toolResult ? opts.toolResult.slice(0, 2000) : "",
    project_dir: opts.projectDir,
  });

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    OPENAGENT_HOOK_EVENT: opts.event,
    OPENAGENT_TOOL_NAME: opts.toolName,
    OPENAGENT_PROJECT_DIR: opts.projectDir,
  };

  const messages: string[] = [];
  for (const cmd of opts.commands) {
    try {
      const res = spawnSync(cmd, {
        shell: true,
        cwd: opts.projectDir,
        input: payload,
        env,
        encoding: "utf8",
        timeout: 15_000,
      });
      if (res.error) {
        return { ok: false, message: `Hook '${cmd}' failed: ${res.error.message}` };
      }
      const out = ((res.stderr || "") || (res.stdout || "")).trim();
      if (res.status !== 0) {
        const reason = out || `Hook '${cmd}' exited with status ${String(res.status)}`;
        return { ok: false, message: reason };
      }
      if (out) messages.push(out);
    } catch (err) {
      return { ok: false, message: `Hook '${cmd}' failed: ${err instanceof Error ? err.message : String(err)}` };
    }
  }
  return { ok: true, message: messages.join("\n") };
}
