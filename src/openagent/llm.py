"""LLM provider abstraction: Gemini Interactions API (google-genai) + OpenAI-compatible adapter."""

from __future__ import annotations

import json
import queue
import threading
import time
from dataclasses import dataclass, field
from typing import Any, Callable

from openagent.config import Config, debug_log

StreamCallback = Callable[[str], None]
StatusCallback = Callable[[str], None]

REQUEST_TIMEOUT_SECONDS = 30.0
REQUEST_TIMEOUT_MS = 30_000


@dataclass
class ToolCall:
    id: str
    name: str
    args: dict[str, Any]


@dataclass
class LLMResponse:
    text: str = ""
    thought_summary: str = ""
    tool_calls: list[ToolCall] = field(default_factory=list)
    input_tokens: int = 0
    output_tokens: int = 0
    thought_tokens: int = 0
    raw_parts: Any = None  # Preserves provider-specific metadata (e.g. Gemini thought signatures).


def estimate_tokens(messages: list[dict[str, Any]], system: str = "") -> int:
    """Fast character-based token estimate (~4 chars/token)."""
    total_chars = len(system)
    for m in messages:
        total_chars += len(str(m.get("content", "")))
        for tc in m.get("tool_calls", []) or []:
            total_chars += len(json.dumps(tc))
    return max(1, total_chars // 4)


def _is_retryable(exc: Exception) -> bool:
    msg = str(exc).lower()
    if any(fatal in msg for fatal in ("limit: 0", "free tier", "not_found", "404", "401", "403", "api_key_invalid", "invalid_request", "400")):
        return False
    return any(
        tok in msg
        for tok in ("429", "rate", "quota", "500", "502", "503", "504", "timeout", "timed out", "temporarily", "connection", "unavailable")
    )


def _retry_reason(exc: Exception) -> str:
    msg = str(exc).lower()
    if "429" in msg or "rate" in msg or "quota" in msg:
        return "Rate limited"
    if "503" in msg or "unavailable" in msg:
        return "Model overloaded (503)"
    if isinstance(exc, TimeoutError) or "timeout" in msg or "timed out" in msg or "504" in msg:
        return "Timed out"
    return "Temporary network error"


def format_llm_error(exc: Exception, model: str = "") -> str:
    """Return a clear, user-friendly error message for display in red."""
    msg = str(exc)
    low = msg.lower()
    if "missing gemini_api_key" in low or "api key missing" in low:
        return "API key missing. Set GEMINI_API_KEY in your environment, .env, or ~/.openagent/config.toml (get one at https://aistudio.google.com/apikey)."
    if "api_key_invalid" in low or "401" in low or "403" in low or "unauthorized" in low or "permission_denied" in low:
        return "API key invalid or unauthorized. Check GEMINI_API_KEY / your provider key in ~/.openagent/config.toml."
    if "404" in low or "not_found" in low or "model not found" in low:
        hint = " Try /model gemini-3.5-flash-lite." if model else ""
        return f"Model not found: '{model}'.{hint}"
    if "limit: 0" in low or "free tier" in low:
        return f"Model '{model}' requires a paid plan (Free Tier limit: 0). Switch with /model gemini-3.5-flash-lite."
    if "429" in low or "resource_exhausted" in low or "quota" in low:
        return f"Rate limited or quota exceeded for '{model}'. Wait a moment or switch with /model gemini-3.5-flash-lite."
    if "503" in low or "unavailable" in low:
        return f"Model '{model}' is currently overloaded (503 UNAVAILABLE). Try again or switch with /model gemini-3.5-flash-lite."
    if isinstance(exc, TimeoutError) or "timeout" in low or "timed out" in low or "504" in low:
        return f"Request timed out after {int(REQUEST_TIMEOUT_SECONDS)}s waiting for '{model}'."
    return f"{type(exc).__name__}: {msg}"


def _sleep_with_cancel(seconds: float, cancel_event: threading.Event | None) -> None:
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if cancel_event and cancel_event.is_set():
            raise KeyboardInterrupt()
        time.sleep(min(0.1, max(0.0, deadline - time.monotonic())))


def _clean_schema_for_gemini(schema: dict[str, Any]) -> dict[str, Any]:
    """Strip JSON schema fields unsupported by Gemini function declarations."""
    allowed = {"type", "description", "properties", "required", "items", "enum"}
    out: dict[str, Any] = {}
    for k, v in schema.items():
        if k not in allowed:
            continue
        if k == "properties" and isinstance(v, dict):
            out[k] = {pk: _clean_schema_for_gemini(pv) for pk, pv in v.items() if isinstance(pv, dict)}
        elif k == "items" and isinstance(v, dict):
            out[k] = _clean_schema_for_gemini(v)
        else:
            out[k] = v
    if "type" not in out:
        out["type"] = "object"
    return out


def _run_with_deadline_and_cancel(
    produce: Callable[[queue.Queue[tuple[str, Any]]], None],
    on_item: Callable[[Any], bool],
    *,
    timeout_sec: float = REQUEST_TIMEOUT_SECONDS,
    cancel_event: threading.Event | None = None,
    abort_cb: Callable[[], None] | None = None,
) -> None:
    """Consume items from a background producer thread while enforcing TTFT timeout and instant cancel.

    `on_item(item)` returns True if a meaningful token/payload item arrived (cancels initial TTFT wait).
    """
    q: queue.Queue[tuple[str, Any]] = queue.Queue()
    started = time.monotonic()
    last_activity = started
    got_first = False

    def _worker() -> None:
        try:
            produce(q)
            q.put(("done", None))
        except Exception as exc:
            q.put(("err", exc))

    t = threading.Thread(target=_worker, daemon=True)
    t.start()

    while True:
        if cancel_event and cancel_event.is_set():
            if abort_cb:
                abort_cb()
            raise KeyboardInterrupt()

        now = time.monotonic()
        if not got_first and (now - started) > timeout_sec:
            if abort_cb:
                abort_cb()
            raise TimeoutError(f"Timed out after {int(timeout_sec)}s waiting for first token.")
        if got_first and (now - last_activity) > max(timeout_sec * 2.0, 60.0):
            if abort_cb:
                abort_cb()
            raise TimeoutError(f"Stream stalled for over {int(max(timeout_sec * 2.0, 60.0))}s.")

        try:
            kind, payload = q.get(timeout=0.05)
        except queue.Empty:
            continue

        last_activity = time.monotonic()
        if kind == "done":
            return
        if kind == "err":
            raise payload
        if on_item(payload):
            got_first = True


class BaseLLM:
    def chat(
        self,
        *,
        model: str,
        system: str,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]],
        stream: bool = True,
        on_chunk: StreamCallback | None = None,
        on_status: StatusCallback | None = None,
        on_thinking: StreamCallback | None = None,
        cancel_event: threading.Event | None = None,
    ) -> LLMResponse:
        raise NotImplementedError


def _messages_to_interaction_steps(messages: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Convert internal message history into Gemini Interactions API step objects."""
    steps: list[dict[str, Any]] = []
    i = 0
    while i < len(messages):
        m = messages[i]
        role = m["role"]
        if role == "user":
            text = str(m.get("content", ""))
            if text:
                steps.append({"type": "user_input", "content": [{"type": "text", "text": text}]})
            i += 1
        elif role == "assistant":
            tool_calls = m.get("tool_calls") or []
            raw_parts = m.get("raw_parts")
            sigs = raw_parts.get("signatures", []) if isinstance(raw_parts, dict) else []

            if tool_calls and not sigs:
                # Resumed/legacy history lacks thought_signature required by Gemini Interactions API;
                # collapse the historical tool exchange cleanly into text summary to avoid 400 errors.
                recap: list[str] = []
                if m.get("content"):
                    recap.append(str(m["content"]))
                for tc in tool_calls:
                    recap.append(f"[Called {tc['name']}({json.dumps(tc.get('args', {}))[:120]})]")
                j = i + 1
                while j < len(messages) and messages[j].get("role") == "tool":
                    recap.append(f"[Result {messages[j].get('name', 'tool')}: {str(messages[j].get('content', ''))[:300]}]")
                    j += 1
                steps.append({"type": "model_output", "content": [{"type": "text", "text": "\n".join(recap)}]})
                i = j
                continue

            for sig in sigs:
                steps.append({"type": "thought", "signature": sig})
            if m.get("content"):
                steps.append({"type": "model_output", "content": [{"type": "text", "text": str(m["content"])}]})
            for tc in tool_calls:
                steps.append(
                    {
                        "type": "function_call",
                        "id": tc["id"],
                        "name": tc["name"],
                        "arguments": tc.get("args", {}),
                    }
                )
            i += 1
        elif role == "tool":
            content_str = str(m.get("content", ""))
            steps.append(
                {
                    "type": "function_result",
                    "call_id": m.get("tool_call_id") or "call_0",
                    "name": m.get("name", "tool"),
                    "result": content_str,
                    "is_error": content_str.lower().startswith(("error", "permission denied", "blocked", "mcp error")),
                }
            )
            i += 1
        else:
            i += 1
    return steps or [{"type": "user_input", "content": [{"type": "text", "text": "Continue."}]}]


def _extract_thought_text(delta: Any) -> str:
    content = getattr(delta, "content", None)
    if content is None:
        return ""
    text = getattr(content, "text", None)
    return text if isinstance(text, str) else str(content)


class GeminiProvider(BaseLLM):
    def __init__(self, api_key: str, *, timeout_seconds: float = REQUEST_TIMEOUT_SECONDS) -> None:
        self._api_key = api_key
        self._timeout_seconds = timeout_seconds

    def _new_client(self) -> Any:
        from google import genai
        from google.genai import types

        return genai.Client(
            api_key=self._api_key,
            http_options=types.HttpOptions(
                timeout=int(self._timeout_seconds * 1000),
                retry_options=types.HttpRetryOptions(attempts=1),
            ),
        )

    def chat(
        self,
        *,
        model: str,
        system: str,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]],
        stream: bool = True,
        on_chunk: StreamCallback | None = None,
        on_status: StatusCallback | None = None,
        on_thinking: StreamCallback | None = None,
        cancel_event: threading.Event | None = None,
    ) -> LLMResponse:
        steps = _messages_to_interaction_steps(messages)
        inter_tools = [
            {
                "type": "function",
                "name": t["name"],
                "description": t.get("description", ""),
                "parameters": _clean_schema_for_gemini(t.get("parameters", {"type": "object", "properties": {}})),
            }
            for t in tools
        ] or None

        gen_cfg: dict[str, Any] | None = (
            {"thinking_summaries": "auto"}
            if model.startswith("gemini-") and "image" not in model and "tts" not in model
            else None
        )

        last_err: Exception | None = None
        for attempt in range(3):
            if cancel_event and cancel_event.is_set():
                raise KeyboardInterrupt()
            t_req = time.monotonic()
            debug_log(
                f"Request sent -> provider=gemini-interactions model={model} steps={len(steps)} "
                f"tools={len(tools)} stream={stream} attempt={attempt + 1}/3"
            )
            client = self._new_client()

            def _abort() -> None:
                try:
                    client.close()
                except Exception:
                    pass

            try:
                req_kwargs: dict[str, Any] = {
                    "model": model,
                    "input": steps,
                    "store": False,
                    "stream": stream,
                }
                if system:
                    req_kwargs["system_instruction"] = system
                if inter_tools:
                    req_kwargs["tools"] = inter_tools
                if gen_cfg:
                    req_kwargs["generation_config"] = gen_cfg

                if stream:
                    text_parts: list[str] = []
                    thought_parts: list[str] = []
                    signatures: list[str] = []
                    pending_calls: dict[int, dict[str, Any]] = {}
                    completed_calls: list[ToolCall] = []
                    in_tok = out_tok = thought_tok = 0
                    first_logged = False

                    def _produce(q: queue.Queue[tuple[str, Any]]) -> None:
                        for ev in client.interactions.create(**req_kwargs):
                            q.put(("ev", ev))

                    def _on_ev(ev: Any) -> bool:
                        nonlocal in_tok, out_tok, thought_tok, first_logged
                        et = getattr(ev, "event_type", "")
                        if et == "step.start":
                            step = getattr(ev, "step", None)
                            if step and getattr(step, "type", "") == "function_call":
                                idx = getattr(ev, "index", len(pending_calls))
                                pending_calls[idx] = {
                                    "id": getattr(step, "id", None) or f"call_{idx}_{len(pending_calls)}",
                                    "name": getattr(step, "name", ""),
                                    "args_str": "",
                                    "args_obj": dict(getattr(step, "arguments", None) or {}),
                                }
                                if not first_logged:
                                    first_logged = True
                                    debug_log(f"First tool_call received in {time.monotonic() - t_req:.2f}s")
                                return True
                            return False

                        if et == "step.delta":
                            delta = getattr(ev, "delta", None)
                            if not delta:
                                return False
                            dt = getattr(delta, "type", "")
                            if dt == "text" and getattr(delta, "text", None):
                                if not first_logged:
                                    first_logged = True
                                    debug_log(f"First token received in {time.monotonic() - t_req:.2f}s")
                                text_parts.append(delta.text)
                                if on_chunk:
                                    on_chunk(delta.text)
                                return True
                            if dt == "thought_signature" and getattr(delta, "signature", None):
                                signatures.append(delta.signature)
                                return False
                            if dt == "thought_summary":
                                th = _extract_thought_text(delta)
                                if th:
                                    if not first_logged:
                                        first_logged = True
                                        debug_log(f"First thought received in {time.monotonic() - t_req:.2f}s")
                                    thought_parts.append(th)
                                    if on_thinking:
                                        on_thinking(th)
                                    return True
                                return False
                            if dt == "arguments_delta":
                                idx = getattr(ev, "index", 0)
                                entry = pending_calls.setdefault(idx, {"id": f"call_{idx}", "name": "", "args_str": "", "args_obj": {}})
                                entry["args_str"] += getattr(delta, "arguments", "") or ""
                                return True
                            return False

                        if et == "step.stop":
                            idx = getattr(ev, "index", -1)
                            if idx in pending_calls:
                                entry = pending_calls.pop(idx)
                                args_obj = dict(entry.get("args_obj") or {})
                                raw_s = entry.get("args_str", "").strip()
                                if raw_s:
                                    try:
                                        args_obj = json.loads(raw_s)
                                    except json.JSONDecodeError:
                                        pass
                                if entry.get("name"):
                                    completed_calls.append(ToolCall(id=entry["id"], name=entry["name"], args=args_obj))
                            return False

                        if et == "interaction.completed":
                            inter = getattr(ev, "interaction", None)
                            usage = getattr(inter, "usage", None) if inter else None
                            if usage:
                                in_tok = getattr(usage, "total_input_tokens", None) or in_tok
                                out_tok = getattr(usage, "total_output_tokens", None) or out_tok
                                thought_tok = getattr(usage, "total_thought_tokens", None) or thought_tok
                        return False

                    _run_with_deadline_and_cancel(
                        _produce,
                        _on_ev,
                        timeout_sec=self._timeout_seconds,
                        cancel_event=cancel_event,
                        abort_cb=_abort,
                    )
                    # Flush any pending calls if stream ended cleanly without step.stop
                    for _, entry in sorted(pending_calls.items()):
                        args_obj = dict(entry.get("args_obj") or {})
                        if entry.get("args_str", "").strip():
                            try:
                                args_obj = json.loads(entry["args_str"])
                            except json.JSONDecodeError:
                                pass
                        if entry.get("name"):
                            completed_calls.append(ToolCall(id=entry["id"], name=entry["name"], args=args_obj))

                    debug_log(
                        f"Stream completed in {time.monotonic() - t_req:.2f}s "
                        f"(in={in_tok}, out={out_tok}, thought={thought_tok}, calls={len(completed_calls)})"
                    )
                    return LLMResponse(
                        text="".join(text_parts),
                        thought_summary="".join(thought_parts),
                        tool_calls=completed_calls,
                        input_tokens=in_tok,
                        output_tokens=out_tok,
                        thought_tokens=thought_tok,
                        raw_parts={"signatures": signatures} if signatures else None,
                    )

                # Non-streaming Interactions request (still wrapped with hard timeout + cancel)
                holder: list[Any] = []

                def _produce_sync(q: queue.Queue[tuple[str, Any]]) -> None:
                    q.put(("resp", client.interactions.create(**req_kwargs)))

                _run_with_deadline_and_cancel(
                    _produce_sync,
                    lambda r: (holder.append(r), True)[1],
                    timeout_sec=self._timeout_seconds,
                    cancel_event=cancel_event,
                    abort_cb=_abort,
                )
                resp = holder[0]
                text_parts = []
                thought_parts = []
                signatures = []
                calls: list[ToolCall] = []
                for step in getattr(resp, "steps", None) or []:
                    st = getattr(step, "type", "")
                    if st == "thought":
                        if getattr(step, "signature", None):
                            signatures.append(step.signature)
                        if getattr(step, "summary", None):
                            for sc in step.summary or []:
                                if getattr(sc, "text", None):
                                    thought_parts.append(sc.text)
                    elif st == "model_output":
                        for c in getattr(step, "content", None) or []:
                            if getattr(c, "type", "") == "text" and getattr(c, "text", None):
                                text_parts.append(c.text)
                    elif st == "function_call":
                        calls.append(
                            ToolCall(
                                id=getattr(step, "id", None) or f"call_{len(calls)}",
                                name=getattr(step, "name", ""),
                                args=dict(getattr(step, "arguments", None) or {}),
                            )
                        )
                usage = getattr(resp, "usage", None)
                in_tok = (getattr(usage, "total_input_tokens", None) or 0) if usage else 0
                out_tok = (getattr(usage, "total_output_tokens", None) or 0) if usage else 0
                thought_tok = (getattr(usage, "total_thought_tokens", None) or 0) if usage else 0
                debug_log(f"Response received in {time.monotonic() - t_req:.2f}s (in={in_tok}, out={out_tok}, calls={len(calls)})")
                return LLMResponse(
                    text="".join(text_parts) or (getattr(resp, "output_text", None) or ""),
                    thought_summary="".join(thought_parts),
                    tool_calls=calls,
                    input_tokens=in_tok,
                    output_tokens=out_tok,
                    thought_tokens=thought_tok,
                    raw_parts={"signatures": signatures} if signatures else None,
                )
            except KeyboardInterrupt:
                raise
            except Exception as exc:
                last_err = exc
                debug_log(f"LLM error on attempt {attempt + 1}/3 after {time.monotonic() - t_req:.2f}s: {type(exc).__name__}: {exc}")
                # Retry cleanly without thinking_summaries if model does not support it
                if gen_cfg and "thinking" in str(exc).lower() and ("400" in str(exc) or "invalid" in str(exc).lower()):
                    gen_cfg = None
                    continue
                if attempt < 2 and _is_retryable(exc):
                    delay = 2.0 if attempt == 0 else 5.0
                    notice = f"{_retry_reason(exc)}, retrying in {int(delay)}s ({attempt + 2}/3)..."
                    if on_status:
                        on_status(notice)
                    _sleep_with_cancel(delay, cancel_event)
                    continue
                raise
            finally:
                _abort()
        raise last_err or RuntimeError("Gemini request failed")


class OpenAICompatProvider(BaseLLM):
    def __init__(self, api_key: str, base_url: str = "", *, timeout_seconds: float = REQUEST_TIMEOUT_SECONDS) -> None:
        self._api_key = api_key or "ollama"
        self._base_url = base_url
        self._timeout_seconds = timeout_seconds

    def _new_client(self) -> Any:
        from openai import OpenAI

        kwargs: dict[str, Any] = {
            "api_key": self._api_key,
            "timeout": self._timeout_seconds,
            "max_retries": 0,
        }
        if self._base_url:
            kwargs["base_url"] = self._base_url
        return OpenAI(**kwargs)

    def chat(
        self,
        *,
        model: str,
        system: str,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]],
        stream: bool = True,
        on_chunk: StreamCallback | None = None,
        on_status: StatusCallback | None = None,
        on_thinking: StreamCallback | None = None,
        cancel_event: threading.Event | None = None,
    ) -> LLMResponse:
        _ = on_thinking  # Optional extension for reasoning models
        oai_messages: list[dict[str, Any]] = []
        if system:
            oai_messages.append({"role": "system", "content": system})
        for m in messages:
            role = m["role"]
            if role == "assistant":
                msg: dict[str, Any] = {"role": "assistant", "content": m.get("content") or ""}
                if m.get("tool_calls"):
                    msg["tool_calls"] = [
                        {
                            "id": tc["id"],
                            "type": "function",
                            "function": {"name": tc["name"], "arguments": json.dumps(tc.get("args", {}))},
                        }
                        for tc in m["tool_calls"]
                    ]
                oai_messages.append(msg)
            elif role == "tool":
                oai_messages.append(
                    {
                        "role": "tool",
                        "tool_call_id": m.get("tool_call_id", "call_0"),
                        "content": str(m.get("content", "")),
                    }
                )
            else:
                oai_messages.append({"role": role, "content": str(m.get("content", ""))})

        oai_tools = (
            [
                {
                    "type": "function",
                    "function": {
                        "name": t["name"],
                        "description": t.get("description", ""),
                        "parameters": t.get("parameters", {"type": "object", "properties": {}}),
                    },
                }
                for t in tools
            ]
            if tools
            else None
        )

        last_err: Exception | None = None
        for attempt in range(3):
            if cancel_event and cancel_event.is_set():
                raise KeyboardInterrupt()
            t_req = time.monotonic()
            debug_log(f"Request sent -> provider=openai model={model} msgs={len(oai_messages)} tools={len(tools)} stream={stream} attempt={attempt + 1}/3")
            client = self._new_client()

            def _abort() -> None:
                try:
                    client.close()
                except Exception:
                    pass

            try:
                kwargs: dict[str, Any] = {"model": model, "messages": oai_messages}
                if oai_tools:
                    kwargs["tools"] = oai_tools

                if stream:
                    text_parts: list[str] = []
                    tc_buf: dict[int, dict[str, str]] = {}
                    in_tok = out_tok = 0
                    first_token_logged = False

                    def _produce(q: queue.Queue[tuple[str, Any]]) -> None:
                        for chunk in client.chat.completions.create(**kwargs, stream=True):
                            q.put(("chunk", chunk))

                    def _on_chunk_ev(chunk: Any) -> bool:
                        nonlocal in_tok, out_tok, first_token_logged
                        if getattr(chunk, "usage", None):
                            in_tok = chunk.usage.prompt_tokens or in_tok
                            out_tok = chunk.usage.completion_tokens or out_tok
                        if not getattr(chunk, "choices", None):
                            return False
                        delta = chunk.choices[0].delta
                        got_meaningful = False
                        if getattr(delta, "content", None):
                            if not first_token_logged:
                                first_token_logged = True
                                debug_log(f"First token received in {time.monotonic() - t_req:.2f}s")
                            text_parts.append(delta.content)
                            if on_chunk:
                                on_chunk(delta.content)
                            got_meaningful = True
                        for tc_delta in getattr(delta, "tool_calls", None) or []:
                            if not first_token_logged:
                                first_token_logged = True
                                debug_log(f"First tool_call chunk received in {time.monotonic() - t_req:.2f}s")
                            idx = tc_delta.index
                            entry = tc_buf.setdefault(idx, {"id": f"call_{idx}", "name": "", "args": ""})
                            if tc_delta.id:
                                entry["id"] = tc_delta.id
                            if tc_delta.function:
                                if tc_delta.function.name:
                                    entry["name"] += tc_delta.function.name
                                if tc_delta.function.arguments:
                                    entry["args"] += tc_delta.function.arguments
                            got_meaningful = True
                        return got_meaningful

                    _run_with_deadline_and_cancel(
                        _produce,
                        _on_chunk_ev,
                        timeout_sec=self._timeout_seconds,
                        cancel_event=cancel_event,
                        abort_cb=_abort,
                    )
                    calls = [
                        ToolCall(
                            id=v["id"],
                            name=v["name"],
                            args=json.loads(v["args"]) if v["args"].strip() else {},
                        )
                        for _, v in sorted(tc_buf.items())
                        if v["name"]
                    ]
                    debug_log(f"Stream completed in {time.monotonic() - t_req:.2f}s (in={in_tok}, out={out_tok}, calls={len(calls)})")
                    return LLMResponse(text="".join(text_parts), tool_calls=calls, input_tokens=in_tok, output_tokens=out_tok)

                holder: list[Any] = []

                def _produce_sync(q: queue.Queue[tuple[str, Any]]) -> None:
                    q.put(("resp", client.chat.completions.create(**kwargs, stream=False)))

                _run_with_deadline_and_cancel(
                    _produce_sync,
                    lambda r: (holder.append(r), True)[1],
                    timeout_sec=self._timeout_seconds,
                    cancel_event=cancel_event,
                    abort_cb=_abort,
                )
                resp = holder[0]
                choice = resp.choices[0].message
                calls = []
                for tc in getattr(choice, "tool_calls", None) or []:
                    calls.append(
                        ToolCall(
                            id=tc.id,
                            name=tc.function.name,
                            args=json.loads(tc.function.arguments) if tc.function.arguments else {},
                        )
                    )
                usage = getattr(resp, "usage", None)
                in_tok = usage.prompt_tokens if usage else 0
                out_tok = usage.completion_tokens if usage else 0
                debug_log(f"Response received in {time.monotonic() - t_req:.2f}s (in={in_tok}, out={out_tok}, calls={len(calls)})")
                return LLMResponse(
                    text=choice.content or "",
                    tool_calls=calls,
                    input_tokens=in_tok,
                    output_tokens=out_tok,
                )
            except KeyboardInterrupt:
                raise
            except Exception as exc:
                last_err = exc
                debug_log(f"LLM error on attempt {attempt + 1}/3 after {time.monotonic() - t_req:.2f}s: {type(exc).__name__}: {exc}")
                if attempt < 2 and _is_retryable(exc):
                    delay = 2.0 if attempt == 0 else 5.0
                    notice = f"{_retry_reason(exc)}, retrying in {int(delay)}s ({attempt + 2}/3)..."
                    if on_status:
                        on_status(notice)
                    _sleep_with_cancel(delay, cancel_event)
                    continue
                raise
            finally:
                _abort()
        raise last_err or RuntimeError("OpenAI-compatible request failed")


def list_available_models(cfg: Config) -> list[str]:
    """Query the configured provider for selectable model IDs."""
    try:
        if cfg.provider == "openai":
            prov = OpenAICompatProvider(api_key=cfg.api_key, base_url=cfg.base_url, timeout_seconds=10.0)
            client = prov._new_client()
            try:
                return sorted(getattr(m, "id", "") for m in client.models.list() if getattr(m, "id", ""))
            finally:
                client.close()
        if not cfg.api_key:
            return []
        prov = GeminiProvider(api_key=cfg.api_key, timeout_seconds=10.0)
        client = prov._new_client()
        try:
            out: list[str] = []
            for m in client.models.list():
                actions = getattr(m, "supported_actions", None) or []
                if not actions or "generateContent" in actions:
                    name = getattr(m, "name", "")
                    out.append(name.removeprefix("models/"))
            return out
        finally:
            client.close()
    except Exception:
        return []


def create_provider(cfg: Config) -> BaseLLM:
    """Instantiate configured LLM provider."""
    if cfg.provider == "openai":
        return OpenAICompatProvider(api_key=cfg.api_key, base_url=cfg.base_url)
    if not cfg.api_key:
        raise ValueError("API key missing. Set GEMINI_API_KEY in .env, your environment, or ~/.openagent/config.toml.")
    return GeminiProvider(api_key=cfg.api_key)
