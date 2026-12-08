"""Tests for debug logging, Interactions conversion, timeout/cancel, non-blocking save, and errors."""

from __future__ import annotations

import threading
import time
from pathlib import Path
import pytest
from typer.testing import CliRunner

from openagent.agent import OpenAgent
from openagent.cli import app
from openagent.config import Config, debug_log, is_debug, set_debug
from openagent.llm import (
    BaseLLM,
    LLMResponse,
    _is_retryable,
    _messages_to_interaction_steps,
    _run_with_deadline_and_cancel,
    format_llm_error,
)


def test_format_llm_error_messages():
    assert "API key missing" in format_llm_error(ValueError("Missing GEMINI_API_KEY"), "gemini-3.5-flash-lite")
    assert "Model not found" in format_llm_error(RuntimeError("404 NOT_FOUND"), "bad-model")
    assert "Free Tier" in format_llm_error(RuntimeError("429 limit: 0 Free Tier"), "gemini-4-carbon")
    assert "Rate limited" in format_llm_error(RuntimeError("429 RESOURCE_EXHAUSTED"), "gemini-3.5-flash-lite")
    assert "overloaded (503" in format_llm_error(RuntimeError("503 UNAVAILABLE"), "gemini-4-hydrogen")
    assert "timed out after 30s" in format_llm_error(TimeoutError("timed out"), "gemini-3.5-flash-lite")
    assert not _is_retryable(RuntimeError("429 limit: 0 Free Tier"))
    assert not _is_retryable(RuntimeError("404 not_found"))
    assert _is_retryable(RuntimeError("503 service_unavailable"))


def test_openagent_debug_env_var(monkeypatch, capsys):
    set_debug(False)
    monkeypatch.setenv("OPENAGENT_DEBUG", "1")
    assert is_debug()
    debug_log("hello debug")
    err = capsys.readouterr().err
    assert "[DEBUG" in err and "hello debug" in err


def test_missing_key_fails_immediately(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("OPENAGENT_HOME", str(tmp_path / "empty_home"))
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("GOOGLE_API_KEY", raising=False)
    runner = CliRunner()
    res = runner.invoke(app, ["-p", "hi"])
    assert res.exit_code != 0
    assert "API key missing" in res.output


def test_interaction_steps_handle_resumed_tools_without_signature():
    msgs = [
        {"role": "user", "content": "Check files"},
        {"role": "assistant", "content": "", "tool_calls": [{"id": "c1", "name": "list_dir", "args": {"path": "."}}]},
        {"role": "tool", "tool_call_id": "c1", "name": "list_dir", "content": "[FILE] a.py"},
        {"role": "user", "content": "Next?"},
    ]
    steps = _messages_to_interaction_steps(msgs)
    assert all(s["type"] != "function_call" for s in steps)
    assert any(s["type"] == "model_output" and "list_dir" in s["content"][0]["text"] for s in steps)


def test_deadline_timeout_and_instant_cancel():
    aborted = threading.Event()
    blocker = threading.Event()

    with pytest.raises(TimeoutError):
        _run_with_deadline_and_cancel(
            lambda _q: blocker.wait(timeout=2.0),
            lambda _item: True,
            timeout_sec=0.15,
            abort_cb=aborted.set,
        )
    assert aborted.is_set()

    cancel = threading.Event()
    aborted2 = threading.Event()
    threading.Timer(0.1, cancel.set).start()
    t0 = time.monotonic()
    with pytest.raises(KeyboardInterrupt):
        _run_with_deadline_and_cancel(
            lambda _q: blocker.wait(timeout=2.0),
            lambda _item: True,
            timeout_sec=5.0,
            cancel_event=cancel,
            abort_cb=aborted2.set,
        )
    assert time.monotonic() - t0 < 1.0
    assert aborted2.is_set()
    blocker.set()


def test_ten_turn_review_runs_nonblocking_after_reply(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("OPENAGENT_HOME", str(tmp_path / "home"))
    proj = tmp_path / "proj"
    proj.mkdir()
    cfg = Config(project_dir=proj, cwd=proj, api_key="dummy", approval="full-auto")

    class _SlowReviewLLM(BaseLLM):
        def chat(self, *, model, system, messages, tools, stream=True, on_chunk=None, cancel_event=None) -> LLMResponse:
            if not stream:
                time.sleep(0.6)
                return LLMResponse(text='{"user_facts": [], "global_facts": [], "project_facts": [], "drop_facts": [], "last_session_summary": "Done"}')
            if on_chunk:
                on_chunk("ok")
            return LLMResponse(text="ok")

    agent = OpenAgent(cfg, _SlowReviewLLM())
    try:
        agent.usage.turns = 9  # Next turn triggers 10-turn background review
        t0 = time.monotonic()
        reply = agent.run_turn("hi")
        elapsed = time.monotonic() - t0
        assert reply == "ok"
        assert elapsed < 0.35  # Must return immediately before 0.6s background review finishes
    finally:
        agent.close(run_final_review=False)

