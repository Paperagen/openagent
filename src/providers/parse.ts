import { z } from "zod";

const JsonObjectSchema = z.record(z.string(), z.unknown());

/** Parse streamed tool arguments defensively; malformed JSON yields `{}`. */
export function safeParseArgsObject(raw: string): Record<string, unknown> {
  try {
    const parsed = JsonObjectSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

/** Validate an already-decoded tool input (Anthropic sends objects, not JSON). */
export function toArgsObject(value: unknown): Record<string, unknown> {
  const parsed = JsonObjectSchema.safeParse(value);
  return parsed.success ? parsed.data : {};
}
