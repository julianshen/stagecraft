# Stagecraft — Feature Design Specification

> A dense, keyboard-first presentation editor. Linear/Figma energy, original design.
> This document is the authoritative spec for every feature: intended design, data model,
> behavior, and current implementation status.

**Companion docs:** `PRODUCT-SPEC.md` (product vision, personas, user journeys, UX behavior) ·
`design.md` (visual design tokens & system) · `README`/`package.json` (build).

---

## Status legend

Every feature below is tagged with its implementation status as of this spec:

| Tag | Meaning |
|---|---|
| 🟢 **Wired** | Implemented and functional end-to-end. |
| 🟡 **Partial** | Partly functional; some sub-behaviors are stubbed. |
| 🔴 **Mocked** | UI/visual only — no behavior behind it. |
| ⚪ **Planned** | Specified here, not yet built. |

---

## 1. Product overview

### 1.1 Goals
- A **professional, information-dense** deck editor that favors keyboard speed and tight visual rhythm over chrome.
- **Agent-controllable**: every deck operation is exposed over an HTTP/MCP API so external tools and LLM agents can drive the app.
- **Bring-your-own-model AI Co-pilot** for slide generation, rewriting, and speaker notes.
- **Real export** to PowerPoint (`.pptx`).
- **Token-driven theming**: light/dark, five accents, three densities, three editor layouts — all live.

### 1.2 Non-goals (current scope)
- Real-time multi-user collaboration backend (cursors/comments are presentation-only).
- A database / cloud sync backend (decks persist to a local JSON snapshot in the dev server, not a remote store).
- Full freeform vector editing (drawing engine).

### 1.3 Primary personas
- **Operator** — builds exec/business decks fast; lives on the keyboard.
- **Agent** — an LLM or script driving the deck via MCP.

---

## 2. Architecture

### 2.1 Stack
- **Build:** Vite 5 + `@vitejs/plugin-react`.
- **UI:** React 18 (function components + hooks), no router lib (manual view state), no CSS framework (hand-authored token CSS).
- **Export:** `pptxgenjs`.
- **Server:** a **Vite middleware plugin** (`mcpMiddlewarePlugin`) serving `/api/*` in dev. No separate process.

### 2.2 Runtime topology
```
Browser (React SPA)
  │  state: deck (in React), tweaks+ai (localStorage)
  │
  ├── PUT /api/deck            ← one-way sync of editor deck → server
  ├── POST /api/llm            ← Co-pilot / settings test (proxied to provider)
  └── (agents) → /api/mcp, /api/mcp/tools/call, /api/slides, /api/deck

Vite dev middleware (in-memory deckState)
  └── forwards LLM calls to Anthropic / OpenAI-compatible endpoints
```

### 2.3 Module map
```
packages/
  core/src/                     — deck data model (data/deck.js: ACCENTS, SAMPLE_DECK, SPEAKER_NOTES, TEMPLATES),
                                  canonical document/validation/editor, element/shape/chart helpers
  io/src/                       — XML and ZIP utilities
  odp/src/                      — ODP import/export adapter
  pptx/src/                     — PPTX import/export (lib/pptxExport.js, lib/pptxImport.js)
  react/src/
    StagecraftEditor.jsx        — reusable controlled/internal undoable editor wrapper
    PresentationEditor.jsx      — standalone canonical presentation editor
    styles/                     — index.css entry + ui.css (generated), editor-base.css, main.css
                                  (tokens, density, root contract, Konva controls), slides.css, presentation-*
    ui/                         — tokens.css + shadcn/ui primitives (button, input, toggle, popover, …)
    components/
      ui/Icon.jsx               — SVG icon set (~90 paths)
      ui/Primitives.jsx         — Avatar, Button, IconButton, FieldRow, InputGroup, Select, Seg,
                                  ScaledSlide, Menu
      slides/SlideRenderer.jsx  — Slide (12 layouts + blank), SlideChrome, charts, roadmap graphic
      editor/Editor.jsx         — deck mutations and slide/element selection over a controlled deck
      editor/SlideEditor.jsx    — toolbar, thumbs, canvas, inspector, menus, AI drawer
    konva/                      — opt-in Konva canvas surface & rulers
  renderer/src/                 — canonical scene builder and text/canvas renderer
  server/src/                   — protected/remote session server helpers
  source/src/                   — native PPTX/ODP presentation source session bridge
apps/playground/
  index.html                    — fonts (Inter, JetBrains Mono, Fraunces), #root
  vite.config.js                — React plugin + MCP middleware (the "server")
  src/
    main.jsx                    — ReactDOM root
    App.jsx                     — shell: topbar, nav, view routing, theming, modals, shortcuts
    host.css                    — page reset, shell sizing, presenter transition keyframes
    components/
      views/HomeView.jsx        — file browser / dashboard
      views/SorterView.jsx      — grid + outline slide sorter
      views/PresenterView.jsx   — presenter mode
      views/SettingsView.jsx    — General, Appearance, AI, Export, Shortcuts
      views/SourceWorkspace.jsx — native PPTX/ODP source workspace
      modals/ExportModal.jsx    — export format chooser → PPTX / PDF (Keynote, PNG, MP4, Link marked Soon)
      modals/TemplatePicker.jsx — template gallery
      TweaksPanel.jsx           — postMessage-activated quick theming
    hooks/useDeckSync.js        — two-way sync between deck state and the in-memory MCP server
    lib/llmClient.js            — callLLM, generateSlide, rewriteText, suggestImprovements
```

---

## 3. Data model

### 3.1 Deck
```ts
type Deck = {
  id: string;
  title: string;
  subtitle?: string;
  author?: string;
  theme: ThemeId;                 // 'indigo' | 'emerald' | 'amber' | 'coral' | 'magenta' | 'slate'
  sections: Section[];
  slides: Slide[];                // flat pool; order is defined by sections[].slides
};

type Section = { id: string; name: string; slides: string[] /* slide ids, in order */ };
```
The **render order** is the concatenation of `sections[].slides`, resolved against the `slides` pool (`flattenDeck`). A slide not referenced by any section is not shown.

### 3.2 Slide (discriminated by `layout`)
Common optional fields: `id` (required), `eyebrow?` (small label above the title).

| `layout` | Shape |
|---|---|
| `cover` | `{ title, subtitle?, eyebrow?, kicker?, bg?: 'ink'\|'accent' }` |
| `agenda` | `{ title, eyebrow?, items: { n, t, d }[] }` |
| `divider` | `{ chapter, title, bg?: 'ink'\|'accent' }` |
| `kpi` | `{ title, note?, eyebrow?, kpis: { label, val, delta, target, good: boolean\|null }[] }` |
| `chart` | `{ title, sub?, eyebrow?, chartType: 'line'\|'bar'\|'area'\|'donut' }` |
| `split` | `{ title, body, eyebrow?, stats: { lbl, val }[] }` |
| `table` | `{ title, eyebrow?, columns: string[], rows: string[][] }` |
| `text` | `{ title, body, eyebrow? }` |
| `list` | `{ title, eyebrow?, items: string[] }` |
| `roadmap` | `{ title, eyebrow?, months?: string[], lanes?: { name, items: { t, d, lbl, state: 'done'\|'inflight'\|'atrisk'\|'planned' }[] }[], todayIndex?: number }` — normalized by `roadmapModel` (`lib/roadmapSpec.js`); falls back to the built-in demo when omitted |
| `risks` | `{ title, eyebrow?, items: { sev: 'high'\|'med'\|'low', t, d }[] }` |
| `thanks` | `{ title, subtitle? }` |
| `blank` | `{ title?, bgColor?: '#RRGGBB' }` — PowerPoint's Blank: no template chrome or text; the `elements` overlay is the whole slide. `title` is outline metadata only (sorter/export). Imported `.pptx` slides land here. |

### 3.3 Supporting data
- **`ACCENTS`** — `{ id: { name, hue, chroma } }` for the 5 palettes.
- The Home dashboard now lists the **real deck library** (`GET /api/decks` → metadata records), not a static array — see §7.1/§17. (The former `DECKS` mock was removed.)
- **`SPEAKER_NOTES`** — `{ [slideId]: string }`, surfaced in Presenter.
- **`TEMPLATES`** — `{ id, name, cat, vibe }` for the gallery.

### 3.4 Canvas elements & selection (editor-local)
```ts
type Element = {
  id: string;
  type: 'text' | 'rect' | 'rounded' | 'ellipse' | 'circle'
      | 'triangle' | 'diamond' | 'pentagon' | 'hexagon' | 'star' | 'line' | 'arrow'
      | 'table';        // carries `columns` + `rows` (below) and only its box: no rot/opacity/fill/shadow
  x, y, w, h: number;   // 1920×1080 coordinate space
  content?: string;     // text elements
  paragraphs?: Paragraph[]; // text elements with formatted text (below); `content` is then written from it
  columns?: string[];   // table elements: the first row (the header), 1–10 cells
  rows?: string[][];    // table elements: the other rows (0–20), each as long as `columns`
};
```
**Formatted text** (`core/lib/richText.js`, F-TXT-3) is `paragraphs: { runs: Run[], align?, level?: 0–8, bullet?: { kind: 'none' | 'char' | 'number', char?, scheme?, startAt? }, indent?, hanging?, spaceBefore?, spaceAfter?, lineSpacing? }[]`, a `Run` being `{ text, bold?, italic?, underline?, strike?, color?, highlight?, fontSize?, fontFamily?, letterSpacing?, baseline?: 'super' | 'sub' }`. The element's own type fields are the defaults. A box with nothing formatted has no `paragraphs`. 🟡 The slide draws it (HTML and canvas), the PowerPoint export and import carry it (`pptx/lib/pptxText.js`, `pptxImport.js`) and the Properties type fields set the whole box; its words are typed on the slide as they are drawn, with the caret and the selection in the formatted text (`SlideTextEditor.jsx`; by touch in a plain 16 px field), or in Properties, and what is typed takes the style it is typed in. 🟢 While a box is typed in, the format bar over it (`FormatBar.jsx`) and ⌘B/I/U set bold, italic, underline, size and colour for what is selected or, at a caret, for what is typed next (K6.4; not by touch, nor for right-to-left text). Bullets, indents, strike, highlight and font family have no control yet.

Elements live on `slide.elements?: Element[]` and render in `ElementsLayer` over the layout template. The editor tracks a **selection set** of element ids (`Editor.selElIds`); geometry helpers are in `lib/elements.js`. See §9. (Multi-select, rotate, rotate-aware resize, opacity, and shift-add-to-marquee are all wired.)

---

## 4. Application shell — `App.jsx` 🟢

### 4.1 Layout
Fixed-height flex column: **topbar** (40px) + active **view**.

Topbar: logo · tab nav (Files / Editor / Sorter) · contextual center (deck name + a **live sync/save badge** 🟢 — `Saving…` / `Saved · {ago}` / `Offline · unsaved changes` / nothing in static builds, driven by `useDeckSync` status, see §11.6, or Home search 🟢, or "Settings") · Settings toggle.

### 4.2 View routing
`view ∈ {home, editor, sorter, settings}`, persisted to `localStorage['stagecraft.view']` (default `editor`). Presenter is a separate full-screen overlay (`presenting` boolean).

### 4.3 Theming application 🟢
On `tw` change, sets `data-theme`, `data-density` on `<html>` and writes `--accent`, `--accent-2`, `--accent-wash` custom properties from the chosen `ACCENTS` entry.

### 4.4 Keyboard 🟢
Every shortcut comes from one **command registry** (`lib/commands.js`, PowerPoint spec F-UI-1). Each command has an id, label, icon, `Mod`-key combos (⌘ on macOS, Ctrl elsewhere), a selection rule and the editor action it runs. The editor key handler, the right-click menus, the **⌘K / Ctrl+K command palette** (`ui/CommandPalette.jsx`), toolbar tooltips and the generated **Settings → Shortcuts** page all derive from it. No surface can advertise an unbound key, and Ctrl works wherever ⌘ does.
- Editor bindings:
  - `Mod+X/C/V/D` — cut / copy / paste / duplicate; `⌫`/`Del` — delete.
  - `Mod+A` — select all.
  - `Mod+G` / `Mod+Shift+G` — group / ungroup.
  - `Mod+Shift+↑` / `↓` — bring to front / send to back.
  - Arrows nudge (Shift ×5).
  - `Enter` / `F2` — type in the selected table or text box or, with nothing selected, in the slide's first text field. On the canvas stage `Tab` / `Shift+Tab` then go from field to field.
  - `V` / `P` / `I` — select / pen / insert image.
  - `Ctrl+M` (⌃M on a Mac, where ⌘M minimizes) — new slide; `PgUp`/`PgDn` — previous / next slide.
  - `Mod+K` — palette.
- `Mod+K` (Home) and `Mod+F` (Templates) focus their search boxes (`hooks/useFocusShortcut.js`).
- Dispatch rules:
  - Each surface dispatches only its own scope: editor, app, presenter, home, templates.
  - Editor shortcuts are silenced while a modal is open over the editor (`keysEnabled`).
  - Chords macOS or the browser reserve (⌘M, ⌘⇧[ ], ⌘N/T/W/Q) are never bound.
  - Key auto-repeat is ignored except for nudges, slide navigation and undo/redo.
  - Present doesn't fire while editing text, where Mod+Enter sends.
  - The palette also lists app commands (Undo / Redo / Present).
- `⌘/Ctrl+Enter` → enter Presenter.
- `Esc` → close modal / exit Presenter.
- 🟢 `⌘/Ctrl+Z` → **undo**, `⌘/Ctrl+Shift+Z` / `⌘/Ctrl+Y` → **redo** — app-wide deck undo/redo (`useDeckHistory`, see §11.7). Suppressed while editing text (text inputs / textareas / contentEditable) so the browser's native text undo still works; still fires on non-text controls (dropdowns, checkboxes) where there's no native undo.

---

## 5. Theming system 🟢

Four independent axes, all persisted to `localStorage['stagecraft.tw']`:

| Axis | Values | Mechanism |
|---|---|---|
| **Theme** | light, dark | `data-theme` attribute → token swap |
| **Accent** | indigo, amber, emerald, magenta, coral | `--accent*` custom props |
| **Density** | compact, default, cozy | `data-density` → chrome metrics |
| **Editor layout** | default (3-col), left-only (2-col), floating | `body` class on editor |

Deck **theme** (slide accent) is separate from app accent; see §3.1 / §10.

Full token tables live in `design.md`. Two entry points: **Settings → Appearance** (§7.4) and the **Tweaks panel** (§16).

---

## 6. Slide rendering — `SlideRenderer.jsx`

### 6.1 ScaledSlide 🟢
Slides are authored in a **1920×1080** coordinate system and scaled to fit any container via a `ResizeObserver` + CSS `transform: scale()`. Used identically in the canvas, thumbnails, sorter, and presenter, guaranteeing visual parity at every size. Never use viewport units inside slide content.

### 6.2 `<Slide>` 🟢
Pure function of `{ slide, deck, sectionName, num, total }`, switching on `slide.layout`. **SlideChrome** draws the shared footer/eyebrow/page-number furniture. The `eyebrow` field overrides the per-layout default label.

### 6.3 The 12 layouts (+ blank) 🟢
Each is a fixed visual composition driven by the slide schema (§3.2):
- **cover** — full-bleed dark/accent, deck title large, geometric accent circles. Driven by `deck.title`, `slide.title/subtitle/eyebrow/kicker`.
- **agenda** — 2-col numbered list.
- **divider** — giant chapter numeral + title; section break.
- **kpi** — 3×N metric cards with value, delta chip (green/red/neutral via `good`), and target.
- **chart** — titled chart card; renders by `chartType` (§7).
- **split** — text column + right-hand stat stack (green/red by sign).
- **table** — header row + data grid; 6-column decks get a tuned column-width template and a "health" pill in the last cell.
- **text** — title + body paragraph (eyebrow = section name by default).
- **list** — title + bulleted points.
- **roadmap** — swimlane Gantt graphic. 🟢 data-driven via `roadmapModel` (`lib/roadmapSpec.js`), shared by the canvas and the PPTX export; a slide may supply `months`/`lanes`/`todayIndex`, and falls back to the built-in demo when omitted. 🟢 In-app authoring via the inspector's **Data** tab (§7.2.5); the schema is also settable via MCP/agent or the Co-pilot.
- **risks** — severity-coded rows (high/med/low). 🟢 Severity colours are single-sourced in `lib/riskSpec.js` (`SEVERITY_OKLCH` for the canvas, `SEVERITY_HEX` — exact sRGB — for the export), so the on-screen accents and the exported ones match; unknown severities fall back to grey on both.
- **thanks** — closing slide.
- **blank** 🟢 — PowerPoint's "Blank": a plain `.slide` painted `bgColor` (hex-gated; a non-hex value keeps the white default on canvas and export alike), no chrome — the elements overlay is the content. Offered in the Layout grid; `createComponentSlide('blank')` seeds `{ bgColor: '#FFFFFF', elements: [] }`.

### 6.4 Charts (SVG) 🟢 render / 🟡 data
`ChartByType` → `LineChart` (with plan overlay), `BarChart`, `AreaChart`, `DonutChart`. All accent-aware, hand-drawn SVG. 🟡 Series data is currently fixed inside each chart component (not yet read from slide fields).

---

## 7. Views

### 7.1 Home / Files — `HomeView.jsx` 🟢
Backed by the real **deck library** (`GET /api/decks`, see §11.6/§17), not a mock list.
- **Deck grid** 🟢 — lists the persisted decks; a card opens the deck (activates it server-side and adopts its content); the active deck shows a **LIVE** badge; cover tint/initials and the "edited" time derive from each deck's metadata (`lib/decksApi.js` view-model helpers). Empty state when the library has no decks.
- **Per-card actions** 🟢 — a ⋯ menu offers **Rename** (inline edit; sets the deck title as the single source of its name) and **Delete**.
- **"New" cards** 🟢 — Blank creates + opens a fresh deck (`POST /api/decks`); "From template" opens the picker; 🟢 **Import PowerPoint** opens a `.pptx` picker → `importPptx` (§12.1) → `createDeck` → open, toasting the slide count and any import warnings (or the parse error) via App-level toasts. (It previously created a blank deck.) 🟢 **Start with AI** opens a dialog (`AiDeckModal`): describe the topic → `draftOutline` (`lib/aiDeck.js`) returns a titled outline (template layouts only, ≤15 slides) you can prune → `buildDeck` generates each slide in order with live progress, every slide passing the Co-pilot's schema gate (`sanitizeSlidePatch`) → `createDeck` → open. LLM failures show the classified `describeLLMError` copy and keep the dialog on the failed step.
- **Deck list view** 🟢 toggle — rows open the deck; per-row rename/delete wired (PR #105), matching the grid.
- **Search** 🟢 filters decks (case-insensitive, no-match empty state); **Edited sort** 🟢 toggles newest/oldest-first, composing with search (v2026.07.23). 🟢 The greeting follows the local time of day (morning / afternoon / evening). 🔴 Filter button and the Recent/Starred/Trash sidebar are visibly disabled with a "Soon" affordance — honestly not-yet-built (they need a starred/soft-delete data model), not decorative.

### 7.2 Editor — `Editor.jsx` + `SlideEditor.jsx`
The core surface. Composed of toolbar, left thumbs, canvas, right inspector.

#### 7.2.1 Editor wrapper (`Editor.jsx`) 🟢
Owns a deep-cloned working `deck` and the current slide id. Exposes mutation callbacks and **syncs `deck → PUT /api/deck`** on every change.

Mutations: `addComponent(id)`, `addText(style)`, `addTable(rows,cols)` (adds a table **element** to the current slide, not a slide), `addChart(type)`, `changeLayout(layout)`, `changeTheme(theme)`, `deleteSlide(id)`, `onNewSlide`, `duplicateSlide(id)`. 🟢 **Duplicate slide** deep-clones the current slide with fresh slide + element ids, inserts the copy right after it in its section (`duplicateSlide` in `lib/deckOrder.js`), and selects it. 🟢 **`changeLayout`** routes through `applySlidePatch` (the same gate the Co-pilot/inline edits use), so switching layout drops collections that don't fit the new layout — a list slide never keeps agenda object items, so the canvas and the Data-tab editor never see a mismatched shape.

#### 7.2.2 Toolbar (`SlideEditor.jsx`)
| Group | Control | Status |
|---|---|---|
| History | Undo, Redo | 🟢 call `onUndo`/`onRedo`; disabled via `canUndo`/`canRedo` (§11.7) |
| Tools | Select / Pen / Image, 10 Shapes | 🟢 a **shape tool draws** on the canvas — drag to size (or click for a default), creating an on-slide `slide.elements` shape (grid-snapped + bounds-clamped via `snapDrawnBox`/`clampElement`), then reverting to Select; **Text Box** & **Image** insert an element (Image via the file picker), and all element-creating actions exit draw mode. 🟢 **Pen** draws a freehand stroke → a `path` element |
| Insert | Component menu, Text menu, Chart-type picker | 🟢 add real slides |
| Insert | Table size-picker | 🟢 inserts a `table` element on the current slide (see below) |
| Slide | Layout menu, Theme menu | 🟢 mutate current slide / deck |
| Arrange | align (L/C/R + T/M/B), distribute, z-order | 🟢 horizontal + vertical align act on a 2+ selection; 🟢 distribute evens the gaps of a 3+ selection (axis auto-picked from the bbox); 🟢 **bring to front / send to back** reorder the single selected element within `slide.elements` (`reorderElement`) — paint order is array order, so the canvas and export follow automatically |
| Misc | auto-arrange (✨), timeline toggle, version history | 🟢 auto-arrange packs a 2+ selection into a centred grid (`autoArrangeElements`); 🔴 timeline and version history are disabled `soon` icon buttons (the mock timeline drawer was removed; the real one arrives with F-MOT-2) |
| Right | Co-pilot, Export, Present | 🟢 |

Menus (`ShapeMenu`, `ComponentMenu`, `TextMenu`, `TableSizePicker`, `ChartTypePicker`, `LayoutMenu`, `ThemeMenu`) are dismiss-on-outside-click popovers. The table picker supports drag/click sizing up to 8×8 (columns × total rows, the first row being the header). 🟢 **Picking a size inserts a `table` element on the current slide**, selected, as PowerPoint's Insert → Table does — it never adds a slide (`Editor.addTable` → `addElement('table')`); the tool returns to Select and the inspector shows **Properties**, where the table's cells are edited (a draft per cell, committed on blur or Enter; add/delete row and column up to 10 columns × 21 rows). Each insert, cell commit and row/column edit is its own undo step (`useDeckHistory` `commit(updater, { isolated: true })`). A table has no rotation, opacity, fill, stroke or shadow. In the left-only layout a floating inspector appears while a table is selected. The `table` **slide layout** is unchanged and still offered by the Layout grid. 🟢 A cell is typed in on the slide as it is drawn (press a cell of the selected table; Enter goes down, Tab across), with the format bar for bold, italic, underline, size and colour of part of its text, which PowerPoint gets as well; by touch and for right-to-left text a plain field opens, which keeps the formatting. A cell shows one line, cut to its width. ⚪ Per-column widths, cell fills and alignment, and merged cells are not built.

#### 7.2.3 Left thumbnails pane (`ThumbsPane`) 🟡
Section-grouped live thumbnails (real `<Slide>` via `ScaledSlide`), active-state, click-to-select, per-slide comment badge, **＋ New slide** wired. 🟢 **drag-to-reorder** — thumbs are draggable; dropping a thumb inserts the dragged slide just before it (within or across sections), updating `sections[].slides` via the pure `moveSlide` helper (`lib/deckOrder.js`). 🟢 section-collapse chevrons and **New section** are wired (`ThumbsPane.jsx`). 🔴 the outline toggle and "more" buttons are disabled `soon` icon buttons (`IconButton soon`).

#### 7.2.4 Canvas (`CanvasSlide`, `Ruler`, `StatusBar`) 🟡
- 🟢 Renders the current slide at zoom; H/V rulers; status bar with zoom controls (20–200%, fit), live dimensions readout, and the real Settings → General snapping (`Snap: 8px grid + guides` / `off`) and ruler state (it no longer shows a static save badge or language — the top bar owns save state). 🟡 Fit still resets to 62% and zoom above ~92% has no visible effect; both move to the canvas engine (K5).
- 🟢 **Inline text editing** — double-click any HTML text field on the canvas (titles, eyebrows, bodies, subtitles, agenda/list/kpi/split/risks items, table cells) to edit it in place. Each field is an `<EditableText>` that's read-only off-canvas and an uncontrolled `contentEditable` on it; a commit (blur or Enter) builds a `fieldPatch` (`lib/slideEdit.js`) — rebuilding the whole array for nested edits — and routes through `onApplyAIPatch` → `sanitizeSlidePatch`/`applySlidePatch`, the same validated path the Co-pilot uses. The interaction overlay hit-tests through to the text on double-click. 🟢 **All roadmap labels** — lane names, month-axis labels, and milestone labels — are inline-editable too: on the canvas each renders via `EdLabel` as an HTML `<EditableText>` inside an SVG `<foreignObject>` (read-only surfaces keep the plain SVG `<text>`, so thumbnails/sorter/presenter stay pixel-identical; the edit box is capped + centred per lane so dense roadmaps don't misplace it). Each commits the **full materialized** `{ months, lanes, todayIndex }` model (`renameLane` / `renameMonth` / `relabelMilestone` in `lib/roadmapSpec.js`) through the same gate the Data-tab editor uses — committing the whole model (not a sparse field) is required so editing one label on a demo roadmap can't flip `usingDefaultLanes` and drop the default lanes / months / TODAY marker. 🟢 **Every chart label** is inline-editable the same way: category (x-axis) labels on line / bar / area (`EdLabel` with `align='middle'`), the **donut slice legend** labels, and the **multi-series legend** names — each commits the full `{ chart: { categories, series } }` via `renameCategory` / `renameSeries` in `lib/chartSpec.js` (so a data-less chart keeps its default series/categories). With the roadmap labels above, **all SVG-rendered chart/roadmap text is now editable in place** — nothing is Data-tab-only.
- 🟢 **Inline text formatting** — while editing a fixed template field, a floating **FormatToolbar** (`components/editor/FormatToolbar.jsx`) appears above it with **bold / italic / underline**, a **size** stepper, and a **colour** picker. Formatting is stored per-field on `slide.fmt[fmtKey] = { bold, italic, underline, fontSize, color }` (`lib/slideFmt.js`), with `runs` for a field formatted in part (drawn, exported, unlocked and kept through typing; on the canvas stage the bar formats the selected words, on the HTML surface the whole field), merged over the field's template style by the renderer's `E()` helper on every surface (canvas + thumbnails/sorter/presenter) and written through the same validated `fieldPatch` → `applyAIPatch` gate (`fmt` is shape-checked in `deckUtils.js`). The toolbar tracks `document` focus on `[data-fmt-key]` fields and keeps the field focused (mousedown `preventDefault`); un-setting a toggle returns the field to its template baseline (only set props are emitted). 🟢 Covers **fixed top-level fields** (title/subtitle/eyebrow/…) **and per-item fields** — agenda/list/kpi/stat items and table headers/cells — via index-keyed paths (`items.0.t`, `kpis.1.val`, `rows.0.1`, `columns.2`). The formattable vocabulary (`isFormattablePath`/`isFormattableKey` in `lib/slideFmt.js`) is the single source the renderer's `E()` and the patch gate (`isFmtMap`) both consult, so the gate accepts exactly what renders. Per-item fmt is index-keyed: stable through inline edits; reordering or deleting agenda/list items in the **Data** tab remaps the index keys (`remapCollectionFmt`) so formatting follows its item, and an AI wholesale item rewrite re-applies it by position (a rewrite that shrinks a collection leaves orphan keys that render nothing). 🟢 **PPTX export reads `fmt`** — every field exports with its formatting, `fontSize` included, because the export draws the compiled layouts (`lib/slideLayouts.js`), which read `fmt` as the canvas does. An unknown layout's generic export takes everything but the size.
- 🟢 Direct manipulation of `slide.elements` (§9): click to select, **shift-click to multi-select** (additive toggle), **marquee** (drag empty canvas to rubber-band-select overlapping elements; click empty space to deselect), drag to move (a drag on any member moves the whole selection), 8-handle resize and a **rotate handle** when exactly one element is selected. A drag commits one atomic deck update on pointer-up (no per-frame PUT). **Delete/Backspace** removes the selection, **⌘/Ctrl-D** duplicates it (offset clones with fresh ids, then selected), **⌘C / ⌘X / ⌘V** copy / cut / paste elements (an in-app clipboard — paste lands offset clones on the *current* slide, so it works across slides and repeats with a cascade), and **arrow keys** nudge the selection one grid step (Shift = ×5) — all suppressed while typing in a field (so ⌘C/⌘V there stay native). **align (left/center/right + top/middle/bottom)** acts on a 2+ selection, **distribute** evens the gaps of a 3+ selection, **auto-arrange** packs a 2+ selection into a near-square grid of uniform cells centred on the selection (`autoArrangeElements` — lays out both axes at once, unlike align/distribute), and **bring to front / send to back** z-orders the single selected element (`reorderElement` reorders `slide.elements`, whose array order is the paint order on both canvas and export) — the Arrange buttons are disabled until the right number of elements is selected. 🟢 **Group / ungroup** — **⌘/Ctrl-G** stamps a shared `groupId` on a 2+ selection and gathers its members at the topmost one's z-position (as PowerPoint's Group does, so the group is contiguous) and **⌘/Ctrl-Shift-G** strips it (`groupElements` / `ungroupElements` in `lib/elements.js`, gate-validated `groupId` in `deckUtils`); selecting any member — by click or marquee — pulls in the whole group (`expandToGroups`), so it moves / deletes / duplicates as a unit, reusing the existing multi-select transforms. 🟢 A group exports as a real PowerPoint group (`p:grpSp`, written by the post-processor `lib/pptxPost.js` — A4); each member keeps its absolute geometry inside it. A group whose members aren't adjacent in z-order (one made before ⌘G gathered them) exports ungrouped, so its stacking stays as drawn. 🟢 **A 2+ selection (group or not) gets a group transform frame** — an axis-aligned bbox whose 8 handles scale every member proportionally from the edge opposite the drag (`resizeGroup`, bbox floored at the min) and whose knob rotates the whole selection about its centre (`rotateGroup` — each child orbits the centre and its own `rot` advances); during a rotate drag the frame itself tilts rigidly with that angle (a `frameTilt` preview around the pre-drag bbox) rather than re-fitting an axis-aligned box to the rotated children each frame. Both bake into each child's geometry (no group entity in the model); the `groupId` membership is what exports as a PowerPoint group. The single-element frame (with rotated-box handles) still applies for exactly one selected. 🟡 Elements carry gate-validated `flipH`/`flipV` (A4): the canvas mirrors shapes, pictures and paths in their own frame before rotating (`elementTransform`, the OOXML order), text follows PowerPoint (flipH leaves it readable, flipV turns it 180°), export writes them natively and import keeps them — the Flip buttons arrive with C1. 🟢 **Shift-add-to-marquee** — holding Shift while sweeping the marquee adds the swept elements to the current selection (union) rather than replacing it, and a Shift-click on empty space keeps the selection instead of deselecting; a plain sweep still replaces and a bare click still deselects.
- 🟢 **Drawing shapes** — with a shape tool active (`ShapeMenu`), a drag on the canvas draws that shape at the swept box and a click drops a default-size one at the point; the gesture (`startDraw` in `CanvasSlide`) reuses the marquee preview, grid-snaps + per-type-floors the box (`snapDrawnBox`), commits through `onAddElement` → `createElement` (which `clampElement`s the new element on-slide), selects it, and reverts to Select. In draw mode the overlay shows a crosshair, element hit boxes are click-through, and the selection frame hides. 🟢 **Freehand Pen** — a sweep (`startPen`) captures slide-coord points (decimated to a `PEN_MIN_GAP` so a slow stroke stays lean), previews a live polyline, and commits a `path` element on release (`pathFromStroke` → box + 0..1 box-relative points, so it rides every move/resize/rotate untouched); a click / sub-threshold tremor draws nothing. The `path` renders as an SVG polyline (`vector-effect:non-scaling-stroke`) and exports faithfully as pptxgen custom geometry (`custGeom` — points scaled to box inches, no fill → `<a:noFill/>`). Its points are gate-validated (≥2 finite pairs) and the renderer/export drop malformed points via the shared `isFinitePoint`.
- 🟢 **Context-aware right-click menus**, built from registry command ids (only commands that are wired and applicable show, with their real shortcuts):
  - **On an element:** selects it (or keeps the multi-selection it belongs to) and offers Cut / Copy / Paste / Duplicate / Delete, Bring to front / Send to back, and Group / Ungroup.
  - **On the canvas:** Paste, Select all, Generate with AI, the **Change layout** / **Apply theme** drill-in choosers, and New / Duplicate / Delete slide.
  - **On a thumbnail:** makes that slide current, then offers New / Duplicate / Delete slide.

  Menus position from the canvas rect (thumbnail menus at the pointer) and dismiss on any outside click.

#### 7.2.5 Right inspector (`InspectorPane` / `FloatingInspector`) 🟡
Tabs: **Design / Properties / Data / Animate**.
- **Design panel** 🟡 — 🟢 **Theme swatches** apply a deck theme (`onChangeTheme`) and mark the active one; 🟢 the **accent token** mirrors the live deck theme (its swatch + value track `deck.theme`, single-sourced with the swatches via `accentColor` in `ThemeMenu.jsx`); 🟢 **Components rail** inserts a component slide (`onAddComponent` → `createComponentSlide`). 🟢 the **Layout grid** swaps the current slide's layout (`onChangeLayout`, sharing `LAYOUT_OPTIONS` + the `.layout-grid`/`.layout-opt` styling with the toolbar Layout menu so the two pickers can't drift; the active card mirrors the slide's layout). 🟢 the **H1 token** is a real **deck-level heading scale** — a presets select (`HEADING_SCALES`) that sets `deck.headingScale`, multiplying every layout's title baseline on the canvas (`headingPx`, single-sourced into `<Slide>`'s `<h1>` size) *and* the PPTX export (through the compiled layouts; an absolute per-title `fmt.fontSize` overrides it on both); the row shows the live resulting current-slide title px. `resolveHeadingScale` clamps it on read (deck-level fields bypass the slide gate — the same resolve-at-read defence as `resolveNotes`). 🟡 the **ink token** is now an honest readout of the canvas slide ink (`#0a0a0b`); ink *editing* is deferred — the canvas (light-bg/dark-text) vs export (dark-bg/white-text) colour-scheme divergence is a separate reconciliation.
- **Properties panel** 🟢 — `X/Y/W/H`, angle, opacity, and fill bind to the selected element live. Colours are labelled by meaning: a shape's **Fill**, a text element's **Text colour** (stored in `color` since A3 — `lib/normalizeDeck.js` migrates the legacy text `fill` on every server load/write and in AI patches, freeing `fill` for a future text-box fill). An **image** gets **Picture → FIT**: Fill (`cover`, the default) / Fit (`contain`) / Stretch, single-sourced via `objectFitOf` and exported with pptx `sizing` against the picture's natural aspect (`lib/imageSize.js` reads it from the data-URL header). Dropdowns use the shared `Select` primitive (one chevron). For a **text** element, font **family**, **size**, **line spacing**, **align**, and **bold/italic/underline** are wired too (stored on the element, rendered by `ElementView`, committed via the same `onUpdateElement` path). Line spacing is a multiplier (`lineSpacingOf`, default 1.2, clamped positive) single-sourced across the canvas `line-height` and the export `lineSpacingMultiple` — so multi-line text matches (it previously diverged: canvas 1.2 vs the export's pptx default). 🟢 A **box shape** (rect / rounded rect / ellipse — `isStrokeableShape` in `lib/shapes.js`) also gets a **stroke** (outline colour + px width + a **dash style** — solid / dashed / dotted): rendered as a CSS `border` (inset via `box-sizing` so the footprint holds; `border-style` is the dash), gate-validated (`stroke` hex + non-negative `strokeWidth` + `strokeDash` enum), and exported as a pptx `line` (dash → `dashType`). The pen **`path`** reuses this Stroke section (its stroke is its only colour, no fill), with the dash rendered as an SVG `stroke-dasharray` on its polyline. `STROKE_DASHES`/`dashArray`/`dashType`/`borderStyle` are single-sourced in `lib/elements.js` (the gate shares the same `STROKE_DASHES` vocabulary). A malformed/persisted dash (a gate-bypassing write) degrades to **solid** on both surfaces — `borderStyle` clamps the CSS keyword (an invalid `border-style` would otherwise drop the whole `border` shorthand and vanish the outline) and `dashType` returns nothing — the same defence `isRenderableShadow`/`isRenderableGradient` give the shadow/gradient. 🟢 **Clip-path polygons** (triangle/star/hexagon/…) also stroke now: a CSS border is clipped away, so the canvas overlays an SVG `<polygon>` outline (`clipPoints` parses the shape's `clip-path` into the same 0..1 points; `vectorEffect="non-scaling-stroke"` keeps the width in slide-px) over the unchanged clip-path fill div — so fill/gradient/shadow stay CSS while the outline draws. `isStrokeableShape` now includes the polygons, so the inspector Stroke control, the canvas, and the export `line` all enable together. Only the **line** shape (itself a stroke) takes no outline. 🟢 **Any** element also takes a **drop shadow** (a `shadow` toggle seeding `{ color, blur, x, y }`): rendered as a CSS `filter: drop-shadow` (which follows the painted shape, clip-path included), gate-validated as a nested object, and exported as a pptx outer `shadow` (x/y→polar offset/angle, px→pt, opacity = a shared soft alpha × the element opacity clamped to 0–100, so canvas == export). Because the server write paths (PUT `/api/deck`, MCP `update_slide`) bypass the deck gate, both surfaces guard on `isRenderableShadow` — a malformed/persisted shadow (missing field, non-hex colour, non-finite offset) is skipped on the canvas *and* the export rather than rendering an invalid filter / a corrupt pptx. `SHADOW_OPACITY`/`dropShadowCss`/`isRenderableShadow`/`DEFAULT_SHADOW` are single-sourced in `lib/elements.js`. 🟢 **Any shape** (box, clip polygon, or line — `isFillableShape`) also takes a **gradient fill** (a `gradient` toggle seeding `{ from, to, angle }`): rendered as a CSS `linear-gradient` that overrides the solid `fill`, gate-validated (hex stops + finite angle). 🟢 pptxgen has no shape gradient, so the export writes the **midpoint blend** (`mixHex`) of the two stops and the post-processor (`lib/pptxPost.js`, A4) swaps it for a real two-stop linear `a:gradFill` (CSS angle → `a:lin ang`, opacity kept on both stops). Both surfaces share `isRenderableGradient`, so a malformed gradient falls back to the solid `fill` on each. `DEFAULT_GRADIENT`/`linearGradientCss`/`isRenderableGradient` are single-sourced in `lib/elements.js`.
- **Data panel** 🟢 — in-app authoring for the data-driven layouts (`DataPanel`): a chart slide gets a **TYPE** select (Line / Bar / Area / Donut — `chartTypeOf` shows the type the canvas draws, pie as Donut) and a categories×series grid (`ChartDataEditor`), a roadmap slide gets a lanes/milestones editor with state selects (`RoadmapLanesEditor`), and agenda/list/kpi/split slides get a per-item editor with add / delete / move-up-down reorder (`ListItemsEditor`, parameterised by the layout's collection + field schema — `items` for agenda/list, `kpis` for KPI, `stats` for split); other layouts show a hint. The chart/roadmap editors render the same normalized model the canvas/export draw (`chartData` / `roadmapModel` — a data-less starter materializes its fallback as editable rows) and commit full `{ chart }` / `{ lanes, months, todayIndex }` patches (the roadmap materializes its whole model so the demo TODAY marker survives the fork); the items editor commits `{ <collection> }` (plus a `remapCollectionFmt`-migrated `{ fmt }` on reorder/delete, so per-item formatting follows its item). 🟢 A **table** slide gets a 2D grid editor (`TableDataEditor`) — edit every header/cell, add/delete a column or row — committing `{ columns }`/`{ rows }` plus a `remapTableFmt`-migrated `{ fmt }` on delete (the 2D analogue: `columns.C` + `rows.R.C` keys follow their cell). ⚪ Row/column reordering within the table is a follow-up. All route through the Co-pilot's validated patch path (`onApplyAIPatch` → `sanitizeSlidePatch`), so the inspector and the AI share one schema gate.
- **Notes panel** 🟢 — a **Speaker notes** tab (`NotesPanel`) for every slide: a textarea that materializes `resolveNotes(slide)` — the authored `slide.notes`, else the bundled `SPEAKER_NOTES` starter — so what's shown is exactly what the PPTX export (`addNotes`) emits (the same "fallback as editable" pattern as the chart/roadmap editors; the presenter shows the same, with its own nudge fallback for a slide left empty). An edit commits `{ notes }` through the shared patch gate (`onApply` → `sanitizeSlidePatch`, which now validates `notes` as a **string** — matching `resolveNotes`, which ignores a non-string and would otherwise persist an inert value); clearing to `''` is an intentional "no notes" (`resolveNotes` honours an empty string rather than falling back). Complements the Co-pilot's "Generate speaker notes" with a manual authoring path.
- **Animate panel** 🟡 — 🟢 the **Transition** controls are wired: **TYPE** (a select over `TRANSITION_TYPES` — none/fade/slide/morph) and **DUR** (ms) read the live `slide.transition` (else a none/480ms default) and commit the whole `{ type, duration }` through the shared patch gate (`onApply` → `sanitizeSlidePatch` → `isValidTransition` in `deckUtils.js`, the same path the Data/Notes panels use — gating it to a known type + a positive duration with no extra keys, the strict shape of `isShadow`/`isGradient`; the panel commits both halves so a single-field edit can't drop the other). 🟢 the **Co-pilot** can author it too — `transition` is enumerated in the `editSlide` prompt (`llmClient.js`), so an instruction like "add a fade transition" emits a gated patch. 🟢 the **presenter plays** it on advance — `transitionAnim` (`lib/transitions.js`) maps the transition to a CSS entrance (fade/slide/morph keyframes in `apps/playground/src/host.css`; the stage is keyed on the slide index only when it animates, so the entrance replays on advance to an animated slide while plain slides reconcile in place; 'morph' is approximated as a soft blur dissolve — entrances avoid `transform: scale`, which would corrupt `ScaledSlide`'s getBoundingClientRect measure). 🟡 the **Builds** list is now a real editor — add / delete / retype per-slide entrance builds (type ∈ fadeIn/riseIn/zoomIn), committed as a gated `slide.builds` array (`BUILD_TYPES`/`isValidBuild` in `deckUtils.js`, the same strict shape as the transition gate; settable by the Co-pilot/MCP too). ⚪ timing (delay/duration) controls, per-element targeting, and presenter playback of builds are follow-ups (v1 stores `{ type }` only — timing fields land with their controls). ⚪ The PPTX export carries no transition or build animations (pptxgenjs 3.12 exposes no animation API).

#### 7.2.6 Timeline drawer ⚪
Removed — the toolbar button is a disabled `soon` control until the animation model (F-MOT-2) gives it real data.

### 7.3 Sorter — `SorterView.jsx` 🟢
- 🟢 Grid mode: section-grouped slide cards (live thumbnails); click-to-select, double-click opens the slide in the editor. Outline mode toggle 🟢.
- 🟢 **Drag-to-reorder** — grid cards are draggable; dropping a card inserts the dragged slide just before it (within or across sections) via the pure `moveSlide` helper (`lib/deckOrder.js`), shared with the editor's thumbnail rail through the `useReorderDrag` hook. Each section is also a drop target (`sectionDropProps`), so a card dropped on a section's empty area appends to it — letting a freshly-created empty section be populated by drag (card drops `stopPropagation` so a precise insert wins over the append fallback).
- 🟢 **Section CRUD** — toolbar **New section** appends an empty section (`addSection`); each section header has inline **Rename** (`renameSection` — blank or unchanged names are rejected and return the same deck ref, so a no-op rename never triggers a sync write) and **Delete** (`deleteSection`). Deleting merges the section's slides into a neighbour (previous, or next if it was first) so none are lost and `flattenDeck` order is preserved; a deck always keeps ≥1 section, and the Delete button is **disabled on the last remaining section** so the invariant is visible rather than a dead click. All commit through `App`'s `commit` (the undo/redo setter, §11.7, so edits are both synced and undoable), and the whole editing surface is hidden when `SorterView` is rendered without `onDeckChange` (read-only).
- 🟢 **Rearrange with AI** — the toolbar button sends a compact deck outline (id + title + layout + section) to the Co-pilot (`suggestSlideOrder` in `lib/llmClient.js`) and applies the returned id order via the pure `applySlideOrder` (`lib/deckOrder.js`), which re-chunks the new sequence back into the sections by their current sizes (so a slide's section follows from its new position — the prompt tells the model this) and tolerates the model dropping/duplicating/omitting ids (no slide is ever lost). The button shows a **Rearranging…** busy state and is hidden in read-only mode. 🟢 **Classified failures** — the proxy answers errors with real statuses and a machine-readable `reason` (§11.4); `callLLM` throws a typed `LLMError` and the toolbar shows the matching copy via `describeLLMError` (no key configured / key rejected / rate-limited / provider detail / dev server unreachable), cleared on the next attempt. A `null` order now genuinely means "the model answered but the order was unusable" and says so; a genuine "already optimal" result stays silent. While the request is in flight the Sorter stays editable, and a stale order is dropped if the deck's section structure changed under it (a section-aware signature snapshot).
- 🔴 filter/sort ("All sections" / "By order") — disabled `Soon` buttons. ⚪ Spec: Outline-mode reorder/CRUD (grid is the editing surface for now — when Outline becomes editable, lift the rename-draft + drag state from `SorterGrid` up to `SorterView`); MCP/server section-CRUD tools (`api.js` has no `add_section`/`delete_section`, and `reorder_slides` collapses sections — section CRUD is client-only today, so the helper and server section models can drift).

### 7.4 Settings — `SettingsView.jsx`
Left nav: General / Appearance / AI & Co-pilot / Export defaults / Shortcuts.

| Section | Status |
|---|---|
| **AI & Co-pilot** | 🟢 provider cards (6), API key (show/hide, persisted), "Test connection" (routes through `callLLM`, shows the classified failure reason via `describeLLMError` in an always-mounted `role="status"` region; any settings edit resets the verdict and discards an in-flight test via a sequence token), **Base URL persisted** for the endpoint-configurable providers (Local + Custom, `hasBaseUrl` catalog flag; unset shows the effective default as a placeholder; `callLLM` forwards `settings.baseUrl` *only* for those providers so a stale Local URL can't hijack OpenAI/Anthropic requests; "Reset to defaults" clears it), model picker, **Temperature** + **Max tokens** persisted, per-task **routing** select. **Top-p** persisted and forwarded end-to-end (`settings.topP` → `callLLM` → proxy `top_p`). |
| **Appearance** | 🟢 theme / accent / density / editor-layout — all bound to `tw`/`setTw`, live + persisted. |
| **General** | 🟢 honest post-`ui-honesty-pass` (v2026.07.23): **snap-to-grid** + **show-rulers** are wired end-to-end — persisted to `localStorage['stagecraft.general']` (single-sourced via `lib/generalSettings.js`) and read by the canvas (`CanvasSlide` skips the grid snap / `Ruler` self-gates). **Canvas renderer** (on by default; off uses HTML) draws the editor's thumbnails, the sorter and the presenter on `<canvas>`, and shows each deck's first slide on its Home card (`SlidePicture`; `docs/CANVAS-EDITOR.md` K4). **Canvas editor** (on by default; off uses HTML) edits the slide on a canvas stage instead of HTML, typing included (`SlideSurface`; K5). **Autosave** ("Always on"), **default slide size**, **language**, **spell-check** are visibly disabled with a "Soon"/"Always on" affordance and **persist nothing** — no inert values, no toggle that lies (they had no behavior to bind). |
| **Export defaults** | 🟢 **Default format** (PPTX / PDF) and **Speaker notes** persist to `localStorage['stagecraft.export']` (`lib/exportSettings.js`) and preselect the export dialog; 🔴 Quality, Live data snapshot and Slide numbers are disabled `Soon` rows (as are the dialog's QUALITY / COMMENTS fields). |
| **Shortcuts** | 🔴 reference list, display-only. |

Persistence: `localStorage['stagecraft.ai']` (AI), `localStorage['stagecraft.general']` (General). Reset-to-defaults 🟢 (AI); General has no explicit reset button yet.

### 7.5 Presenter — `PresenterView.jsx` 🟢
- 🟢 Current + next slide (scaled), section label, speaker notes from `SPEAKER_NOTES`, elapsed clock from 00:00 with **Reset**, and an optional talk target from Settings → General → Presenting (`presentTarget`, minutes; none by default) — the clock turns amber once it's passed, progress dots, prev/next, keyboard (`← → space Esc`, `B` blackout).
- 🟢 **Laser tracks the pointer** — while enabled, the dot follows the cursor over the slide (positioned in percent of the slide container via `pointerToPct` in `lib/laser.js`, so it lands true at any scale; hidden when the pointer leaves). 🟢 **Blackout overlays** the slide with solid black, toggled by the control button or the `B` key.
- 🟢 **Slide transitions play on advance** — the entering slide animates with its `slide.transition` (set in the Animate panel) via a CSS entrance: `transitionAnim` (`lib/transitions.js`) maps `{ type, duration }` to a `present-fade`/`-slide`/`-morph` keyframe, and the stage is keyed on the slide index so the animation re-runs each advance. A `none`/absent transition is an instant cut. (Editor-only — the PPTX export carries no transition.)

---

## 8. AI & Co-pilot

### 8.1 LLM client — `lib/llmClient.js` 🟢
Reads `localStorage['stagecraft.ai']`. All calls route through **`POST /api/llm`** so keys never live in page JS. Normalizes Anthropic (`content[].text`) and OpenAI (`choices[].message.content`) response shapes.

Exports:
- `callLLM(messages, options)` — core.
- `generateSlide(prompt, context)` — asks for a single JSON slide object; strips code fences; falls back to a text slide on parse failure.
- `rewriteText(text, instruction)` — returns rewritten copy.
- `suggestImprovements(slide)` — returns 2–3 suggestions.

### 8.2 Co-pilot drawer (`DefaultAIDrawer`) 🟢
In-editor panel: suggestion chips + freeform prompt + Send. **The reply now edits the current slide.** A send (chip or freeform) calls `editSlide(slide, instruction)` (`lib/llmClient.js`), which returns a partial-slide **patch** (JSON, id stripped); the drawer applies it through the `onApplyAIPatch` editor callback → `applySlidePatch(deck, curId, patch)` (`lib/deckUtils.js`), and confirms which fields changed (or falls back gracefully when the model returns no usable JSON). "Generate speaker notes" yields a `{ notes }` patch; the Presenter prefers `slide.notes` over the bundled `SPEAKER_NOTES`.

### 8.3 Provider matrix 🟢 (config) / availability per key
Anthropic · OpenAI · Google · OpenRouter · Local (Ollama/LM Studio, no key) · Custom (OpenAI/Anthropic-compatible, `baseUrl`). The middleware currently implements Anthropic and OpenAI-compatible paths (§11.4); Google/OpenRouter/Local resolve through the OpenAI-compatible path or `baseUrl`.

---

## 9. Selection & direct manipulation 🟡 → ⚪

**Now 🟢 (core):** a per-slide **element overlay model** — `slide.elements[]` of `{id, type, x, y, w, h, content?}` in 1920×1080 space, rendered everywhere the slide renders (`ElementsLayer` in `SlideRenderer`, on top of the layout template). Pure geometry lives in `lib/elements.js` (`snap`/`createElement`/`moveElement`/`resizeElement`/`updateSlideElements`, gated + unit-tested): click-to-select, drag-move, 8-handle resize, all snapped to the 8px grid and clamped to the slide. The Text/Shape toolbar tools create elements; the Properties panel binds x/y/w/h to the real selected element; Delete removes it. State + mutations are owned by `Editor` (`selElId`, `addElement`/`updateElement`/`deleteElement`).

**Also 🟢:** the Properties panel binds **angle (`rot`), opacity, and fill** to the selected element, and a **Content** field edits text elements; `ElementView` renders rotation/opacity/fill. (Element schema gains optional `rot`, `opacity`, `fill`.)

**Still ⚪ (follow-ups):**
- ~~Per-element typography (font family/size/weight/align for text).~~ ✅ Done — the Properties panel binds family/size/align/bold/italic/underline on a text element (§7.2.5).
- ~~Rotate the selection overlay (resize handles + rotate knob) to track a rotated element, which also needs rotate-aware resize math.~~ ✅ Done — 🟢 the selection frame + hit-box rotate with the element (`rotStyle`), and a rotated element resizes along its local axes keeping the opposite edge fixed in screen space (`resizeRotated` in `lib/elements.js`, via `rotateVec`). ✅ The line visual/grab/resize gap is resolved — a `line`'s height **is** its stroke thickness (model == visual == hit-box == export), an adjustable dimension floored at `MIN_LINE_THICKNESS` (2px, thinner than the normal `MIN_SIZE`) rather than capped at 8px. So a rotated rule's handles track its real visual at any thickness. ✅ A thin rule is still easy to select/grab — its **click + selection-outline box pads to a `HIT_MIN` minimum** (`hitBox` in `lib/elements.js`, centred on the element) while the visual stays at `el.h`; the resize handles deliberately stay on the real geometry (so a handle drag still tracks the true edge — no padded-frame disconnect).
- Selection set: shift-click multi-select ✅, marquee drag-rectangle ✅, shift-add-to-marquee ✅, align (horizontal + vertical) ✅, distribute ✅, and a rotate handle ✅ all shipped.
- 🟢 **Alignment guides** — dragging a single element snaps its edges/centre to other elements' edges/centres and the slide edges/centre (`alignSnap` in `lib/align.js`, within a ~6px tolerance), drawing a guide line per snapped axis; grid-snap still applies otherwise. (Multi-element drags stay grid-only.)
- 🟢 **Image insert** — the toolbar Image button opens a hidden file picker; the chosen file is validated + read to a data URL (`readImageFile`, ≤10 MB, image MIME only) and added as an `image` element. A rejected pick (wrong type / too large / read error) surfaces its message as an **error toast** rather than a silent `console` log — a reusable transient-notification surface (`useToasts` hook + `<Toaster>`, a `role="status"` polite live region; toasts auto-dismiss after 5 s, are capped at 4, and have a dismiss button). Mounted in `SlideEditor` today; the hook/component are app-agnostic for future producers.
- ~~AI-authoring elements (the `elements` field isn't in the AI-patch whitelist).~~ ✅ Done — 🟢 `elements` is in the slide-patch gate (`deckUtils.js`): the whole array is validated against exactly what `ElementView` renders — a required string `id`, `type` single-sourced through `shapeDef` (shapes + text/image), finite `x/y/w/h`, a hex `fill` (required on every fill-bearing element — text/line/shape — so canvas == export; only `image` is exempt), a positive `fontSize`, an `align` of left/center/right, and a `data:image/` `src` (no remote fetch), and every key known + correctly typed (replace-not-merge: one bad entry rejects the field; an own-property lookup so a JSON-parsed `__proto__` key is rejected, not called). On apply (`Editor.applyAIPatch`) the order is **mint ids → validate → clamp**: `assignElementIds` (`lib/elements.js`) mints fresh unique ids on the raw elements (outside the reducer, StrictMode-safe), the gate validates strictly (no coercion launders a bad value), then each validated element is clamped to the slide like a manual create. The Co-pilot's `editSlide` prompt describes the full overlay vocabulary — text/shapes/lines (the shape list single-sourced from the `SHAPES` registry, so it can't drift) **plus the styling fields the gate accepts**: `stroke`/`strokeWidth`/`strokeDash` (dashed/dotted outlines), `gradient`, `shadow`, `opacity`, `rot`, and text `lineSpacing` — so it can author styled elements (a dashed callout, a gradient card, a drop-shadowed title), not just flat fills. **Existing image elements are preserved automatically** (`mergeOverlay` keeps the slide's images *at their stack/paint position* and drops any image in the AI reply) — the model can't round-trip a (large) data URL in its response, so images stay user-managed; the AI overlay replaces only the text/shape/line elements. (⚪ The Co-pilot can't create or reposition images.)

---

## 10. Deck theme vs. app accent

- **App accent** (§5) tints the *editor UI*.
- **Deck theme** (`deck.theme`) tints *slide content* and is changed by the toolbar **Theme menu** 🟢 and Settings is unrelated. Themes: indigo, emerald, amber, coral, magenta, slate (PPTX uses matching hex in §12).

---

## 11. MCP HTTP API — `vite.config.js` 🟢

In-memory `deckState` (one deck). CORS `*`. JSON bodies.

### 11.1 Health & manifest
- `GET /api/health` → `{ ok, version }`.
- `GET /api/mcp` → capabilities manifest: name, description, and **tools** (`get_deck`, `add_slide`, `update_slide`, `delete_slide`, `reorder_slides`, `set_theme`) with JSON input schemas.

### 11.2 Deck & slides (REST)
| Method | Path | Behavior |
|---|---|---|
| GET | `/api/deck` | current deck (or `{}`) |
| PUT | `/api/deck` | replace deck (editor sync target) |
| GET | `/api/slides` | `deck.slides` |
| POST | `/api/slides` | append slide (`text`/"New slide" defaults), add id to last section |
| PUT | `/api/slides/:id` | shallow-merge updates |
| DELETE | `/api/slides/:id` | remove from pool + sections |

### 11.3 Tool calls
`POST /api/mcp/tools/call` with `{ name, arguments }`. Dispatches the six tools against `deckState`. `add_slide` mints `slide-<ts>` and appends to the last section; `reorder_slides` reorders the pool by id list; `set_theme` sets `deck.theme`. Errors: `400` when no deck loaded / unknown tool, `404` not found.

### 11.4 LLM proxy
`POST /api/llm` with `{ messages, provider, model, apiKey, baseUrl, apiFormat, temperature, maxTokens, topP }` (`topP` optional → provider `top_p`; 0 is a real value, nullish-checked; **sampling params are exclusive** — a configured `top_p` replaces `temperature`, since Claude 4+ rejects both together; `callLLM` treats `topP: 1` as unset).
- `anthropic` → `POST https://api.anthropic.com/v1/messages` (`x-api-key`, `anthropic-version: 2023-06-01`).
- otherwise → `POST {baseUrl||https://api.openai.com/v1}/chat/completions` (`Authorization: Bearer`).
Returns `{ text }`. Errors return `{ error, reason? }` with a real status: **401 `unconfigured`** when no key is set and the endpoint needs one (Anthropic, or OpenAI-compatible without a custom `baseUrl`) — caught before any provider call; provider **4xx pass through** classified (`auth` for 401/403, `rate-limit` for 429, else `provider`); everything else upstream (5xx, network throw, 2xx-with-error-body) is **502**. `callLLM` maps these to a typed `LLMError({ reason })`, adds `network` for an unreachable proxy, and `describeLLMError` renders the user copy (taxonomy minted server-side, parity-locked by a test).

### 11.5 Export trigger
`POST /api/export/pptx` → acknowledges; real bytes are produced client-side (§12).

### 11.6 Round-trip sync 🟢 (🟡 persistence)
The store carries a monotonic **`rev`** counter, bumped on every mutation (deck PUT, slide REST writes, and all writing tools). `GET /api/deck/state` → `{ deck, rev, activeId }`; `PUT /api/deck` returns `{ rev, activeId }`. The app-level **`useDeckSync`** hook (`src/hooks/useDeckSync.js`) reconciles on mount (adopt a pre-existing server deck, else seed ours), pushes local edits (**debounced ~300 ms trailing** — per-keystroke editing in the Data tab/Co-pilot coalesces into one PUT per pause; the initial seed is immediate), and polls `/api/deck/state` (~1.5 s) — adopting the server deck whenever `rev` advances past the one it last wrote, while suppressing the echo PUT. It also **tags each write with `?forId=<activeId>`** so a stale in-flight PUT is dropped (not applied to a deck the user just switched to), and exposes `adopt(deck, rev, id)` for the open path to adopt without echoing. **MCP/agent edits render live, and edits are durable** (§17). Last-write-wins; no operational-transform/CRDT merge.

### 11.7 Undo / redo 🟢
The app-owned deck state is wrapped in **`useDeckHistory`** (`src/hooks/useDeckHistory.js`), a past/present/future snapshot stack (deck updaters already return fresh immutable objects, so snapshots are distinct references — no cloning). It exposes **two setters by design**: `commit` records an undoable edit (passed to Editor + Sorter as `onDeckChange`), while `reset` replaces the deck **without** history (wired to `useDeckSync` as the adoption setter, and used by the deck-open path) — you can't sanely undo across a different document or a superseding external edit. Rapid edits within **`COALESCE_MS` (500 ms)** collapse into one undo step (so typing a word is one undo, not one-per-keystroke; drags already commit once on pointer-up), and the stack is capped at **`MAX_HISTORY` (50)**. Bound to `⌘/Ctrl+Z` / `⌘/Ctrl+Shift+Z` (and `⌘/Ctrl+Y` for redo) at the App level (§4.4); a post-undo edit branches (clears redo). The undo/redo guard uses `isTextEditingTarget` (text fields only), distinct from the broader `isTextEntryTarget` that guards canvas hotkeys (`lib/domEvents.js`). 🟢 The editor toolbar also leads with **Undo / Redo** buttons (`canUndo` / `canRedo` drive their disabled state), threaded `App` → `Editor` → `SlideEditor`.

---

## 12. PPTX export — `lib/pptxExport.js` 🟢

`exportToPPTX(deck)` builds a `pptxgenjs` deck and triggers a download. A template layout exports what the canvas compiles it to (`lib/slideLayouts.js`): the same boxes, text, sizes and colours, mapped one to one, with the deck theme (`deck.theme`) supplying the accent. PowerPoint sets the text itself, so line breaks can still differ, and the monospace labels export as Courier New.

| Layout | Mapping |
|---|---|
| cover / agenda / divider / kpi / split / text / list / risks / thanks | 🟢 text boxes and shapes at the canvas's own positions, over the layout's background |
| table | 🟢 one native, editable PowerPoint table with the layout's column widths, row heights and cell styles |
| **roadmap** | 🟢 **native PPTX timeline** — month axis, status-coloured lane bars, optional TODAY marker, and a legend, as shapes and text drawn from the same geometry as the canvas (`lib/chartGraphic.js`), in the same colours. |
| **chart** | 🟢 **native PPTX chart** (`addChart`) — editable in PowerPoint, where the canvas draws its own and in its colours (one series of bars has its last bar stand out and its values over the bars). PowerPoint picks the axis scale. Both surfaces read the slide's `chart: { categories, series }` through the shared **`chartData`** helper (`lib/chartSpec.js`), so they show the same numbers; `chartSpec` maps the type (bar→vertical columns, line, area, pie/donut→doughnut, default line) for pptxgenjs. Both fall back to matching demo data when a slide carries none. |
| **elements overlay** | 🟢 a `table` element exports as one native PowerPoint table at its box (equal columns and rows, the canvas's header band, rules and text size; a line break in a cell is a space; left out of a PowerPoint group, which cannot hold a table). 🟢 the free-form `slide.elements` layer (text / shapes / line / image) is drawn over every layout via `addElements`: px→inch at a single 192 px/in scale (font px×0.375→pt), rotation + opacity (→ `transparency`), shape-type → `pptxgenjs` `ShapeType` (rect/roundRect/ellipse/triangle/diamond/pentagon/hexagon/star5/rightArrow; a rounded box keeps its corner radius), text with no insets and the canvas's line spacing, a line as a rect at its real (adjustable) thickness, and images embedded from their data URL, honouring their fit (cover/contain → pptx `sizing` from the image's natural size; stretch, or an unreadable size, → stretched). 🟡 text auto-fit isn't reproduced exactly. |

🟢 **Multi-series on the canvas** — `LineChart`/`BarChart`/`AreaChart` render every series (N lines / grouped bars / overlaid areas) on one shared axis (scaled to the max across all series), with a swatch legend naming each. A single series keeps the original look (area fill + value badge, no legend) so the demo is unchanged; a donut still composes a single series over its categories.

🟢 **Series-colour parity** — canvas and export draw each series the same colour: one ordered palette in `chartSpec.js` (`CHART_SERIES_OKLCH` for the SVG canvas, `CHART_SERIES_HEX` — the exact sRGB equivalents — for pptxgenjs). The export uses it directly (no theme-tint) so it mirrors the screen.

🟢 **Canvas colour-scheme parity** — each slide exports in the scheme the canvas renders it in (`layoutBackground` and the compiled text colours, from `lib/slideScheme.js`): content layouts white with `#0A0A0B` ink, an ink/accent cover, divider and thanks dark. The deck theme supplies only the accent (`THEME_ACCENT`). (Previously every slide exported on a dark theme background.)

🟢 **PowerPoint sections** — one section per deck section that has exported slides (unnamed → "Section N", duplicate names uniquified); the export loop files each slide with its `sectionTitle` (pptxgenjs would otherwise drop section-less slides into "Default-N").

🟢 **Text anchor** — a text element's `valign` (top/middle/bottom, default middle) exports as the pptx `valign`, matching the canvas flex alignment.

**Spec (⚪):** expand roadmap to a real table/shape timeline. (Export-modal range ✅ + notes ✅ — §13; quality is N/A for vector PPTX.) Transitions/gradients via zip post-processing — see `docs/POWERPOINT-PARITY.md`.

### 12.1 PPTX import — `lib/pptxImport.js` 🟢
`importPptx(data, { fileName })` → `{ deck, warnings }`, entirely client-side (JSZip + DOMParser). Every slide becomes a `blank` slide whose `elements` reproduce the source in the 1920×1080 space (uniform scale; non-16:9 letterboxes): text boxes + placeholders (geometry and text style inherited slide → layout → master → `txStyles`; theme fonts; bullets per level; `normAutofit` scale; anchor; line spacing), preset shapes (solid / gradient / style-ref fills, outlines; outline-only → closed stroked `path`; unknown presets → rect, warned), connectors → rotated `line`s, groups (child space mapped, shared `groupId`), flips (`flipH`/`flipV`; lines bake them into their endpoints), pictures + picture backgrounds (data URLs; EMF/WMF/external skipped, warned), master/layout art (unless `showMasterSp="0"`), native tables → grouped cell grids, speaker notes, transitions, sections, title/author. Colours resolve through the colour map / `clrMapOvr` / theme with `lumMod`/`lumOff`/`tint`/`shade`/`alpha`. Charts/SmartArt/OLE become labelled placeholders + warnings. Every element passes `isValidElement` (the patch gate). Text keeps its runs and paragraphs (bullets and numbers as real ones, levels, indents, spacing, strike, highlight, super/subscript, letter spacing), with the first run's style as the box's defaults; links, caps, first-line indents and exact line spacing are not kept. 🟡 Table styles aren't applied, slide size is fixed 16:9. Full gap analysis + roadmap: `docs/POWERPOINT-PARITY.md`.

---

## 13. Export modal — `ExportModal.jsx` 🟡
Format chooser 🟢 **keyboard-accessible** (v2026.07.23.2) — the options are an ARIA **radiogroup** (`role="radio"` + `aria-checked`, roving tabindex, arrow-navigation that wraps over enabled options and skips the disabled ones, Enter/Space to select, a `:focus-visible` ring): **PPTX 🟢** and **PDF 🟢** (`lib/pdfExport.js`, one raster page per slide: its canvas picture, or a screenshot of its HTML with the Canvas renderer setting off) are selectable; Keynote / PNG seq / MP4 / Link are visibly disabled with a "Soon" affordance and cannot be selected by any input (mouse or keyboard) — the silent close-with-no-output path is gone. **NOTES is 🟢 wired** — the Include/Exclude select feeds `exportToPPTX(deck, { includeNotes })`, which attaches each slide's speaker notes (`slide.notes`, else the bundled `SPEAKER_NOTES`, mirroring the presenter) via `slide.addNotes`. 🟢 **RANGE is wired** — From/To inputs (1-indexed over the flattened slide order; `exportToPPTX` and the modal both measure it via `flattenDeck`, single-sourced) commit an inclusive `range` that the exporter slices, sent only when it narrows the deck. QUALITY/COMMENTS are 🔴 disabled `Soon` fields — they're rasterisation / comment-model concepts with no honest effect on a *vector* PPTX; they apply once a raster format / comments model exists. 🟢 The format and NOTES preselect from **Settings → Export defaults** (`lib/exportSettings.js`). 🟢 The footer states what will be exported (`PPTX · 12 slides`, tracking the range) instead of the former invented "~6.4 MB · est 4s" estimate. ⚪ Spec: PNG sequence (canvas of each `ScaledSlide`).

---

## 14. Templates — `TemplatePicker.jsx` 🟢
Category-filtered gallery with visual `TemplatePreview` per `vibe`. 🟢 filter; 🟢 **picking a template creates a real library deck** — `templateDeck(template)` (`lib/templateDeck.js`) builds a themed starter (`vibe`→theme via `vibeTheme`, a cover titled after the template + a **per-vibe multi-section skeleton** of placeholder slides in the layouts that fit the category — e.g. Ledger: kpi/chart/table/risks, Substrate: agenda/chart/roadmap/risks — closing with a thanks slide; Blank and unknown vibes stay minimal cover+text), which `App.handlePickTemplate` persists via `createDeck(name, deck)` (`POST /api/decks`) and opens in the editor. 🟢 **search** — the box filters the gallery by template name (case-insensitive, trimmed), combinable with the category chips; the header count and a no-match hint track the filtered set. (The `⌘F` badge stays decorative — binding it would hijack the browser's native find.)

---

## 15. Tweaks panel — `TweaksPanel.jsx` 🟢
Hidden quick-theming panel toggled by `postMessage({type:'__activate_edit_mode'})` (host-embed integration). Mirrors Appearance controls (theme/accent/density/layout) and posts edits back to the parent frame. Exports `TWEAK_DEFAULTS`.

---

## 16. Collaboration 🔴 → ⚪
`CollabLayer` renders labeled cursors and thumbnails carry comment badges, but `collaborators`/`comments` are never populated and the Comments button is hidden (no `onComment`). ⚪ Spec: presence + comment threads over a realtime channel; comment anchors per slide/element.

---

## 17. Persistence model

| Data | Store | Status |
|---|---|---|
| Tweaks (theme/accent/density/layout) | `localStorage['stagecraft.tw']` | 🟢 |
| AI settings | `localStorage['stagecraft.ai']` | 🟢 |
| Active view | `localStorage['stagecraft.view']` | 🟢 |
| Deck content | React state + in-memory server | 🟢 |
| Deck library | JSON snapshot `.stagecraft-decks.json` (load on boot, debounced write on `rev`, flush on exit) | 🟢 durable |

🟢 The deck store is now a **multi-deck library** (decks keyed by id + an `activeId`) persisted to disk; the Home view lists/opens/creates/renames/deletes real decks. Edits survive reload and dev-server restart.

---

## 18. Implementation status matrix (summary)

| Area | Status |
|---|---|
| Shell, routing, theming, density, accent | 🟢 |
| Slide rendering (12 layouts + blank) + ScaledSlide | 🟢 |
| Charts (render) | 🟢 (🟡 fixed series) |
| Add/delete slides, change layout/theme, navigation | 🟢 |
| Toolbar insert menus (component/text/table/chart) | 🟢 |
| MCP API (REST + tools) | 🟢 |
| LLM proxy + Co-pilot edits the current slide | 🟢 |
| Settings: AI + Appearance | 🟢 |
| PPTX export | 🟢 (🟡 roadmap layout) · sections + canvas colour parity 🟢 |
| PPTX import | 🟢 (🟡 tables / charts approximated) |
| Presenter | 🟡 |
| Canvas selection / direct manipulation | 🟢 core + multi-select/marquee/move/resize/rotate/align (H+V)/distribute |
| Inspector Design/Animate, timeline | 🟡 Design partial · Animate transition wired (Builds 🔴) · timeline 🔴 |
| Home/Sorter secondary controls, drag-reorder | 🔴 → ⚪ |
| Templates → real starter decks (per-template skeletons) | 🟢 |
| Editor ↔ server round-trip | 🟢 |
| Collaboration | 🔴 → ⚪ |
| Durable persistence + multi-deck library | 🟢 |

---

## 19. Prioritized roadmap (highest impact first)

1. ~~**MCP round-trip** — editor `GET`/polls `/api/deck` so agent edits render live.~~ ✅ **Done** — `rev` counter + `/api/deck/state` + `useDeckSync` (§11.6). _Next: durable persistence (§17) so reloads survive._
2. ~~**Co-pilot applies edits** — parse replies and commit through editor callbacks.~~ ✅ **Done** — `editSlide` → patch → `applySlidePatch` via `onApplyAIPatch` (§8.2).
3. ~~**Real selection & direct manipulation** — element model + click/drag/resize/rotate; multi-select/align/distribute.~~ ✅ **Done** — free-form `elements` layer with select/marquee/move/resize/rotate + align (H+V)/distribute (§9). _(Properties panel binds the single selection; per-element typography still ⚪.)_
4. ~~**Durable persistence + multi-deck library**~~ ✅ **Done** — disk-persisted deck library; Home lists/opens/creates/renames/deletes real decks (§7.1, §17). _Follow-up: seed via `POST /api/decks` to remove the last untagged-write window; list-view rename/delete._
5. ~~**Drag-to-reorder + section CRUD + AI reorder**~~ ✅ **Done** — Thumbs rail (§7.2.3) and Sorter grid (§7.3) both reorder via `moveSlide`; Sorter adds section create/rename/delete (`addSection`/`renameSection`/`deleteSection`); **Rearrange with AI** sends the outline to the Co-pilot (`suggestSlideOrder`) and applies the order via `applySlideOrder` (all in `lib/deckOrder.js`/`lib/llmClient.js`). _(§7.3)_
6. ~~**Chart + roadmap in PPTX**~~ ✅ **Done** — native editable `addChart` via `chartSpec`; canvas + export share `chartData` so charts are data-driven and match (§12). Roadmap now exports as a native timeline (month axis, status-coloured lane bars, TODAY marker, legend), built from the shared `roadmapModel` (`lib/roadmapSpec.js`) so canvas and export match. ⚪ Remaining: multi-series chart canvas rendering; wire export-modal range/quality/notes options. _(§12, §13)_
7. ~~**Templates seed real decks**~~ ✅ **Done** — the picker creates a themed library deck via `templateDeck` + `createDeck` (§14). (Top-p persistence ✅ §7.4; per-template skeletons ✅ §14; slide-renderer chrome is slide/deck-driven; the `DeckCover` chrome string was genericized back in the multi-deck PR — stale note removed; **inspector Data tab** ✅ §7.2.5.) _(§7.4, §7.1)_ (Duplicate-slide ✅ §7.2.1.)
8. ~~**Presenter** laser-tracks-pointer + blackout~~ ✅ **Done** — the laser follows the cursor in slide-percent coords and `B` blacks out (§7.5); this line was stale.
9. ~~**UI honesty pass**~~ ✅ **Done** (v2026.07.23) — a live sync/save badge (`useDeckSync` exposes `saving/saved/error/unsupported`, `savedAt` is ack-time not edit-time), a shared `SoonTag` for not-yet-built controls, Settings→General wired (snap/rulers) or honestly-disabled (autosave/size/language/spell-check), Export non-PPTX formats disabled+Soon, Home search + Edited-sort wired. _(§4.1, §7.1, §7.4, §13, §11.6)_
10. ~~**Export a11y + review test-debt**~~ ✅ **Done** (v2026.07.23.2) — Export format options are a keyboard-operable ARIA radiogroup; five review-flagged behaviors pinned (Home sort edges, list-view order, pen snap-off). _(§13)_
11. **Collaboration** presence + comments. _(§16)_ ⚪ (single-user is a deliberate constraint — see PRODUCT-SPEC.md §12.)
12. **Next real formats** — ~~PDF~~ ✅ (`lib/pdfExport.js`), then PNG sequence, cashing the Export modal's honest "Soon" promises; the radiogroup already handles multiple live formats. _(§13)_
