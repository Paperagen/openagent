# OpenAgent Website — Design Notes

## 1. Visual Direction
**Direction:** Nordic Instrument + Swiss Modernism 2.0 (`minimalism-and-swiss-style`, `swiss-modernism-2-0`, `dark-mode-oled` surface discipline, `micro-interactions`).

OpenAgent is a local-first terminal coding agent whose own TUI is built around the **Nordic Instrument** system (`nord` Polar Night slates, Frost cyan rails, Aurora green/amber mode signals, and quiet utility copy). Extending that exact visual world to the web makes the site and the terminal demo video feel like one coherent engineering instrument.

- **Hero & Marketing pages (`/`, `/features`, `/install`, `/contribute`):** High-contrast Polar Night slate canvas, structured hairline grids, left-aligned scannable typography, and the real 16:9 demo video (`demo-openagent.mp4`) anchored alongside the one-line `npx` command.
- **Reading pages (`/docs`, `/reference`, `/troubleshooting`):** Three-column documentation layout (`left section nav` / `68ch article measure` / `right On This Page TOC`) on desktop, collapsing cleanly to an accessible drawer/dropdown and single-column flow on mobile.

## 2. Color & Contrast
Grounded in OpenAgent's `nord` palette (`docs/DESIGN_SYSTEM.md`) and `ui-ux-pro-max` Developer Tool / Open Source palettes (`colors.csv` #81, #163, #181), avoiding pure `#000000` OLED smear and bright neon:

- **Canvas (`--background`):** `#11161F` (deep Polar Night slate, harmonized with `#14181F` in `demo-openagent.mp4`)
- **Elevated Surface (`--card`):** `#18202C` (Polar Night elevated panel)
- **Muted / Code Surface (`--muted`):** `#1F2937` (code headers, secondary panels, user turn blocks)
- **Primary Ink (`--foreground`):** `#ECEFF4` (Snow Storm, ~14.5:1 contrast on `#11161F`)
- **Muted Ink (`--muted-foreground`):** `#9FB0C7` (Frost-tinted slate, ~7.6:1 contrast on `#11161F`)
- **Primary Accent (`--primary`):** `#88C0D0` (Nord Frost cyan, `#11161F` foreground ~9.2:1 contrast)
- **Semantic Mode Signals:**
  - `BUILD` / Success: `#A3BE8C` (Aurora green)
  - `PLAN` / Caution: `#EBCB8B` (Aurora yellow)
  - `SHELL` / Copper: `#D08770` (Aurora orange)
  - Destructive / Error: `#E06C75` / `#BF616A` (Aurora red, high-contrast tuned)
- **Hairline Borders (`--border`):** `rgba(216, 222, 233, 0.12)`

## 3. Typography
From `ui-ux-pro-max` Pairing #9 (**Developer Mono + Sans**):

- **UI & Headings (`--font-sans`):** `IBM Plex Sans` (400, 500, 600, 700) — technical clarity without the overused `Inter` / `Space Grotesk` / `DM Sans` defaults.
- **Code, Flags, Paths & Shortcuts (`--font-mono`):** `JetBrains Mono` (400, 500, 600) — used strictly for commands, flags, config snippets, file paths, and `<kbd>` chips, never as decorative labels.
- **Measures & Scale:** Article prose capped at `65ch–72ch`, `16px` base body with `1.6` line-height, balanced multi-line display headings (`text-wrap: balance`), and tabular numerals (`tabular-nums`) for columns and limits.

## 4. Components & Architecture
- **Installed shadcn/ui (`base-nova`):** Reused `Button` (using Base UI's `render` prop with `next/link` so links stay semantic `<a>` elements), `Badge`, `Separator`, and `Accordion`.
- **Custom shared primitives (`components/site/`):**
  - `SiteHeader` + `MobileMenu` (keyboard-accessible drawer with focus return and Escape close)
  - `SiteFooter` (exact 3-column link structure from `docs/WEBSITE_PLAN.md`)
  - `CodeBlock` + `CopyButton` (correct shell label badge `bash`/`powershell`/`toml`, accessible copy confirmation)
  - `ModeSafetyPreview` (interactive `BUILD` / `PLAN` / `SHELL` mode switcher on `/` showing how OpenAgent's frame & permissions change)
  - `DocsShell` + `OnThisPageToc` (sticky section sidebar + right TOC on `/docs` and `/reference`)
- **Added dependencies:** None beyond what was already installed (`next`, `react`, `motion`, `@base-ui/react`, `lucide-react`, `tailwindcss`).

## 5. Motion Choices
- **Global Wrapper:** `<MotionConfig reducedMotion="user">` at the app shell so all `motion/react` transitions automatically respect `prefers-reduced-motion`.
- **Purposeful Motion Only:**
  - `layoutId` spring indicator on the interactive Mode preview tabs — answers user input directly.
  - Crisp `150ms–200ms` CSS transitions on interactive links, buttons, and copy-state feedback.
  - Hero `demo-openagent.mp4` plays real product footage with `muted`, `loop`, `playsInline`, `controls`, `preload="metadata"`, and `poster="/demo-poster.jpg"`.

## 6. What Was Rejected & Why
- **Cyberpunk / Matrix Green (`#00FF41` on `#000`):** Fatiguing on documentation pages and misaligned with OpenAgent's calm Nordic Instrument identity.
- **Aurora / Gradient Mesh / Glassmorphism / Gradient Text:** Adds visual noise and hurts contrast over dense config and reference tables.
- **Neubrutalism / Claymorphism / Bento-everything:** Uniform rounded card grids and toy-like shadows dilute trust in a safety-first coding tool.
- **Eyebrow labels above headings & `01/02/03` decorative numbers:** Cut per `impeccable` craft-floor rules; headings carry their own hierarchy.
- **Scattered `BlurFade` scroll animations & fake typing `Terminal` in the hero:** Replaced fake typing in the hero with the real `demo-openagent.mp4` video, and kept sections immediately visible with zero scroll-reveal opacity delays.
- **Motion MCP Server:** Not connected in the current Antigravity MCP runtime (configured only in `apps/website/.mcp.json`), so `motion/react` v15 APIs (`MotionConfig`, `motion`, `AnimatePresence`, `layoutId`) were verified directly from installed package types and `motion.dev/docs`.
