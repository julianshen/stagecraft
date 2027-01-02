# Stagecraft — Design System

Dense pro presentation tool. Linear/Figma-adjacent — original design, not a clone.

---

## Typography

| Role | Font | Weight | Size range |
|---|---|---|---|
| UI / body | Inter | 400–500 | 11–16px |
| Panel, sheet and page titles | Inter | 600 | 14, 18, 22px |
| Metadata, numerics, shortcuts | JetBrains Mono | 400–600 | 10–11px (presenter timer 22px) |
| Slide headlines | Inter | 600 | 72–140px |
| Decorative titles | Fraunces (serif) | 400–600 | editorial only |

Antialiasing: `-webkit-font-smoothing: antialiased` always. Features: `cv11, ss01, ss03`.

**Chrome type ramp.** Editor chrome uses only the sizes of the Figma file's text styles: 10 (Mono/Micro), 10.5 (Label/Section), 11 (Text/Caption, Mono/Value), 11.5 (Text/Helper), 12.5 (Text/Control), 13 (Text/Body), 14 (Title/Panel), 15 (Touch/Control), 16 (Touch/Body), 18 (Title/Sheet) and 22 (Title/Page) px. `docs/figma/type.json` is a snapshot of those styles, refreshed by running `docs/figma/export-type.js` as Figma plugin code. `tests/type-ramp.test.js` reads every size the chrome ships, in the stylesheets and in components, and fails on any size off the ramp; a new size starts as a text style in Figma. Slide content has its own scale and is not checked.

---

## Color tokens (CSS custom properties)

The Figma design file is the source of truth for these colours. `docs/figma/colors.json` is a snapshot of its Color variables, light and dark, each naming the CSS custom property that carries it. `tests/figma-colors.browser.test.jsx` paints every one of them from the shipped stylesheets, on an editor root and on a PresentationEditor root, and fails when a colour is more than one 8-bit step from Figma. After changing a colour in Figma, refresh the snapshot by running `docs/figma/export-colors.js` as Figma plugin code.

### Light theme (default — warm neutral)

```css
--bg:        oklch(0.985 0.004 85)   /* page background */
--bg-2:      oklch(0.965 0.005 85)   /* topbar, panels */
--bg-3:      oklch(0.945 0.006 85)   /* hover states */
--panel:     oklch(1 0 0)            /* floating panels, modals */
--line:      oklch(0.9 0.006 85)     /* primary dividers */
--line-2:    oklch(0.82 0.008 85)    /* heavier borders */
--ink:       oklch(0.22 0.01 85)     /* primary text */
--ink-2:     oklch(0.4 0.008 85)     /* secondary text */
--ink-3:     oklch(0.58 0.007 85)    /* tertiary / muted */
--ink-4:     oklch(0.72 0.006 85)    /* placeholder / disabled */
```

### Dark theme (`[data-theme="dark"]`) — cool charcoal

```css
--bg:        oklch(0.17 0.01 260)
--bg-2:      oklch(0.2  0.01 260)
--bg-3:      oklch(0.235 0.012 260)
--panel:     oklch(0.22 0.012 260)
--line:      oklch(0.3  0.015 260)
--line-2:    oklch(0.38 0.018 260)
--ink:       oklch(0.96 0.008 260)
--ink-2:     oklch(0.82 0.01 260)
--ink-3:     oklch(0.62 0.012 260)
--ink-4:     oklch(0.48 0.012 260)
```

### Accent palettes (set via JS on `:root`)

Default accent is **Indigo**. Configurable to any of:

> **Two accent weights.** `--accent` (L 0.62) is a *line* colour: rings, underlines, icons, selected
> outlines — it is deliberately loose. `--accent-2` (L 0.55, same hue/chroma) is the **filled**-control
> colour, because a white label on the accent has to clear 4.5:1: at L 0.62 white measures 3.4–4.0:1 on the
> six palettes, at L 0.55 it measures 4.56–5.36:1 (worst case emerald 4.56). `--sc-primary` still aliases
> `--accent`; `--sc-primary-strong` aliases `--accent-2` and only the filled variants use it
> (`packages/react/src/ui/tokens.test.js` pins both the ratio and the separation).

| Name | Hue | Chroma | CSS |
|---|---|---|---|
| Indigo | 265 | 0.17 | `oklch(0.62 0.17 265)` |
| Amber | 75 | 0.15 | `oklch(0.62 0.15 75)` |
| Emerald | 155 | 0.13 | `oklch(0.62 0.13 155)` |
| Magenta | 335 | 0.18 | `oklch(0.62 0.18 335)` |
| Coral | 25 | 0.17 | `oklch(0.62 0.17 25)` |

Accent tokens derived:
```css
--accent:      oklch(0.62 {chroma} {hue})
--accent-2:    oklch(0.55 {chroma} {hue})          /* pressed/hover, and the filled-control fill */
--accent-wash: oklch(0.62 {chroma} {hue} / 0.08)   /* light: 0.08 / dark: 0.18 */
--accent-ink:  oklch(0.96 0.02 {hue})               /* text on dark accent */
```

### Semantic colors

```css
--success:  oklch(0.62 0.13 155)   /* green */
--warn:     oklch(0.7  0.15 70)    /* amber */
--danger:   oklch(0.6  0.2  25)    /* red */
```

---

## Spacing & metrics

8-point base grid. Shell metrics, density scales, radii, and font sizes are in `px`; Tailwind spacing utilities use `--spacing: 0.25rem` (`4px` at a `16px` root, rescaling if a host sets a different root `font-size`).

### Shell chrome

```css
--topbar-h:    40px   /* compact: 36 / cozy: 44 */
--toolbar-h:   36px   /* compact: 32 / cozy: 40 */
--statusbar-h: 28px   /* compact: 24 / cozy: 32 */
--left-w:      220px  /* compact: 200 / cozy: 240 */
--right-w:     288px  /* compact: 272 / cozy: 312 */
```

### Radii

```css
--radius-s: 4px
--radius:   6px
--radius-l: 10px
```

### Shadows

```css
--shadow-1: 0 1px 0 oklch(0 0 0 / 0.04)
--shadow-2: 0 8px 24px oklch(0 0 0 / 0.08), 0 1px 0 oklch(0 0 0 / 0.04)
--shadow-3: 0 24px 80px oklch(0 0 0 / 0.18), 0 2px 0 oklch(0 0 0 / 0.04)
```

Dark theme multiplies opacities ×5.

---

## Component patterns

### Buttons (`packages/react/src/ui/button.jsx`)

| Variant | Background | Text | Use |
|---|---|---|---|
| `default` | `--sc-primary-strong` (`--accent-2`) | `#fff` | Filled primary actions (Present, Export PPTX, confirm) |
| `inverse` | `ink` | `bg` | High-contrast action |
| `secondary` | `bg-3` | `ink-2` | Secondary action surface |
| `ghost` | none (hover: `bg-3`) | `ink` (`text-foreground`) | Most toolbar actions |
| `outline` | transparent + border `line` | `ink` | Alternative secondary |
| `destructive` | `danger` | `--accent-ink` (`text-destructive-foreground`) | Destructive actions |
| `link` | none | `accent` | Inline links |

Sizes: `sm` **26px** (`--sc-control-h`), padding `0 8px`, font `12.5px / 500`; `md` **32px** (`--sc-control-h-lg`), padding `0 12px`, font `13px / 500`; `icon` **26×26px**; `icon-sm` (`calc(--sc-control-h - 4px)`).
Call sites using `Primitives.jsx` `Button` map `UI_VARIANT`: `ghost` → `ghost`, `quiet` → `ghost` with `ink-2` (`text-muted-foreground`), `outline` → `outline`, `primary` → `inverse`, `accent` → `default`, and `size="lg"` → `md`.

### Icon buttons

26×26px (`size-[var(--sc-control-h)]`), `rounded-md` border-radius. Hover: `bg-3` + `ink`, active: `accent-wash` + `accent` color.

### Toolbar groups

`Toolbar.jsx` uses `gap-1.5` on the `.toolbar` bar, `gap-0.5` (`2px`) inside `.group`, and vertical `Separator` hairlines (`mx-0.5`, height `calc(var(--toolbar-h) - 14px)` = `22px` default, `18px` compact, `26px` cozy).

### Selects in toolbar

```
height: 26px  padding: 0 6px  font: 12.5px / 500
border: 1px solid transparent  (hover: bg-3)
```

### Panels (left/right panes)

- Background: `bg-2`
- `pane-header`: 32px, mono uppercase 10.5px, `ink-3`
- `pane-section`: `padding-block: 10px; padding-inline: 0`, separated by `line`

### Popovers & menus (`packages/react/src/ui/popover.jsx`)

```
background: panel  border: 1px solid line  shadow: shadow-3 (shadow-lg)
border-radius: radius-l (rounded-lg, --sc-radius-lg)  padding: 6px (p-1.5)
```

### Context menu (`Menu` in `Primitives.jsx`)

```
background: panel  border: 1px solid line  shadow: shadow-3 (shadow-lg)
border-radius: radius-l (rounded-lg)  padding: 6px (p-1.5)  min-width: 220px  max-width: 280px
```
Items (`.ctx-item`): 28px (`h-7`) height, `ink` (`text-foreground`) → hover/highlighted on `bg-3` (`bg-accent`).

---

## Density system

Set via `[data-density]` attribute on `<html>`:
- `compact` — tightest, for power users
- `default` — standard
- `cozy` — more breathing room

All shell-chrome variables adjust automatically via CSS attribute selectors.

On a touch screen (`@media (pointer: coarse)`) the **Touch** sizes replace whichever density is set, so every control sized by these tokens is finger-sized: controls 44 / 36 / 52 px (`--ctrl-h` / `-sm` / `-lg`), top bar and toolbar 48 px, status bar 48 px (its zoom buttons are a full control), panes 240 / 312 px, pane padding 16 px, theme swatches 16 px apart (`--swatch-gap`; 10 px otherwise), so each 28 px swatch has a 44 px press area. A desktop window keeps its density at any width. The values are the Figma Density collection's Touch mode.

---

## Slide canvas

Slides render at **1920 × 1080** coordinate space (a deck may have another height) and are drawn on `<canvas>` at the size they are shown (`core/lib/slideLayouts.js` places a layout's content, in slide px).

### Slide color scheme (inside slide canvas)

Slides use hardcoded light colors (they look like paper/screens):
- Background: `white` or `oklch(0.985 0.004 85)` for white slides
- "ink" slides: `oklch(0.22 0.01 85)` (deep warm charcoal) as background, white text
- "accent" slides: `var(--accent)` background, white text
- Borders inside slides: `#eee` or `#e8e5df`
- Muted text inside slides: `#666`, `#888`

---

## Icon system

Custom SVG path icons, 16×16 viewBox, stroke-only (no fill), `currentColor`. Used as `<Icon name="..." size={14} />`.

Available icons: `chevron-down`, `chevron-right`, `chevron-left`, `chevron-up`, `arrow-right`, `arrow-left`, `plus`, `minus`, `x`, `check`, `search`, `text`, `shape`, `circle`, `line`, `triangle`, `diamond`, `hexagon`, `rounded-rect`, `arrow-shape`, `pentagon`, `image`, `pen`, `grid`, `table`, `list`, `sidebar`, `folder`, `document`, `star`, `bolt`, `sparkle`, `play`, `pause`, `stop`, `layers`, `columns`, `rows`, `lock`, `eye`, `eye-off`, `message`, `share`, `copy`, `trash`, `chart-up`, `chart-bar`, `user`, `palette`, `sun`, `moon`, `comment-dot`, `history`, `settings`, `flag`, `link`, `download`, `upload`, `refresh`, `bold`, `italic`, `underline`, `align-left`, `align-center`, `align-right`, `move`, `zoom-in`, `zoom-out`, `expand`, `key`, `dot`, `menu`, `more-h`, `more-v`, `filter`, `sort`, `magic`, `template`, `presentation`, `outline`, `aspect`, `logic`, `ai`, `frame`, `cursor`, `timeline`, `component`.

---

## UI layer (shadcn/ui) — token aliases

The chrome is built on shadcn/ui primitives (Tailwind v4 + Radix, vendored in `packages/react/src/ui`)
whose CSS variables alias the tokens above. The aliases read `var(--token, <palette>)`: **inert wherever the
base tokens exist** (so both themes and `[data-density]` keep working unchanged) and the whole palette on a
bare `.stagecraft-presentation`, which has no editor ancestor to inherit from. The palette appears exactly
once, in that fallback, and the dark presentation block overrides only the colours that change.

> **This table is the single source of the mapping, and it is kept in sync by a test**
> (`tests/ui-design-tokens.test.js`): every alias documented here must be declared in
> `packages/react/src/ui/tokens.css` — as the `var(--token)` this row maps it to, or, where the Token cell says
> **literal** (`--sc-scrim`), as a literal value reading no Stagecraft token. The sheet may not declare an alias
> this table does not list, and a row may not name a token the declaration does not read. Both files are
> hand-authored — change the table first, then the sheet, and the test will tell you if they disagree.
> `editor-base.css` supplies scoped box-sizing, selection and the spinner animation.
> `main.css` holds the raw tokens (`--bg`, `--ink`, `--accent*`, metrics), the density scales, the
> `.stagecraft-editor` root layout/typography contract, and Konva canvas-transport controls; `slides.css`
> holds the slide-content and presenter rules.

| shadcn variable | Token | Role |
|---|---|---|
| `--sc-background` | `--bg` | app background |
| `--sc-foreground` | `--ink` | primary text |
| `--sc-card` / `--sc-popover` | `--panel` | cards, panels, menus, dialogs |
| `--sc-card-foreground` / `--sc-popover-foreground` | `--ink` | text on those surfaces |
| `--sc-primary` | `--accent` | primary action (Present, confirm) |
| `--sc-primary-strong` | `--accent-2` | filled controls (white label ≥ 4.5:1; `--sc-primary` stays the ring) |
| `--sc-primary-foreground` | `--accent-ink` | text on primary |
| `--sc-secondary` | `--bg-3` | secondary action surface |
| `--sc-secondary-foreground` | `--ink-2` | text on secondary |
| `--sc-muted` | `--bg-2` | panes, rails |
| `--sc-muted-foreground` | `--ink-2` | meta text — measured 3.87:1 for `--ink-3` on `--bg-2` (light), so text uses `--ink-2` (8.32:1) |
| `--sc-accent` | `--bg-3` | hover surface (shadcn's meaning; **not** our brand accent) |
| `--sc-accent-wash` | `--accent-wash` | selected rows (checked/selected only) |
| `--sc-accent-foreground` | `--ink` | text on hover |
| `--sc-scrim` | literal — no Stagecraft token | dialog scrim: black at 45% in **both** themes, because a foreground-tinted scrim reads as a grey wash in dark |
| `--sc-destructive` | `--danger` | destructive action (fills) |
| `--sc-destructive-foreground` | `--accent-ink` | text on a destructive fill |
| `--sc-destructive-text` | `--danger-text` | destructive *text* — the fill colour is 4.17:1 on `--bg`, this is 5.15:1 |
| `--sc-success` / `--sc-warning` | `--success` / `--warn` | status tones |
| `--sc-border` / `--sc-input` | `--line` / `--line-2` | borders |
| `--sc-ring` | `--accent` | focus ring (2 px, 2 px offset) |
| `--sc-radius-sm` / `--sc-radius` / `--sc-radius-lg` / `--sc-radius-xl` | `--radius-s` / `--radius` / `--radius-l` / `--radius-l` | radii (`xl` is `lg` + 2 px) |
| `--sc-font-sans` / `--sc-font-mono` | `--f-sans` / `--f-mono` | Inter / JetBrains Mono |
| `--sc-shadow-1` / `--sc-shadow-2` / `--sc-shadow-3` | `--shadow-1` / `--shadow-2` / `--shadow-3` | elevation |
| `--sc-control-h` | `--ctrl-h` | density-preserving control height (26 px; `compact` 22, `cozy` 30, `touch` 44) |
| `--sc-control-h-lg` | `--ctrl-h-lg` | large control height, a Button's `md` size (32 px; `compact` 28, `cozy` 36, `touch` 52) |

Generated stylesheet: `packages/react/src/styles/ui.css` (`npm run build:ui-css`, CI-checked by
`npm run check:ui-css`). It contains no preflight and every selector is scoped to `.stagecraft-editor` /
`.stagecraft-presentation`, so a consumer's page is never touched; consumers import
`@stagecraft/react/styles.css` and need no Tailwind.

**Known brand constraint (measured):** `--accent-ink` on `--accent` is 3.32:1 in both themes — fine for
large text and UI components, below 4.5:1 for 12.5 px labels. Reaching 4.5 would mean changing the accent
lightness (a brand decision), not a UI-layer one.

---

## Themes (deck themes — separate from app theme)

Deck themes change the accent used inside slide content:

| Theme id | Primary color |
|---|---|
| `indigo` | `oklch(0.62 0.17 265)` |
| `emerald` | `oklch(0.62 0.13 155)` |
| `amber` | `oklch(0.7 0.15 75)` |
| `coral` | `oklch(0.62 0.17 25)` |
| `magenta` | `oklch(0.62 0.18 335)` |
| `slate` | `oklch(0.55 0.05 260)` |

---

## Slide layouts

| Layout id | Description |
|---|---|
| `cover` | Full-bleed dark cover with large title |
| `agenda` | 2-column grid of numbered agenda items |
| `divider` | Section break — dark background, chapter number + title |
| `kpi` | 3-column grid of KPI metric cards |
| `chart` | Title + chart area (line/bar/area/donut) |
| `split` | Two-column — text left, stats right |
| `table` | Title + data table with header row |
| `text` | Title + paragraph body copy |
| `list` | Title + bullet list |
| `roadmap` | Swimlane roadmap timeline |
| `risks` | Risk matrix — severity + title + description |
| `thanks` | Closing slide — thanks + contact |

---

## AI & Co-pilot

Provider support (in settings):
- **Anthropic** — Claude Opus 4 / Sonnet 4 / Haiku 3.5
- **OpenAI** — GPT-4o / GPT-4.1 / o3-mini  
- **Google** — Gemini 2.5 Pro / Flash
- **OpenRouter** — 400+ models via one key
- **Local** — Ollama / LM Studio (no key needed)
- **Custom** — OpenAI or Anthropic-compatible endpoint

Settings stored in `localStorage['stagecraft.ai']`:
```json
{
  "provider": "anthropic",
  "model": "claude-sonnet-4",
  "apiKey.anthropic": "sk-...",
  "apiKey.custom": "sk-...",
  "temperature": 0.7,
  "maxTokens": 2048,
  "baseUrl.custom": "https://your-endpoint/v1"
}
```

Each provider has its own `apiKey.<provider>` (Local has none), and Local and Custom their own `baseUrl.<provider>`.

Co-pilot tasks: slide generation, text rewriting, speaker notes, layout suggestions.

---

## MCP HTTP API

Base: `/api` (same origin as the app)

| Method | Path | Description |
|---|---|---|
| GET | `/api/health` | Server health check |
| GET | `/api/mcp` | MCP capabilities manifest |
| POST | `/api/mcp/tools/call` | Execute a tool by name |
| GET | `/api/deck` | Get full deck state |
| PUT | `/api/deck` | Replace deck state |
| GET | `/api/slides` | List all slides |
| POST | `/api/slides` | Add a slide |
| PUT | `/api/slides/:id` | Update a slide |
| DELETE | `/api/slides/:id` | Delete a slide |
| POST | `/api/llm` | LLM proxy call |

MCP tools: `get_deck`, `add_slide`, `update_slide`, `delete_slide`, `reorder_slides`, `set_theme`.
