import { providerErrorHint } from "./providers/errors.js";

export const REQUEST_TIMEOUT_SECONDS = 30.0;
export const REQUEST_TIMEOUT_MS = 30_000;

export class LLMTimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TimeoutError";
  }
}

export class LLMInterruptedError extends Error {
  constructor(message = "Interrupted") {
    super(message);
    this.name = "KeyboardInterrupt";
  }
}

export function isRetryable(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  const fatals = [
    "limit: 0",
    "free tier",
    "not_found",
    "404",
    "401",
    "403",
    "api_key_invalid",
    "invalid_request",
    "400",
  ];
  if (fatals.some((f) => msg.includes(f))) return false;
  const retryTokens = [
    "429",
    "rate",
    "quota",
    "500",
    "502",
    "503",
    "504",
    "timeout",
    "timed out",
    "temporarily",
    "connection",
    "unavailable",
  ];
  return retryTokens.some((tok) => msg.includes(tok));
}

export function retryReason(err: unknown): string {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  if (msg.includes("429") || msg.includes("rate") || msg.includes("quota")) return "Rate limited";
  if (msg.includes("503") || msg.includes("unavailable")) return "Model overloaded (503)";
  if (
    err instanceof LLMTimeoutError ||
    msg.includes("timeout") ||
    msg.includes("timed out") ||
    msg.includes("504")
  ) {
    return "Timed out";
  }
  return "Temporary network error";
}

/**
 * Turn a raw provider failure into recovery guidance. When `providerId` is
 * supplied the message names the provider and the command that fixes it
 * (QUIRKS.md §8); without it the legacy Gemini-oriented copy is preserved for
 * callers that only pass a model id.
 */
export function formatLlmError(err: unknown, model = "", providerId = ""): string {
  const msg = err instanceof Error ? err.message : String(err);
  const low = msg.toLowerCase();

  const hint = providerErrorHint(err, { providerId, model });
  if (hint) return hint;

  if (low.includes("missing gemini_api_key") || low.includes("api key missing")) {
    return "API key missing. Set GEMINI_API_KEY in your environment, .env, or ~/.openagent/config.toml (get one at https://aistudio.google.com/apikey).";
  }
  if (
    low.includes("api_key_invalid") ||
    low.includes("401") ||
    low.includes("403") ||
    low.includes("unauthorized") ||
    low.includes("permission_denied")
  ) {
    return "API key invalid or unauthorized. Check GEMINI_API_KEY / your provider key in ~/.openagent/config.toml.";
  }
  if (low.includes("404") || low.includes("not_found") || low.includes("model not found")) {
    const hintText = model ? " Try /model gemini-3.5-flash-lite." : "";
    return `Model not found: '${model}'.${hintText}`;
  }
  if (low.includes("limit: 0") || low.includes("free tier")) {
    return `Model '${model}' requires a paid plan (Free Tier limit: 0). Switch with /model gemini-3.5-flash-lite.`;
  }
  if (low.includes("429") || low.includes("resource_exhausted") || low.includes("quota")) {
    return `Rate limited or quota exceeded for '${model}'. Wait a moment or switch with /model gemini-3.5-flash-lite.`;
  }
  if (low.includes("503") || low.includes("unavailable")) {
    return `Model '${model}' is currently overloaded (503 UNAVAILABLE). Try again or switch with /model gemini-3.5-flash-lite.`;
  }
  if (
    err instanceof LLMTimeoutError ||
    low.includes("timeout") ||
    low.includes("timed out") ||
    low.includes("504")
  ) {
    return `Request timed out after ${Math.floor(REQUEST_TIMEOUT_SECONDS)}s waiting for '${model}'.`;
  }
  const errType = err instanceof Error ? err.name : "Error";
  return `${errType}: ${msg}`;
}

export async function sleepWithCancel(seconds: number, cancelSignal?: AbortSignal): Promise<void> {
  if (cancelSignal?.aborted) throw new LLMInterruptedError();
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      cancelSignal?.removeEventListener("abort", onAbort);
      resolve();
    }, seconds * 1000);
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new LLMInterruptedError());
    };
    cancelSignal?.addEventListener("abort", onAbort, { once: true });
  });
}

export async function runWithDeadlineAndCancel<T>(
  produce: (signal: AbortSignal) => AsyncIterable<T> | Promise<AsyncIterable<T> | T> | T,
  onItem: (item: T) => boolean,
  opts: {
    timeoutSec?: number;
    cancelSignal?: AbortSignal;
    abortCb?: () => void;
  } = {},
): Promise<void> {
  const timeoutSec = opts.timeoutSec ?? REQUEST_TIMEOUT_SECONDS;
  const stallTimeoutMs = Math.max(timeoutSec * 2000, 60_000);
  const controller = new AbortController();
  let gotFirst = false;

  const triggerAbort = (): void => {
    if (!controller.signal.aborted) {
      controller.abort();
      opts.abortCb?.();
    }
  };

  if (opts.cancelSignal?.aborted) {
    triggerAbort();
    throw new LLMInterruptedError();
  }

  const onExternalAbort = (): void => {
    triggerAbort();
  };
  opts.cancelSignal?.addEventListener("abort", onExternalAbort, { once: true });

  const nextWithDeadline = async <R>(
    promise: Promise<R>,
    deadlineMs: number,
    timeoutMessage: string,
  ): Promise<R> => {
    if (opts.cancelSignal?.aborted) {
      triggerAbort();
      throw new LLMInterruptedError();
    }
    return new Promise<R>((resolve, reject) => {
      const timer = setTimeout(() => {
        triggerAbort();
        reject(new LLMTimeoutError(timeoutMessage));
      }, deadlineMs);
      const onCancel = (): void => {
        clearTimeout(timer);
        triggerAbort();
        reject(new LLMInterruptedError());
      };
      opts.cancelSignal?.addEventListener("abort", onCancel, { once: true });
      promise.then(
        (val) => {
          clearTimeout(timer);
          opts.cancelSignal?.removeEventListener("abort", onCancel);
          resolve(val);
        },
        (err: unknown) => {
          clearTimeout(timer);
          opts.cancelSignal?.removeEventListener("abort", onCancel);
          if (opts.cancelSignal?.aborted) {
            reject(new LLMInterruptedError());
          } else {
            reject(err);
          }
        },
      );
    });
  };

  try {
    const produced = await nextWithDeadline(
      Promise.resolve(produce(controller.signal)),
      timeoutSec * 1000,
      `Timed out after ${Math.floor(timeoutSec)}s waiting for first token.`,
    );

    const isAsyncIterable = (val: unknown): val is AsyncIterable<T> =>
      typeof val === "object" && val !== null && Symbol.asyncIterator in val;

    if (!isAsyncIterable(produced)) {
      onItem(produced);
      return;
    }

    const iterator = produced[Symbol.asyncIterator]();
    while (true) {
      const ms = gotFirst ? stallTimeoutMs : timeoutSec * 1000;
      const msg = gotFirst
        ? `Stream stalled for over ${Math.floor(stallTimeoutMs / 1000)}s.`
        : `Timed out after ${Math.floor(timeoutSec)}s waiting for first token.`;
      const step = await nextWithDeadline(iterator.next(), ms, msg);
      if (step.done) break;
      if (onItem(step.value)) {
        gotFirst = true;
      }
    }
  } finally {
    opts.cancelSignal?.removeEventListener("abort", onExternalAbort);
  }
}
