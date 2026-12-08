"""Typer CLI entrypoint and slash command router for OpenAgent."""

from __future__ import annotations

import json
import signal
import subprocess
import sys
import time
from pathlib import Path
from typing import Optional

import typer
from rich.console import Console
from rich.panel import Panel
from rich.table import Table

from openagent.agent import OpenAgent
from openagent.config import (
    Config,
    debug_log,
    load_config,
    reset_project_permissions,
    run_first_run_setup,
    save_project_permission,
    set_debug,
)
from openagent.instructions import generate_fallback_agents_md, scan_repo_summary
from openagent.llm import create_provider, format_llm_error, list_available_models
from openagent.safety import is_blocked_command, is_mutating_bash, redact_secrets, resolve_project_path
from openagent.sessions import SessionStore
from openagent.ui import COMMAND_DESCRIPTIONS, THEMES, TerminalUI, _box_style, expand_prompt_references, no_color_enabled

app = typer.Typer(add_completion=False, help="OpenAgent: terminal AI coding agent with persistent memory.")


def _load_resume_session(
    sessions: SessionStore,
    proj_hash: str,
    continue_last: bool,
    resume_id: str | None,
) -> tuple[str | None, list[dict]]:
    target = None
    if resume_id:
        target = sessions.get_session(resume_id)
    elif continue_last:
        target = sessions.latest_session(project_hash=proj_hash) or sessions.latest_session()
    if not target:
        return None, []
    rows = sessions.get_messages(target["id"])
    msgs = []
    for r in rows:
        if r["role"] in ("user", "assistant"):
            msgs.append({"role": r["role"], "content": r["content"], "tool_calls": r.get("tool_calls") or []})
        elif r["role"] == "tool":
            msgs.append({"role": "tool", "name": "tool", "tool_call_id": "resumed", "content": r["content"]})
    return target["id"], msgs


def _agent_choices(agent: OpenAgent) -> list[tuple[str, str]]:
    items = [
        ("@explore", "Read-only fast codebase explorer"),
        ("@plan", "Read-only architectural planner"),
        ("@general", "Full multi-step worker subagent"),
    ]
    for name, spec in sorted(agent.config.agents.items()):
        desc = str(spec.get("description") or spec.get("prompt") or "Custom configured agent")[:60]
        items.append((f"@{name}", desc))
    return items


def _run_shell_shortcut(cmd: str, agent: OpenAgent, ui: TerminalUI) -> None:
    """Execute `!command` directly in workspace without an LLM round-trip."""
    console = ui.console
    stripped = cmd.strip()
    if not stripped:
        return
    if agent.config.mode == "PLAN" and is_mutating_bash(stripped):
        console.print("[red]Blocked in PLAN mode: only read-only shell commands are allowed.[/red]")
        return
    blocked = is_blocked_command(stripped)
    if blocked:
        console.print(f"[bold red]{blocked}[/bold red]")
        return
    try:
        proc = subprocess.run(
            stripped,
            shell=True,
            cwd=str(agent.config.cwd),
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=60,
        )
        raw = (proc.stdout or "") + (("\n[stderr]\n" + proc.stderr) if proc.stderr else "")
        clean = redact_secrets(raw.strip() or "(no output)")
        ui.show_tool_event("end", "bash", {"command": stripped}, f"Exit code: {proc.returncode}\n{clean}")
    except subprocess.TimeoutExpired:
        console.print("[red]Command timed out after 60s.[/red]")


def _print_help(ui: TerminalUI) -> None:
    tbl = Table(title="OpenAgent Commands", box=_box_style(), border_style="cyan")
    tbl.add_column("Command", style="bold cyan", no_wrap=True)
    tbl.add_column("Description")
    for cmd, desc in COMMAND_DESCRIPTIONS:
        tbl.add_row(cmd, desc)

    shortcuts = (
        "[bold]Shortcuts:[/bold]  "
        "[cyan]Tab[/cyan] toggle BUILD/PLAN  ·  "
        "[cyan]Alt+Enter[/cyan] / [cyan]Ctrl+J[/cyan] newline  ·  "
        "[cyan]Ctrl+P[/cyan] palette  ·  "
        "[cyan]![/cyan] shell mode  ·  "
        "[cyan]@[/cyan] mention file/agent\n"
        "[bold]Leader (Ctrl+X):[/bold]  "
        "m models · t theme · u undo · r redo · c compact · n new · l sessions · p permissions · o expand · h help\n"
        "[bold]Interrupt:[/bold]  Ctrl+C stops current turn · double Ctrl+C exits"
    )
    ui.console.print(tbl)
    ui.console.print(Panel(shortcuts, border_style="cyan", box=_box_style()))


def _handle_slash(raw: str, agent: OpenAgent, ui: TerminalUI) -> str:
    """Process a slash command. Returns 'handled', 'exit', or 'not_slash'."""
    parts = raw.strip().split(maxsplit=1)
    cmd = parts[0].lower()
    arg = parts[1].strip() if len(parts) > 1 else ""
    console = ui.console

    if cmd in ("/exit", "/quit", "/q"):
        return "exit"

    if cmd == "/palette":
        choices = [(c, f"{c:<14} {d}") for c, d in COMMAND_DESCRIPTIONS] + [
            (f"/{s.name}", f"/{s.name:<13} {s.description}") for s in agent.skills.values()
        ]
        picked = ui.pick_option("Command Palette", choices)
        if picked:
            return _handle_slash(picked, agent, ui)
        return "handled"

    if cmd == "/help":
        _print_help(ui)
        return "handled"

    if cmd == "/mode":
        if arg.upper() in ("BUILD", "PLAN"):
            agent.config.mode = arg.upper()
        else:
            agent.config.mode = "PLAN" if agent.config.mode == "BUILD" else "BUILD"
        ui.toast(f"Mode switched to {agent.config.mode}", kind="success")
        return "handled"

    if cmd == "/model":
        if arg:
            agent.config.model = arg
            ui.toast(f"Model switched to {agent.config.model}", kind="success")
        else:
            models = list_available_models(agent.config)
            defaults = ["gemini-3.5-flash-lite", "gemini-4-hydrogen", "gemini-3.8-flash", "gemini-4-carbon", "gemini-4-neon"]
            choices_list = list(dict.fromkeys([agent.config.model, *(models or defaults)]))
            picked = ui.pick_option(
                f"Select Model (current: {agent.config.model})",
                [(m, f"{m}{' (active)' if m == agent.config.model else ''}") for m in choices_list[:20]],
            )
            if picked:
                agent.config.model = picked
                ui.toast(f"Model switched to {picked}", kind="success")
            else:
                console.print(f"Current model: [bold]{agent.config.model}[/bold] (provider: {agent.config.provider})")
        return "handled"

    if cmd == "/theme":
        target_theme = arg.lower()
        if not target_theme:
            picked = ui.pick_option(
                f"Select Theme (current: {ui.theme_name})",
                [(k, f"{k}{' (active)' if k == ui.theme_name else ''}") for k in THEMES],
            )
            target_theme = picked or ""
        if target_theme:
            if ui.set_theme(target_theme):
                agent.config.theme = target_theme
                ui.toast(f"Theme switched to {target_theme}", kind="success")
            else:
                console.print(f"[red]Unknown theme '{target_theme}'. Available: {', '.join(THEMES)}[/red]")
        return "handled"

    if cmd == "/thinking":
        ui.show_thinking = not ui.show_thinking
        ui.toast(f"Full reasoning display {'enabled' if ui.show_thinking else 'collapsed'}", kind="success")
        return "handled"

    if cmd == "/expand":
        ui.show_expanded_outputs()
        return "handled"

    if cmd == "/agents":
        tbl = Table(title="Configured Agents", box=_box_style(), border_style="cyan")
        tbl.add_column("Agent", style="cyan", no_wrap=True)
        tbl.add_column("Kind")
        tbl.add_column("Access")
        tbl.add_column("Model")
        tbl.add_column("Notes")
        tbl.add_row("BUILD", "primary", "read/write", agent.config.model, "Default full coding agent")
        tbl.add_row("PLAN", "primary", "read-only", agent.config.model, "Explore & plan without writes")
        tbl.add_row("explore", "subagent", "read-only", agent.config.model, "Fast repo search (`@explore`)")
        tbl.add_row("plan", "subagent", "read-only", agent.config.model, "Design & planning (`@plan`)")
        tbl.add_row("general", "subagent", "read/write", agent.config.model, "Multi-step task (`@general`)")
        for name, spec in sorted(agent.config.agents.items()):
            ro = "read-only" if spec.get("read_only") else "read/write"
            tbl.add_row(name, "custom", ro, str(spec.get("model") or agent.config.model), str(spec.get("description") or spec.get("prompt") or "")[:50])
        console.print(tbl)
        return "handled"

    if cmd == "/permissions":
        tokens = arg.split(maxsplit=1) if arg else []
        sub = tokens[0].lower() if tokens else ""
        if sub == "reset":
            reset_project_permissions(agent.config.project_dir)
            agent.config.permissions.clear()
            agent.tool_ctx.session_always.clear()
            ui.toast("Cleared all project & session permission overrides.", kind="success")
            return "handled"
        if sub in ("allow", "ask", "deny") and len(tokens) == 2:
            rule_key = tokens[1].strip().lower()
            agent.config.permissions[rule_key] = sub
            save_project_permission(agent.config.project_dir, rule_key, sub)
            ui.toast(f"Saved project rule: {rule_key} = {sub}", kind="success")
            return "handled"
        tbl = Table(title="Permissions & Rules", box=_box_style(), border_style="cyan")
        tbl.add_column("Scope", style="cyan")
        tbl.add_column("Key")
        tbl.add_column("Policy")
        tbl.add_row("mode", "active mode", agent.config.mode)
        tbl.add_row("approval", "default level", agent.config.approval)
        for t in sorted(agent.tool_ctx.session_always):
            tbl.add_row("session", t, "allow (this session)")
        for k, v in sorted(agent.config.permissions.items()):
            tbl.add_row("rule", k, v)
        console.print(tbl)
        console.print("[dim]Usage: /permissions [allow|ask|deny <tool|bash:pattern> | reset][/dim]")
        return "handled"

    if cmd == "/clear":
        agent._flush_bg(timeout=1.0)
        agent.messages.clear()
        agent.session_id = agent.sessions.create_session(
            project_hash=agent.config.proj_hash,
            project_path=str(agent.config.project_dir),
            model=agent.config.model,
        )
        ui.toast(f"Started new session {agent.session_id}", kind="success")
        return "handled"

    if cmd == "/compact":
        before, after = agent.compact_now()
        ui.toast(f"Compacted conversation: ~{before} -> ~{after} tokens", kind="success")
        return "handled"

    if cmd == "/timeline":
        tbl = Table(title=f"Session Timeline ({agent.session_id})", box=_box_style(), border_style="cyan")
        tbl.add_column("Turn", justify="right", style="cyan")
        tbl.add_column("Role")
        tbl.add_column("Preview")
        turn = 0
        for m in agent.messages:
            if m.get("role") == "user":
                turn += 1
                preview = str(m.get("content", "")).replace("\n", " ")[:75]
                tbl.add_row(str(turn), "user", preview)
        console.print(tbl)
        if agent.undo.timeline:
            snaps = ", ".join(
                f"{'*' if i == agent.undo.cursor else ''}{i}:{lbl}" for i, (_, lbl) in enumerate(agent.undo.timeline)
            )
            console.print(f"[dim]Undo snapshots: {snaps}[/dim]")
        console.print("[dim]Fork from turn N with: /fork <N>[/dim]")
        return "handled"

    if cmd == "/fork":
        turn_limit = int(arg) if arg.isdigit() else None
        copied: list[dict] = []
        seen_turns = 0
        for m in agent.messages:
            if m.get("role") == "user":
                seen_turns += 1
                if turn_limit is not None and seen_turns > turn_limit:
                    break
            copied.append(dict(m))
        new_sid = agent.sessions.create_session(
            project_hash=agent.config.proj_hash,
            project_path=str(agent.config.project_dir),
            model=agent.config.model,
            title=f"Fork of {agent.session_id[:15]}",
        )
        for m in copied:
            agent.sessions.add_message(new_sid, m.get("role", "user"), str(m.get("content", "")), m.get("tool_calls"))
        agent.session_id = new_sid
        agent.messages = copied
        ui.toast(f"Forked into new session {new_sid} ({len(copied)} messages)", kind="success")
        return "handled"

    if cmd == "/export":
        rel = arg or f"session-{agent.session_id}.md"
        out_path = resolve_project_path(rel, agent.config.project_dir, agent.config.cwd, write=True)
        lines = [
            f"# OpenAgent Session `{agent.session_id}`",
            f"- Project: `{agent.config.project_dir}`",
            f"- Model: `{agent.config.model}`",
            "",
        ]
        for m in agent.messages:
            role = str(m.get("role", "user")).upper()
            content = redact_secrets(str(m.get("content", "")))
            lines.append(f"## {role}\n\n{content}\n")
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text("\n".join(lines), encoding="utf-8")
        ui.toast(f"Exported session to {out_path}", kind="success")
        return "handled"

    if cmd == "/memory":
        sub = arg.split(maxsplit=2) if arg else []
        if not sub or sub[0] == "view":
            raw_mem = agent.memory.read_all_raw()
            for label, body in raw_mem.items():
                console.print(Panel(body.strip() or "(empty)", title=f"Memory: {label}", border_style="blue", box=_box_style()))
            console.print("[dim]Edit: /memory save <user|global|project> <text> | /memory edit <target> <old> => <new> | /memory delete <target> <match>[/dim]")
        elif sub[0] == "save" and len(sub) >= 3:
            _, msg = agent.memory.save(sub[1], sub[2])
            console.print(msg)
        elif sub[0] == "delete" and len(sub) >= 3:
            _, msg = agent.memory.delete(sub[1], sub[2])
            console.print(msg)
        elif sub[0] == "edit" and len(sub) >= 3 and "=>" in sub[2]:
            old_t, new_t = sub[2].split("=>", 1)
            _, msg = agent.memory.update(sub[1], old_t.strip(), new_t.strip())
            console.print(msg)
        else:
            console.print("[yellow]Usage: /memory [view | save <target> <text> | edit <target> <old> => <new> | delete <target> <match>][/yellow]")
        return "handled"

    if cmd == "/forget":
        if not arg:
            console.print("[yellow]Usage: /forget <topic>[/yellow]")
        else:
            count = agent.memory.forget(arg)
            ui.toast(f"Removed {count} matching memory entries.", kind="success")
        return "handled"

    if cmd == "/sessions":
        if arg:
            rows = agent.sessions.search_sessions(arg, project_hash=None, limit=15)
        else:
            rows = agent.sessions.list_sessions(project_hash=None, limit=15)
        ui.print_sessions_table(rows)
        return "handled"

    if cmd == "/resume":
        target_id = arg
        if not target_id:
            rows = agent.sessions.list_sessions(project_hash=None, limit=12)
            if not rows:
                console.print("[yellow]No saved sessions found.[/yellow]")
                return "handled"
            picked = ui.pick_option(
                "Select Session to Resume",
                [(str(r["id"]), f"{r['id']}  {r.get('title') or '(untitled)'}  ({r.get('updated_at', '')})") for r in rows],
            )
            if not picked:
                ui.print_sessions_table(rows)
                console.print("[dim]Usage: /resume <session-id>[/dim]")
                return "handled"
            target_id = picked
        sid, msgs = _load_resume_session(agent.sessions, agent.config.proj_hash, False, target_id)
        if not sid:
            console.print(f"[red]Session '{target_id}' not found.[/red]")
        else:
            agent.session_id = sid
            agent.messages = msgs
            ui.toast(f"Resumed session {sid} ({len(msgs)} messages)", kind="success")
        return "handled"

    if cmd == "/undo":
        ok, msg = agent.undo.undo()
        ui.toast(msg, kind="success" if ok else "info")
        return "handled"

    if cmd == "/redo":
        ok, msg = agent.undo.redo()
        ui.toast(msg, kind="success" if ok else "info")
        return "handled"

    if cmd == "/init":
        target = agent.config.project_dir / "AGENTS.md"
        content = ""
        if agent.llm:
            try:
                summary = scan_repo_summary(agent.config.project_dir)
                resp = agent.llm.chat(
                    model=agent.config.model,
                    system="Write a concise, practical AGENTS.md for coding agents working in this repository.",
                    messages=[{"role": "user", "content": f"Generate AGENTS.md from this repo scan:\n{summary}"}],
                    tools=[],
                    stream=False,
                )
                content = (resp.text or "").strip()
            except Exception:
                content = ""
        if not content:
            content = generate_fallback_agents_md(agent.config.project_dir)
        target.write_text(content + "\n", encoding="utf-8")
        ui.toast(f"Generated {target}", kind="success")
        return "handled"

    if cmd == "/skills":
        if not agent.skills:
            console.print("No skills found in ~/.openagent/skills or ./.openagent/skills.")
        else:
            for s in agent.skills.values():
                console.print(f"- [bold cyan]/{s.name}[/bold cyan]: {s.description} [dim]({s.path})[/dim]")
        return "handled"

    if cmd == "/mcp":
        if not agent.mcp.servers and not agent.mcp.errors:
            console.print("No MCP servers configured in config.toml.")
        else:
            for name in agent.mcp.servers:
                tools = [t.name for t in agent.mcp.tools.values() if t.server == name]
                console.print(f"- [green]{name}[/green]: {len(tools)} tools ({', '.join(tools)})")
            for name, err in agent.mcp.errors.items():
                console.print(f"- [red]{name}[/red]: error: {err}")
        return "handled"

    if cmd in ("/cost", "/usage"):
        u = agent.usage
        total_tok = u.input_tokens + u.output_tokens + u.thought_tokens
        ctx_pct = min(100, int((u.last_context_tokens or total_tok) * 100 / max(1, agent.config.context_limit)))
        if cmd == "/cost":
            console.print(
                f"Turns: {u.turns} | Input: {u.input_tokens} | Output: {u.output_tokens} | "
                f"Thought: {u.thought_tokens} | Est. cost: ${u.estimated_cost_usd:.4f}"
            )
        else:
            body = (
                f"  Model          : [bold]{agent.config.model}[/bold]\n"
                f"  Turns          : {u.turns}\n"
                f"  Context Usage  : ~{u.last_context_tokens} / {agent.config.context_limit} ({ctx_pct}%)\n"
                f"  Input Tokens   : {u.input_tokens:,}\n"
                f"  Output Tokens  : {u.output_tokens:,}\n"
                f"  Thought Tokens : {u.thought_tokens:,}\n"
                f"  Est. Cost      : ${u.estimated_cost_usd:.4f}"
            )
            console.print(Panel(body, title="Usage & Cost", border_style="cyan", box=_box_style()))
        return "handled"

    # Check discovered skill invocation (/<skill-name> [args]).
    skill_name = cmd.lstrip("/")
    if skill_name in agent.skills:
        skill = agent.skills[skill_name]
        prompt = f"[Skill: {skill.name}]\n{skill.body}\n\n" + (f"User request: {arg}" if arg else "Apply this skill.")
        ui.toast(f"Running skill /{skill.name}...")
        try:
            ui.start_turn(lambda: agent.usage.input_tokens + agent.usage.output_tokens)
            agent.run_turn(
                prompt,
                on_chunk=ui.stream_chunk,
                on_status=lambda s: console.print(f"[dim]{s}[/dim]"),
                on_llm_wait=ui.on_llm_wait,
                on_thinking=ui.on_thinking,
            )
            ui.end_stream()
            ui.finish_turn_footer(
                agent.config.mode,
                agent.config.model,
                agent.usage.last_turn_duration,
                agent.usage.input_tokens + agent.usage.output_tokens,
                agent.usage.estimated_cost_usd,
            )
        except KeyboardInterrupt:
            ui.end_stream()
            console.print("\n[yellow]Interrupted.[/yellow]")
        return "handled"

    return "not_slash"


@app.command()
def run(
    prompt: Optional[str] = typer.Option(None, "-p", "--prompt", help="Run a single headless prompt and exit."),
    output_format: str = typer.Option("text", "--format", help="Headless output format: text or json."),
    continue_last: bool = typer.Option(False, "-c", "--continue", help="Continue the most recent session."),
    resume: Optional[str] = typer.Option(None, "-r", "--resume", help="Resume a specific session ID."),
    model: Optional[str] = typer.Option(None, "-m", "--model", help="Override configured model."),
    mode: Optional[str] = typer.Option(None, "--mode", help="Initial mode: BUILD or PLAN."),
    approval: Optional[str] = typer.Option(None, "--approval", help="Approval level: suggest, auto-edit, or full-auto."),
    theme: Optional[str] = typer.Option(None, "--theme", help="UI theme: dark, light, or nord."),
    debug: bool = typer.Option(False, "-d", "--debug", help="Print debug diagnostics (or set OPENAGENT_DEBUG=1)."),
) -> None:
    """Launch OpenAgent interactive TUI or headless mode (-p)."""
    set_debug(debug)
    console = Console(no_color=no_color_enabled())
    cfg: Config = load_config()
    if model:
        cfg.model = model
    if mode:
        cfg.mode = mode.upper()
    if approval:
        cfg.approval = approval.lower()
    if theme and theme.lower() in THEMES:
        cfg.theme = theme.lower()

    ui = TerminalUI(console=console, theme=cfg.theme)

    if not prompt and sys.stdin.isatty():
        cfg = run_first_run_setup(cfg, console)

    if cfg.provider == "gemini" and not cfg.api_key:
        if output_format.lower() == "json":
            sys.stdout.write(json.dumps({"type": "error", "error": "API key missing"}) + "\n")
            sys.stdout.flush()
        else:
            console.print(
                "[bold red]API key missing.[/bold red] Set GEMINI_API_KEY in your environment, .env, or ~/.openagent/config.toml "
                "(get one at https://aistudio.google.com/apikey)."
            )
        if prompt:
            raise typer.Exit(1)

    try:
        llm = create_provider(cfg) if (cfg.api_key or cfg.provider == "openai") else None
    except Exception as exc:
        if output_format.lower() == "json":
            sys.stdout.write(json.dumps({"type": "error", "error": format_llm_error(exc, cfg.model)}) + "\n")
        else:
            console.print(f"[bold red]Error: {format_llm_error(exc, cfg.model)}[/bold red]")
        raise typer.Exit(1)

    pre_store = SessionStore()
    sid, resume_msgs = _load_resume_session(pre_store, cfg.proj_hash, continue_last, resume)
    pre_store.close()

    json_mode = bool(prompt and output_format.lower() == "json")

    def _json_emit(obj: dict) -> None:
        sys.stdout.write(json.dumps(obj) + "\n")
        sys.stdout.flush()

    def _json_tool_event(phase: str, name: str, args: dict, result: str = "", diff=None) -> None:
        _ = diff
        if phase == "end":
            _json_emit({"type": "tool", "phase": phase, "name": name, "args": args, "result": result[:500]})

    agent = OpenAgent(
        cfg,
        llm,
        session_id=sid,
        resume_messages=resume_msgs,
        confirm_fn=(lambda *_a: True) if json_mode else ui.confirm,
        on_diff=None if json_mode else ui.show_diff,
        on_todos=None if json_mode else ui.show_todos,
        on_tool_event=_json_tool_event if json_mode else ui.show_tool_event,
    )

    def _print_status(msg: str) -> None:
        if json_mode:
            _json_emit({"type": "status", "message": msg})
        else:
            ui.end_stream()
            console.print(f"[yellow]{msg}[/yellow]")
            ui.on_llm_wait()

    def _get_live_tokens() -> int:
        return agent.usage.input_tokens + agent.usage.output_tokens + agent.usage.thought_tokens

    if prompt:
        succeeded = False
        try:
            debug_log(f"Headless prompt start (session={agent.session_id}, format={output_format})")
            if not json_mode:
                ui.start_turn(_get_live_tokens)
            reply = agent.run_turn(
                prompt,
                on_chunk=(lambda c: _json_emit({"type": "chunk", "text": c})) if json_mode else ui.stream_chunk,
                on_status=_print_status,
                on_llm_wait=None if json_mode else ui.on_llm_wait,
                on_thinking=None if json_mode else ui.on_thinking,
            )
            if json_mode:
                _json_emit(
                    {
                        "type": "result",
                        "session_id": agent.session_id,
                        "text": reply,
                        "usage": {
                            "input_tokens": agent.usage.input_tokens,
                            "output_tokens": agent.usage.output_tokens,
                            "thought_tokens": agent.usage.thought_tokens,
                            "estimated_cost_usd": round(agent.usage.estimated_cost_usd, 6),
                        },
                    }
                )
            else:
                ui.end_stream()
            succeeded = True
        except KeyboardInterrupt:
            if json_mode:
                _json_emit({"type": "error", "error": "Interrupted"})
            else:
                ui.end_stream()
                console.print("\n[yellow]Interrupted.[/yellow]")
        except Exception as exc:
            err_msg = format_llm_error(exc, agent.config.model)
            if json_mode:
                _json_emit({"type": "error", "error": err_msg})
            else:
                ui.end_stream()
                console.print(f"\n[bold red]Error: {err_msg}[/bold red]")
            raise typer.Exit(1)
        finally:
            try:
                agent.close(run_final_review=succeeded)
            except KeyboardInterrupt:
                pass
            if not json_mode:
                ui.end_stream()
                console.show_cursor(True)
        return

    # Interactive mode
    ui.print_banner(cfg, agent.session_id, list(agent.skills.keys()), len(agent.mcp.tools))

    def _sigint_handler(_sig, _frame) -> None:  # type: ignore[no-untyped-def]
        agent.cancel_event.set()
        raise KeyboardInterrupt()

    prev_handler = signal.signal(signal.SIGINT, _sigint_handler)

    def _get_status() -> dict[str, str]:
        used = agent.usage.last_context_tokens or _get_live_tokens()
        limit = max(1, agent.config.context_limit)
        pct = min(100, int(used * 100 / limit))
        used_str = f"{used / 1000:.1f}k" if used >= 1000 else str(used)
        limit_str = f"{limit // 1000}k" if limit >= 1000 else str(limit)
        return {
            "mode": agent.config.mode,
            "model": agent.config.model,
            "tokens": f"{used_str}/{limit_str} ({pct}%)",
            "cost": f"${agent.usage.estimated_cost_usd:.4f}",
            "project": agent.config.project_dir.name,
            "approval": agent.config.approval,
        }

    def _toggle_mode() -> str:
        agent.config.mode = "PLAN" if agent.config.mode == "BUILD" else "BUILD"
        return agent.config.mode

    use_ptk = sys.stdin.isatty() and sys.stdout.isatty()
    pasted_chunks: dict[str, str] = {}
    ptk_session = None
    if use_ptk:
        ptk_session, pasted_chunks = ui.create_prompt_session(
            _get_status,
            _toggle_mode,
            extra_commands=[(f"/{s.name}", s.description) for s in agent.skills.values()],
            project_dir=agent.config.project_dir,
            agent_names=_agent_choices(agent),
        )

    had_success = False
    interrupted_exit = False
    last_interrupt_at = 0.0
    try:
        while True:
            try:
                if ptk_session:
                    user_input = ptk_session.prompt()
                    shell_pref = ui.consume_shell_mode()
                else:
                    user_input = input("\nopenagent> ")
                    shell_pref = False
                last_interrupt_at = 0.0
            except KeyboardInterrupt:
                now = time.monotonic()
                if now - last_interrupt_at <= 2.0:
                    interrupted_exit = True
                    console.print("\n[dim]Double Ctrl+C - exiting.[/dim]")
                    break
                last_interrupt_at = now
                console.print("[dim](Press Ctrl+C again within 2s, Ctrl+D, or /exit to quit)[/dim]")
                continue
            except EOFError:
                break

            text = user_input.strip()
            if not text:
                continue

            if shell_pref and not text.startswith("/"):
                _run_shell_shortcut(text, agent, ui)
                continue

            if text.startswith("!"):
                _run_shell_shortcut(text[1:], agent, ui)
                continue

            if text.startswith("/"):
                res = _handle_slash(text, agent, ui)
                if res == "exit":
                    break
                if res == "handled":
                    continue

            if not agent.llm:
                console.print("[bold red]API key missing. Set GEMINI_API_KEY and restart, or run /help.[/bold red]")
                continue

            expanded = expand_prompt_references(text, pasted_chunks, agent.config.project_dir)
            pasted_chunks.clear()

            # Direct `@agent_name <prompt>` subagent shortcut
            sub_match = None
            if expanded.startswith("@"):
                head, _, rest = expanded[1:].partition(" ")
                known_subs = {"explore", "plan", "general", *agent.config.agents.keys()}
                if head.lower() in known_subs and rest.strip():
                    sub_match = (head.lower(), rest.strip())

            try:
                ui.start_turn(_get_live_tokens)
                if sub_match:
                    ui.on_llm_wait()
                    out = agent.run_subagent(sub_match[0], sub_match[1])
                    ui.stream_chunk(out)
                else:
                    agent.run_turn(
                        expanded,
                        on_chunk=ui.stream_chunk,
                        on_status=_print_status,
                        on_llm_wait=ui.on_llm_wait,
                        on_thinking=ui.on_thinking,
                    )
                ui.end_stream()
                ui.finish_turn_footer(
                    agent.config.mode,
                    agent.config.model,
                    agent.usage.last_turn_duration,
                    _get_live_tokens(),
                    agent.usage.estimated_cost_usd,
                )
                had_success = True
            except KeyboardInterrupt:
                ui.end_stream()
                last_interrupt_at = time.monotonic()
                console.print("\n[yellow]Task stopped (press Ctrl+C again to exit).[/yellow]")
            except Exception as exc:
                ui.end_stream()
                console.print(f"\n[bold red]Error: {format_llm_error(exc, agent.config.model)}[/bold red]")
    finally:
        signal.signal(signal.SIGINT, prev_handler)
        ui.end_stream()
        console.show_cursor(True)
        if had_success and not interrupted_exit:
            console.print("[dim]Saving session memory summary...[/dim]")
        try:
            agent.close(run_final_review=had_success and not interrupted_exit)
        except KeyboardInterrupt:
            pass
        console.print(f"[dim]Goodbye. Session ID: {agent.session_id}[/dim]")


def main() -> None:
    app()


if __name__ == "__main__":
    main()
