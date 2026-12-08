import fs from "node:fs";
import path from "node:path";
import toml from "@iarna/toml";
import { z } from "zod";
import { getHome } from "./config.js";

export const MAX_INSTRUCTIONS_CHARS = 24_000;

export function loadAgentsMd(projectDir: string, cwd?: string): string {
  const proj = path.resolve(projectDir);
  const cur = path.resolve(cwd ?? proj);
  const homeAgents = path.join(getHome(), "AGENTS.md");

  const candidates: string[] = [homeAgents];
  const rel = path.relative(proj, cur);
  const inside = rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);

  if (inside) {
    let walk = proj;
    candidates.push(path.join(walk, "AGENTS.md"));
    if (rel) {
      for (const part of rel.split(path.sep).filter(Boolean)) {
        walk = path.join(walk, part);
        candidates.push(path.join(walk, "AGENTS.md"));
      }
    }
  } else {
    candidates.push(path.join(proj, "AGENTS.md"));
    if (cur !== proj) {
      candidates.push(path.join(cur, "AGENTS.md"));
    }
  }

  const seen = new Set<string>();
  const sections: string[] = [];
  let total = 0;

  for (const candidate of candidates) {
    const resolved = path.resolve(candidate);
    const key = process.platform === "win32" ? resolved.toLowerCase() : resolved;
    if (seen.has(key) || !fs.existsSync(resolved)) continue;
    try {
      if (!fs.statSync(resolved).isFile()) continue;
    } catch {
      continue;
    }
    seen.add(key);

    let text = "";
    try {
      text = fs.readFileSync(resolved, "utf8").trim();
    } catch {
      continue;
    }
    if (!text) continue;

    const chunk = `<!-- Instructions from ${resolved} -->\n${text}`;
    if (total + chunk.length > MAX_INSTRUCTIONS_CHARS) {
      const remaining = MAX_INSTRUCTIONS_CHARS - total;
      if (remaining > 100) {
        sections.push(chunk.slice(0, remaining) + "\n...[truncated]");
      }
      break;
    }
    sections.push(chunk);
    total += chunk.length;
  }

  return sections.join("\n\n");
}

const PyprojectSchema = z.object({
  project: z
    .object({
      name: z.string().optional(),
      dependencies: z.array(z.string()).optional(),
    })
    .optional(),
});

const PackageJsonSchema = z.object({
  name: z.string().optional(),
  scripts: z.record(z.string(), z.string()).optional(),
});

export function scanRepoSummary(projectDir: string): string {
  const proj = path.resolve(projectDir);
  const topEntries = fs
    .readdirSync(proj, { withFileTypes: true })
    .filter((d) => !d.name.startsWith("."))
    .map((d) => d.name + (d.isDirectory() ? "/" : ""))
    .sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()))
    .slice(0, 40);

  const details: string[] = [
    `Project root: ${path.basename(proj)}`,
    `Top-level files/dirs: ${topEntries.length > 0 ? topEntries.join(", ") : "(empty)"}`,
  ];

  const pyprojectPath = path.join(proj, "pyproject.toml");
  if (fs.existsSync(pyprojectPath)) {
    try {
      const parsed = PyprojectSchema.safeParse(toml.parse(fs.readFileSync(pyprojectPath, "utf8")));
      if (parsed.success && parsed.data.project) {
        const p = parsed.data.project;
        const deps = (p.dependencies ?? []).slice(0, 12);
        details.push(`Python project: ${p.name ?? path.basename(proj)}; deps: ${deps.join(", ")}`);
      }
    } catch {
      // Ignore malformed pyproject
    }
  }

  const pkgPath = path.join(proj, "package.json");
  if (fs.existsSync(pkgPath)) {
    try {
      const raw: unknown = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
      const parsed = PackageJsonSchema.safeParse(raw);
      if (parsed.success) {
        const scripts = Object.keys(parsed.data.scripts ?? {}).slice(0, 10);
        details.push(`Node project: ${parsed.data.name ?? path.basename(proj)}; scripts: ${scripts.join(", ")}`);
      }
    } catch {
      // Ignore malformed package.json
    }
  }

  if (fs.existsSync(path.join(proj, "tests")) || fs.existsSync(path.join(proj, "test"))) {
    details.push("Tests directory detected.");
  }
  return details.join("\n");
}

export function generateFallbackAgentsMd(projectDir: string): string {
  const summary = scanRepoSummary(projectDir);
  return [
    "# Repository Guidelines",
    "",
    "## Overview",
    summary,
    "",
    "## Working Conventions",
    "- Read existing files and tests before editing.",
    "- Keep changes minimal, clean, and well-tested.",
    "- Run the project's test suite after making changes.",
    "",
  ].join("\n");
}
