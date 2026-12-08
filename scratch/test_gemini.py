"""Standalone diagnostic script for the google-genai SDK + Gemini Interactions API."""

from __future__ import annotations

import argparse
import os
import sys
import time
import tomllib
from pathlib import Path

from google import genai
from google.genai import types


def _resolve_api_key() -> tuple[str, str]:
    for env_name in ("GEMINI_API_KEY", "GOOGLE_API_KEY"):
        val = os.environ.get(env_name, "").strip()
        if val:
            return val, f"env:{env_name}"
    cfg_path = Path(os.environ.get("OPENAGENT_HOME", str(Path.home() / ".openagent"))).expanduser() / "config.toml"
    if cfg_path.is_file():
        data = tomllib.loads(cfg_path.read_text(encoding="utf-8"))
        val = str(data.get("api_key", "")).strip()
        if val:
            return val, str(cfg_path)
    return "", "none"


def _configured_model() -> str:
    env_model = os.environ.get("OPENAGENT_MODEL") or os.environ.get("GEMINI_MODEL")
    if env_model:
        return env_model.strip()
    cfg_path = Path(os.environ.get("OPENAGENT_HOME", str(Path.home() / ".openagent"))).expanduser() / "config.toml"
    if cfg_path.is_file():
        data = tomllib.loads(cfg_path.read_text(encoding="utf-8"))
        if data.get("model"):
            return str(data["model"]).strip()
    return "gemini-3.5-flash-lite"


def _explain_error(exc: Exception, model: str) -> str:
    low = str(exc).lower()
    if "401" in low or "403" in low or "api_key_invalid" in low or "permission_denied" in low:
        return "API key rejected (invalid or unauthorized). Check GEMINI_API_KEY."
    if "not_found" in low or "404" in low:
        return f"Model '{model}' was rejected / not found. Pick one from the list below."
    if "limit: 0" in low or "free tier" in low:
        return f"Model '{model}' is not available on Free Tier (limit: 0). Try 'gemini-3.5-flash-lite'."
    if "429" in low or "quota" in low or "rate" in low:
        return f"Rate limited on '{model}'. Wait briefly or use 'gemini-3.5-flash-lite'."
    if "503" in low or "unavailable" in low:
        return f"Model '{model}' is temporarily overloaded (503 UNAVAILABLE)."
    if isinstance(exc, TimeoutError) or "timeout" in low or "timed out" in low:
        return f"Timed out after 30s waiting for '{model}'."
    return f"{type(exc).__name__}: {exc}"


def test_model(client: genai.Client, model: str, prompt: str, timeout_sec: float = 30.0) -> bool:
    t0 = time.monotonic()
    print(f"\n--- Interactions API stream test: {model} ---")
    try:
        chunks: list[str] = []
        first_seen = False
        stream = client.interactions.create(model=model, input=prompt, store=False, stream=True)
        for ev in stream:
            if not first_seen and time.monotonic() - t0 > timeout_sec:
                raise TimeoutError(f"Exceeded {int(timeout_sec)}s to first token.")
            et = getattr(ev, "event_type", "")
            delta = getattr(ev, "delta", None)
            if et == "step.delta" and delta is not None:
                if not first_seen:
                    first_seen = True
                if getattr(delta, "type", "") == "text" and getattr(delta, "text", None):
                    chunks.append(delta.text)
        reply = "".join(chunks).strip()
        print(f"OK in {time.monotonic() - t0:.2f}s: {reply!r}")
        return True
    except Exception as exc:
        print(f"ERROR in {time.monotonic() - t0:.2f}s: {_explain_error(exc, model)}")
        return False


def main() -> int:
    parser = argparse.ArgumentParser(description="Verify google-genai SDK + Gemini API key & models.")
    parser.add_argument("-m", "--model", help="Model name to test (default: configured model or gemini-3.5-flash-lite)")
    parser.add_argument("-p", "--prompt", default="say hi", help="Prompt text to send")
    args = parser.parse_args()

    key, source = _resolve_api_key()
    print(f"GEMINI_API_KEY source={source}, present={bool(key)}")
    if not key:
        print("ERROR: API key missing. Set GEMINI_API_KEY or run `openagent` setup.")
        return 1

    client = genai.Client(
        api_key=key,
        http_options=types.HttpOptions(
            timeout=30_000,
            retry_options=types.HttpRetryOptions(attempts=1),
        ),
    )

    models_to_try: list[str] = [args.model] if args.model else [_configured_model(), "gemini-3.5-flash-lite"]
    seen: set[str] = set()
    any_ok = False
    for m in models_to_try:
        if m and m not in seen:
            seen.add(m)
            any_ok = test_model(client, m, args.prompt) or any_ok

    print("\n--- Models available to this key ---")
    try:
        for m in client.models.list():
            actions = getattr(m, "supported_actions", None) or []
            if not actions or "generateContent" in actions:
                print(" ", getattr(m, "name", ""))
    except Exception as exc:
        print(f"Could not list models: {_explain_error(exc, '')}")

    return 0 if any_ok else 1


if __name__ == "__main__":
    sys.exit(main())
