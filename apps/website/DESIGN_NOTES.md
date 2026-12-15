# OpenAgent Website — Design & Motion Notes

## 1. Visual Direction
**Direction:** **Architectural Instrument** — fusing OpenAgent's **Nordic Instrument** (`docs/DESIGN_SYSTEM.md`) palette with Awwwards-studied engineering precision (`cerebrium.ai` and `sstr.tech/en/`, inspected via `awwwards-mcp` and `rea` CDP):

- **Light / Dark Contrast Breaks:** Instead of monotonic dark boxes, the Home page alternates deep **Polar Night (`#0D121A` / `#11161F`)** architectural telemetry bands with crisp **Drafting Paper (`#F2F5F8` / `#FFFFFF`)** inspection bands.
- **Drafting Grid & Framing:** Hairline `1px` borders, subtle `24px` blueprint dot-grid surfaces on engineering bands, corner coordinate markers, and calibrated mode colors (`BUILD` `#A3BE8C` / `#15803D`, `PLAN` `#EBCB8B` / `#A16207`, `SHELL` `#D08770` / `#C2410C`).
- **Reading Pages (`/docs`, `/reference`, `/troubleshooting`):** Stay strictly in calm Polar Night dark with high contrast and zero distracting scroll choreography so documentation remains effortless to scan.

## 2. Reference Findings (Studied via `awwwards-mcp` + `rea`)
- **`cerebrium.ai` (SOTD + Dev Award, Astro + Three/WebGL + Lenis):** Demonstrated dark-to-light band contrast (`#101421` vs `#EEF2F5`), a `sticky` left capability rail paired with scrolling interactive UI vignettes on the right, and subtle blinking dot-matrix telemetry (`200ms`, `cubic-bezier(0.645, 0.045, 0.355, 1)`).
- **`sstr.tech/en/` (SOTD + Dev Award, Astro + GSAP ScrollTrigger + Lenis):** Demonstrated modular hairline grid cells, alternating `#18191B` dark telemetry vs `#EFF0F1` drafting paper, `expo.out` (`cubic-bezier(0.19, 1, 0.22, 1)`) / `power2.out` arrivals (`340ms–780ms`), and `//` technical markers.
- **`heronaiapp.com`:** Blocked by Cloudflare Turnstile (`HTTP 403` / "Verify you are human"), so no uninspected layout or motion claims were copied from it.

## 3. Typography & Color
- **Fonts:** `IBM Plex Sans` (`--font-sans`, weights 400–700) + `JetBrains Mono` (`--font-mono`, weights 400–600).
- **Dark Mode (`data-theme="dark"` — Raycast `getdesign.md/raycast/design-md`):** `--background: #07080a` obsidian canvas, `--surface-alt: #0d0d0d` lifted bands, `--surface-elevated: #101111`, `--card: #0d0d0d`, `--border: #242728`, `--foreground: #f4f4f6`, `--muted-foreground: #9c9c9d`, `--primary: #ffffff` (`#000000` ink on primary CTAs), `--link: #57c1ff`, mode accents `#59d499` / `#ffc533` / `#ff8f5c` / `#ff6161`.
- **Light Mode (`data-theme="light"` — Cursor `getdesign.md/cursor/design-md`):** `--background: #f7f7f4` warm cream canvas, `--surface-alt: #fafaf7`, `--surface-elevated: #efeee8`, `--card: #ffffff`, `--border: #e6e5e0`, `--foreground: #26251e`, `--muted-foreground: #5a5852`, `--primary: #d04200` (`#ffffff` ink on Cursor Orange CTAs), `--link: #d04200`, mode accents `#1f8a65` / `#9a6700` / `#d04200` / `#cf2d56`.
- **Embedded Terminal Chrome (`.terminal-dark`):** Scoped obsidian container (`#0d0d0d` / `#121212`) preserving authentic terminal legibility across both Light and Dark site modes.
- **Theme Switcher:** Scoped Uiverse switch (`Galahhad/strong-squid-82`, MIT) in `SiteHeader` syncing `data-theme`, `.dark`, `localStorage`, and an inline pre-paint init script without FOUC.

## 4. Motion Inventory (`motion/react` v15, `<MotionConfig reducedMotion="user">`)

| Element | Trigger | Properties | Duration & Easing | Notes |
|---|---|---|---|---|
| Top header scroll bar | `useScroll` + `useSpring` | `scaleX` | `stiffness: 140, damping: 28` | GPU-composited hairline progress |
| Hero headline, actions & video | Mount | `opacity`, `y` (14 -> 0) | `550ms`, `[0.16, 1, 0.3, 1]` | Stagger `60ms`, immediate readable fallback |
| Hero telemetry grid nodes | Ambient (in-view only) | `opacity`, `scale` | `2.4s–3.6s` cycle | Pauses offscreen & under `prefers-reduced-motion` |
| Hero video bezel | `useScroll` + `useTransform` | `scale` (1 -> 0.975), `y` | Scroll-scrubbed | Disabled when `useReducedMotion()` is true |
| Coding Loop sticky rail | `useInView` + click | `layoutId` indicator | `260ms`, `[0.16, 1, 0.3, 1]` | Syncs sticky rail with interactive stage vignettes |
| Diff / Memory / Theme tabs | Click / keyboard | `layoutId` pill + `AnimatePresence` | `200ms–240ms`, `easeOut` | Instant state legibility on dark & light bands |
| Provider filter grid | Click / keyboard | `layoutId` + `AnimatePresence` | `220ms`, `easeOut` | Filters Cloud / Gateways / Local cleanly |

## 5. Performance & Accessibility Guardrails
- No `blur` transitions, no layout-driving property animations (`width`, `height`, `top`, `left`), no invisible-until-scroll traps that break SEO or reduced-motion users.
- All interactive tabs and controls expose native `role="tablist"` / `role="tab"` / `aria-selected` or button semantics with `>= 44px` or `>= 36px` accessible hit targets and visible `:focus-visible` rings.
