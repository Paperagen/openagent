import type OpenAI from "openai";
import type { ChatMessage, ToolCall, ToolSchema } from "../types.js";
import { safeParseArgsObject } from "./parse.js";

/**
 * Chat-shaped transcript → Responses `input` items. This is the request
 * adapter described in QUIRKS.md §2; it keeps the provider class shared.
 */
export function toResponsesInput(messages: readonly ChatMessage[]): OpenAI.Responses.ResponseInputItem[] {
  const items: OpenAI.Responses.ResponseInputItem[] = [];
  for (const m of messages) {
    if (m.role === "assistant") {
      if (m.content.trim().length > 0) {
        items.push({ role: "assistant", content: m.content });
      }
      for (const tc of m.tool_calls ?? []) {
        const call: OpenAI.Responses.ResponseFunctionToolCall = {
          type: "function_call",
          call_id: tc.id,
          name: tc.name,
          arguments: JSON.stringify(tc.args),
        };
        items.push(call);
      }
    } else if (m.role === "tool") {
      items.push({
        type: "function_call_output",
        call_id: m.tool_call_id ?? "call_0",
        output: m.content,
      });
    } else {
      items.push({ role: "user", content: m.content });
    }
  }
  return items;
}

/** `ToolSchema[]` → Responses function tools. */
export function toResponsesTools(tools: readonly ToolSchema[]): OpenAI.Responses.Tool[] {
  return tools.map((t) => ({
    type: "function",
    name: t.name,
    description: t.description,
    parameters: t.parameters,
    strict: false,
  }));
}

/** Extract assistant text, tool calls and reasoning summary from a response. */
export function parseResponsesOutput(response: OpenAI.Responses.Response): {
  text: string;
  toolCalls: ToolCall[];
  reasoningText: string;
} {
  const calls: ToolCall[] = [];
  const reasoning: string[] = [];
  let text = "";

  for (const item of response.output) {
    if (item.type === "message") {
      for (const part of item.content) {
        if (part.type === "output_text") text += part.text;
        if (part.type === "refusal") text += part.refusal;
      }
    } else if (item.type === "function_call") {
      calls.push({
        id: item.call_id || item.id || `call_${calls.length}`,
        name: item.name,
        args: item.arguments.trim() ? safeParseArgsObject(item.arguments) : {},
      });
    } else if (item.type === "reasoning") {
      for (const part of item.summary) {
        if (part.type === "summary_text") reasoning.push(part.text);
      }
    }
  }

  if (!text && response.output_text) text = response.output_text;
  return { text, toolCalls: calls, reasoningText: reasoning.join("") };
}
