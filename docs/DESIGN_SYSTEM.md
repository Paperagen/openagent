# OpenAgent Terminal Design System

This specification defines the visual identity, semantic token architecture, component composition model, and critique-verified polish rules for **OpenAgent** (`Rich` + `prompt_toolkit` in Python today, structured for direct 1:1 portability to TypeScript + **React/Ink**).

---

## 1. Aesthetic Direction (`/frontend-design`)

**Concept: "The Scrollback Instrument"**

OpenAgent is a local-first engineering workbench, not a chat toy or SaaS dashboard. Its interface obeys terminal scrollback as a durable, scannable record of engineering work:

1. **Content Owns the Canvas, Chrome Frames Action Only**: Transcript prose, Markdown answers, and grouped exploration steps flow cleanly in scrollback without repetitive card boxes. Rounded frames are reserved exclusively for **actionable or high-stakes boundaries**: the startup summary, the composer prompt box, syntax diffs, approval gates, todo checklists, and modal pickers.
2. **One Signature Anchor — Mode-Tinted Instrument Frame**: Switching between **BUILD**, **PLAN**, and **SHELL (`!`)** visibly changes the prompt box frame and bottom status indicator simultaneously (`Emerald` for BUILD execution, `Amber` for read-only PLAN, `Copper` for direct SHELL execution).
3. **Typography & Measure in Monospace Grids**: Prose/tips and key-value rows align cleanly along 2-space indents and columnar tables; long filesystem paths truncate cleanly in the middle (`...\project\file.py`) rather than wrapping awkwardly across box edges.
4. **Quiet Utility Copy**: Active verbs everywhere (`Reading config.py...`, `Running tests...`, `Allow edit (app.py)?`), exact recovery guidance on errors, zero decorative slogans or filler.

---

## 2. Responsive Breakpoints & Layout Grid

Every bordered surface queries `shutil.get_terminal_size()` at render time cleanly across three tiers:

| Tier | Terminal Width | Banner Art | Composer Label | Diff Layout | Status Bar Hints |
|---|---|---|---|---|---|
| **Compact** | `< 72` cols | Compact wordmark `OpenAgent` | `OpenAgent` / `PLAN` / `SHELL` | Unified line-numbered | Essential mode + model + tokens |
| **Standard** | `72 – 120` cols | Full ASCII block art | Standard hint label | Unified line-numbered | Mode + model + tok/cost + proj + `Tab · ^P · !` |
| **Wide** | `> 120` cols | Full ASCII block art | Full hint label | Side-by-side Split Diff | Full status + full hints |

### Spacing Scale (Character Cells)
- **Tight (`1–2` cells)**: Icon-to-label (`● Explored`), gutter line numbers (`  12 + `), prompt padding.
- **Standard (`1` blank line)**: Between assistant turns, diff panels, and composer dock.
- **Generous (`2+` cells)**: Horizontal panel inner padding `(1, 2)` on banner and major overlays.

---

## 3. Semantic Color Token System (`/ui-ux-pro-max`)

Components **never** reference raw hex values or ANSI color names directly. Every component consumes `ThemeTokens` + `GlyphSet` resolved from active theme (`dark`, `light`, `nord`) or `NO_COLOR`.

Palette foundations come from `ui-ux-pro-max` developer-tool & accessible light/dark palettes, tuned for **>= 4.5:1 readability contrast** (including syntax highlighting on diff row backgrounds!).

### Dark Theme (`dark` — Default)

| Semantic Token | Value | Role |
|---|---|---|
| `brand_primary` | `#38BDF8` (`cyan`) | Spinner, active prompt border (`BUILD`), command highlights |
| `brand_accent` | `#0284C7` | Active picker selection background |
| `surface_toolbar` | `bg:#0F172A #CBD5E1` | Bottom status bar background & text |
| `surface_menu` | `bg:#1E293B #E2E8F0` | Autocomplete dropdown surface |
| `surface_menu_cur` | `bg:#0284C7 #FFFFFF bold` | Active completion row |
| `text_primary` | `#F8FAFC` (terminal default) | Primary body text & answers |
| `text_muted` | `#94A3B8` (`dim`) | Metadata, turn footers, inactive todos |
| `mode_build` | `#22C55E` (`green`) | `BUILD` badge & border status |
| `mode_plan` | `#EAB308` (`yellow`) | `PLAN` read-only border & badge |
| `mode_shell` | `#F97316` (`#f59e0b`) | `!` shell mode frame & indicator |
| `state_success` | `#22C55E` | Checkmarks, added counts, completed todos |
| `state_warning` | `#EAB308` | Approvals, in-progress todos, retry notices |
| `state_error` | `#EF4444` (`bold red`) | Errors, denied actions, removed counts |
| `diff_add_fg` / `bg` | `bold #4ADE80` / `on #052E16` | Added diff gutter & tint |
| `diff_del_fg` / `bg` | `bold #F87171` / `on #450A0A` | Removed diff gutter & tint |
| `syntax_keyword/func/string` | `#C084FC` / `bold #38BDF8` / `#FACC15` | High-contrast syntax tokens on `#052E16` / `#450A0A` |
| `code_theme` | `monokai` | Rich Markdown code blocks |

### Light Theme (`light`)

*(Tuned specifically so diff syntax tokens maintain high contrast on `#DCFCE7` / `#FEE2E2` and pale light terminals — avoiding low-contrast yellow-on-white!)*

| Semantic Token | Value | Role |
|---|---|---|
| `brand_primary` | `#0369A1` | Primary headings, borders, active prompts |
| `surface_toolbar` | `bg:#E2E8F0 #0F172A` | Slate-200 status bar with Slate-900 ink |
| `surface_menu` | `bg:#F1F5F9 #0F172A` | Crisp completion dropdown |
| `surface_menu_cur` | `bg:#0284C7 #FFFFFF bold` | Selected completion row |
| `text_muted` | `#475569` | High-contrast Slate-600 metadata |
| `mode_build` | `#15803D` | Deep forest green `BUILD` indicator |
| `mode_plan` | `#A16207` | High-contrast ochre `PLAN` indicator |
| `mode_shell` | `#C2410C` | Burnt orange `SHELL` indicator |
| `state_error` | `#DC2626` | Clear crimson error ink |
| `diff_add_fg` / `bg` | `bold #15803D` / `on #DCFCE7` | Crisp emerald on Mint-100 |
| `diff_del_fg` / `bg` | `bold #B91C1C` / `on #FEE2E2` | Deep crimson on Rose-100 |
| `syntax_keyword/func/string` | `#7E22CE` / `bold #0369A1` / `#9A3412` | WCAG-readable Purple-700, Sky-700, Orange-800 on `#DCFCE7`/`#FEE2E2` |
| `code_theme` | `friendly` | Rich Markdown code blocks |

### Nord Theme (`nord`)

| Semantic Token | Value | Role |
|---|---|---|
| `brand_primary` | `#88C0D0` | Frost cyan borders & spinners |
| `surface_toolbar` | `bg:#2E3440 #D8DEE9` | Polar Night status bar |
| `surface_menu` | `bg:#3B4252 #ECEFF4` | Polar Night dropdown |
| `surface_menu_cur` | `bg:#5E81AC #FFFFFF bold` | Frost blue active selection |
| `text_muted` | `#81A1C1` / `#616E88` | Subtle frost & comment ink |
| `mode_build` | `#A3BE8C` | Aurora green |
| `mode_plan` | `#EBCB8B` | Aurora yellow |
| `mode_shell` | `#D08770` | Aurora orange |
| `state_error` | `#BF616A` | Aurora red |
| `diff_add_fg` / `bg` | `bold #A3BE8C` / `on #24382C` | Aurora green on dark moss |
| `diff_del_fg` / `bg` | `bold #BF616A` / `on #3F2226` | Aurora red on muted burgundy |
| `syntax_keyword/func/string` | `#B48EAD` / `bold #88C0D0` / `#EBCB8B` | Aurora violet, frost, yellow |
| `code_theme` | `nord` | Rich Markdown code blocks |

### Accessibility & Windows Safety (`NO_COLOR` & `cp1252`)
- **`NO_COLOR=1`**: Strips all Rich styles (`Console(no_color=True)`), disables syntax background fills, and maps `prompt_toolkit` active toolbar/selection to crisp `reverse` monochrome contrast. Never relies on color alone — every status adds an explicit symbol/prefix (`✓`/`+`, `✗`/`x`, `+`/`-` gutters, `[BUILD]`/`[PLAN]`).
- **Encoding Fallback (`GlyphSet`)**: Automatically swaps UTF-8 symbols for pure ASCII on non-UTF-8 consoles (`cp1252`):
  `●` → `*`, `•` → `*`, `✓` → `+`, `✗` → `x`, `└` → `\_`, `☑` → `[x]`, `▶` → `[>]`, `☐` → `[ ]`, `■` → `#`, `╭─╮│╰╯` → `+-+|++`, Braille spinner → `|/-\\`.

---

## 4. Composable Architecture (`/vercel-composition-patterns`)

Instead of a single monolithic `ui.py` Mixing tokens, diff lexing, tool folding, dialogs, and prompt keybindings, `src/openagent/ui/` uses **decoupled layers and explicit variants** that map cleanly to **React/Ink** modules:

```text
src/openagent/ui/
  tokens.py       <-->  theme/tokens.ts + ThemeContext
  primitives.py   <-->  components/primitives.tsx (Spinner, Markdown, Toast, Section)
  diff_view.py    <-->  components/DiffView.tsx (UnifiedDiff, SplitDiff)
  tool_views.py   <-->  components/ToolViews.tsx (ExploreGroup, ToolRow, TodoChecklist, ThinkingView, TurnFooter)
  overlays.py     <-->  components/Overlays.tsx (ApprovalPrompt, OptionPicker, SessionsTable)
  composer.py     <-->  components/Composer.tsx (PromptFrame variants, Completer, PasteChips, StatusBar)
  __init__.py     <-->  AppUI / UIProvider facade coordinating UIState & subcomponents
```

### Applied Composition Rules
1. **Explicit Variant Mapping (`PromptVariant`)**: Instead of stacking booleans (`is_shell`, `is_plan`, `is_build`), prompt chrome resolves cleanly from a typed `PromptVariant` table keyed by `("BUILD" | "PLAN" | "SHELL")`.
2. **Explicit Diff Components (`build_unified_diff` vs `build_split_diff`)**: Separate unified and split renderers sharing `_parse_diff_rows` and theme-aware `_append_highlighted_code`.
3. **Decoupled State Container (`UIState`)**: Holds transient turn metrics (`turn_start`, `thinking_chunks`, `explore_bucket`, `recent_outputs`, `shell_mode`) injected cleanly across components—mirroring `useContext(UIContext)` in React/Ink.

---

## 5. Critique & Polish Checklist Applied (`/critique`, `/polish`)

Resolved before shipping this design system:
1. **Fixed double-spaced lines in diffs**: Pygments `lex()` emits a trailing `\n` token which previously stacked with manual `\n` appends; stripping trailing lex newlines gives tight, authentic diff density.
2. **Fixed light-mode syntax contrast**: Replaced hardcoded `"yellow"` / `"cyan"` diff syntax tokens with theme-calibrated high-contrast `syntax_*` tokens (`#9A3412` amber-brown & `#0369A1` deep sky on `#DCFCE7`/`#FEE2E2`).
3. **Fixed narrow-terminal clipping (`<72` & `100` cols)**: Middle-truncated paths cleanly in the startup banner and condensed status bar labels dynamically so `bottom_toolbar` never chops hints mid-character.
4. **Fixed approval & confirmation safety**: Pre-edit diffs preview immediately inside `ApprovalPrompt`, `[r]eject with feedback` flows directly back to the agent, and errors remain permanently visible with plain-English recovery hints rather than disappearing inside transient spinners.
