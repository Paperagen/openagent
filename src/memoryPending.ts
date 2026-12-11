import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { getHome } from "./config.js";
import {
  PendingMemoryItemSchema,
  type MemoryInternalOperation,
  type MemoryOrigin,
  type MemoryTarget,
  type PendingMemoryItem,
} from "./memoryTypes.js";

const PENDING_ID_PATTERN = /^[A-Za-z0-9-]+$/;

function nowStamp(): string {
  const d = new Date();
  const pad = (n: number): string => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;
}

function makePendingId(): string {
  return `${nowStamp()}-${crypto.randomBytes(4).toString("hex")}`;
}

export interface StageMemoryWriteInput {
  readonly target: MemoryTarget;
  readonly operations: readonly MemoryInternalOperation[];
  readonly origin: MemoryOrigin;
  readonly targetHash: string;
  readonly previews?: readonly string[];
}

/**
 * Durable staging area for `write_approval` (HERMES_PARITY.md §6):
 * `~/.openagent/pending/memory/<id>.json`.
 */
export class PendingMemoryStore {
  readonly dir: string;

  constructor(home?: string) {
    this.dir = path.join(home ?? getHome(), "pending", "memory");
  }

  private filePath(id: string): string {
    if (!PENDING_ID_PATTERN.test(id)) {
      throw new Error(`Invalid pending memory id '${id}'.`);
    }
    return path.join(this.dir, `${id}.json`);
  }

  stage(input: StageMemoryWriteInput): PendingMemoryItem {
    fs.mkdirSync(this.dir, { recursive: true });
    let id = makePendingId();
    for (let i = 0; i < 5 && fs.existsSync(this.filePath(id)); i += 1) {
      id = makePendingId();
    }
    const item = PendingMemoryItemSchema.parse({
      id,
      target: input.target,
      operations: [...input.operations],
      origin: input.origin,
      createdAt: new Date().toISOString(),
      targetHash: input.targetHash,
      previews: [...(input.previews ?? [])],
    });
    const filePath = this.filePath(id);
    fs.writeFileSync(filePath, JSON.stringify(item, null, 2) + "\n", "utf8");
    if (process.platform !== "win32") {
      fs.chmodSync(filePath, 0o600);
    }
    return item;
  }

  list(): PendingMemoryItem[] {
    if (!fs.existsSync(this.dir)) return [];
    const items: PendingMemoryItem[] = [];
    for (const name of fs.readdirSync(this.dir)) {
      if (!name.endsWith(".json")) continue;
      const id = name.slice(0, -5);
      if (!PENDING_ID_PATTERN.test(id)) continue;
      const item = this.read(id);
      if (item) items.push(item);
    }
    items.sort((a, b) => (a.createdAt === b.createdAt ? a.id.localeCompare(b.id) : a.createdAt.localeCompare(b.createdAt)));
    return items;
  }

  read(id: string): PendingMemoryItem | null {
    let filePath: string;
    try {
      filePath = this.filePath(id);
    } catch {
      return null;
    }
    if (!fs.existsSync(filePath)) return null;
    try {
      const raw: unknown = JSON.parse(fs.readFileSync(filePath, "utf8"));
      const parsed = PendingMemoryItemSchema.safeParse(raw);
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }

  remove(id: string): boolean {
    let filePath: string;
    try {
      filePath = this.filePath(id);
    } catch {
      return false;
    }
    if (!fs.existsSync(filePath)) return false;
    fs.unlinkSync(filePath);
    return true;
  }

  clear(): number {
    const items = this.list();
    for (const item of items) {
      this.remove(item.id);
    }
    return items.length;
  }
}
