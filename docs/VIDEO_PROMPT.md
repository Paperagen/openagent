# Video Recording Prompt for Antigravity

Copy the prompt below and give it to the Antigravity agent.

---

## Prompt

You are recording a short demo video of the OpenAgent CLI.

**Where to work**
- Working directory for the demo: `C:\Users\Anirudh\Desktop\Projects\OpenAgent`
- OpenAgent CLI location: `C:\Users\Anirudh\Desktop\Projects\OpenAgent_cli`
- Do NOT modify, commit, or push anything in either repository. Create only temporary demo files and the final video.

**What OpenAgent is**
OpenAgent is a terminal AI coding agent (TypeScript + React 19 + Ink 8). It reads and edits code, runs shell commands, keeps persistent memory (`USER.md`, `MEMORY.md`, per-project memory), saves sessions to SQLite with full-text search, supports providers via `/provider` (Gemini, Anthropic, OpenAI, Ollama, etc.), has BUILD and PLAN modes, approval prompts, shadow-git undo, subagents (`@explore`, `@plan`, `@general`), skills, and MCP.

**Step 1: Check the CLI works**
1. Find how to launch it: run `openagent --version`. If that command is not found, run `node "C:/Users/Anirudh/Desktop/Projects/OpenAgent_cli/dist/cli.js" --version`.
2. If neither works, build it: `cd "C:/Users/Anirudh/Desktop/Projects/OpenAgent_cli" && npm run build`, then use `node dist/cli.js`.
3. Check that an API key is set for the active provider. Read `~/.openagent/config.toml` to see the active provider and model. Look for the matching environment variable (for example `GEMINI_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`), or a `.env` file. Do not ask for a key; if a working provider is already configured, use it.
4. Keep all API keys, tokens, and credentials out of the video and out of your report.

**Step 2: Choose a recording method**
Use whichever tool you can run on this machine. Try in this order:
1. If a terminal recording tool is available (VHS / `vhs`, `asciinema` + `agg`, or the Freebuff `tui-vhs-audit` skill), use it. VHS is best because it gives clean output and a GIF or MP4.
2. If only `ffmpeg` and a screen capture tool are available, record the terminal window with `ffmpeg` (gdigrab on Windows) at 1280×720 or larger.
3. If no terminal recorder is available, run the demo commands in a real terminal and capture the output; report clearly that no video could be recorded and why.

Record at a readable terminal size (about 120×34, dark background, font size at least 14). Speak slowly enough that commands are visible. Add a short pause (about 1 to 2 seconds) after each step.

**Step 3: Record the demo (target: 60 to 120 seconds)**

Use a disposable demo directory, for example `C:\Users\Anirudh\Desktop\Projects\OpenAgent\.demo-video` (delete it at the end). Start from the demo folder or from the target project as noted.

Scene list:
1. **Launch** (5s): start OpenAgent in interactive TUI mode from the target folder. Show the startup header (Project, Model, Memory, MCP, Shadow-Git). Pause briefly.
2. **Ask a question** (10–15s): type `Explain this project structure.` or `List the main folders and what they do.` Show the agent reading files and streaming an answer.
3. **Read and search** (10s): type `Find where OpenAgent's memory files are defined.` Show tool rows and a clean answer.
4. **PLAN mode** (5s): press Tab to switch to PLAN mode. Show the mode indicator. Ask `What would you change to add a health check endpoint?` Show that it plans only, without edits.
5. **BUILD mode and an edit** (15–25s): press Tab back to BUILD. Make a small, safe change request in the disposable demo folder (for example `Create a file hello.txt with the text "Hello from OpenAgent"`). Show the diff preview and the approval prompt. Approve with yes.
6. **Undo** (5–10s): run `/undo`. Show the snapshot revert message. Then run `/timeline`. Show the turns/snapshots list.
7. **Slash commands** (10s): open `/help` briefly, close it. Run `/usage` or `/cost` to show token and cost summary. Run `/sessions` to show saved history.
8. **Memory** (5–10s): run `/memory view` to show the memory files. Optionally show `/provider` (do not reveal API keys; the wizard masks them).
9. **Exit** (5s): run `/exit`. Show the clean exit back to the shell.

If an API error, timeout, or missing key blocks a scene, do not fake the output. Skip the scene, continue with the rest, and note it in your report.

**Step 4: Save and verify**
1. Save the video to `C:\Users\Anirudh\Desktop\Projects\OpenAgent\demo-openagent.mp4` (or `.webm`/`.gif` if the tool only makes that; MP4 is preferred).
2. Check the file exists and has a non-zero size. Check the duration is 60 to 120 seconds. Open a few frames to confirm the terminal text is readable and no secrets are visible.
3. Delete the temporary demo folder and any temporary files you made, except the video.
4. Do not commit or push anything.

**Step 5: Report back**
Give a short report with:
- The video file path, duration, and resolution
- Which recording tool you used
- Which scenes were recorded and which were skipped, with the reason
- Any errors you saw from OpenAgent
- Any setup changes you had to make (for example building the CLI)

---

## Tips for the person sending this prompt

- Make sure a provider is set up before the recording so the agent can get real answers. Run `openagent` once and finish the first-run wizard, or set `GEMINI_API_KEY` in your shell.
- If the Antigravity agent can only work inside `C:\Users\Anirudh\Desktop\Projects\OpenAgent`, tell it the OpenAgent CLI is at `C:\Users\Anirudh\Desktop\Projects\OpenAgent_cli`. If needed, run `npm link` there once so the `openagent` command works from any folder.
- Replace the demo folder name if you want the video saved somewhere else.
