import { z } from "zod";
import { isKnownProvider } from "./providers/registry.js";

export type SessionId = string & { readonly __brand: "SessionId" };
export type ProjectHash = string & { readonly __brand: "ProjectHash" };

export function isSessionId(input: string): input is SessionId {
  return input.length > 0 && !/\s/.test(input);
}

export function parseSessionId(input: string): SessionId {
  const trimmed = input.trim();
  if (!isSessionId(trimmed)) {
    throw new Error(`Invalid session id: ${input}`);
  }
  return trimmed;
}

export function isProjectHash(input: string): input is ProjectHash {
  return /^[a-f0-9]{12}$/i.test(input);
}

export function parseProjectHash(input: string): ProjectHash {
  const trimmed = input.trim().toLowerCase();
  if (!isProjectHash(trimmed)) {
    throw new Error(`Invalid project hash: ${input}`);
  }
  return trimmed;
}

export const AgentModeSchema = z.enum(["BUILD", "PLAN"]);
export type AgentMode = z.infer<typeof AgentModeSchema>;

export const ApprovalLevelSchema = z.enum(["suggest", "auto-edit", "full-auto"]);
export type ApprovalLevel = z.infer<typeof ApprovalLevelSchema>;

export const ThemeNameSchema = z.enum(["dark", "light", "nord"]);
export type ThemeName = z.infer<typeof ThemeNameSchema>;

/**
 * Provider ids are registry-defined (`src/providers/registry.ts`), not a closed
 * enum. Validation rejects unknown ids so config typos surface instead of
 * silently falling back to Gemini.
 */
export const ProviderNameSchema = z
  .string()
  .min(1)
  .refine(isKnownProvider, { message: "Unknown provider id" });
export type ProviderName = z.infer<typeof ProviderNameSchema>;

export const PermissionPolicySchema = z.enum(["allow", "ask", "deny"]);
export type PermissionPolicy = z.infer<typeof PermissionPolicySchema>;

export const TodoStatusSchema = z.enum(["pending", "in_progress", "completed"]);
export type TodoStatus = z.infer<typeof TodoStatusSchema>;

export const TodoItemSchema = z.object({
  id: z.string(),
  content: z.string(),
  status: TodoStatusSchema,
});
export type TodoItem = z.infer<typeof TodoItemSchema>;

export interface DiffPayload {
  readonly path: string;
  readonly diff: string;
}

export type ToolEvent =
  | { readonly kind: "start"; readonly name: string; readonly args: Record<string, unknown> }
  | {
      readonly kind: "end";
      readonly name: string;
      readonly args: Record<string, unknown>;
      readonly result: string;
      readonly diff: DiffPayload | null;
    };

export type ApprovalDecision =
  | { readonly kind: "allow" }
  | { readonly kind: "deny" }
  | { readonly kind: "always" }
  | { readonly kind: "project" }
  | { readonly kind: "reject"; readonly reason: string };

export type PromptVariantKind = "BUILD" | "PLAN" | "SHELL";

export interface ToolCall {
  readonly id: string;
  readonly name: string;
  readonly args: Record<string, unknown>;
}

export interface ChatMessage {
  readonly role: "user" | "assistant" | "tool";
  readonly content: string;
  readonly tool_calls?: ToolCall[];
  readonly tool_call_id?: string;
  readonly name?: string;
  readonly raw_parts?: { readonly signatures: string[] } | null;
  /** Provider-native chain-of-thought replayed on assistant turns (DeepSeek). */
  readonly reasoning_content?: string;
}

export interface LLMResponse {
  readonly text: string;
  readonly thoughtSummary: string;
  readonly toolCalls: ToolCall[];
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly thoughtTokens: number;
  readonly rawParts: { readonly signatures: string[] } | null;
  /** Assemble/echo for providers that require reasoning replay on later turns. */
  readonly reasoningContent?: string;
}

export interface ToolSchema {
  readonly name: string;
  readonly description: string;
  readonly parameters: Record<string, unknown>;
}

export type HeadlessJsonEvent =
  | { readonly type: "status"; readonly message: string }
  | { readonly type: "chunk"; readonly text: string }
  | {
      readonly type: "tool";
      readonly phase: "end";
      readonly name: string;
      readonly args: Record<string, unknown>;
      readonly result: string;
    }
  | {
      readonly type: "result";
      readonly session_id: string;
      readonly text: string;
      readonly usage: {
        readonly input_tokens: number;
        readonly output_tokens: number;
        readonly thought_tokens: number;
        readonly estimated_cost_usd: number;
      };
    }
  | { readonly type: "error"; readonly error: string };
