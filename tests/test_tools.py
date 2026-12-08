"""Tests for built-in tools, parallel dispatch, hooks, skills, and stdio MCP client."""

from __future__ import annotations

import sys
import time
from pathlib import Path

from openagent.config import Config
from openagent.mcp_client import MCPManager
from openagent.memory import MemoryStore
from openagent.sessions import SessionStore
from openagent.skills import discover_skills
from openagent.tools import ToolContext, dispatch_tool_calls, execute_single_tool
from openagent.undo import UndoManager


def _make_ctx(tmp_path: Path, monkeypatch, **cfg_kwargs) -> ToolContext:
    home = tmp_path / "openagent_home"
    monkeypatch.setenv("OPENAGENT_HOME", str(home))
    proj = tmp_path / "proj"
    proj.mkdir(exist_ok=True)
    cfg = Config(project_dir=proj, cwd=proj, approval="full-auto", **cfg_kwargs)
    return ToolContext(
        config=cfg,
        memory=MemoryStore(proj, home=home),
        sessions=SessionStore(home / "sessions.db"),
        undo=UndoManager(proj),
    )


def test_file_tools_and_search(tmp_path: Path, monkeypatch):
    ctx = _make_ctx(tmp_path, monkeypatch)
    try:
        res = execute_single_tool("write_file", {"path": "src/app.py", "content": "def hello():\n    return 'hi'\n"}, ctx)
        assert "Wrote" in res

        res = execute_single_tool("edit_file", {"path": "src/app.py", "old_string": "'hi'", "new_string": "'world'"}, ctx)
        assert "1 replacement" in res

        read_res = execute_single_tool("read_file", {"path": "src/app.py"}, ctx)
        assert "return 'world'" in read_res

        glob_res = execute_single_tool("glob", {"pattern": "**/*.py"}, ctx)
        assert "app.py" in glob_res

        grep_res = execute_single_tool("grep", {"pattern": "world"}, ctx)
        assert "src" in grep_res and "app.py:2:" in grep_res

        list_res = execute_single_tool("list_dir", {"path": "src"}, ctx)
        assert "app.py" in list_res
    finally:
        ctx.sessions.close()


def test_bash_timeout_and_todo(tmp_path: Path, monkeypatch):
    ctx = _make_ctx(tmp_path, monkeypatch)
    try:
        out = execute_single_tool("bash", {"command": f'"{sys.executable}" -c "print(40+2)"'}, ctx)
        assert "42" in out

        todo_out = execute_single_tool(
            "todo_list",
            {"todos": [{"id": "1", "content": "Write tests", "status": "completed"}]},
            ctx,
        )
        assert "Write tests" in todo_out
        assert len(ctx.todos) == 1
    finally:
        ctx.sessions.close()


def test_parallel_read_dispatch(tmp_path: Path, monkeypatch):
    ctx = _make_ctx(tmp_path, monkeypatch)
    try:
        (ctx.config.project_dir / "a.txt").write_text("alpha", encoding="utf-8")
        (ctx.config.project_dir / "b.txt").write_text("beta", encoding="utf-8")
        t0 = time.monotonic()
        results = dispatch_tool_calls(
            [("read_file", {"path": "a.txt"}), ("read_file", {"path": "b.txt"})],
            ctx,
        )
        assert time.monotonic() - t0 < 5.0
        assert "alpha" in results[0] and "beta" in results[1]
    finally:
        ctx.sessions.close()


def test_skills_and_hooks(tmp_path: Path, monkeypatch):
    ctx = _make_ctx(tmp_path, monkeypatch, hooks={"pre_tool": [f'"{sys.executable}" -c "import sys; sys.exit(2)"']})
    try:
        skill_dir = ctx.config.project_dir / ".openagent" / "skills" / "demo-skill"
        skill_dir.mkdir(parents=True)
        (skill_dir / "SKILL.md").write_text("---\nname: demo-skill\ndescription: Demo\n---\nAlways check tests.", encoding="utf-8")
        skills = discover_skills(ctx.config.project_dir)
        assert "demo-skill" in skills

        blocked = execute_single_tool("write_file", {"path": "x.txt", "content": "no"}, ctx)
        assert "Blocked by pre_tool hook" in blocked
    finally:
        ctx.sessions.close()


def test_mcp_stdio_client(tmp_path: Path):
    server_script = tmp_path / "mock_mcp.py"
    server_script.write_text(
        """
import json, sys
for line in sys.stdin:
    req = json.loads(line)
    rid = req.get("id")
    m = req.get("method")
    if m == "initialize":
        resp = {"jsonrpc": "2.0", "id": rid, "result": {"protocolVersion": "2024-11-05", "capabilities": {}}}
    elif m == "tools/list":
        resp = {"jsonrpc": "2.0", "id": rid, "result": {"tools": [{"name": "ping", "description": "Ping", "inputSchema": {"type": "object", "properties": {"msg": {"type": "string"}}}}]}}
    elif m == "tools/call":
        args = req["params"]["arguments"]
        resp = {"jsonrpc": "2.0", "id": rid, "result": {"content": [{"type": "text", "text": "pong:" + args.get("msg", "")}]}}
    else:
        continue
    sys.stdout.write(json.dumps(resp) + "\\n")
    sys.stdout.flush()
""",
        encoding="utf-8",
    )
    mgr = MCPManager()
    try:
        mgr.connect_all({"mock": {"command": sys.executable, "args": [str(server_script)]}})
        assert "mcp__mock__ping" in mgr.tools
        assert mgr.call("mcp__mock__ping", {"msg": "hi"}) == "pong:hi"
    finally:
        mgr.close_all()
