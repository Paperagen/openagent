import type OpenAI from "openai";
import type { ReasoningLevel, ReasoningWireFormat } from "./types.js";

/**
 * Map the agent's `/thinking` setting (`config.reasoning`) to a wire-level
 * level. `summary` is the historical default and means "show a short trace".
 */
export function reasoningLevelFromConfig(value: string | undefined): ReasoningLevel | null {
  const v = (value ?? "").trim().toLowerCase();
  switch (v) {
    case "":
    case "off":
    case "none":
    case "disabled":
    case "false":
      return null;
    case "minimal":
    case "low":
      return "low";
    case "summary":
    case "auto":
    case "medium":
      return "medium";
    case "full":
    case "high":
      return "high";
    case "xhigh":
    case "extra-high":
      return "xhigh";
    case "max":
      return "max";
    default:
      return null;
  }
}

function thinkingToggle(level: ReasoningLevel | null, wireFormat: ReasoningWireFormat): Record<string, unknown> {
  if (wireFormat === "zai_compatible") {
    return { thinking: { type: level ? "enabled" : "disabled" } };
  }
  if (wireFormat === "deepseek_compatible") {
    return { thinking: { type: level ? "enabled" : "disabled" } };
  }
  return { thinking: { type: level ? "enabled" : "disabled" } };
}

/**
 * Chat-completions reasoning fields for the descriptor's wire format.
 * Returns `{}` for providers that do not reason (`wireFormat: "none"`).
 */
export function chatReasoningFields(
  wireFormat: ReasoningWireFormat,
  level: ReasoningLevel | null,
): Record<string, unknown> {
  switch (wireFormat) {
    case "none":
      return {};
    case "reasoning_effort":
      return level ? { reasoning_effort: level } : {};
    case "reasoning_object":
      return level ? { reasoning: { effort: level, summary: "auto" } } : {};
    case "thinking_type":
    case "deepseek_compatible":
    case "zai_compatible":
      return thinkingToggle(level, wireFormat);
    default:
      return {};
  }
}

/** Responses-API reasoning object (`reasoning: { effort, summary }`). */
export function responsesReasoning(
  level: ReasoningLevel | null,
): { effort: ReasoningLevel; summary: "auto" } | undefined {
  if (!level) return undefined;
  return { effort: level, summary: "auto" };
}

/** True when the error says the request used the wrong max-token field. */
export function namesTokenFieldMismatch(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  const mentionsField =
    msg.includes("max_completion_tokens") || msg.includes("max_tokens") || msg.includes("max output");
  return mentionsField && (msg.includes("400") || msg.includes("invalid") || msg.includes("unsupported"));
}

/** True when the error is specifically about reasoning/thinking fields. */
export function namesReasoningMismatch(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  const mentions = msg.includes("reasoning") || msg.includes("thinking");
  return mentions && (msg.includes("400") || msg.includes("invalid") || msg.includes("unsupported"));
}
