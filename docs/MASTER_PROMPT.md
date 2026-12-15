# Master Prompt for Antigravity — OpenAgent Website

Everything is installed and ready. Copy the prompt below and give it to the Antigravity agent in `C:\Users\Anirudh\Desktop\Projects\OpenAgent_cli`.

---

## Prompt

You are the designer and builder of the OpenAgent website. You make every design decision yourself: the visual direction, layout, type, color, components, and motion. This prompt does not give you a style. Your job is to study the skills and the libraries first, then choose only the best pieces and build the site with them.

Follow the steps in order. Do not skip a step.

**Where to work**
- Repo: `C:\Users\Anirudh\Desktop\Projects\OpenAgent_cli`
- Site folder: `C:\Users\Anirudh\Desktop\Projects\OpenAgent_cli\apps\website`
- Run site commands in `apps/website`. From the repo root you can also use `npm run dev:website`, `npm run build:website`, and `npm run lint:website`.
- Do NOT change the CLI code in `src/`, `tests/`, `scripts/`, or `dist/`.
- Do NOT commit or push anything.

**What OpenAgent is**
OpenAgent is an open-source terminal AI coding agent (TypeScript + React 19 + Ink 8). It reads, edits, and runs code. It keeps persistent memory and saves sessions to SQLite. It supports many providers. It has BUILD and PLAN modes, approval prompts, shadow-git undo, subagents, skills, and MCP. The visitors are developers. They want to understand the product fast and install it.

### Step 1: Read the product and the plan

Read these files first:
1. `docs/WEBSITE_PLAN.md` — the site map: 7 pages, their sections, and the copy for each. This is the content source of truth.
2. `README.md` and `package.json` — product facts, commands, and install methods.
3. `docs/` — skim the other docs for product facts you need. Do not invent facts.

The plan gives the pages and the copy. It does not give the visual design. The visual design is yours.

### Step 2: Load and study the design skills

Read each of these skills in full before you design anything:
1. `.agents/skills/frontend-design/SKILL.md` — visual design craft.
2. `.agents/skills/impeccable/SKILL.md` — design review, polish, and refinement. Use its critique and polish workflow on your own work.
3. `ui-ux-pro-max` — installed as a global skill. Load it and read its `SKILL.md`. It has a local data set you can search:
   - 80 styles (51 active)
   - 194 product palettes
   - 74 font pairings
   - 141 UX guidelines
   - 105 icons
   - 20 animation presets
   - 25 chart types
   - 23 technology stacks
   Use its search tool (`scripts/search.py`, for example `--domain style`, `--domain color`, `--domain typography`, `--domain ux`, `--stack nextjs`) and its `--design-system` mode. Run it from the skill folder with Python. If Python is not found, try `python3`, then `py -3`.
4. `.agents/skills/motion/SKILL.md` — the Motion entry skill. If the Motion MCP server is connected, use it to read the Motion skill list and the skills that fit. If it is not connected, say so and read the Motion docs for `motion/react` instead.
5. `.agents/skills/vercel-react-best-practices/SKILL.md` and `.agents/skills/vercel-composition-patterns/SKILL.md` — use them while you write React code.

You may also use the other skills Antigravity loads, if they fit the work.

### Step 3: Explore everything, then choose only the best

Do this exploration before you decide anything:

**Design styles**
- Go through all the styles in `ui-ux-pro-max`. Read each style's description, best use, and avoid list.
- Also check the active product palettes, font pairings, and UX rules.
- See how each style fits a developer tool website for a terminal coding agent.

**Components**
- List every component in the installed UI libraries:
  - shadcn/ui: `components/ui/` in the site, then the full list at the shadcn/ui docs.
  - Magic UI: the full list at its components docs. The site already has `blur-fade` and `terminal`. Add more from the Magic UI registry only if they earn their place.
- View the component examples and see how each one looks and behaves.

**Motion**
- Study all the motion options you can use: the Motion skill list (through the MCP server, if connected), `motion/react` features, and the animated components in Magic UI.
- Know the cost of each one: bundle size, accessibility, reduced-motion support, and whether it helps the reader or only decorates.

**Then choose**
- Pick one design direction and a small, deliberate set of styles, palettes, font pairings, components, and motion.
- Pick only pieces that fit the OpenAgent product and its developer audience.
- Reject anything that makes the site look like a generic AI-generated template.
- Write your decisions in `apps/website/DESIGN_NOTES.md`: the direction, why it fits OpenAgent, the color and type choices, the components you chose, the motion you chose, and what you rejected and why. Keep it short.

### Step 4: Build the website

The scaffold is already set up. Do not redo it. Confirm it is there, then use it.

**What is already installed in `apps/website`**
- Next.js 16.5.1 (App Router, TypeScript, Turbopack), React 19.3.1, Tailwind CSS 4.3.3
- shadcn/ui 4.24.1 (`components.json`, style `base-nova`, icon library `lucide`). `components/ui/` has: `button`, `card`, `badge`, `separator`, `accordion`, `blur-fade`, `terminal`.
- Motion 15.0.3 (`motion`), plus the `/motion` skill and the `motion` MCP server in `.agents/mcp_config.json` (`https://mcp.motion.dev`)
- Magic UI components (MIT)
- `lucide-react` icons
- Add more shadcn/ui components with `npx shadcn@latest add <name>`. Add more Magic UI components with `npx shadcn@latest add "https://magicui.design/r/<name>.json"`. Add other free libraries only if you need them, and say why in the report and in `DESIGN_NOTES.md`.

**What to build**
1. **Theme:** Put your chosen tokens (color, type, spacing, radii, shadows) into `app/globals.css` and the fonts into `app/layout.tsx`. Set the page metadata. Replace the placeholder `app/page.tsx`.
2. **Shared layout:** Build the header, footer, mobile menu, copy button for command blocks, and the base pieces (section wrapper, card, code block, callout, table of contents). Build them once and reuse them.
3. **The 7 pages:** Build exactly these routes, with the sections and copy from `docs/WEBSITE_PLAN.md`:

| Route | Page |
|---|---|
| `/` | Home |
| `/features` | Features |
| `/install` | Install |
| `/docs` | Docs hub |
| `/reference` | Reference |
| `/troubleshooting` | Troubleshooting |
| `/contribute` | Contribute |

4. **Motion:** Add motion where it helps. Respect `prefers-reduced-motion`. Keep the main content usable without motion.

**Content rules**
- Use the copy from the plan. Use simple English. Use short sentences and the active voice.
- Use correct shell labels, for example `bash`, `powershell`, `cmd`.
- Use placeholder API keys only, for example `YOUR_API_KEY`. Never use real keys.
- Do not claim that live remote calls were verified. Say only what the docs say.
- Do not invent commands, flags, or features.
- **Demo video:** put the demo video in the Home hero. The file is at `apps/website/public/demo-openagent.mp4`. Use a `<video>` element with `muted`, `loop`, `playsInline`, `preload="metadata"`, and a poster if you make one. If the file is missing, show a styled placeholder and tell the user in your report.
- **Docs pages:** the Docs and Reference pages need a sidebar, the article, and a table of contents. They must be easy to scan on mobile.

**Quality bar**
- The site must not look like a generic AI-generated template. The design is yours, so make choices with reason.
- Follow the skills you loaded, especially their accessibility, contrast, focus, keyboard, responsive, and polish rules.
- Every link, button, and menu item must work from the keyboard and show a clear focus state.
- Follow the UX rules from `ui-ux-pro-max` that fit a documentation and marketing site.

### Step 5: Verify with `/browser`

1. Start the dev server on `127.0.0.1` (port 3000 or the next free port) from `apps/website`. Open it with `/browser`.
2. Check every route at **1440 px** wide and at **390 px** wide.
3. On each page and width, check:
   - No horizontal scrolling.
   - No text overlap or clipped text.
   - The mobile menu opens and closes, and works from the keyboard.
   - The copy button works on a command block.
   - The demo video loads on the Home page, or the placeholder shows.
   - The browser console has no errors.
   - Links between pages work.
4. Test keyboard focus with Tab on the Home page and on the Install page.
5. Run a Lighthouse check on `/` at mobile width. Fix clear problems in contrast, labels, layout, or performance.
6. Run a self-review with `impeccable` on your pages. Fix what it finds.
7. Fix what you find. Re-check the page you changed.

### Step 6: Check the build

Run `npm run lint` and `npm run build` in `apps/website`. Fix any error until both pass. Do not hide errors or skip checks.
Then run `npm run typecheck` in the repo root. If it reports errors in `tests/*` that you did not touch, report them and do not change files outside `apps/website`.

### Step 7: Report back

Give a short report:
- Your design direction, and why it fits OpenAgent
- The styles, palettes, font pairings, components, and motion you chose, and what you rejected
- The files you created or changed
- Each page and both widths you checked, and the result
- Lighthouse score for `/` on mobile
- If the Motion MCP server was connected, and how you used it
- Any build error, lint error, or console error that is still open
- Any part of the plan you could not build, and why

---

## Tips for the person sending this prompt

- Open Antigravity in `C:\Users\Anirudh\Desktop\Projects\OpenAgent_cli`. It then sees `.agents/skills` and `.agents/mcp_config.json`.
- Everything is installed. Antigravity does not need to run installs.
- The prompt gives no visual direction on purpose. Antigravity studies the design skills, the full style list, the component libraries, and the motion options, then chooses.
- Put the demo video at `apps/website/public/demo-openagent.mp4` before you send the prompt. If it is missing, Antigravity shows a placeholder.
- The Motion MCP server is set in `.agents/mcp_config.json` as `motion` → `https://mcp.motion.dev`. If Antigravity does not connect it, enable `motion` in its MCP settings. The site still works without it.
- The `/browser` feature in Antigravity needs a personal Google account and version 2.30.0 or later. It does not work in business or enterprise accounts.
- After the site is built, review `apps/website/DESIGN_NOTES.md` to see what Antigravity chose and why.
