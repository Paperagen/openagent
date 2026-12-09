import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { render } from "ink-testing-library";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  credentialsPath,
  discoverModels,
  getProvider,
  loadCredentials,
  loadProfiles,
  profilesPath,
  testConnection,
} from "../src/providers/index.js";
import { ProviderWizard, type ProviderWizardResult } from "../src/ui/ProviderWizard.js";
import { ThemeProvider } from "../src/ui/tokens.js";

const tempDirs: string[] = [];
const prevHome = process.env.OPENAGENT_HOME;

afterEach(() => {
  vi.unstubAllGlobals();
  if (prevHome === undefined) delete process.env.OPENAGENT_HOME;
  else process.env.OPENAGENT_HOME = prevHome;
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

function tempHome(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oa-wizard-"));
  tempDirs.push(dir);
  process.env.OPENAGENT_HOME = dir;
  return dir;
}

type Rendered = ReturnType<typeof render>;

async function waitForFrame(view: Rendered, needle: string, timeoutMs = 2000): Promise<string> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const frame = view.lastFrame() ?? "";
    if (frame.includes(needle)) return frame;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return view.lastFrame() ?? "";
}

function mountWizard(onClose: (result: ProviderWizardResult) => void): Rendered {
  return render(
    <ThemeProvider theme="nord">
      <ProviderWizard isActive={true} onClose={onClose} />
    </ThemeProvider>,
  );
}

describe("ProviderWizard", () => {
  it("adds a local provider without asking for a key and persists it", async () => {
    const home = tempHome();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("offline");
      }),
    );
    const closed: ProviderWizardResult[] = [];
    const view = mountWizard((result) => closed.push(result));
    try {
      await waitForFrame(view, "Providers");
      view.stdin.write("a");
      await waitForFrame(view, "Choose a provider");

      // LOCAL group sorts first: LM Studio is the first row.
      view.stdin.write("\r");
      await waitForFrame(view, "Choose a model");

      view.stdin.write("\r");
      await waitForFrame(view, "Save provider");
      view.stdin.write("\r");
      const done = await waitForFrame(view, "Provider saved:");

      expect(done).toContain("LM Studio");
      const profiles = loadProfiles(home);
      expect(profiles.profiles).toHaveLength(1);
      expect(profiles.profiles[0]?.providerId).toBe("lm-studio");
      expect(profiles.activeProfileId).toBe(profiles.profiles[0]?.id);
      expect(fs.existsSync(profilesPath(home))).toBe(true);
      // Local providers need no credential.
      expect(loadCredentials(home).keys).toEqual({});

      view.stdin.write("\r");
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(closed[0]?.changed).toBe(true);
      expect(closed[0]?.message).toContain("LM Studio");
    } finally {
      view.unmount();
      view.cleanup();
    }
  });

  it("stores gateway keys in credentials.json and never in profiles.json", async () => {
    const home = tempHome();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("offline");
      }),
    );
    const closed: ProviderWizardResult[] = [];
    const view = mountWizard((result) => closed.push(result));
    try {
      await waitForFrame(view, "Providers");
      view.stdin.write("a");
      await waitForFrame(view, "Choose a provider");
      view.stdin.write("openrouter");
      await waitForFrame(view, "OpenRouter");
      await new Promise((resolve) => setTimeout(resolve, 20));
      view.stdin.write("\r");
      await waitForFrame(view, "API key");

      view.stdin.write("sk-or-test-1234");
      await new Promise((resolve) => setTimeout(resolve, 30));
      view.stdin.write("\r");
      await waitForFrame(view, "Choose a model");

      view.stdin.write("\r");
      await waitForFrame(view, "Save provider");
      const confirm = view.lastFrame() ?? "";
      expect(confirm).toContain("sk-…1234");
      expect(confirm).not.toContain("sk-or-test-1234");

      view.stdin.write("\r");
      await waitForFrame(view, "Provider saved:");

      const profiles = loadProfiles(home);
      expect(profiles.profiles[0]?.providerId).toBe("openrouter");
      const rawProfiles = fs.readFileSync(profilesPath(home), "utf8");
      expect(rawProfiles).not.toContain("sk-or-test-1234");

      const credentials = loadCredentials(home);
      const id = profiles.profiles[0]?.id ?? "";
      expect(credentials.keys[id]?.apiKey).toBe("sk-or-test-1234");
      expect(fs.existsSync(credentialsPath(home))).toBe(true);
    } finally {
      view.unmount();
      view.cleanup();
    }
  });

  it("discovers Anthropic models from /v1/models and reports connection status", async () => {
    const descriptor = getProvider("anthropic");
    expect(descriptor).toBeDefined();
    if (!descriptor) return;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      expect(String(input)).toBe("https://api.anthropic.com/v1/models");
      return new Response(
        JSON.stringify({
          data: [
            { id: "claude-sonnet-4-5", type: "model" },
            { id: "claude-opus-4-1", type: "model" },
          ],
          has_more: false,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const models = await discoverModels({
      descriptor,
      baseUrl: "https://api.anthropic.com",
      apiKey: "sk-ant-test",
    });
    expect(models).toEqual(["claude-opus-4-1", "claude-sonnet-4-5"]);

    const headers = new Headers(fetchMock.mock.calls[0]?.[1]?.headers);
    expect(headers.get("x-api-key")).toBe("sk-ant-test");
    expect(headers.get("anthropic-version")).toBe("2023-06-01");

    const ok = await testConnection({
      descriptor,
      baseUrl: "https://api.anthropic.com",
      apiKey: "sk-ant-test",
    });
    expect(ok.status).toBe("ok");
    expect(ok.modelCount).toBe(2);
  });

  it("maps 401 and network failures to friendly connection statuses", async () => {
    const descriptor = getProvider("openai");
    expect(descriptor).toBeDefined();
    if (!descriptor) return;

    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 401 })));
    const rejected = await testConnection({
      descriptor,
      baseUrl: "https://api.openai.com/v1",
      apiKey: "bad",
    });
    expect(rejected.status).toBe("unauthorized");
    expect(rejected.detail).toContain("Key rejected");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed");
      }),
    );
    const offline = await testConnection({
      descriptor,
      baseUrl: "https://api.openai.com/v1",
      apiKey: "bad",
    });
    expect(offline.status).toBe("network");
  });
});
