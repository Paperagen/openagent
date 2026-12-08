"""Lightweight LSP / static diagnostics runner fed back after file edits."""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

from openagent.config import Config, debug_log

DEFAULT_LSP_TIMEOUT = 8.0


def _python_syntax_check(path: Path) -> list[str]:
    try:
        src = path.read_text(encoding="utf-8", errors="replace")
        compile(src, str(path), "exec")
        return []
    except SyntaxError as exc:
        return [f"line {exc.lineno or 1}: SyntaxError: {exc.msg}"]
    except OSError:
        return []


def _run_pyright(path: Path, project_dir: Path) -> list[str]:
    exe = shutil.which("pyright")
    if not exe:
        return []
    try:
        proc = subprocess.run(
            [exe, "--outputjson", str(path)],
            cwd=str(project_dir),
            capture_output=True,
            text=True,
            timeout=DEFAULT_LSP_TIMEOUT,
        )
        data = json.loads(proc.stdout or "{}")
        out: list[str] = []
        for d in (data.get("generalDiagnostics") or [])[:10]:
            sev = str(d.get("severity", "error"))
            rng = (d.get("range") or {}).get("start") or {}
            line = int(rng.get("line", 0)) + 1
            msg = str(d.get("message", "")).splitlines()[0]
            out.append(f"{sev} line {line}: {msg}")
        return out
    except Exception as exc:
        debug_log(f"pyright diagnostic skipped: {exc}")
        return []


def _run_ruff(path: Path, project_dir: Path) -> list[str]:
    exe = shutil.which("ruff")
    if not exe:
        return []
    try:
        proc = subprocess.run(
            [exe, "check", "--output-format", "concise", "--quiet", str(path)],
            cwd=str(project_dir),
            capture_output=True,
            text=True,
            timeout=DEFAULT_LSP_TIMEOUT,
        )
        lines = [ln.strip() for ln in proc.stdout.splitlines() if ln.strip()]
        return lines[:10]
    except Exception:
        return []


def _run_custom(cmd_template: str, path: Path, project_dir: Path) -> list[str]:
    cmd = cmd_template.replace("{file}", f'"{path}"') if "{file}" in cmd_template else f'{cmd_template} "{path}"'
    try:
        proc = subprocess.run(
            cmd,
            shell=True,
            cwd=str(project_dir),
            capture_output=True,
            text=True,
            timeout=DEFAULT_LSP_TIMEOUT,
        )
        if proc.returncode == 0 and not proc.stdout.strip():
            return []
        lines = [ln.strip() for ln in (proc.stdout + "\n" + proc.stderr).splitlines() if ln.strip()]
        return lines[:10]
    except Exception as exc:
        debug_log(f"Custom LSP '{cmd}' skipped: {exc}")
        return []


def collect_diagnostics(path: Path, cfg: Config) -> str:
    """Return formatted LSP / syntax diagnostics for an edited file, or empty string."""
    if os.environ.get("OPENAGENT_DISABLE_LSP", "").strip() in ("1", "true", "yes"):
        return ""
    if str(cfg.lsp.get("enabled", "true")).lower() in ("false", "0", "no"):
        return ""

    ext = path.suffix.lower()
    diags: list[str] = []

    if ext in cfg.lsp:
        diags = _run_custom(cfg.lsp[ext], path, cfg.project_dir)
    elif ext == ".py":
        diags = _python_syntax_check(path)
        if not diags:
            ruff_diags = _run_ruff(path, cfg.project_dir)
            pyright_diags = _run_pyright(path, cfg.project_dir)
            diags = (ruff_diags + pyright_diags)[:10]

    if not diags:
        return ""
    return "\n[LSP diagnostics]:\n" + "\n".join(f"- {d}" for d in diags[:10])
