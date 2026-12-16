import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OpenAgent } from "../src/agent.js";
import { createConfig, debugLog, isDebug, setDebug } from "../src/config.js";
import {
  type BaseLLM,
  type ChatOptions,
  formatLlmError,
  isRetryable,
  LLMInterruptedError,
  LLMTimeoutError,
  messagesToInteractionSteps,
  runWithDeadlineAndCancel,
} from "../src/llm.js";
import type { LLMResponse } from "../src/types.js";
import { ensureDist } from "./helpers/dist.js";

const tempDirs: string[] = [];
const prevHome = process.env.OPENAGENT_HOME;
const prevDebug = process.env.OPENAGENT_DEBUG;

afterEach(() => {
  setDebug(false);
  if (prevHome === undefined) delete process.env.OPENAGENT_HOME;
  else process.env.OPENAGENT_HOME = prevHome;
  if (prevDebug === undefined) delete process.env.OPENAGENT_DEBUG;
  else process.env.OPENAGENT_DEBUG = prevDebug;
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("llm, debug logging, timeout, cancel, and non-blocking review", () => {
  it("formats clear LLM error messages and detects retryable errors", () => {
    expect(formatLlmError(new Error("Missing GEMINI_API_KEY"), "gemini-3.5-flash-lite")).toContain("API key missing");
    expect(formatLlmError(new Error("404 NOT_FOUND"), "bad-model")).toContain("Model not found");
    expect(formatLlmError(new Error("429 limit: 0 Free Tier"), "gemini-4-carbon")).toContain("Free Tier");
    expect(formatLlmError(new Error("429 RESOURCE_EXHAUSTED"), "gemini-3.5-flash-lite")).toContain("Rate limited");
    expect(formatLlmError(new Error("503 UNAVAILABLE"), "gemini-4-hydrogen")).toContain("overloaded (503");
    expect(formatLlmError(new LLMTimeoutError("timed out"), "gemini-3.5-flash-lite")).toContain("timed out after 30s");

    expect(isRetryable(new Error("429 limit: 0 Free Tier"))).toBe(false);
    expect(isRetryable(new Error("404 not_found"))).toBe(false);
    expect(isRetryable(new Error("503 service_unavailable"))).toBe(true);
  });

  it("reads OPENAGENT_DEBUG env var and logs to stderr", () => {
    setDebug(false);
    process.env.OPENAGENT_DEBUG = "1";
    expect(isDebug()).toBe(true);
    const spy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    try {
      debugLog("hello debug");
      const written = spy.mock.calls.map((c) => String(c[0])).join("");
      expect(written).toContain("[DEBUG");
      expect(written).toContain("hello debug");
    } finally {
      spy.mockRestore();
    }
  });

  it("fails immediately when GEMINI_API_KEY is missing in headless CLI", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oa-nokey-"));
    tempDirs.push(tmp);
    const cliPath = ensureDist().cli;
    const env: NodeJS.ProcessEnv = { ...process.env, OPENAGENT_HOME: path.join(tmp, "empty_home") };
    delete env.GEMINI_API_KEY;
    delete env.GOOGLE_API_KEY;

    const res = spawnSync(process.execPath, [cliPath, "-p", "hi"], {
      cwd: tmp,
      env,
      encoding: "utf8",
    });
    expect(res.status).not.toBe(0);
    expect(`${res.stdout}\n${res.stderr}`).toContain("API key missing");
  });

  it("collapses resumed tool calls without thought signatures into model_output steps", () => {
    const steps = messagesToInteractionSteps([
      { role: "user", content: "Check files" },
      {
        role: "assistant",
        content: "",
        tool_calls: [{ id: "c1", name: "list_dir", args: { path: "." } }],
      },
      { role: "tool", tool_call_id: "c1", name: "list_dir", content: "[FILE] a.py" },
      { role: "user", content: "Next?" },
    ]);
    expect(steps.every((s) => s.type !== "function_call")).toBe(true);
    expect(
      steps.some(
        (s) =>
          s.type === "model_output" &&
          Array.isArray(s.content) &&
          s.content.some((c) => c.type === "text" && c.text?.includes("list_dir")),
      ),
    ).toBe(true);
  });

  it("enforces TTFT deadline timeout and instant AbortSignal cancellation", async () => {
    let aborted = false;
    await expect(
      runWithDeadlineAndCancel(
        () => new Promise<string>(() => {}),
        () => true,
        {
          timeoutSec: 0.12,
          abortCb: () => {
            aborted = true;
          },
        },
      ),
    ).rejects.toBeInstanceOf(LLMTimeoutError);
    expect(aborted).toBe(true);

    const ac = new AbortController();
    let aborted2 = false;
    setTimeout(() => ac.abort(), 80);
    const t0 = performance.now();
    await expect(
      runWithDeadlineAndCancel(
        () => new Promise<string>(() => {}),
        () => true,
        {
          timeoutSec: 5.0,
          cancelSignal: ac.signal,
          abortCb: () => {
            aborted2 = true;
          },
        },
      ),
    ).rejects.toBeInstanceOf(LLMInterruptedError);
    expect(performance.now() - t0).toBeLessThan(1000);
    expect(aborted2).toBe(true);
  });

  it("runs 10-turn memory review non-blocking after reply returns", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oa-10t-"));
    tempDirs.push(tmp);
    process.env.OPENAGENT_HOME = path.join(tmp, "home");
    const proj = path.join(tmp, "proj");
    fs.mkdirSync(proj, { recursive: true });
    const cfg = createConfig({ projectDir: proj, cwd: proj, apiKey: "dummy", approval: "full-auto" });

    class SlowReviewLLM implements BaseLLM {
      async chat(opts: ChatOptions): Promise<LLMResponse> {
        if (opts.stream === false) {
          await new Promise((r) => setTimeout(r, 600));
          return {
            text: '{"user_facts": [], "global_facts": [], "project_facts": [], "drop_facts": [], "last_session_summary": "Done"}',
            thoughtSummary: "",
            toolCalls: [],
            inputTokens: 0,
            outputTokens: 0,
            thoughtTokens: 0,
            rawParts: null,
          };
        }
        opts.onChunk?.("ok");
        return {
          text: "ok",
          thoughtSummary: "",
          toolCalls: [],
          inputTokens: 0,
          outputTokens: 0,
          thoughtTokens: 0,
          rawParts: null,
        };
      }
    }

    const agent = new OpenAgent(cfg, new SlowReviewLLM());
    try {
      agent.usage.turns = 9;
      const t0 = performance.now();
      const reply = await agent.runTurn("hi");
      const elapsed = performance.now() - t0;
      expect(reply).toBe("ok");
      expect(elapsed).toBeLessThan(350);
    } finally {
      await agent.close(false);
    }
  });
});
