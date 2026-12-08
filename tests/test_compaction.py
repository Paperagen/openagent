"""Tests for context compaction and auto-compaction trigger."""

from __future__ import annotations

from pathlib import Path

from openagent.agent import OpenAgent, compact_messages
from openagent.config import Config
from openagent.llm import BaseLLM, LLMResponse


class _SummaryLLM(BaseLLM):
    def chat(self, *, model, system, messages, tools, stream=True, on_chunk=None, cancel_event=None) -> LLMResponse:
        return LLMResponse(text="Summary: discussed auth.py and ran pytest.")


def test_compact_preserves_tail_and_tool_pairs():
    msgs = [
        {"role": "user", "content": "Read auth.py " + ("x" * 1000)},
        {"role": "assistant", "content": "", "tool_calls": [{"id": "1", "name": "read_file", "args": {"path": "auth.py"}}]},
        {"role": "tool", "tool_call_id": "1", "name": "read_file", "content": "line\n" * 500},
        {"role": "assistant", "content": "Read auth.py."},
        {"role": "user", "content": "Now fix line 10"},
        {"role": "assistant", "content": "", "tool_calls": [{"id": "2", "name": "edit_file", "args": {}}]},
        {"role": "tool", "tool_call_id": "2", "name": "edit_file", "content": "Edited auth.py"},
        {"role": "assistant", "content": "Fixed line 10."},
    ]
    compacted, before, after = compact_messages(msgs, _SummaryLLM(), "test-model", keep_recent=3)
    assert after < before
    assert "[COMPACTED CONVERSATION SUMMARY]" in compacted[0]["content"]
    # Tail must not start with an orphaned 'tool' message
    assert compacted[1]["role"] != "tool"


def test_auto_compact_triggers_near_limit(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("OPENAGENT_HOME", str(tmp_path / "home"))
    proj = tmp_path / "proj"
    proj.mkdir()
    cfg = Config(project_dir=proj, cwd=proj, api_key="dummy", context_limit=500, compact_threshold=0.5)
    agent = OpenAgent(cfg, _SummaryLLM())
    try:
        for i in range(10):
            agent.messages.append({"role": "user", "content": f"Message {i}: " + ("abc " * 60)})
        did_compact, before, after = agent.maybe_auto_compact()
        assert did_compact
        assert after < before
    finally:
        agent.close(run_final_review=False)
