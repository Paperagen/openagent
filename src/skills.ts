import fs from "node:fs";
import path from "node:path";
import { getHome } from "./config.js";

export interface Skill {
  readonly name: string;
  readonly description: string;
  readonly path: string;
  readonly body: string;
}

function parseSkillMd(filePath: string, defaultName: string): Skill {
  const raw = fs.readFileSync(filePath, "utf8");
  let name = defaultName;
  let description = "";
  let body = raw;

  if (raw.startsWith("---")) {
    const firstEnd = raw.indexOf("---", 3);
    if (firstEnd !== -1) {
      const fm = raw.slice(3, firstEnd);
      body = raw.slice(firstEnd + 3).trimStart();
      for (const line of fm.split(/\r?\n/)) {
        const idx = line.indexOf(":");
        if (idx === -1) continue;
        const k = line.slice(0, idx).trim().toLowerCase();
        const v = line
          .slice(idx + 1)
          .trim()
          .replace(/^["']|["']$/g, "");
        if (k === "name" && v) name = v;
        else if (k === "description" && v) description = v;
      }
    }
  }

  if (!description) {
    for (const line of body.split(/\r?\n/)) {
      const s = line.trim().replace(/^#+/, "").trim();
      if (s) {
        description = s.slice(0, 120);
        break;
      }
    }
  }

  return {
    name,
    description: description || "Custom skill",
    path: filePath,
    body: body.trim(),
  };
}

export function discoverSkills(projectDir: string): Map<string, Skill> {
  const skills = new Map<string, Skill>();
  const roots = [path.join(getHome(), "skills"), path.join(path.resolve(projectDir), ".openagent", "skills")];

  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(root, { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const skillFile = path.join(root, entry.name, "SKILL.md");
      if (fs.existsSync(skillFile) && fs.statSync(skillFile).isFile()) {
        const skill = parseSkillMd(skillFile, entry.name);
        skills.set(skill.name.toLowerCase(), skill);
      }
    }
  }
  return skills;
}

export function renderSkillsIndex(skills: Map<string, Skill>): string {
  if (skills.size === 0) return "";
  const lines = ["=== AVAILABLE SKILLS (invoke via /<skill-name>) ==="];
  for (const s of skills.values()) {
    lines.push(`- /${s.name}: ${s.description}`);
  }
  return lines.join("\n");
}
