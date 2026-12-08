"""Lightweight stdio JSON-RPC 2.0 MCP client."""

from __future__ import annotations

import json
import os
import subprocess
import threading
from dataclasses import dataclass
from typing import Any


@dataclass
class MCPTool:
    server: str
    name: str
    full_name: str
    description: str
    parameters: dict[str, Any]


class MCPServerConn:
    """Manages one stdio MCP server subprocess."""

    def __init__(self, name: str, command: str, args: list[str] | None = None, env: dict[str, str] | None = None) -> None:
        self.name = name
        self.command = command
        self.args = args or []
        self.extra_env = env or {}
        self._proc: subprocess.Popen[str] | None = None
        self._lock = threading.Lock()
        self._req_id = 0

    def start(self) -> list[MCPTool]:
        merged_env = os.environ.copy()
        merged_env.update(self.extra_env)
        self._proc = subprocess.Popen(
            [self.command, *self.args],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            bufsize=1,
            env=merged_env,
        )
        self._request(
            "initialize",
            {
                "protocolVersion": "2024-11-05",
                "capabilities": {},
                "clientInfo": {"name": "openagent", "version": "0.1.0"},
            },
        )
        self._notify("notifications/initialized", {})
        res = self._request("tools/list", {})
        tools: list[MCPTool] = []
        for t in res.get("tools", []):
            tname = t.get("name", "")
            if not tname:
                continue
            tools.append(
                MCPTool(
                    server=self.name,
                    name=tname,
                    full_name=f"mcp__{self.name}__{tname}",
                    description=t.get("description", f"MCP tool {tname} from {self.name}"),
                    parameters=t.get("inputSchema", {"type": "object", "properties": {}}),
                )
            )
        return tools

    def call_tool(self, tool_name: str, arguments: dict[str, Any]) -> str:
        res = self._request("tools/call", {"name": tool_name, "arguments": arguments})
        content = res.get("content", [])
        if isinstance(content, list):
            parts = [c.get("text", json.dumps(c)) for c in content if isinstance(c, dict)]
            out = "\n".join(parts)
        else:
            out = str(content)
        if res.get("isError"):
            return f"MCP Error: {out}"
        return out or "(empty MCP result)"

    def _notify(self, method: str, params: dict[str, Any]) -> None:
        if not self._proc or not self._proc.stdin:
            return
        msg = json.dumps({"jsonrpc": "2.0", "method": method, "params": params})
        with self._lock:
            self._proc.stdin.write(msg + "\n")
            self._proc.stdin.flush()

    def _request(self, method: str, params: dict[str, Any]) -> dict[str, Any]:
        if not self._proc or not self._proc.stdin or not self._proc.stdout:
            raise RuntimeError(f"MCP server '{self.name}' is not running.")
        with self._lock:
            self._req_id += 1
            rid = self._req_id
            payload = json.dumps({"jsonrpc": "2.0", "id": rid, "method": method, "params": params})
            self._proc.stdin.write(payload + "\n")
            self._proc.stdin.flush()

            while True:
                line = self._proc.stdout.readline()
                if not line:
                    err = self._proc.stderr.read() if self._proc.stderr else ""
                    raise RuntimeError(f"MCP server '{self.name}' closed stdout. {err.strip()}")
                line = line.strip()
                if not line:
                    continue
                try:
                    resp = json.loads(line)
                except json.JSONDecodeError:
                    continue
                if resp.get("id") == rid:
                    if "error" in resp:
                        raise RuntimeError(f"MCP error: {resp['error']}")
                    return resp.get("result", {})

    def close(self) -> None:
        if self._proc and self._proc.poll() is None:
            self._proc.terminate()
            try:
                self._proc.wait(timeout=3)
            except subprocess.TimeoutExpired:
                self._proc.kill()


class MCPManager:
    """Loads and manages configured stdio MCP servers."""

    def __init__(self) -> None:
        self.servers: dict[str, MCPServerConn] = {}
        self.tools: dict[str, MCPTool] = {}
        self.errors: dict[str, str] = {}

    def connect_all(self, server_configs: dict[str, dict[str, Any]]) -> None:
        for name, cfg in server_configs.items():
            cmd = cfg.get("command")
            if not cmd:
                continue
            conn = MCPServerConn(name, cmd, args=list(cfg.get("args", [])), env=dict(cfg.get("env", {})))
            try:
                discovered = conn.start()
                self.servers[name] = conn
                for t in discovered:
                    self.tools[t.full_name] = t
            except Exception as exc:
                self.errors[name] = str(exc)
                conn.close()

    def call(self, full_name: str, arguments: dict[str, Any]) -> str:
        tool = self.tools.get(full_name)
        if not tool:
            return f"Error: unknown MCP tool '{full_name}'"
        conn = self.servers.get(tool.server)
        if not conn:
            return f"Error: MCP server '{tool.server}' not connected"
        return conn.call_tool(tool.name, arguments)

    def close_all(self) -> None:
        for conn in self.servers.values():
            conn.close()
        self.servers.clear()
