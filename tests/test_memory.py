"""Tests for Hermes-style persistent memory and cross-session recall."""

from __future__ import annotations

import json
from pathlib import Path

from openagent.agent import OpenAgent
from openagent.config import Config
from openagent.llm import BaseLLM, LLMResponse, ToolCall
from openagent.memory import MemoryStore


class _FakeLLM(BaseLLM):
    def __init__(self, responses: list[LLMResponse]) -> None:
        self._responses = list(responses)
        self.seen_systems: list[str] = []

    def chat(self, *, model, system, messages, tools, stream=True, on_chunk=None, cancel_event=None) -> LLMResponse:
        self.seen_systems.append(system)
        resp = self._responses.pop(0)
        if on_chunk and resp.text:
            on_chunk(resp.text)
        return resp


def test_memory_crud_dedupe_and_secret_block(tmp_path: Path, monkeypatch):
    home = tmp_path / "home"
    monkeypatch.setenv("OPENAGENT_HOME", str(home))
    proj = tmp_path / "proj"
    proj.mkdir()

    mem = MemoryStore(proj, home=home)
    ok, _ = mem.save("user", "User prefers concise TypeScript answers.")
    assert ok
    ok, _ = mem.save("user", "User prefers concise TypeScript answers.")
    assert ok
    assert len(mem.list_entries("user")) == 1  # deduplicated

    ok, msg = mem.save("global", "api_key=sk-proj-1234567890abcdefghij123456")
    assert not ok and "Refused" in msg

    ok, _ = mem.update("user", "TypeScript", "User prefers concise Python answers.")
    assert ok
    assert "Python" in mem.list_entries("user")[0]

    removed = mem.forget("Python")
    assert removed == 1
    assert mem.list_entries("user") == []


def test_memory_persists_across_two_simulated_sessions(tmp_path: Path, monkeypatch):
    home = tmp_path / "home"
    monkeypatch.setenv("OPENAGENT_HOME", str(home))
    proj = tmp_path / "sample_proj"
    proj.mkdir()
    cfg = Config(project_dir=proj, cwd=proj, api_key="dummy", approval="full-auto")

    # Session 1: model saves project fact via memory_save tool, then end-of-session review writes summary.
    review_json = json.dumps({
        "user_facts": ["Prefers pytest over unittest"],
        "global_facts": [],
        "project_facts": ["Run tests with pytest -q"],
        "drop_facts": [],
        "last_session_summary": "Built calculator module and verified with pytest.",
    })
    llm1 = _FakeLLM([
        LLMResponse(
            text="",
            tool_calls=[ToolCall(id="1", name="memory_save", args={"target": "project", "content": "Project uses FastAPI + SQLite"})],
        ),
        LLMResponse(text="Saved project architecture to memory."),
        LLMResponse(text=review_json),
    ])
    agent1 = OpenAgent(cfg, llm1)
    reply1 = agent1.run_turn("Remember that this project uses FastAPI + SQLite.")
    assert "Saved" in reply1
    agent1.close(run_final_review=True)

    # Session 2: brand new OpenAgent instance; verify memory snapshot injected into system prompt!
    llm2 = _FakeLLM([LLMResponse(text="Yes, this project uses FastAPI + SQLite and pytest -q.")])
    agent2 = OpenAgent(cfg, llm2)
    try:
        reply2 = agent2.run_turn("What stack and test command does this project use?")
        assert "FastAPI" in reply2
        injected_system = llm2.seen_systems[0]
        assert "FastAPI + SQLite" in injected_system
        assert "Prefers pytest over unittest" in injected_system
        assert "Built calculator module" in injected_system
    finally:
        agent2.close(run_final_review=False)
