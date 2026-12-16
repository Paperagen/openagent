import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Box } from "ink";
import { render } from "ink-testing-library";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createConfig } from "../src/config.js";
import { createProfile, setActiveProfile } from "../src/providers/profiles.js";
import { StatusBar } from "../src/ui/Composer.js";
import { ProviderWizard } from "../src/ui/ProviderWizard.js";
import { Banner } from "../src/ui/primitives.js";
import { ThemeProvider } from "../src/ui/tokens.js";
import type { ApprovalLevel } from "../src/types.js";

const strip = (value: string | undefined): string[] =>
  (value ?? "").replace(/\x1b\[[0-9;]*m/g, "").split("\n");

const cfg = createConfig({
  projectDir: "C:\\Users\\Anirudh\\Desktop\\Projects\\OpenAgent_cli",
  cwd: "C:\\Users\\Anirudh\\Desktop\\Projects\\OpenAgent_cli",
  model: "claude-sonnet-4-5",
  mode: "BUILD",
  approval: "auto-edit",
});

const tempDirs: string[] = [];
const prevHome = process.env.OPENAGENT_HOME;

afterEach(() => {
  if (prevHome === undefined) delete process.env.OPENAGENT_HOME;
  else process.env.OPENAGENT_HOME = prevHome;
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

function isolatedHome(): string {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oa-tui-layout-"));
  tempDirs.push(tmp);
  process.env.OPENAGENT_HOME = path.join(tmp, "home");
  return process.env.OPENAGENT_HOME;
}

// Every column in the band where the banner/status bar historically collided,
// then a coarse sweep upward. Rendering is the expensive part of these tests,
// so sampling past 84 columns keeps the suite fast on slow CI runners while
// still covering each breakpoint (100, 120) and its shoulders.
const WIDTHS: readonly number[] = [
  ...Array.from({ length: 13 }, (_, i) => 72 + i), // 72..84
  86, 88, 90, 92, 96, 98, 100, 102, 104, 110, 118, 120, 122, 132, 140,
];

function renderBanner(width: number, sessionId = "20261215-preview"): string[] {
  const view = render(
    <ThemeProvider theme="nord">
      <Box flexDirection="column" width={width}>
        <Banner
          config={cfg}
          sessionId={sessionId}
          skillCount={2}
          mcpCount={1}
          memoryLabel="loaded"
          shadowGitLabel="active"
          widthOverride={width}
        />
      </Box>
    </ThemeProvider>,
  );
  const lines = strip(view.lastFrame());
  view.unmount();
  view.cleanup();
  return lines;
}

describe("TUI layout regressions", () => {
  it("keeps the banner columns apart from 72 columns upward", () => {
    for (const width of WIDTHS) {
      const lines = renderBanner(width);
      for (const line of lines) {
        expect([...line].length, `banner line wider than ${width}: ${line}`).toBeLessThanOrEqual(width);
      }
      const modeRow = lines.find((line) => line.includes("BUILD"));
      expect(modeRow, `no mode row at ${width}`).toBeDefined();
      // session id, gutter, then the memory cluster: at least two spaces of air.
      expect(modeRow!, `banner collision at ${width}`).toMatch(/·\s\S{4,}\s{2,}(Memory|Mem)\s/);
    }
  }, 30_000);

  it("keeps the banner session id readable at narrow widths", () => {
    const lines = renderBanner(72, "20261215-preview");
    const modeRow = lines.find((line) => line.includes("BUILD"));
    const session = /·\s(\S+)\s{2,}(Memory|Mem)\s/.exec(modeRow ?? "")?.[1] ?? "";
    expect(session.length, `session truncated to '${session}'`).toBeGreaterThanOrEqual(4);
  });

  it("never overflows the status bar and keeps the approval label intact", () => {
    const cases: { tokensText: string; costText: string; projectName: string; approval: ApprovalLevel }[] = [
      { tokensText: "18k/200k (9%)", costText: "$0.0021", projectName: "OpenAgent_cli", approval: "auto-edit" },
      { tokensText: "0/128.0k (0%)", costText: "$0.0000", projectName: "oa-tui-preview-xTNvvx", approval: "full-auto" },
    ];
    for (const c of cases) {
      for (const width of WIDTHS) {
        const view = render(
          <ThemeProvider theme="nord">
            <Box flexDirection="column" width={width}>
              <StatusBar
                mode="BUILD"
                shellMode={false}
                model="gemini-3.5-flash-lite"
                provider="gemini"
                tokensText={c.tokensText}
                costText={c.costText}
                projectName={c.projectName}
                approval={c.approval}
                widthOverride={width}
              />
            </Box>
          </ThemeProvider>,
        );
        const line = strip(view.lastFrame())[0] ?? "";
        view.unmount();
        view.cleanup();
        expect([...line].length, `status bar wider than ${width}: ${line}`).toBeLessThanOrEqual(width);
        expect(line, `separator lost its space at ${width}`).toContain("│ gemini");
        if (width >= 100) {
          expect(line, `approval clipped at ${width}`).toContain(c.approval);
        }
        expect(line, `status bar ellipsized at ${width}`).not.toContain("…");
      }
    }
  }, 60_000);

  it("keeps preset rows inside their columns", async () => {
    isolatedHome();
    const view = render(
      <ThemeProvider theme="nord">
        <ProviderWizard isActive={true} initialStep="menu" onClose={() => {}} />
      </ThemeProvider>,
    );
    try {
      view.stdin.write("a");
      await vi.waitFor(() => expect(view.lastFrame()).toContain("Choose a provider"));
      const lines = strip(view.lastFrame());
      for (const line of lines) {
        expect([...line].length, `preset row too wide: ${line}`).toBeLessThanOrEqual(100);
        expect(line, `preset columns collided: ${line}`).not.toMatch(/[A-Za-z.]https?:\/\//);
      }
      const cloudflare = lines.find((line) => line.includes("Cloudfl"));
      expect(cloudflare).toBeDefined();
      expect(cloudflare!).toContain("...");
      expect(cloudflare!).toMatch(/AI\s+https:\/\/api\.cloudf/);
    } finally {
      view.unmount();
      view.cleanup();
    }
  });

  it("keeps one line per saved profile even with long names", async () => {
    const home = isolatedHome();
    const longProfile = createProfile(
      {
        providerId: "cloudflare-workers-ai",
        name: "Cloudflare Workers AI (work account)",
        model: "meta-llama/llama-4-scout-17b-16e-instruct",
      },
      home,
    );
    createProfile({ providerId: "openai", name: "OpenAI", model: "gpt-5" }, home);
    setActiveProfile(longProfile.id, home);
    const view = render(
      <ThemeProvider theme="nord">
        <ProviderWizard isActive={true} initialStep="menu" onClose={() => {}} />
      </ThemeProvider>,
    );
    try {
      await vi.waitFor(() => expect(view.lastFrame()).toContain("Cloudfl"));
      const lines = strip(view.lastFrame());
      for (const line of lines) {
        expect([...line].length, `profile row too wide: ${line}`).toBeLessThanOrEqual(100);
      }
      const rows = lines.filter((line) => line.includes("meta-llama"));
      expect(rows).toHaveLength(1);
      expect(rows[0]).toContain("ers-ai");
      expect(rows[0]).toContain("active");
    } finally {
      view.unmount();
      view.cleanup();
    }
  });
});
