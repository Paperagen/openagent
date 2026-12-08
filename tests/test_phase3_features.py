"""Phase 3 tests: LSP diagnostics, permission rules, custom agents, slash cmds, JSON headless, and two-launch persistence."""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

from typer.testing import CliRunner

from openagent.agent import OpenAgent
from openagent.cli import _handle_slash, app
from openagent.config import Config, load_config, save_project_permission
from openagent.llm import BaseLLM, LLMResponse
from openagent.memory import MemoryStore
from openagent.safety import check_permission
from openagent.sessions import SessionStore
from openagent.tools import ToolContext, execute_single_tool
from openagent.ui import TerminalUI
from openagent.undo import UndoManager


def test_lsp_diagnostics_fed_back_after_write(tmp_path: Path, monkeypatch):
    home = tmp_path / "home"
    monkeypatch.setenv("OPENAGENT_HOME", str(home))
    proj = tmp_path / "proj"
    proj.mkdir()
    cfg = Config(project_dir=proj, cwd=proj, approval="full-auto")
    ctx = ToolContext(
        config=cfg,
        memory=MemoryStore(proj, home=home),
        sessions=SessionStore(home / "sessions.db"),
        undo=UndoManager(proj),
    )
    try:
        res = execute_single_tool("write_file", {"path": "broken.py", "content": "def broken(:\n    pass\n"}, ctx)
        assert "[LSP diagnostics]:" in res
        assert "SyntaxError" in res
    finally:
        ctx.sessions.close()


def test_per_tool_and_pattern_permission_rules_persist(tmp_path: Path, monkeypatch):
    home = tmp_path / "home"
    monkeypatch.setenv("OPENAGENT_HOME", str(home))
    proj = tmp_path / "proj"
    proj.mkdir()

    # Exact pattern rule vs tool rule
    rules = {"bash:git status": "allow", "bash": "deny"}
    ok1, _ = check_permission("bash", {"command": "git status"}, mode="BUILD", approval="suggest", rules=rules)
    assert ok1
    ok2, reason2 = check_permission("bash", {"command": "echo hi"}, mode="BUILD", approval="full-auto", rules=rules)
    assert not ok2 and "Denied by permission rule" in reason2

    # Save persistent project rule via confirm "project" response
    runtime_rules: dict[str, str] = {}
    ok3, _ = check_permission(
        "write_file",
        {"path": "a.py"},
        mode="BUILD",
        approval="suggest",
        confirm_fn=lambda *_a: "project",
        rules=runtime_rules,
        project_dir=proj,
    )
    assert ok3 and runtime_rules.get("write_file") == "allow"

    loaded = load_config(proj)
    assert loaded.permissions.get("write_file") == "allow"
    save_project_permission(proj, "web_fetch", "deny")
    assert load_config(proj).permissions.get("web_fetch") == "deny"


def test_custom_config_agent_execution(tmp_path: Path, monkeypatch):
    home = tmp_path / "home"
    monkeypatch.setenv("OPENAGENT_HOME", str(home))
    proj = tmp_path / "proj"
    proj.mkdir()
    (proj / ".openagent").mkdir()
    (proj / ".openagent" / "config.toml").write_text(
        '[agents.reviewer]\ndescription = "Security reviewer"\nprompt = "Focus on bugs."\nread_only = true\nmax_iterations = 4\n',
        encoding="utf-8",
    )
    cfg = load_config(proj)
    assert "reviewer" in cfg.agents

    class _MockLLM(BaseLLM):
        def __init__(self):
            self.seen_systems: list[str] = []

        def chat(self, *, model, system, messages, tools, stream=True, on_chunk=None, cancel_event=None):
            self.seen_systems.append(system)
            return LLMResponse(text="No issues found.")

    llm = _MockLLM()
    agent = OpenAgent(cfg, llm)
    try:
        out = agent.run_subagent("reviewer", "Audit app.py")
        assert "No issues found." in out
        assert "Focus on bugs." in llm.seen_systems[0]
    finally:
        agent.close(run_final_review=False)


def test_fork_timeline_export_theme_and_headless_json(tmp_path: Path, monkeypatch):
    home = tmp_path / "home"
    monkeypatch.setenv("OPENAGENT_HOME", str(home))
    proj = tmp_path / "proj"
    proj.mkdir()
    cfg = Config(project_dir=proj, cwd=proj, api_key="dummy", approval="full-auto")

    class _SimpleLLM(BaseLLM):
        def chat(self, *, model, system, messages, tools, stream=True, on_chunk=None, cancel_event=None):
            return LLMResponse(text="ok")

    agent = OpenAgent(cfg, _SimpleLLM())
    ui = TerminalUI()
    try:
        agent.messages = [
            {"role": "user", "content": "turn one"},
            {"role": "assistant", "content": "answer one"},
            {"role": "user", "content": "turn two"},
            {"role": "assistant", "content": "answer two"},
        ]
        orig_sid = agent.session_id
        assert _handle_slash("/theme light", agent, ui) == "handled"
        assert ui.theme_name == "light"
        assert _handle_slash("/timeline", agent, ui) == "handled"
        assert _handle_slash("/fork 1", agent, ui) == "handled"
        assert agent.session_id != orig_sid
        assert len(agent.messages) == 2

        assert _handle_slash("/export transcript.md", agent, ui) == "handled"
        exported = (proj / "transcript.md").read_text(encoding="utf-8")
        assert "turn one" in exported and "turn two" not in exported
    finally:
        agent.close(run_final_review=False)

    # Headless JSON mode missing-key check
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("GOOGLE_API_KEY", raising=False)
    runner = CliRunner()
    res = runner.invoke(app, ["-p", "hi", "--format", "json"])
    assert res.exit_code != 0
    payload = json.loads(res.stdout.strip().splitlines()[-1])
    assert payload["type"] == "error" and "API key missing" in payload["error"]


def test_persistence_across_two_separate_subprocess_launches(tmp_path: Path):
    """Prove memory + session history survive across two genuinely separate Python process launches."""
    home = tmp_path / "home"
    proj = tmp_path / "proj"
    proj.mkdir()
    src_dir = Path(__file__).resolve().parents[1] / "src"
    env = os.environ.copy()
    env["OPENAGENT_HOME"] = str(home)
    env["PYTHONPATH"] = str(src_dir)

    script_1 = """
from pathlib import Path
from openagent.agent import OpenAgent
from openagent.config import load_config
from openagent.llm import BaseLLM, LLMResponse, ToolCall

class Fake1(BaseLLM):
    def __init__(self):
        self.step = 0
    def chat(self, *, model, system, messages, tools, stream=True, on_chunk=None, cancel_event=None):
        self.step += 1
        if self.step == 1:
            return LLMResponse(text="", tool_calls=[ToolCall(id="1", name="memory_save", args={"target": "project", "content": "Database engine is PostgreSQL 16"})])
        if self.step == 2:
            return LLMResponse(text="Noted PostgreSQL 16.")
        return LLMResponse(text='{"user_facts": ["Prefers strict typing"], "global_facts": [], "project_facts": [], "drop_facts": [], "last_session_summary": "Configured PostgreSQL 16 note."}')

cfg = load_config(Path.cwd())
cfg.approval = "full-auto"
a = OpenAgent(cfg, Fake1())
a.run_turn("Remember we use PostgreSQL 16")
a.close(run_final_review=True)
"""
    script_2 = """
from pathlib import Path
from openagent.agent import OpenAgent
from openagent.config import load_config
from openagent.llm import BaseLLM, LLMResponse

class Fake2(BaseLLM):
    def __init__(self):
        self.seen_system = ""
    def chat(self, *, model, system, messages, tools, stream=True, on_chunk=None, cancel_event=None):
        self.seen_system = system
        return LLMResponse(text="PostgreSQL 16")

cfg = load_config(Path.cwd())
llm = Fake2()
a = OpenAgent(cfg, llm)
a.run_turn("What database?")
assert "PostgreSQL 16" in llm.seen_system, llm.seen_system
assert "Prefers strict typing" in llm.seen_system, llm.seen_system
assert "Configured PostgreSQL 16 note." in llm.seen_system, llm.seen_system
assert a.sessions.latest_session(cfg.proj_hash) is not None
a.close(run_final_review=False)
print("CROSS_LAUNCH_OK")
"""
    p1 = subprocess.run([sys.executable, "-c", script_1], cwd=str(proj), env=env, capture_output=True, text=True, check=True)
    _ = p1
    p2 = subprocess.run([sys.executable, "-c", script_2], cwd=str(proj), env=env, capture_output=True, text=True, check=True)
    assert "CROSS_LAUNCH_OK" in p2.stdout
