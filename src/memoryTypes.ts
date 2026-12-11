import { z } from "zod";

/**
 * Shared memory contracts. Kept free of runtime imports from `memory.ts` so
 * pending-write storage and the tool layer can depend on them without cycles.
 */

export const MEMORY_TARGETS = ["user", "global", "project"] as const;
export const MemoryTargetSchema = z.enum(MEMORY_TARGETS);
export type MemoryTarget = z.infer<typeof MemoryTargetSchema>;

/** The unified tool calls the global store `memory`; storage calls it `global`. */
export const MemoryToolTargetSchema = z.enum(["user", "memory", "project"]);
export type MemoryToolTarget = z.infer<typeof MemoryToolTargetSchema>;

export function normalizeMemoryTarget(target: MemoryToolTarget): MemoryTarget {
  return target === "memory" ? "global" : target;
}

export const MemoryOperationSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("add"), content: z.string().min(1) }),
  z.object({
    action: z.literal("patch"),
    old_text: z.string().min(1),
    content: z.string().min(1),
  }),
  z.object({ action: z.literal("remove"), old_text: z.string().min(1) }),
]);
export type MemoryOperation = z.infer<typeof MemoryOperationSchema>;

/** `replace` is internal to the deprecated whole-entry `memory_update` alias. */
export const MemoryInternalOperationSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("add"), content: z.string().min(1) }).strict(),
  z
    .object({
      action: z.literal("patch"),
      old_text: z.string().min(1),
      content: z.string().min(1),
    })
    .strict(),
  z.object({ action: z.literal("remove"), old_text: z.string().min(1) }).strict(),
  z
    .object({
      action: z.literal("replace"),
      old_text: z.string().min(1),
      content: z.string().min(1),
    })
    .strict(),
]);
export type MemoryInternalOperation = z.infer<typeof MemoryInternalOperationSchema>;

export const MemoryToolArgsSchema = z.object({
  target: MemoryToolTargetSchema,
  operations: z.array(MemoryOperationSchema).min(1).max(20),
});
export type MemoryToolArgs = z.infer<typeof MemoryToolArgsSchema>;

export interface MemoryLimits {
  readonly user: number;
  readonly memory: number;
  readonly project: number;
}

/** Existing hardcoded caps become migration defaults (HERMES_PARITY.md §11). */
export const DEFAULT_MEMORY_LIMITS: MemoryLimits = {
  user: 1_500,
  memory: 2_500,
  project: 3_000,
};

export interface MemoryOpResult {
  readonly action: string;
  readonly status: "ok" | "duplicate" | "error";
  readonly message: string;
}

export interface MemoryApplyResult {
  readonly success: boolean;
  readonly message: string;
  readonly error?: string;
  readonly usage: string;
  readonly results: MemoryOpResult[];
  readonly entries?: string[];
  readonly currentEntries?: string[];
  readonly closestEntries?: string[];
  readonly staged: boolean;
  readonly stagedId?: string;
}

export const MemoryOriginSchema = z.enum(["tool", "background", "cli"]);
export type MemoryOrigin = z.infer<typeof MemoryOriginSchema>;

export const PendingMemoryItemSchema = z
  .object({
    id: z.string().min(1),
    target: MemoryTargetSchema,
    operations: z.array(MemoryInternalOperationSchema).min(1),
    origin: MemoryOriginSchema,
    createdAt: z.string().min(1),
    targetHash: z.string(),
    previews: z.array(z.string()).default([]),
  })
  .strict();
export type PendingMemoryItem = z.infer<typeof PendingMemoryItemSchema>;
