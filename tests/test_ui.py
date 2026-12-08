"""Tests for the redesigned TerminalUI, completer, diffs, grouping, themes, and approvals."""

from __future__ import annotations

import io
from pathlib import Path

from prompt_toolkit.completion import CompleteEvent
from prompt_toolkit.document import Document
from rich.console import Console

from openagent.config import Config
from openagent.safety import check_permission
from openagent.ui import SlashCompleter, TerminalUI, expand_prompt_references


def test_banner_diff_todo_and_tool_rendering(tmp_path: Path):
    buf = io.StringIO()
    console = Console(file=buf, force_terminal=False, width=90)
    ui = TerminalUI(console=console)
    cfg = Config(project_dir=tmp_path, cwd=tmp_path, model="gemini-3.5-flash-lite", mode="BUILD", approval="auto-edit")

    ui.print_banner(cfg, "20261207-demo", ["refactor"], 2)
    ui.show_tool_event(
        "end",
        "edit_file",
        {"path": "src/app.py"},
        "Edited src/app.py (1 replacement).",
        ("src/app.py", "--- a/src/app.py\n+++ b/src/app.py\n@@ -1 +1 @@\n-old\n+new\n"),
    )
    ui.show_diff("src/app.py", "--- a/src/app.py\n+++ b/src/app.py\n@@ -1 +1 @@\n-old\n+new\n")
    ui.show_todos([{"id": "1", "content": "Run pytest", "status": "completed"}, {"id": "2", "content": "Ship UI", "status": "in_progress"}])
    ui.finish_turn_footer("BUILD", "gemini-3.5-flash-lite", 1.2, 420, 0.0005)

    out = buf.getvalue()
    assert "v0.1.0" in out
    assert "/help" in out and "/init" in out and "Tab" in out
    assert "Edit(src/app.py)" in out and "+1 -1" in out
    assert "Diff: app.py" in out
    assert "Run pytest" in out and "Ship UI" in out
    assert "BUILD" in out and "1.2s" in out


def test_semantic_read_grouping_thinking_and_split_diff(tmp_path: Path):
    buf = io.StringIO()
    console = Console(file=buf, force_terminal=False, width=132)
    ui = TerminalUI(console=console, theme="nord")
    ui.start_turn(lambda: 100)
    ui.on_thinking("Inspecting configuration first.")
    ui.on_llm_wait()
    ui.show_tool_event("end", "read_file", {"path": "a.py"}, "File: a.py (lines 1-5 of 5)\n1: x = 1")
    ui.show_tool_event("end", "read_file", {"path": "b.py"}, "File: b.py (lines 1-5 of 5)\n1: y = 2")
    ui.show_tool_event("end", "grep", {"pattern": "hello"}, "a.py:1: hello")
    ui.end_stream()
    ui.show_diff("a.py", "--- a/a.py\n+++ b/a.py\n@@ -1 +1 @@\n-x = 1\n+x = 2\n")
    ui.show_expanded_outputs()

    out = buf.getvalue()
    assert "Thought: Inspecting configuration first." in out
    assert "Explored 2 files, 1 search" in out
    assert "Full Output: Grep(hello)" in out


def test_slash_and_at_mention_completer_and_paste_expansion(tmp_path: Path):
    (tmp_path / "src").mkdir()
    (tmp_path / "src" / "main.py").write_text("line1\nline2\nline3\n", encoding="utf-8")

    comp = SlashCompleter([("/custom", "Custom skill")], project_dir=tmp_path)
    slash_items = list(comp.get_completions(Document("/m"), CompleteEvent()))
    names = {c.text for c in slash_items}
    assert "/mode" in names and "/model" in names and "/memory" in names
    assert all(c.display_meta_text for c in slash_items)

    at_items = list(comp.get_completions(Document("check @main"), CompleteEvent()))
    at_texts = {c.text for c in at_items}
    assert "@src/main.py" in at_texts

    expanded = expand_prompt_references(
        "Review [Pasted ~3 lines #1] and @src/main.py#2-3",
        {"[Pasted ~3 lines #1]": "def f():\n    pass\n    return 1"},
        tmp_path,
    )
    assert "def f():" in expanded
    assert '<attached_file path="src/main.py#L2-L3">' in expanded
    assert "line2" in expanded and "line3" in expanded and "line1" not in expanded


def test_no_color_and_ascii_fallback(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("NO_COLOR", "1")
    buf = io.StringIO()
    console = Console(file=buf, force_terminal=False, no_color=True, width=80)
    ui = TerminalUI(console=console)
    assert ui.no_color
    ui.show_todos([{"id": "1", "content": "Check NO_COLOR", "status": "completed"}])
    out = buf.getvalue()
    assert "\x1b[" not in out
    assert "Check NO_COLOR" in out


def test_session_always_project_and_reject_feedback(tmp_path: Path, monkeypatch):
    buf = io.StringIO()
    console = Console(file=buf, force_terminal=False, width=90)
    ui = TerminalUI(console=console)
    monkeypatch.setattr(console, "input", lambda _prompt="": "a")

    session_always: set[str] = set()
    ok1, _ = check_permission("edit_file", {"path": "a.py"}, mode="BUILD", approval="suggest", confirm_fn=ui.confirm, session_always=session_always)
    assert ok1 and "edit_file" in session_always

    monkeypatch.setattr(console, "input", lambda _prompt="": "n")
    ok2, _ = check_permission("edit_file", {"path": "b.py"}, mode="BUILD", approval="suggest", confirm_fn=ui.confirm, session_always=session_always)
    assert ok2
    assert "Approval Required" in buf.getvalue()

    # Test reject with feedback ("r") + diff preview rendering inside confirm
    inputs = iter(["r", "use pathlib instead"])
    monkeypatch.setattr(console, "input", lambda _prompt="": next(inputs))
    ok3, reason = check_permission(
        "write_file",
        {"path": "c.py"},
        mode="BUILD",
        approval="suggest",
        confirm_fn=ui.confirm,
        diff_preview=("c.py", "--- a/c.py\n+++ b/c.py\n@@ -0,0 +1 @@\n+x = 1\n"),
    )
    assert not ok3 and "use pathlib instead" in reason
    assert "Preview Diff: c.py" in buf.getvalue()


def test_design_system_tokens_compact_diffs_and_narrow_banner(tmp_path: Path, monkeypatch):
    from openagent.ui import resolve_theme
    from openagent.ui.composer import MODE_VARIANTS
    from openagent.ui.diff_view import build_diff_panel
    from openagent.ui.tokens import middle_truncate

    # Semantic tokens cover all three themes cleanly with accessible light syntax colors
    dark = resolve_theme("dark")
    light = resolve_theme("light")
    nord = resolve_theme("nord")
    assert dark.diff_add_bg != light.diff_add_bg != nord.diff_add_bg
    assert light.syntax_string == "#9a3412"
    assert set(MODE_VARIANTS) == {"BUILD", "PLAN", "SHELL"}

    # Pygments lexer trailing newline must not double-space unified diff rows
    buf = io.StringIO()
    console = Console(file=buf, force_terminal=True, color_system="truecolor", width=90)
    panel = build_diff_panel(
        "app.py",
        "--- a/app.py\n+++ b/app.py\n@@ -1,2 +1,2 @@\n def greet():\n-    return 'hi'\n+    return 'hello'\n",
        dark,
        console_width=90,
    )
    console.print(panel)
    diff_lines = [ln for ln in buf.getvalue().splitlines() if "return" in ln or "greet" in ln]
    assert len(diff_lines) == 3
    # Ensure no empty box row separates line 1 and line 2
    plain_buf = io.StringIO()
    plain_console = Console(file=plain_buf, force_terminal=False, width=90)
    plain_console.print(panel)
    rendered_rows = [ln.strip() for ln in plain_buf.getvalue().splitlines()]
    assert not any(a.startswith("│") and a.strip("│ ").strip() == "" for a in rendered_rows[1:-1])

    # Narrow terminal (<64 cols) uses compact wordmark and middle-truncates long folder paths
    deep = tmp_path / "very_long_segment_alpha" / "very_long_segment_beta" / "proj_name"
    deep.mkdir(parents=True)
    narrow_buf = io.StringIO()
    narrow_ui = TerminalUI(console=Console(file=narrow_buf, force_terminal=False, width=56))
    narrow_ui.print_banner(Config(project_dir=deep, cwd=deep), "20261208-narrow", [], 0)
    narrow_out = narrow_buf.getvalue()
    assert "OpenAgent" in narrow_out
    assert "___" not in narrow_out  # Compact wordmark instead of wide ASCII art
    assert "..." in middle_truncate(str(deep), 36)

