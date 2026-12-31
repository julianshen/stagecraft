# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Branching & PR workflow (required)

**Never commit to `master` directly.** All work happens on a feature branch and lands via a reviewed PR.

1. **Branch** — before touching code, create a feature branch off `master` (e.g. `feat/...`, `fix/...`).
2. **Implement** — do the work on that branch following the Testing & TDD policy below.
3. **Simplify** — run `/simplify` on the diff and apply the cleanups.
4. **Review** — run `/code-review` on the diff and address its findings.
5. **PR** — open a PR for review (do not merge yet).
6. **Address bot review** — wait for automated/bot review comments on the PR, then fix every issue raised in those comments.
7. **Merge** — only after simplify → review → bot-comment fixes are all resolved and the suite is green.

## Commands

```bash
npm install        # install deps
npm run dev        # Vite dev server + the /api/* backend (same process) — default port 5173
npm run build      # production build to dist/ (a >500kB chunk warning from pptxgenjs is expected, non-blocking)
npm run preview    # serve the production build

npm test           # run the test suite once (Vitest) — both projects; needs Chromium (below)
npm run test:unit  # only the jsdom project (no browser needed)
npm run test:watch # TDD watch mode
npm run coverage   # run with coverage; fails under the 90% threshold
npm run test:canvas  # only the headless-Chromium project (canvas pixel probes + Konva stages)
npm run sync:officeview  # re-vendor officeview's drawing engine at the pinned commit
```

Run a single test file or case:
```bash
npx vitest run packages/pptx/src/lib/pptxExport.test.js          # one file
npx vitest run -t "adds a slide to the last section" # by test name (substring)
```

`npm run build` (tsc-free Vite build) is a secondary structural check — if it transforms all modules cleanly the change is sound — but **tests are the primary gate** (see Testing & TDD policy).

> Test harness: **Vitest + `@vitest/coverage-v8`**, with `jsdom` + `@testing-library/react` (config in `vitest.config.js`, globals + jest-dom matchers in `tests/helpers/setup.js`). `vitest.config.js` splits the suite into two projects: `unit` (jsdom — everything else) and `chromium` (`*.paint.test.js` canvas pixel probes and `*.browser.test.jsx` Konva stages, run in headless Chromium via Vitest browser mode + Playwright; config in `vitest.browser.js`). The `chromium` project needs Playwright's Chromium once per machine: `npx playwright install chromium` (CI caches its own). If the machine's preinstalled Chromium isn't the build the lockfile's `playwright` expects (Claude Code cloud sessions ship one at `/opt/pw-browsers`), point the tests at it: `CHROMIUM_PATH=/opt/pw-browsers/chromium npm test`. The 90% coverage gate is enforced against `coverage.include` — currently the unit-tested core (`apps/playground/src/server/api.js`, `packages/core/src/lib/deckOrder.js`, `apps/playground/src/lib/llmClient.js`, `packages/core/src/data/deck.js`). **When you add tests for more of the app, widen that `include` list** so the new code comes under the gate.

## Testing & TDD policy (required)

All behavioral changes follow strict **TDD: red → green → refactor**.
1. **Red** — write a failing test that specifies the desired behavior, and watch it fail for the right reason.
2. **Green** — write the minimum code to make it pass.
3. **Refactor** — clean up production and test code while the suite stays green.

Coverage gate: **> 90%** (lines and branches), enforced via `npm run coverage`. Do not lower the threshold to pass; add the missing tests. New modules ship with their tests in the same change.

Conventions:
- Co-locate tests as `*.test.js(x)` beside the source (e.g. `lib/pptxExport.test.js`), or under `src/**/__tests__/`.
- Pure logic (`lib/`, `data/`, reducers/mutations in `Editor.jsx`, `flattenDeck`) is unit-tested directly. React surfaces use `@testing-library/react` (render + user-event), asserting behavior, not implementation.
- For the `/api/*` middleware, test the handler logic against the in-memory `deckState` (extract/import the handler rather than booting Vite).
- Mock network at the `fetch` boundary — never hit real provider APIs (`/api/llm`) or `pptxgenjs` file output in tests.

The Playwright tour script `node shots/shoot.mjs` captures screenshots of every view against a running dev server; it requires a Chromium binary available to Playwright and the dev server already running.

## Big-picture architecture

The reusable packages are hosted by a Vite + React 18 playground. The playground has no separate backend process. See README.md for package ownership.

### The "server" is a Vite plugin
`apps/playground/vite.config.js` contains `mcpMiddlewarePlugin` (the root config re-exports it), a `configureServer` middleware that handles all `/api/*` routes and holds the deck library in a store backed by the repository-root `.stagecraft-decks.json` snapshot. There is no Express/Node server. This middleware provides:
- REST: `GET/PUT /api/deck`, `GET/POST /api/slides`, `PUT/DELETE /api/slides/:id`, and the deck library under `/api/decks`
- MCP: `GET /api/mcp` (manifest), `POST /api/mcp/tools/call` (tools: `get_deck`, `add_slide`, `update_slide`, `delete_slide`, `reorder_slides`, `set_theme`)
- LLM proxy: `POST /api/llm` forwards to Anthropic (`/v1/messages`) or an OpenAI-compatible (`/chat/completions`) endpoint so API keys stay out of page JS.

Because this lives in the dev middleware, the API **only exists under `npm run dev`** (not in a static `build`/`preview`).

### Deck data model (`packages/core/src/data/deck.js`)
A deck is a **flat `slides` pool plus `sections[].slides` arrays that define order**. `flattenDeck()` (in `SlideEditor.jsx`) resolves the render order; a slide not referenced by a section is never shown. Slides are a **discriminated union keyed by `layout`** (13 layouts: cover, agenda, divider, kpi, chart, split, table, text, list, roadmap, risks, thanks, plus `blank` — PowerPoint's Blank, where the `elements` overlay is the whole slide). The schema for each layout is implicit in two places that must stay in sync — see "Adding a slide layout".

### Slide rendering is resolution-fixed and scaled
Every slide is authored in a **1920×1080 coordinate space** (absolute px, no viewport units). `<ScaledSlide>` (`ui/Primitives.jsx`) measures its container with a ResizeObserver and applies a `transform: scale()`. A deck of another height (an imported 4:3 one) passes `size={slideDims(deck)}`, which `.slide` follows. The same `<Slide>` component (`slides/SlideRenderer.jsx`, one big `switch (slide.layout)`) is reused in the canvas, left-rail thumbnails, sorter cards, and presenter — guaranteeing pixel parity at every size.

### State ownership
- **`App.jsx`** owns view routing (`home`/`editor`/`sorter`/`settings` + presenter overlay) and the four theming axes (`tw`), persisted to `localStorage['stagecraft.tw']` and `['stagecraft.view']`.
- **`StagecraftEditor.jsx`** supplies controlled or internal undoable state. **`Editor.jsx`** implements **all mutations** (`addComponent`, `addText`, `addTable` — a table element on the current slide —, `addChart`, `changeLayout`, `changeTheme`, `deleteSlide`). It passes these to `SlideEditor.jsx` as `callbacks`.
- **`SlideEditor.jsx`** is the large, mostly-presentational editor (toolbar, thumbs, canvas, inspector, popover menus, Co-pilot drawer). It receives a `renderSlide` function and `callbacks`; it does not own deck data.

### Theming: two independent accent systems
- **App theme** (editor UI) — scoped `.stagecraft-editor` roots carry `data-theme`/`data-density` and `--accent*` tokens. The playground also retains its legacy `<html>` attributes; the reusable wrapper does not modify them. `apps/playground/src/host.css` owns the page reset and shell sizing; the editor's own sheets are described below. Tokens are documented in `design.md`.
  **Stylesheets.** `packages/react/src/styles/index.css` is the entry a consumer imports: `ui.css` (generated Tailwind utilities, custom chrome `@utility` rules, and `--sc-*` aliases), `editor-base.css` (scoped box-sizing, selection and spinner), `main.css` (raw tokens, density scales, `.stagecraft-editor` root layout/typography contract, and Konva canvas-transport controls), `slides.css` (slide content + presenter mode), then the two presentation sheets. New slide or presenter styling goes in `slides.css`; editor chrome is styled with Tailwind utilities in the components plus custom `@utility` rules in `packages/react/tailwind/theme-inline.css`, both compiled into `ui.css` (never `main.css`); and `design.md`'s `--sc-*` table is kept in sync with `ui/tokens.css` by a test.
- **Deck theme** (`deck.theme`) — tints slide *content* and PPTX output; changed via the toolbar Theme menu, unrelated to the app accent.

### AI Co-pilot
`lib/llmClient.js` reads `localStorage['stagecraft.ai']` and routes everything through `POST /api/llm`. Exports `callLLM`, `generateSlide`, `rewriteText`, `suggestImprovements`. Settings UI is in `SettingsView.jsx`.

### PPTX export / import
`lib/pptxExport.js` builds a `pptxgenjs` deck entirely client-side. A template layout exports what the canvas compiles it to (`core/lib/slideLayouts.js`), element for element, so layout positions, sizes and colours have one source; the deck theme only supplies the accent. The Table layout and charts export as PowerPoint's own table and chart, and a roadmap as native shapes from `chartGraphic.js`. The export loop creates each slide (section + background) and `addLayout` only draws; backgrounds come from `lib/slideScheme.js` — a new dark layout goes there. `writePptx` takes `textMetrics` (the app passes `react/lib/layoutTextMetrics.js`); without it, as in Node, `core/lib/estimatedMetrics.js` estimates from font widths. `pptxExport.layouts.test.js` holds the written XML to the compiled layouts.

Formatted text (`el.paragraphs`) goes out as its plain words, and the post-processor (`pptxPost.js`) puts the paragraphs `lib/pptxText.js` writes in their place; `pptxText.test.js` holds export and import together.

`lib/pptxImport.js` is the inbound half: it parses a `.pptx` (JSZip + DOMParser) into a deck whose slides are all `blank` + `elements`, and returns `warnings` for anything it can't represent. Tests build packages with `tests/helpers/pptxFixture.js`. PowerPoint parity status and roadmap: `docs/POWERPOINT-PARITY.md`.

## Conventions & gotchas

- **ES modules with named exports only.** (The original prototype in `../repo/project` used `window.*` globals and `/* global */` comments — this project deliberately does not. Don't reintroduce that pattern.)
- **The editor↔server sync is a two-way round-trip** via `apps/playground/src/hooks/useDeckSync.js` (used in `App.jsx`). The store carries a monotonic `rev`; the hook pushes local edits (`PUT /api/deck`, debounced ~300 ms so per-keystroke editing coalesces; the initial seed is immediate) and polls `GET /api/deck/state` (~1.5 s), adopting the server deck whenever `rev` advances past the one it last wrote. So MCP/agent edits **do** render live now. The playground middleware persists the deck library to `.stagecraft-decks.json`; the library component itself does not provide persistence. Conflict policy is last-write-wins (no CRDT/OT merge).
- **The canvas is a real editing surface now** — inline text editing + a floating format toolbar, direct element manipulation (select / move / resize / rotate / marquee / copy-paste / align / distribute / z-order), shape drawing, and a wired right-click menu all work. The surfaces still mocked/planned are narrower: the **Design** token rows (the layout grid is wired now), the **Animate** panel, the **Timeline** drawer, the **Pen** tool, and a few **Misc** toolbar buttons (version history). Before assuming something is broken, check `SPEC.md`, which tags every feature 🟢 wired / 🟡 partial / 🔴 mocked / ⚪ planned.

## Size classes (MOBILE, in progress)

An editor shell takes its size class from **its own box**, not the window (`packages/react/src/ui/layoutSize.jsx`): compact < 640 px, medium 640–1023, wide ≥ 1024, plus a `short` flag for a box under 480 px high that is not wide. `StagecraftEditor` and the playground `App` shell measure themselves (`useLayoutSizeRoot`), publish `data-sc-layout-size` / `data-sc-layout-short` on their root and provide the class through context (`useLayoutSize`, wide without a provider or where nothing can be measured, as in jsdom). The browser test page is phone-sized (414 × 896): a browser test that mounts a real shell and asserts the desktop layout calls `useDesktopPage()` (`tests/helpers/desktopPage.js`). Multi-touch tests use `commands.touchGesture` steps (`vitest.touch.js`). `SlideEditor` turns the class into a layout: a **phone** layout (compact, or short) with a bottom bar and sheets (`ui/sheet.jsx`, `components/editor/compact/`; Edit is a panel docked under the slide, or at its side when short, not a sheet), a **tablet** layout (medium) with the inspector as a drawer, and the three-column layout when wide. The classes `size-phone` / `size-short` / `size-medium` on `.body` and `.toolbar` are the CSS hooks (`packages/react/tailwind/theme-inline.css`); the generated stylesheet scopes every selector under the root, so a rule cannot key on the root's own attribute. In a jsdom test, wrap the editor in `<LayoutSizeProvider layout={layoutSizeFor(390, 844)}>` to get the phone layout. The playground's views read the App shell's class the same way (`useLayoutSize()`); its phone-only rules that key on the root's own attribute (top bar height, 16 px fields) live in `apps/playground/src/host.css`, because the editor sheets forbid bare control selectors. The page's viewport meta is `width=device-width, initial-scale=1, viewport-fit=cover`; desktop Chromium ignores it, so a browser test sets the page size (`usePageSize`) to stand for a phone.

## Adding a slide layout

A new `layout` must be wired in up to four places:
1. `slides/SlideRenderer.jsx` — a new `case` in the `Slide` switch (and define its slide schema in `data/deck.js`).
2. `editor/SlideEditor.jsx` — `LAYOUT_OPTIONS` / `LAYOUT_LABELS` so it appears in the Layout menu.
3. `editor/Editor.jsx` — a creator branch in `addComponent` if it should be insertable from the toolbar.
4. `core/lib/slideLayouts.js` — a layout compiler (and `COMPILED_LAYOUTS`), which the canvas renderer and the PPTX export both draw from; without one the export writes only the title and body. "Unlock layout" (`core/lib/unlockLayout.js`) turns a slide into the same elements, so a layout with a graphic of its own goes in `GRAPHIC_LAYOUTS`.

## Canvas renderer (Phase K, in progress)

`packages/renderer/src/canvas/` is the canvas drawing core that will replace the DOM slide renderer (`docs/CANVAS-EDITOR.md`). `scene.js` turns a slide into plain draw nodes, using the same defaults and fallbacks as `SlideRenderer` and the export. `core/lib/slideLayouts.js` compiles a template layout's own content to elements, for the canvas and the PPTX export (`COMPILED_LAYOUTS` lists them) — `buildScene(slide, dims, { deck, sectionName, num, total, metrics: textMetrics(env) })` draws it on its layout background (pass the env the scene is painted with, so the words are measured once); a layout's placement is held to the DOM renderer by `tests/layout-scene.browser.test.jsx`. A chart's or roadmap's graphic is one geometry, `core/lib/chartGraphic.js`, drawn by both the SVG (`SlideRenderer`) and the canvas painter (a `graphic` node); change chart geometry there, and `tests/graphic-paint.browser.test.jsx` holds the two pictures together. A text box's formatted text is `el.paragraphs` (`core/lib/richText.js`): change it through that file's functions, which keep `content` (the plain words) right; `textParagraphs(el)` is what both renderers draw, and `tests/rich-text.browser.test.jsx` holds them together. Code that sets a box's type uses `setBoxStyle`, and code that writes `content` alone must first check `isRichText`. Part of a template field (a title, an item) is formatted by `slide.fmt[key].runs` (`core/lib/slideFmt.js`), which count only while they spell the field's words (`fmtRuns`): a patch from someone typing in a field goes to `applyAIPatch` as `typed`, which has them follow the new words (`retypeFmt`), and what formats a whole field uses `setFieldFmt`. Text measurement depends on the installed fonts: CI has neither Inter nor JetBrains Mono and falls back, so a machine that has them installed can pass a parity test CI fails (or the reverse). To see CI's fonts, run the browser tests with a `FONTCONFIG_FILE` that includes `/etc/fonts/fonts.conf` and rejects those families (`<selectfont><rejectfont><glob>*/Inter*</glob><glob>*JetBrains*</glob></rejectfont></selectfont>`). CI also hints its fonts, which a container's fontconfig may turn off: to match, assign `hinting` true and `hintstyle` `hintslight` in that file too. `paint.js` paints them through the vendored officeview engine. `assets.js` decodes images and loads fonts (`ensureAssets`), and `ui/SlideCanvas.jsx` is the DPR-aware read-only surface. Size slides with `slideDims(deck)` (`lib/slideDims.js`), never a hard-coded 1080. `ui/SlidePicture.jsx` is the read-only slide the UI shows: a `SlideCanvas` with the `drawOnCanvas` setting on (Settings → General → Canvas renderer, on by default), else the DOM `Slide`. The editor's thumbnails, the sorter (K4.1), the presenter and Home cards (K4.2) use it. PDF export (K4.3) follows the same setting: `lib/drawsOnCanvas.js` decides for them all, and `lib/slideRaster.js` paints each slide to a JPEG on an env of its own. With the setting on a Home card shows its deck's first slide (`DeckCover.jsx`, fetched per card from `GET /api/decks/:id/cover`), with it off the coloured tile.

The editor's pointer gestures (move, resize, rotate, group, marquee, draw, pen) are `react/hooks/useSlideGestures.js`, not the surface's: it previews in slide px and commits once on release, and the surface (`CanvasSlide.jsx`, and the K5 canvas stage) starts a gesture and draws what comes back. Change gesture behaviour there.

The canvas editor (K5) is what a slide is edited on (`generalSettings.editOnCanvas`: Settings → General → Canvas editor, on by default since K7.1; off goes back to HTML until K7.3 removes it). `SlideEditor` uses it only with `canvasStage` (our `Editor` passes it), since a host's own `renderSlide` may draw other slides. A slide with a picture that can move (GIF, WebP, SVG, AVIF, animated PNG, or any linked from another site) is played by the browser in the slide show (`SlidePicture`'s `plays`), since a canvas draws a still: `ui/PlayingSlide.jsx` puts an `<img>` over a canvas of what is behind it and under one of what is in front (`renderer/canvas/pictureLayers.js`, as few canvases as the overlaps ask for). What an agent leaves out of an element (its box, a shape's fill) is filled in by `completeElement` (`core/lib/normalizeDeck.js`). A browser test of the editor gets the stage: it waits for `STAGE.ready()` and asks `elementAt` / `handles` (`tests/helpers/slideSurfaces.js`), not the DOM; one about the HTML slide calls `useSurface(HTML)`. `components/editor/SlideSurface.jsx` picks the surface: `CanvasSlide` (HTML), or `stage/StageSlide.jsx`, a Konva stage in a chunk of its own; never import that file, or Konva, from code that loads with the editor. The stage covers the visible part of the scrolling area (`hooks/useStageView.js`), not the slide, so it is wider than the slide when zoomed out: what is under a pointer comes from the `surfaceRef` it fills (`elementAt`, `covers`), not from the DOM. Its handles are `stage/Handles.jsx`; their sizes, places and cursors, for both surfaces, are in `slideChrome.js`. Both surfaces share the frame's size (`useSlideFrame`), and the stage shares its scene with `SlideCanvas` (`useSlideScene`). Typing in a text box or a table cell opens a field over it, whose draft in the hook says what is typed in (`cell`, `text` or `field`) (`hooks/useSlideTyping.js` is its behaviour, `SlideField.jsx` its look). Text is typed as it is drawn instead (`SlideTextEditor.jsx`, K6.3; not by touch, where the 16 px field is used, nor text from right to left): the painter draws the box, `renderer/canvas/caretMap.js` says where the caret and a selection go in its layout, and a hidden textarea holding the plain words takes the keys. Its format bar (K6.4) is `FormatBar.jsx` (its toggles, `StyleToggles.jsx`, are the inspector's too), which the template fields' `FormatToolbar.jsx` shows too: it formats the selection through `styleRange` (`core/lib/richText.js`), or, at a caret, what is typed next. The bar is in the editor's portal, so what belongs to the open field is the `areaRef` and the `barProps` of `useSlideTyping`. Every field's words become edits of the paragraphs through `retypeText` (`core/lib/richText.js`), which keeps the formatting; a place in the text is an offset in the plain words, so a paragraph's text and `toPlain` must stay in step. On the stage a template's own text is typed that way too (K6.5b): `compileLayout` (`core/lib/slideLayouts.js`) gives a layout's `fields`, in reading order, and with `context.typing` draws the one being typed in letter for letter; the hook's draft of `kind: 'field'` is laid over the slide by `fieldSlide` and written by `typedFieldPatch` (`core/lib/slideFmt.js`). A new layout's text gets this by giving its blocks a `path`, in the order they are read. A chart's and a roadmap's labels are fields too (K7.2): the graphic draws them, `compileLayout` gives each a text box of one line in the same place, and an edit writes the whole model (`slideFmt.js`'s `modelOf`); they have no formatting (`draft.plain`). Text from right to left and typing by touch use a plain field over the stage (`SlideField.jsx`'s `TextField`), whose format bar formats a template's field as a whole. The stage never shows the HTML slide. A table element's cell is typed that way too, on both surfaces and on one line (K6.5c): it is formatted by the element's `fmt`, with the keys and records the Table layout's cells have in a slide's (`core/lib/tableText.js`: `tableCellText` gives the text box that draws a cell, for both renderers, the editor and the export; `formattedCell` is null for a plain one; `openCell` / `typedCell` are what typing opens and writes). Edits of a table's rows and columns move that formatting (`tableElement.js`); one that takes off the last of it gives `fmt: {}`. Words written without their runs (an agent, the API, a patch) retire the stale runs (`retireRuns`), so a new way of writing slides must call it. The typing suites (`tests/*-typing*.browser.test.jsx`) run on both surfaces (`tests/helpers/slideSurfaces.js`).

## Vendored code

`packages/renderer/src/vendor/officeview/` is a pinned, unmodified copy of officeview's Canvas2D drawing engine (preset geometry, Office fills/lines, rich-text layout/paint) for the Phase K canvas renderer. It is TypeScript stripped by Vite's Oxc (Stagecraft has no `tsc`). **Don't edit it by hand**: fix upstream, then `npm run sync:officeview` (the manifest `officeview.json` holds the pin and entry modules). It is outside the coverage gate. Decision record: `docs/adr/0001-canvas-engine.md`.

## Reference docs

- `SPEC.md` — full feature spec with per-feature implementation status.
- `PRODUCT-SPEC.md` — product vision, personas, information architecture, user journeys, and screen-by-screen UX behavior.
- `design.md` — design tokens (typography, color, spacing, shadows, layouts, MCP API).
- `docs/POWERPOINT-PARITY.md` — PowerPoint parity review + feature matrix/scorecard; `docs/POWERPOINT-SPEC.md` — UI review, per-feature PowerPoint-compatibility spec and phased delivery plan.
- `docs/CANVAS-EDITOR.md` — design for moving slide rendering and the editor onto `<canvas>` (Konva stage + officeview drawing engine) — Phase K of the delivery plan.
- `docs/adr/` — architecture decision records (0001: the canvas engine, with its perf budget).

## Workspace boundaries

See README.md for package ownership. Packages must not import playground code. Inject application services and AI UI. Run `npm run check:boundaries` and `npm run test:consumer` with the existing coverage/build gates. Packages remain private source exports.
