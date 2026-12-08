"""Core agent loop, context compaction, subagents, and memory review scheduling."""

from __future__ import annotations

import inspect
import queue
import threading
import time
from dataclasses import dataclass, field
from typing import Any, Callable

from openagent.config import Config, debug_log
from openagent.instructions import load_agents_md
from openagent.llm import BaseLLM, StreamCallback, estimate_tokens
from openagent.mcp_client import MCPManager
from openagent.memory import MemoryStore, run_memory_review
from openagent.safety import redact_secrets
from openagent.sessions import SessionStore
from openagent.skills import Skill, discover_skills, render_skills_index
from openagent.tools import ToolContext, dispatch_tool_calls, get_tool_schemas
from openagent.undo import UndoManager


@dataclass
class UsageStats:
    input_tokens: int = 0
    output_tokens: int = 0
    thought_tokens: int = 0
    turns: int = 0
    last_context_tokens: int = 0
    last_turn_duration: float = 0.0

    @property
    def estimated_cost_usd(self) -> float:
        # Rough blended reference pricing ($0.50/M input, $2.00/M output).
        return (self.input_tokens * 0.50 + (self.output_tokens + self.thought_tokens) * 2.00) / 1_000_000


def _call_chat(llm: Any, **kwargs: Any) -> Any:
    """Invoke `llm.chat(...)`, forwarding only optional kwargs the implementation accepts."""
    try:
        params = inspect.signature(llm.chat).parameters
        has_var_kw = any(p.kind == inspect.Parameter.VAR_KEYWORD for p in params.values())
        filtered = kwargs if has_var_kw else {k: v for k, v in kwargs.items() if k in params}
    except (TypeError, ValueError):
        filtered = kwargs
    return llm.chat(**filtered)


def _fallback_session_summary(messages: list[dict[str, Any]]) -> str:
    """Deterministic fallback summary when LLM review is skipped or unavailable."""
    last_user = ""
    last_assistant = ""
    for m in reversed(messages):
        role = m.get("role")
        content = redact_secrets(str(m.get("content", "")).strip())
        if not content:
            continue
        if role == "assistant" and not last_assistant:
            last_assistant = content.replace("\n", " ")[:180]
        elif role == "user" and not last_user and not content.startswith("[COMPACTED"):
            last_user = content.replace("\n", " ")[:140]
        if last_user and last_assistant:
            break
    if last_user and last_assistant:
        return f"Last asked: '{last_user}'. Outcome: {last_assistant}"
    if last_user:
        return f"Last asked: '{last_user}'."
    return ""


def _split_compaction_boundary(messages: list[dict[str, Any]], keep_recent: int) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Split messages without breaking an assistant tool_call from its tool responses."""
    if len(messages) <= keep_recent:
        return [], messages
    cut = len(messages) - keep_recent
    while cut > 0 and messages[cut].get("role") == "tool":
        cut -= 1
    return messages[:cut], messages[cut:]


def compact_messages(
    messages: list[dict[str, Any]],
    llm: BaseLLM | None,
    model: str,
    keep_recent: int = 6,
) -> tuple[list[dict[str, Any]], int, int]:
    """Prune old tool outputs and summarize older turns while preserving recent tail."""
    before_tokens = estimate_tokens(messages)
    if len(messages) <= keep_recent:
        return messages, before_tokens, before_tokens

    old_part, recent_part = _split_compaction_boundary(messages, keep_recent)
    if not old_part:
        return messages, before_tokens, before_tokens

    # Step 1: prune oversized tool outputs in old_part before summarizing.
    transcript_lines: list[str] = []
    for m in old_part:
        role = m.get("role", "user").upper()
        content = redact_secrets(str(m.get("content", "")))
        if role == "TOOL" and len(content) > 600:
            content = content[:400] + "\n...[pruned]..."
        elif len(content) > 1200:
            content = content[:1000] + "\n...[truncated]..."
        if content:
            transcript_lines.append(f"{role}: {content}")

    summary_text = ""
    if llm is not None and transcript_lines:
        try:
            prompt = (
                "Summarize the earlier part of this coding session concisely so work can continue seamlessly. "
                "Include: user goals, files modified/created, key decisions, command/test results, and open TODOs.\n\n"
                + "\n".join(transcript_lines[-40:])
            )
            resp = llm.chat(
                model=model,
                system="Summarize conversation history accurately and concisely.",
                messages=[{"role": "user", "content": prompt}],
                tools=[],
                stream=False,
            )
            summary_text = (resp.text or "").strip()
        except Exception:
            summary_text = ""

    if not summary_text:
        # Deterministic fallback summary if offline or LLM unavailable.
        bullets = [line[:180] for line in transcript_lines[:10]]
        summary_text = "Earlier session events:\n" + "\n".join(f"- {b}" for b in bullets)

    compacted = [
        {"role": "user", "content": f"[COMPACTED CONVERSATION SUMMARY]\n{redact_secrets(summary_text)}"},
        *recent_part,
    ]
    after_tokens = estimate_tokens(compacted)
    return compacted, before_tokens, after_tokens


class OpenAgent:
    """Stateful coding agent coordinating LLM, tools, persistent memory, and sessions."""

    def __init__(
        self,
        config: Config,
        llm: BaseLLM | None,
        *,
        session_id: str | None = None,
        resume_messages: list[dict[str, Any]] | None = None,
        confirm_fn: Callable[..., Any] | None = None,
        on_diff: Callable[[str, str], None] | None = None,
        on_todos: Callable[[list[dict[str, str]]], None] | None = None,
        on_tool_event: Callable[..., None] | None = None,
    ) -> None:
        self.config = config
        self.llm = llm
        self.memory = MemoryStore(config.project_dir)
        self.sessions = SessionStore()
        self.undo = UndoManager(config.project_dir)
        self.mcp = MCPManager()
        if config.mcp_servers:
            self.mcp.connect_all(config.mcp_servers)

        self.skills: dict[str, Skill] = discover_skills(config.project_dir)
        self.usage = UsageStats()
        self.messages: list[dict[str, Any]] = list(resume_messages or [])
        self.cancel_event = threading.Event()
        self._bg_queue: queue.Queue[Callable[[], None] | None] = queue.Queue()
        self._bg_worker = threading.Thread(target=self._run_bg_worker, daemon=True)
        self._bg_worker.start()

        if session_id:
            self.session_id = session_id
        else:
            self.session_id = self.sessions.create_session(
                project_hash=config.proj_hash,
                project_path=str(config.project_dir),
                model=config.model,
            )

        self.tool_ctx = ToolContext(
            config=self.config,
            memory=self.memory,
            sessions=self.sessions,
            undo=self.undo,
            mcp=self.mcp,
            confirm_fn=confirm_fn,
            on_diff=on_diff,
            on_todos=on_todos,
            on_tool_event=on_tool_event,
            subagent_runner=self.run_subagent,
            allow_subagents=True,
        )

        # Frozen session-start snapshot (preserves prefix cache across turns).
        self._memory_snapshot = self.memory.render_prompt_snapshot()
        self._agents_md = load_agents_md(config.project_dir, config.cwd)
        self._skills_index = render_skills_index(self.skills)

    def _run_bg_worker(self) -> None:
        while True:
            task = self._bg_queue.get()
            try:
                if task is None:
                    return
                task()
            except Exception as exc:
                debug_log(f"Background task error: {type(exc).__name__}: {exc}")
            finally:
                self._bg_queue.task_done()

    def _enqueue_bg(self, fn: Callable[[], None]) -> None:
        self._bg_queue.put(fn)

    def _flush_bg(self, timeout: float = 2.0) -> None:
        deadline = time.monotonic() + timeout
        while self._bg_queue.unfinished_tasks > 0 and time.monotonic() < deadline:
            time.sleep(0.02)

    def build_system_prompt(self, mode_override: str | None = None) -> str:
        mode = (mode_override or self.config.mode).upper()
        parts = [
            "You are OpenAgent, an expert terminal AI coding agent.",
            f"Project root: {self.config.project_dir}",
            f"Working directory: {self.config.cwd}",
            f"Current mode: {mode}. "
            + (
                "PLAN mode is strictly read-only: explore, analyze, and propose plans without modifying files or running mutating commands."
                if mode == "PLAN"
                else "BUILD mode: read relevant files before editing, make clean minimal changes, and verify with tests/commands when appropriate."
            ),
            "Memory guidance: Use `memory_save` / `memory_update` / `memory_delete` when you learn durable user preferences, "
            "project stack/commands, architectural decisions, or open TODOs. Never store API keys, passwords, or tokens. "
            "Use `session_search` when you need details from past sessions not shown in the memory snapshot.",
        ]
        if self._memory_snapshot:
            parts.append(self._memory_snapshot)
        if self._agents_md:
            parts.append("=== PROJECT INSTRUCTIONS (AGENTS.md) ===\n" + self._agents_md)
        if self._skills_index:
            parts.append(self._skills_index)
        return "\n\n".join(parts)

    def run_subagent(self, agent_type: str, prompt: str) -> str:
        """Run an isolated subagent ('explore', 'plan', 'general', or config-defined)."""
        if not self.llm:
            return "Error: no LLM configured."
        sub_type = agent_type.lower().strip()
        custom = self.config.agents.get(sub_type, {})
        read_only = bool(custom.get("read_only", sub_type in ("explore", "plan"))) or self.config.mode == "PLAN"
        sub_model = str(custom.get("model") or self.config.model)
        sub_max_iter = int(custom.get("max_iterations") or (12 if read_only else 15))
        sub_cfg = Config(
            provider=self.config.provider,
            model=sub_model,
            api_key=self.config.api_key,
            base_url=self.config.base_url,
            mode="PLAN" if read_only else self.config.mode,
            approval=self.config.approval,
            max_iterations=sub_max_iter,
            project_dir=self.config.project_dir,
            cwd=self.config.cwd,
            permissions=dict(self.config.permissions),
            lsp=dict(self.config.lsp),
        )
        sub_ctx = ToolContext(
            config=sub_cfg,
            memory=self.memory,
            sessions=self.sessions,
            undo=self.undo,
            mcp=self.mcp,
            confirm_fn=self.tool_ctx.confirm_fn,
            allow_subagents=False,
        )
        role_prompt = str(custom.get("prompt") or "").strip()
        sys_prompt = (
            f"You are a focused '{sub_type}' subagent working inside {self.config.project_dir}. "
            + (f"{role_prompt} " if role_prompt else "")
            + "Complete the delegated task thoroughly and return a concise, factual summary of your findings/changes."
        )
        sub_msgs: list[dict[str, Any]] = [{"role": "user", "content": prompt}]
        schemas = get_tool_schemas(sub_ctx, read_only=read_only)
        for _ in range(sub_cfg.max_iterations):
            resp = _call_chat(
                self.llm,
                model=sub_cfg.model,
                system=sys_prompt,
                messages=sub_msgs,
                tools=schemas,
                stream=False,
                cancel_event=self.cancel_event,
            )
            self.usage.input_tokens += resp.input_tokens
            self.usage.output_tokens += resp.output_tokens
            self.usage.thought_tokens += getattr(resp, "thought_tokens", 0)
            if not resp.tool_calls:
                return resp.text or "(subagent returned empty response)"
            sub_msgs.append(
                {
                    "role": "assistant",
                    "content": resp.text,
                    "tool_calls": [{"id": tc.id, "name": tc.name, "args": tc.args} for tc in resp.tool_calls],
                    "raw_parts": resp.raw_parts,
                }
            )
            results = dispatch_tool_calls([(tc.name, tc.args) for tc in resp.tool_calls], sub_ctx)
            for tc, res in zip(resp.tool_calls, results):
                sub_msgs.append({"role": "tool", "tool_call_id": tc.id, "name": tc.name, "content": res})
        return "Subagent reached max iterations before finishing."

    def maybe_auto_compact(self) -> tuple[bool, int, int]:
        system = self.build_system_prompt()
        est = estimate_tokens(self.messages, system)
        self.usage.last_context_tokens = est
        limit = int(self.config.context_limit * self.config.compact_threshold)
        if est < limit:
            return False, est, est
        self.messages, before, after = compact_messages(
            self.messages, self.llm, self.config.effective_review_model
        )
        self.usage.last_context_tokens = after
        return True, before, after

    def compact_now(self) -> tuple[int, int]:
        self.messages, before, after = compact_messages(
            self.messages, self.llm, self.config.effective_review_model
        )
        self.usage.last_context_tokens = after
        return before, after

    def run_turn(
        self,
        user_text: str,
        *,
        on_chunk: StreamCallback | None = None,
        on_status: Callable[[str], None] | None = None,
        on_llm_wait: Callable[[], None] | None = None,
        on_thinking: StreamCallback | None = None,
    ) -> str:
        """Execute one user turn through the tool-calling loop."""
        if not self.llm:
            raise RuntimeError("API key missing. Run setup or set GEMINI_API_KEY.")

        t_turn = time.monotonic()
        self.cancel_event.clear()
        self.messages.append({"role": "user", "content": user_text})
        pending_records: list[tuple[str, str, list[dict[str, Any]] | None]] = [("user", user_text, None)]
        self.usage.turns += 1

        read_only = self.config.mode == "PLAN"
        final_text = ""

        def _status_and_wait(msg: str) -> None:
            if on_status:
                on_status(msg)
            if on_llm_wait:
                on_llm_wait()

        try:
            for iteration in range(1, self.config.max_iterations + 1):
                compacted, before_tok, after_tok = self.maybe_auto_compact()
                if compacted and on_status:
                    on_status(f"Auto-compacted context ({before_tok} -> {after_tok} est. tokens)")

                system = self.build_system_prompt()
                schemas = get_tool_schemas(self.tool_ctx, read_only=read_only)

                if on_llm_wait:
                    on_llm_wait()

                resp = _call_chat(
                    self.llm,
                    model=self.config.model,
                    system=system,
                    messages=self.messages,
                    tools=schemas,
                    stream=True,
                    on_chunk=on_chunk,
                    on_status=_status_and_wait if on_status is not None else None,
                    on_thinking=on_thinking,
                    cancel_event=self.cancel_event,
                )
                self.usage.input_tokens += resp.input_tokens
                self.usage.output_tokens += resp.output_tokens
                self.usage.thought_tokens += getattr(resp, "thought_tokens", 0)
                self.usage.last_context_tokens = resp.input_tokens or estimate_tokens(self.messages, system)

                tc_dicts = [{"id": tc.id, "name": tc.name, "args": tc.args} for tc in resp.tool_calls]
                self.messages.append(
                    {
                        "role": "assistant",
                        "content": resp.text,
                        "tool_calls": tc_dicts,
                        "raw_parts": resp.raw_parts,
                    }
                )
                pending_records.append(("assistant", resp.text, tc_dicts or None))

                if not resp.tool_calls:
                    final_text = resp.text
                    break

                results = dispatch_tool_calls([(tc.name, tc.args) for tc in resp.tool_calls], self.tool_ctx)
                for tc, result in zip(resp.tool_calls, results):
                    self.messages.append({"role": "tool", "tool_call_id": tc.id, "name": tc.name, "content": result})
                    pending_records.append(("tool", f"[{tc.name}] {result}", None))

                if iteration == self.config.max_iterations:
                    final_text = resp.text or f"[Stopped after reaching max_iterations={self.config.max_iterations}]"
        finally:
            self.usage.last_turn_duration = time.monotonic() - t_turn
            records_copy = list(pending_records)
            snapshot_msgs = list(self.messages)

            # Queue SQLite persistence AFTER reply finishes so prompt never blocks.
            def _persist_turn() -> None:
                for role, content, tc in records_copy:
                    self.sessions.add_message(self.session_id, role, content, tool_calls=tc)
                fallback_sum = _fallback_session_summary(snapshot_msgs)
                if fallback_sum:
                    self.memory.set_last_session_summary(fallback_sum)
                    self.sessions.update_session_summary(self.session_id, fallback_sum)
                debug_log(f"Background saved {len(records_copy)} messages to session {self.session_id}")

            self._enqueue_bg(_persist_turn)

        # Periodic background memory curation every 10 turns (strictly async, never blocks prompt).
        if self.usage.turns % 10 == 0:
            snapshot_msgs = list(self.messages)
            self._enqueue_bg(
                lambda: run_memory_review(
                    self.llm,
                    self.config.effective_review_model,
                    snapshot_msgs,
                    self.memory,
                    self.sessions,
                    self.session_id,
                )
            )

        return final_text

    def close(self, run_final_review: bool = True) -> None:
        """Flush queued persistence, optionally run final memory review, and close stores."""
        try:
            self._flush_bg(timeout=2.0)
            if run_final_review and self.llm and self.messages:
                snapshot = list(self.messages)
                self._enqueue_bg(
                    lambda: run_memory_review(
                        self.llm,
                        self.config.effective_review_model,
                        snapshot,
                        self.memory,
                        self.sessions,
                        self.session_id,
                    )
                )
                self._flush_bg(timeout=4.0)
        except KeyboardInterrupt:
            pass
        finally:
            self._bg_queue.put(None)
            if self._bg_worker.is_alive():
                self._bg_worker.join(timeout=1.0)
            self.mcp.close_all()
            self.sessions.close()
