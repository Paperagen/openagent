"""Configuration loading, project hashing, and first-run setup."""

from __future__ import annotations

import hashlib
import json
import os
import sys
import tomllib
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any

DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite"
_DEBUG_ENABLED = False


def set_debug(enabled: bool) -> None:
    global _DEBUG_ENABLED
    _DEBUG_ENABLED = bool(enabled)


def is_debug() -> bool:
    env_val = os.environ.get("OPENAGENT_DEBUG", "").strip().lower()
    return _DEBUG_ENABLED or env_val in ("1", "true", "yes", "on")


def debug_log(message: str) -> None:
    """Print debug diagnostics to stderr when --debug or OPENAGENT_DEBUG=1 is set."""
    if not is_debug():
        return
    ts = datetime.now().strftime("%H:%M:%S.%f")[:-3]
    sys.stderr.write(f"[DEBUG {ts}] {message}\n")
    sys.stderr.flush()


def get_home() -> Path:
    """Return OpenAgent home directory (default ~/.openagent)."""
    return Path(os.environ.get("OPENAGENT_HOME", str(Path.home() / ".openagent"))).expanduser()


def find_project_root(cwd: Path | None = None) -> Path:
    """Walk up from cwd to find the git root, or fall back to cwd."""
    start = (cwd or Path.cwd()).resolve()
    for candidate in (start, *start.parents):
        if (candidate / ".git").exists():
            return candidate
    return start


def project_hash(project_dir: Path) -> str:
    """Short stable hash identifying a project directory."""
    normalized = str(project_dir.resolve()).lower() if os.name == "nt" else str(project_dir.resolve())
    return hashlib.sha256(normalized.encode("utf-8")).hexdigest()[:12]


def project_permissions_path(project_dir: Path) -> Path:
    return get_home() / "projects" / project_hash(project_dir) / "permissions.json"


def load_project_permissions(project_dir: Path) -> dict[str, str]:
    p = project_permissions_path(project_dir)
    if not p.is_file():
        return {}
    try:
        raw = json.loads(p.read_text(encoding="utf-8"))
        if isinstance(raw, dict):
            return {str(k).strip().lower(): str(v).strip().lower() for k, v in raw.items() if isinstance(v, str)}
    except (OSError, json.JSONDecodeError):
        pass
    return {}


def save_project_permission(project_dir: Path, rule_key: str, decision: str) -> Path:
    """Persist a per-project permission rule ('allow', 'ask', 'deny') cleanly."""
    p = project_permissions_path(project_dir)
    p.parent.mkdir(parents=True, exist_ok=True)
    existing = load_project_permissions(project_dir)
    existing[rule_key.strip().lower()] = decision.strip().lower()
    p.write_text(json.dumps(existing, indent=2) + "\n", encoding="utf-8")
    return p


def reset_project_permissions(project_dir: Path) -> None:
    p = project_permissions_path(project_dir)
    if p.is_file():
        p.unlink()


def _deep_merge(base: dict[str, Any], overlay: dict[str, Any]) -> dict[str, Any]:
    out = dict(base)
    for k, v in overlay.items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = _deep_merge(out[k], v)
        else:
            out[k] = v
    return out


def _load_dotenv(path: Path) -> None:
    if not path.is_file():
        return
    try:
        for raw in path.read_text(encoding="utf-8").splitlines():
            line = raw.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, val = line.split("=", 1)
            key = key.strip()
            val = val.strip().strip('"').strip("'")
            if key and key not in os.environ and not val.startswith("your-"):
                os.environ[key] = val
    except OSError:
        pass


@dataclass
class Config:
    provider: str = "gemini"
    model: str = DEFAULT_GEMINI_MODEL
    review_model: str = ""
    api_key: str = ""
    key_source: str = "none"
    base_url: str = ""
    mode: str = "BUILD"
    approval: str = "auto-edit"
    max_iterations: int = 30
    context_limit: int = 128_000
    compact_threshold: float = 0.80
    theme: str = "dark"
    reasoning: str = "summary"
    project_dir: Path = field(default_factory=find_project_root)
    cwd: Path = field(default_factory=Path.cwd)
    mcp_servers: dict[str, dict[str, Any]] = field(default_factory=dict)
    hooks: dict[str, list[str]] = field(default_factory=dict)
    permissions: dict[str, str] = field(default_factory=dict)
    lsp: dict[str, str] = field(default_factory=dict)
    agents: dict[str, dict[str, Any]] = field(default_factory=dict)

    @property
    def home(self) -> Path:
        return get_home()

    @property
    def proj_hash(self) -> str:
        return project_hash(self.project_dir)

    @property
    def effective_review_model(self) -> str:
        return self.review_model or self.model


def load_config(cwd: Path | None = None) -> Config:
    """Load global + project TOML config and environment overrides."""
    cur = (cwd or Path.cwd()).resolve()
    proj = find_project_root(cur)
    home = get_home()

    # Load .env files without overwriting existing env vars.
    _load_dotenv(home / ".env")
    _load_dotenv(proj / ".env")
    if cur != proj:
        _load_dotenv(cur / ".env")

    data: dict[str, Any] = {}
    loaded_files: list[str] = []
    for cfg_path in (home / "config.toml", proj / ".openagent" / "config.toml"):
        if cfg_path.is_file():
            with cfg_path.open("rb") as f:
                data = _deep_merge(data, tomllib.load(f))
            loaded_files.append(str(cfg_path))

    provider = os.environ.get("OPENAGENT_PROVIDER") or data.get("provider", "gemini")
    model = os.environ.get("OPENAGENT_MODEL") or data.get("model", DEFAULT_GEMINI_MODEL)
    base_url = os.environ.get("OPENAGENT_BASE_URL") or data.get("base_url", "")
    theme = (os.environ.get("OPENAGENT_THEME") or str(data.get("theme", "dark"))).lower()
    reasoning = str(data.get("reasoning", "summary")).lower()

    api_key = data.get("api_key", "")
    key_source = "config.toml" if api_key else "none"
    if provider == "gemini":
        if os.environ.get("GEMINI_API_KEY"):
            api_key = os.environ["GEMINI_API_KEY"]
            key_source = "env:GEMINI_API_KEY"
        elif os.environ.get("GOOGLE_API_KEY"):
            api_key = os.environ["GOOGLE_API_KEY"]
            key_source = "env:GOOGLE_API_KEY"
    else:
        if os.environ.get("OPENAI_API_KEY"):
            api_key = os.environ["OPENAI_API_KEY"]
            key_source = "env:OPENAI_API_KEY"
        elif os.environ.get("OPENROUTER_API_KEY"):
            api_key = os.environ["OPENROUTER_API_KEY"]
            key_source = "env:OPENROUTER_API_KEY"

    raw_perms = data.get("permissions", {})
    perms = {str(k).strip().lower(): str(v).strip().lower() for k, v in raw_perms.items() if isinstance(v, str)}
    perms.update(load_project_permissions(proj))
    raw_lsp = data.get("lsp", {})
    lsp_cfg = {str(k).strip().lower(): str(v).strip() for k, v in raw_lsp.items() if isinstance(v, str)}
    raw_agents = data.get("agents", {})
    agents_cfg = {str(k).strip().lower(): dict(v) for k, v in raw_agents.items() if isinstance(v, dict)}

    debug_log(
        f"Config loaded: files={loaded_files or ['none']} provider={provider} model={model} "
        f"theme={theme} key={'found' if api_key else 'missing'} (source={key_source})"
    )

    return Config(
        provider=provider,
        model=model,
        review_model=data.get("review_model", ""),
        api_key=api_key,
        key_source=key_source,
        base_url=base_url,
        mode=str(data.get("mode", "BUILD")).upper(),
        approval=str(data.get("approval", "auto-edit")).lower(),
        max_iterations=int(data.get("max_iterations", 30)),
        context_limit=int(data.get("context_limit", 128_000)),
        compact_threshold=float(data.get("compact_threshold", 0.80)),
        theme=theme,
        reasoning=reasoning,
        project_dir=proj,
        cwd=cur,
        mcp_servers=dict(data.get("mcp_servers", {})),
        hooks={k: list(v) for k, v in data.get("hooks", {}).items() if isinstance(v, list)},
        permissions=perms,
        lsp=lsp_cfg,
        agents=agents_cfg,
    )


def save_global_config(provider: str, model: str, api_key: str = "", base_url: str = "", approval: str = "auto-edit") -> Path:
    """Write ~/.openagent/config.toml safely without storing empty optional fields."""
    home = get_home()
    home.mkdir(parents=True, exist_ok=True)
    cfg_path = home / "config.toml"

    lines = [
        f'provider = "{provider}"',
        f'model = "{model}"',
        f'approval = "{approval}"',
    ]
    if base_url:
        lines.append(f'base_url = "{base_url}"')
    # Never write secrets to config.toml unless user explicitly pasted one during wizard.
    if api_key:
        lines.append(f'api_key = "{api_key}"')
    lines.append("")

    cfg_path.write_text("\n".join(lines), encoding="utf-8")
    if os.name != "nt":
        os.chmod(cfg_path, 0o600)
    return cfg_path


def run_first_run_setup(cfg: Config, console: Any) -> Config:
    """Interactive first-run setup when no API key is configured."""
    home = get_home()
    cfg_path = home / "config.toml"
    if cfg.api_key or (cfg.provider == "openai" and cfg.base_url):
        return cfg
    if cfg_path.is_file() and cfg.provider != "gemini":
        return cfg

    console.print("\n[bold cyan]Welcome to OpenAgent![/bold cyan] Let's finish quick setup.\n")
    console.print("Choose your AI provider:")
    console.print("  [bold]1.[/bold] Google Gemini (default, free tier available)")
    console.print("     Get a key at: [link=https://aistudio.google.com/apikey]https://aistudio.google.com/apikey[/link]")
    console.print("  [bold]2.[/bold] OpenAI-compatible (OpenRouter, Ollama, OpenAI, LM Studio)")

    choice = console.input("\nSelect [1/2] (default 1): ").strip() or "1"
    if choice == "2":
        base_url = console.input("Base URL (e.g. http://localhost:11434/v1 for Ollama, or https://openrouter.ai/api/v1): ").strip()
        model = console.input("Model name (e.g. qwen2.5-coder:14b or gpt-4o): ").strip() or "gpt-4o"
        api_key = console.input("API key (leave blank for local Ollama): ").strip() or "ollama"
        save_global_config("openai", model, api_key=api_key, base_url=base_url)
        cfg.provider, cfg.model, cfg.api_key, cfg.base_url = "openai", model, api_key, base_url
        console.print(f"[green]Saved configuration to {cfg_path}[/green]\n")
        return cfg

    console.print("\nTo get a Gemini API key:")
    console.print("  1. Visit [underline]https://aistudio.google.com/apikey[/underline]")
    console.print("  2. Click 'Create API key' and copy it")
    console.print("  3. Tip: You can also set GEMINI_API_KEY in your environment or .env file.\n")
    api_key = console.input("Paste your GEMINI_API_KEY (or press Enter to skip for now): ").strip()
    if api_key:
        save_global_config("gemini", cfg.model, api_key=api_key)
        cfg.api_key = api_key
        console.print(f"[green]Saved configuration to {cfg_path}[/green]\n")
    else:
        console.print("[yellow]Skipped API key setup. Set GEMINI_API_KEY before sending prompts.[/yellow]\n")
    return cfg
