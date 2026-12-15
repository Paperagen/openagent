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
- **Dark Surface Tokens:** `--background: #0d121a`, `--card: #141b26`, `--foreground: #eceff4`, `--muted-foreground: #9fb0c7`, `--primary: #88c0d0`.
- **Light Band Tokens (`surface-paper`):** `#f2f5f8` ground, `#ffffff` elevated panes, `#0f172a` ink, `#475569` muted ink, `#0369a1` frost primary, `#dcfce7`/`#15803d` & `#fee2e2`/`#b91c1c` diff tokens (per `docs/DESIGN_SYSTEM.md` Light Theme).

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
