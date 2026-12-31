# Canvas slide editor — design

> Status: **done** (K0–K7); K0 ✅ ([ADR 0001](adr/0001-canvas-engine.md): option B confirmed, officeview vendored, perf budget), K1 ✅ (drawing core, `src/canvas/`), K2 measure cache ✅ (`packages/renderer/src/text/measureCache.js`). K3 ✅: K3.1 ✅ compiles the six text-and-shape layouts (`cover`, `agenda`, `divider`, `text`, `list`, `thanks`) to elements on their layout background (`packages/core/src/lib/slideLayouts.js`, held to the DOM renderer while there was one, and since K7.3 to a recording, `slideLayouts.golden.test.js`); K3.2 ✅ compiles the four boxed layouts (`kpi`, `split`, `risks`, `table`) the same way, the Table layout's grid as boxes, rules and text; K3.3 ✅ compiles the `chart` and `roadmap` layouts, their graphic drawn from one geometry (`packages/core/src/lib/chartGraphic.js`) by the canvas painter, which `tests/graphic-paint.browser.test.jsx` holds pixel for pixel to the browser's SVG of it; K3.4 ✅ exports those compiled layouts to PowerPoint. K2a–K2c and K3a–K3c/K3d have shipped as an experimental opt-in canvas path; SVG remains the default and whole-slide fallback. This document re-platforms slide rendering and the editing surface from DOM/CSS/SVG onto `<canvas>`, following the approach of [officeview](https://github.com/julianshen/officeview), and evaluates [Konva](https://konvajs.org/) as the interaction layer.
>
> Companions:
> - [`POWERPOINT-SPEC.md`](POWERPOINT-SPEC.md) — feature spec; its §4 delivery plan is revised to include this work as **Phase K**;
> - [`POWERPOINT-PARITY.md`](POWERPOINT-PARITY.md) — parity matrix.

Contents:
1. Why move to canvas
2. What we have today
3. What officeview gives us
4. What Konva gives us (and doesn't)
5. Options and recommendation
6. Target architecture
7. Text on canvas
8. Testing strategy
9. Migration plan (Phase K)
10. Risks and open questions
11. K3/K3d native PPTX admission (experimental)

---

## 1. Why move to canvas

The goal of the PowerPoint plan is that *what Stagecraft shows is what PowerPoint shows*. The DOM renderer makes that hard:

- **Two layout engines.** The canvas uses CSS (flexbox, `white-space: pre-wrap`, `clip-path`, `border-radius`); the export uses pptxgenjs geometry and PowerPoint's text engine. Every feature is implemented twice and they drift (line wrapping, preset shapes, gradients, arrowheads).
- **Shape fidelity.** CSS `clip-path` polygons cover 11 shapes. PowerPoint has 187 presets with adjustment handles; CSS cannot express most of them, arrows/line ends, or `custGeom`.
- **Text fidelity.** PowerPoint text features — insets, autofit, tab stops, per-run styles, bullets with hanging indents, line spacing in points vs percent — are approximated by CSS and differ in wrapping.
- **Export of images.** PDF export rasterized the DOM with `modern-screenshot`, a third render path with its own bugs (fonts, filters).
- **Zoom.** The DOM is scaled with `transform: scale()`, so zoom > 92% looks the same (U8) and text blurs at odd scales.

A single canvas painter, fed by the deck model, drawn at the device's real resolution, used by the editor, thumbnails, sorter, presenter and PDF export — and modelled on OOXML semantics — fixes the third and fifth problems and makes the second and fourth tractable. For the first, the PPTX exporter consumes the **same compiled scene** (positions, geometry, text runs) instead of re-deriving layout geometry (§6, decision 8). What stays inherently separate is the final *text wrap*: PowerPoint re-wraps text with its own engine on open. That residual drift is a tracked risk (§10) with parity tests, not something the canvas can remove.

## 2. What we had before Phase K

| Area | Then | Files |
|---|---|---|
| Render | DOM + CSS for 13 template layouts; inline SVG for charts and roadmap; `ElementsLayer` (div/`img`/SVG) for free elements | `slides/SlideRenderer.jsx` (846 lines), `styles/slides.css` |
| Scale | 1920×1080 DOM scaled by CSS transform | `ui/Primitives.jsx` `ScaledSlide` |
| Editing | DOM overlay of `.el-hit` divs + window pointer listeners: move/resize/rotate, group frame, marquee, smart guides, pen, shape draw | `editor/CanvasSlide.jsx` (697 lines) |
| Geometry math | Pure: move, rotated resize, group resize/rotate, marquee, align/distribute, snap | `lib/elements.js` (670), `lib/align.js` |
| Text editing | `contentEditable` on **template fields only**; free text elements are edited in the inspector | `ui/EditableText.jsx`, `FormatToolbar.jsx` |
| Reuse of `<Slide>` | thumbnails, sorter, presenter, PDF export (DOM → PNG) | `ThumbsPane`, `SorterGrid`, `PresenterView`, `lib/pdfExport.js` |
| Model | Flat `slides` pool; slide = `layout` (discriminated union) + optional `elements[]` (`text`, `image`, `line`, `path`, 11 shape types); groups are a `groupId` tag; no table/chart elements | `data/deck.js`, `lib/deckUtils.js`, `lib/elements.js`, `lib/shapes.js` |
| Tests touching the DOM render/edit surface | ~300 tests (CanvasSlide ~65, SlideRenderer ~85, SlideEditor ~56, Thumbs/Sorter/Presenter ~62, FormatToolbar/EditableText ~21, pdfExport ~12) | |

What carries over unchanged: the deck model and its validators, `lib/elements.js` geometry, `lib/align.js`, the command registry, menus, inspector, sync, PPTX import. PPTX export keeps its pptxgenjs plumbing (sections, backgrounds, native charts), but its per-layout builders are re-pointed at the compiled scene in K3 (§6, decision 8).

## 3. What officeview gives us

officeview renders `.docx/.pptx/.xlsx` pixel-faithfully on Canvas2D — the same problem as our render path, solved for the read side. Pipeline: **bytes → package → typed model → layout → `paint(ctx)`**, pure Canvas2D, no library.

Directly reusable for Stagecraft (all pure TypeScript that takes a plain `CanvasRenderingContext2D`):

| Module | What it does | Use in Stagecraft |
|---|---|---|
| `drawing/geometry.ts` + `presets.json` | 187 PowerPoint preset shapes (from Apache POI) with guide formulas and adjustments → paths; `custGeom` via the same engine | Replaces `lib/shapes.js` CSS clips; unlocks F-OBJ-4 (presets, adjust handles, `custGeom`) |
| `drawing/paint.ts`, `style.ts` | Path fill/stroke, Office-accurate linear gradients, radial gradients, dashes, caps/joins, arrowheads; theme colour transforms (lumMod/lumOff/tint/shade) | Element fill/line/gradient painting; F-DES-1 theme colours |
| `drawing/text-layout.ts` | Pure rich-text layout with an **injected measurer**: runs, per-script font fallback, wrap, emergency grapheme wrap, tabs, justify, line spacing validated against native PowerPoint, insets, anchors, bullets | Text engine for elements and template fields (F-TXT-1..3) |
| `drawing/text-paint.ts` | Paints laid-out text: fills, outlines, shadows, WordArt pattern/gradient fills, warps | Text painting |
| `core/fonts/*` | FontFace registration (incl. embedded fonts), CJK fallback chains, load-before-measure | Font gate before paint; embedded fonts on import |
| `core/search.ts`, `selection.ts` | Text index from recorded `fillText` positions; point → caret hit test | Find (F-TXT-4), caret hit test for canvas text editing |
| `core/zoom.ts`, `<OfficeDoc>` DPR handling | Backing store = CSS size × DPR (capped), `setTransform` so 1 unit = 1 slide px, re-render visible pages at zoom | Zoom/Fit (U8), crisp text at any zoom |
| `worker/` | Render a slide to `ImageBitmap` on `OffscreenCanvas` | Thumbnails and sorter off the main thread |
| `pptx/parse.ts` | Full PPTX → typed model with theme/master/layout inheritance | Optional later: a higher-fidelity import front-end feeding `pptxImport` |

Gaps we must build ourselves: officeview is **view-only** — no shape hit testing, no selection or transforms, no caret/edit model, no IME, no autofit, no bidi/UAX #14, layout recomputed on every paint, shape effects (shadow/glow) not painted, charts limited to a clustered bar.

**How to consume it.** ✅ (K0) **Vendored.** The valuable modules are not in officeview's public `exports`, and officeview isn't published to npm. So a pinned, unmodified copy of the import closure Stagecraft needs lives in `src/vendor/officeview/`, with its MIT licence and the Apache-2.0 POI and Unicode License V3 notices. `scripts/sync-officeview.mjs` re-syncs it from the manifest, and fixes go upstream first. Stagecraft stays JavaScript: Vite/Vitest strip the vendored TypeScript with Oxc. (Considered and not chosen: a `officeview/drawing` subpath export consumed from npm or a git commit.)

## 4. What Konva gives us (and doesn't)

[Konva](https://konvajs.org/) (MIT, v10, no dependencies) is a Canvas2D scene graph: Stage → Layers (one `<canvas>` each) → Groups → Shapes, with per-shape hit graphs, pointer/touch events with bubbling, drag, a **Transformer** (resize/rotate handles for one or many nodes, keep-ratio, rotation snaps, bound-box constraints), caching, filters, and `toCanvas/toDataURL/toBlob` at any pixel ratio. React bindings: **react-konva 18.x** for our React 18 (react-konva 19 throws on React 18).

| Need | Konva | Notes |
|---|---|---|
| Hit testing incl. rotated/arbitrary geometry | ✅ hit graph; custom `hitFunc` | We give each element a `hitFunc` that draws its preset path (+ stroke tolerance) |
| Drag, multi-select transform, rotate | ✅ `draggable`, `Transformer` | Snap via `dragBoundFunc` / `boundBoxFunc` calling our `align.js` |
| Custom painting | ✅ `Konva.Shape` `sceneFunc(ctx)` | `ctx._context` is the native 2D context → call officeview painters directly |
| Zoom/pan | ✅ stage scale/position | Fit = viewport/1920 |
| Layers (static vs interactive) | ✅ | Background layer `listening(false)`; overlay layer for handles/guides |
| Export a slide to image | ✅ `toCanvas({pixelRatio})` | PDF export and thumbnails could use it, but see §6: the plain painter is enough |
| **Text editing** | ❌ | Konva's own docs: "Konva has not support for such case"; its recipe is a `<textarea>` overlay |
| **Rich text** | ❌ | `Konva.Text` is single-style; mixed runs need our own layout |
| Testing in jsdom | ❌ | Konva recommends a real browser (Vitest browser mode) for Stage tests |

Costs: bundle size for Konva plus react-konva and `react-reconciler` (K0 measured **96 kB gzipped** with core-only imports, 120 kB with the default entry — [ADR 0001](adr/0001-canvas-engine.md); it loads lazily with the editor); a second React reconciler in the tree; memory (each layer is a full canvas — 1920×1080 at DPR 2 ≈ 33 MB/layer, so the stage must be sized to the viewport, not the slide, and capped at 3 layers).

## 5. Options and recommendation

| | A. Pure Canvas2D (officeview-style) + own interaction | B. **Konva stage + officeview painters** | C. Canvas painter + keep the DOM interaction overlay |
|---|---|---|---|
| Render | officeview painters on one canvas | officeview painters inside `Konva.Shape` `sceneFunc` | officeview painters on one canvas |
| Hit test / drag / transform | Build: path hit test, handles, multi-select transformer | Konva hit graph + Transformer (customised) | Existing `.el-hit` divs + `lib/elements.js` (already tested) |
| Redraw cost | Full repaint per change (fine at 1 slide) | Per-layer redraw; drag on top layer | Full repaint of the canvas per change |
| Bundle | +0 | + Konva/react-konva (measured in K0) | +0 |
| New code | Most (≈ handles, hit test, events, cursors) | Least for interaction; adapter + Transformer customisation | Least overall; but rotated hit areas stay rectangles and DOM/canvas must stay aligned |
| Fit for later features (adjust handles, crop, pen, connectors) | Build each | Konva anchors/nodes make these straightforward | Each needs more DOM overlay |
| Testability | jsdom + node-canvas for pixels | Browser-mode tests for the stage | Existing DOM tests mostly survive |

**Recommendation: B — a Konva stage for interaction, officeview's drawing engine for pixels, and one framework-free `paintSlide()` for every non-editing surface.**

- Konva saves the interaction layer we would otherwise write (hit graph for arbitrary geometry, Transformer with multi-select rotation, drag constraints, cursors, touch) and makes upcoming features cheap (shape adjust handles, crop handles, connector endpoints, pen).
- officeview supplies what Konva lacks and what PowerPoint fidelity needs: preset geometry, Office gradients, line ends, and a rich-text layout engine validated against PowerPoint.
- Keeping painting in pure functions (`paintElement(ctx, el, env)`) means Konva is only the editor's *interaction shell*: thumbnails, sorter, presenter, Home cards and PDF export call the same painters on a plain canvas (or `OffscreenCanvas` in a worker) without Konva. If Konva ever has to go, only the editor stage changes.
- Option C is the fallback for the first cut-over if Phase K must be shortened: ship the canvas painter (K1–K4) and keep `CanvasSlide`'s DOM overlay until K5.

## 6. Target architecture

```
deck model (unchanged JSON, + new fields)               src/data, lib/deckUtils.js
        │
        ▼
scene builder  ── buildScene(slide, deck, env) → SceneNode[]          src/canvas/scene.js
   • elements → nodes (px, rot, flip, geometry, fill, line, text, image)
   • template layouts → placeholder nodes (layout compilers)          core lib/slideLayouts.js
   • charts / tables / roadmap → content nodes                         src/canvas/content/*.js
        │
        ▼
painters (pure, ctx in, no React/Konva)                                src/canvas/paint/*.js
   paintSlide(ctx, scene, env)  paintNode(ctx, node, env)
   ← officeview drawing: geometry, paint, style, text layout/paint, fonts
        │
        ├── Editor:  react-konva <Stage>                               src/components/editor/canvas/*
        │     L0 background (listening=false): slide bg + layout chrome
        │     L1 content: one Konva.Shape per node (sceneFunc → paintNode, hitFunc → geometry path)
        │     L2 overlay: Transformer, smart guides, marquee, pen preview, collab cursors, text caret
        │
        ├── Everything else: <SlideCanvas slide>  (plain <canvas>, DPR-aware)   src/components/ui/SlideCanvas.jsx
        │     thumbnails/sorter, presenter, Home cards,
        │     PDF export (canvas → jsPDF image; replaces modern-screenshot)
        │
        └── PPTX export: compiled layouts → pptxgenjs shapes/text/charts  pptx lib/pptxExport.js
```

Key decisions:

1. **Coordinates.** Keep the 1920-px-wide model space, but **never hard-code the height**: the slide size comes from the deck (`slideDims(deck)` → `{w: 1920, h}`, the accessor F-SLD-3 already specifies, where `h` is 1080 today and becomes `deck.size.h` with F-SLD-3: 1440 for 4:3 or custom). The scene, `<SlideCanvas>`, the Konva stage, Fit/zoom, thumbnails, PDF page size and PPTX layout all read it from the env from K1 on, so D3 needs no canvas refactor. Painters work in slide px; the env carries `dpr × zoom`. EMU conversion stays in import/export only.
2. **Scene is derived, never stored.** `buildScene` is pure and memoised by a **render key**, not the slide alone. The key covers every input that changes pixels: the slide object, deck-level render inputs (theme, heading scale, slide size, fonts), the slide's position (number, section, first/last — used by chrome and numbering), and the font epoch. Deck-wide edits such as `changeHeadingScale` or a reorder therefore invalidate the affected scenes even though the slide object didn't change. The K4 thumbnail bitmap cache and every export use the same render key. The model remains the single source of truth; Konva node attributes are never read back except at gesture end (`dragend`/`transformend`), which commits through the existing `lib/elements.js` functions → `Editor.jsx` mutations → the gate → sync.
3. **Template layouts become placeholder nodes.** All 13 layouts are covered. The 12 template layouts (`cover`, `agenda`, `divider`, `kpi`, `chart`, `split`, `table`, `text`, `list`, `roadmap`, `risks`, `thanks`) each get a *layout compiler*. The 13th, `blank`, has no template content by definition (PowerPoint's Blank: background + `elements` only), so it needs no compiler; K1's element scene builder renders it completely. Each compiler emits positioned text/shape/content nodes (title, eyebrow, KPI tiles, roadmap bars…), using the same positions the CSS uses today. This is the first half of F-DES-2 "layouts as data": the compilers later become master/layout definitions (D4). Template fields stay `slide.title`/`slide.fmt` in the model.
4. **Charts and tables paint natively.** `lib/chartSpec.js` already computes chart geometry; a chart painter draws the same series/axes/labels on canvas (line, bar, area, donut). Tables get a cell-grid painter (ported from officeview's `paintTable`), which is also the table *element* painter for B3. (The Table *layout* does without it: K3.2 compiles its grid to boxes, rules and text, so the grid painter lands with the table element in B3.)
5. **Assets gate the paint.** `ensureAssets(scene, env)` returns one promise for everything the scene needs before it can be drawn correctly:
   - **fonts** — resolves the families used by the scene and awaits `document.fonts.load` before measuring; a late font load bumps the font epoch, invalidates layout caches and repaints;
   - **images** — decodes every image source into an `ImageBitmap`/`HTMLImageElement` cache on the env (`img.decode()`; data URLs decode asynchronously too), keyed by source so thumbnails and the editor share decoded images.

   Interactive surfaces paint immediately and repaint when the promise settles (a missing image draws its placeholder meanwhile). **Anything that serialises pixels — thumbnail bitmaps, PDF export, `toDataURL`/`toBlob` — must `await ensureAssets()` first**, so a cold export can never capture blank images or fallback fonts.
6. **Layout caching.** Text layout results are cached per (node text, style, box w/h, font epoch) so a drag only repaints, never re-lays out.
7. **Accessibility.** A visually hidden DOM mirror (slide title + text of each node, in reading order, with `aria-live` for edits) replaces what the DOM renderer gave screen readers for free; the presenter announces the slide text.
8. **Export from the scene.** `pptxExport.js` stops re-implementing template geometry: each per-layout builder becomes a mapping from the compiled scene's nodes (frame, geometry preset, fill/line, text runs and box props, chart/table content) to pptxgenjs calls. Layout positions, shape geometry and run styles then have exactly one source — the layout compilers and scene builder — shared by canvas, PDF and PPTX. (As built, the mapping starts one step earlier, from the elements the layouts compile to, which the scene builder turns into nodes.) Parity tests assert that for every layout in `SAMPLE_DECK` the exported shapes' frames and text runs equal the scene's (within EMU rounding).

## 7. Text on canvas

Neither Konva nor officeview edits text. Two stages:

**K5 (first cut): DOM editor overlay, canvas everywhere else.** While a text node is being edited, the canvas hides that node's text and a positioned, transformed `contentEditable` (the existing `EditableText` / FormatToolbar machinery) sits exactly over it, styled from the same resolved style. On commit the overlay is removed and the canvas repaints. This is Konva's recommended pattern; its known weakness is that wrapping in the overlay can differ from the canvas, which is acceptable for a first cut because the overlay only exists while editing.

**K5 commit contract — plain strings only.** `EditableText` commits `textContent` as a string, so it cannot preserve runs or paragraph properties. In K5 the overlay therefore edits **only plain-string text**: template fields (`slide.title`, … with per-field `slide.fmt`, exactly as today) and text elements whose `paragraphs` is a single paragraph with a single run (the commit rewrites that run's `text` and keeps its style). A text element with **mixed runs or more than one styled paragraph** — e.g. from a `.pptx` import after K2 — is **not** opened in the overlay and its inspector Content field is read-only with a "rich text — edit on canvas (K6)" note, so no K5 path can flatten it. K6 lifts the restriction. Tests: a mixed-style, multi-paragraph node survives load → K5 edit attempts (overlay refused, inspector read-only) → save → reload → PPTX export with every run and paragraph property intact.

**K6: canvas-native text editing.** Text is edited *on the canvas* with the officeview layout as the source of caret geometry, so what you edit is exactly what is drawn and exported:

- **Model:** `paragraphs[{props, runs[{text, style}]}]` — the F-TXT-3 rich-text schema, which lands complete (validator, migration, export/import) in K2 — and the pure `lib/richText.js` operations already specified (`insertText`, `deleteRange`, `applyRunStyle`, `splitParagraph`, …).
- **Layout → caret map:** extend the layout output with per-grapheme x-advances per line (officeview already records UTF-16 ranges and grapheme boundaries for search/selection), giving `caretAt(x, y)`, `rectsFor(range)` and up/down/home/end navigation.
- **Input:** a hidden, focused `<textarea>` positioned at the caret receives keystrokes, paste and **IME composition** (`compositionstart/update/end` render the preedit underlined on canvas). Keys go through the command registry (⌘B/I/U, bullets, indent).
- **As built (K6.3):** the editor is a small canvas of its own over the box, with the caret and the selection as elements on it, not on the stage's overlay layer, so that the HTML surface, while there was one, had the same editor. The textarea holds the box's plain words and the browser edits those (arrows, word jumps, clipboard, IME, spelling); `retypeText` turns what changed into edits of the paragraphs. Only what goes by lines (up, down, Home, End, presses) uses the caret map. For the browser's right-click menu the textarea is put under the pointer. Text that runs from right to left has the plain field, as the caret map does not follow it. Not yet: pasting formatting. **K6.4:** the format bar over the box (bold, italic, underline, size, colour) reads and formats the selection (`rangeStyle`, `styleRange`); not yet bullets, indents and the rest of F-TXT-3 on the bar, and not by touch. **K6.5b:** on the stage a template's own text is typed the same way. The compiler tells the layout's fields (`compileLayout`: path, words, the element that draws each) and draws the one that is typed in letter for letter, spaces and an empty line too, so an offset in the words is a place in the picture; each keystroke compiles the layout again, so what follows moves. A field is one paragraph. Text from right to left and anything by touch is typed in a plain field over the stage, whose bar formats the whole field, and a chart's and a roadmap's labels are fields without formatting (both K7.2: until then the HTML slide stood in for the background). **K6.5c:** a table element's cell is drawn as a text box on one line, so the same editor types in it. While it is typed in, a line longer than the cell goes over the cells beside it; then it is cut with an ellipsis again.
- **Rendering:** the caret and selection rectangles come from the caret map; the FormatToolbar and inspector read the selection's run style.
- **Not in v1:** bidi (RTL) editing and UAX #14 line breaking — CJK keeps grapheme wrapping as in officeview; both are tracked as risks.

This replaces B2's "contenteditable + `richText.js`" plan: the model library is the same, the DOM adapter becomes the canvas caret adapter.

## 8. Testing strategy

jsdom has no canvas, and Konva recommends not testing a Stage in jsdom. The suite is split, following both officeview and Konva:

| Project | Environment | What it covers |
|---|---|---|
| `unit` (existing) | jsdom / node | Scene builder, layout compilers, text layout with an **injected fixed-width measurer** (officeview pattern), caret maps, `richText.js`, hit-test math, `lib/elements.js`, export/import |
| `paint` | node + `canvas` (node-canvas) **or** Chromium | Painter probes: sample pixels at known points (fill colour, stroke presence, text bounding box) and a small set of golden PNGs with a tolerance diff (officeview `pixel-diff` approach) |
| `browser` | Vitest browser mode + Playwright Chromium (preinstalled at `/opt/pw-browsers`) | Konva stage behaviour: select, drag + snap, Transformer resize/rotate, marquee, context menu hit, text editing/IME events |

- The coverage gate (> 90% lines/branches) applies to the merged report; new `src/canvas/**` modules join `coverage.include`.
- The ~300 DOM-coupled tests are migrated with the surface they test, milestone by milestone (K4 for read-only surfaces, K5 for `CanvasSlide`, K6 for `EditableText`/FormatToolbar), so the suite stays green throughout. Behavioural assertions (what the user can do) are kept; DOM-structure assertions are replaced by scene assertions.
- `shots/shoot.mjs` stays as the visual tour.

## 9. Migration plan (Phase K)

Each milestone was its own PR, behind a setting until K7 (`drawOnCanvas` / `editOnCanvas`, on by default since K7.1, gone since K7.3), so the DOM path kept working and both could be compared side by side. Two things needed an answer before K7.3 removed it: a host's own `renderSlide`, which went with the DOM renderer (the editor draws Stagecraft's own slides), and moving pictures, which the slide show plays over the canvas (`PlayingSlide.jsx`; GIF, WebP, SVG, AVIF, animated PNG, or any linked from another site).

| M | Scope | Size | Depends |
|---|---|---|---|
| K0 ✅ | **Spike + decision record** ([ADR 0001](adr/0001-canvas-engine.md)). officeview vendored (`src/vendor/officeview`, `scripts/sync-officeview.mjs`); `konva` + `react-konva@18`; a Vitest `chromium` project (paint probes + Konva stage tests, headless Chromium); perf budget on a 40-slide deck. Option B confirmed. Finding: text layout dominates a cold slide (~7 ms/box from repeated `measureText`; ≈ 7× less with a memoised measurer), so K2 adds a measure cache. | S–M | — |
| K1 ✅ | **Drawing core.** `src/canvas/`: scene builder for *elements* (all current types; groups via `groupId`; text ink read from the post-A3 `color` field), geometry from presets (our 11 shapes mapped to `prstGeom` names), fills/gradients/lines/dashes/arrows, images in every A3 fit mode (Fill/`cover`, Fit/`contain`, `stretch`, each with a parity test), opacity, rotation/flip, shadow; `paintSlide`; `<SlideCanvas>` with DPR; `ensureAssets` (fonts + image decode). `blank` slides render on canvas. *Built:* `scene.js` (`buildScene`, height from `slideDims(deck)`), `paint.js` (`paintSlide`/`paintNode`, geometry + layout caches), `assets.js` (`ensureAssets`, shared decode cache, font epochs), `ui/SlideCanvas.jsx`. Where the DOM only approximated PowerPoint, the canvas follows the export: preset geometry for the clip-path shapes, outlines centred on the edge, PowerPoint dash presets on outlines. The rounded boxes keep the DOM's corner radii. Groups need no drawing of their own (members paint at their own geometry), and the model has no arrowheads yet (C1). Text is a K1 stand-in: plain content, weight 400/700 rather than the DOM's 500/700, and no underline, all of which K2 replaces. No surface uses it yet; K4 switches the read-only ones, behind the `drawOnCanvas` setting. | M | K0, A3 |
| K2 | **Text engine + rich-text model.** officeview layout + measurer, **measure cache** ✅ (`text/measureCache.js`, used by both canvas paint envs and emptied at each font epoch; ADR 0001 budget: a cold slide ≤ 16 ms), font epochs, layout cache; insets, anchors, autofit (shrink on overflow, new), bullets. **Model (F-TXT-3):** the `paragraphs`/runs schema with its `deckUtils.js` validator, `normalizeDeck` migration (plain `content` → one run), MCP/Co-pilot schema, and PPTX export/import of runs and paragraph props — so rich text is a complete, round-tripping field before anything edits it. | L | K1 |
| K3 | **Layouts and content as scenes.** Layout compilers for the 12 template layouts (`cover`, `agenda`, `divider`, `kpi`, `chart`, `split`, `table`, `text`, `list`, `roadmap`, `risks`, `thanks`; `blank` is already complete from K1, decision 3); chart painter from `chartSpec.js`; roadmap/risks painters; **`pptxExport.js` layout builders re-pointed at the compiled scene** (decision 8) with scene↔export parity tests. Pixel probes and scene↔export parity for all 13 layouts, `blank` included. Shipping in four PRs: K3.1 ✅ text-only layouts (cover, agenda, divider, text, list, thanks) compiled to elements, laid out with the painter's own text metrics and parity-tested against the DOM renderer (each text block's words, position and line boxes, and each shape, with the compiled elements drawn back through the DOM; the canvas paint of each block is probed separately); K3.2 ✅ kpi/split/risks/table compiled the same way, the Table layout's grid as boxes, rules and a text box per cell (the cell-grid painter moves to B3, with the table element it serves). Compiled boxes are ordinary elements, so they share their limits: a rounded box paints at the `shape` element's 8 px radius, not the layout's 4–12 px, and the table's header band and the risk items' bars have square corners, until elements carry their own radius and can clip; K3.3 ✅ chart and roadmap: their geometry moves into core (`lib/chartGraphic.js`, drawing primitives: rects, lines, paths with gradients, circles, ring sectors and labels), which the DOM's SVG and the canvas's `graphic` node both draw, so the two cannot drift; the canvas paints them to the SVG's pixel, and the layouts round them (heading, the chart's frame, the roadmap's legend) compile to elements as before; K3.4 ✅ PPTX export from the compiled layouts: `pptxExport.js` maps the compiled elements to pptxgenjs one to one (the compilers moved to `packages/core/src/lib/slideLayouts.js`, which the export may import), asks for the Table layout as one grid so it stays a native table, keeps the chart native in the canvas's place and colours, and draws the roadmap's graphic as native shapes. The deck theme still sets the accent. Text is measured by the browser (`react/lib/layoutTextMetrics.js`) or, in Node, from built-in font widths (`core/lib/estimatedMetrics.js`). Held to the compiled scene by `pptxExport.layouts.test.js`, through the real writer's XML. | L | K2 |
| K4 | **Read-only surfaces on canvas**, behind the `drawOnCanvas` setting (Settings → General). Shipping in three PRs: K4.1 ✅ the editor's thumbnails and the sorter (`SlidePicture` picks canvas or DOM), with the scene memoised by the render key (decision 2) and rebuilt when fonts arrive, and every canvas line set on the baseline the page sets it on. **No bitmap cache:** measured on the sample deck (headless Chromium, 400 and 800 px wide), a slide costs 2–10 ms to compile and 3–5 ms to paint the first time, and 1.7 ms to do both again once its words are measured, so a remounted 40-slide sorter takes about 70 ms; copying bitmaps would save those at the price of their memory and an invalidation rule. A canvas holds pixels only within a screenful of the viewport, since phones cap a page's canvas memory. Known gap: weights 500 and 600 paint as regular and bold (officeview's font shorthand has no numeric weight). K4.2 ✅ the presenter (the current slide and Next up; a transition is the same CSS animation, on the canvas element, and the next slide's pictures are decoded before it comes on) and Home's cards, which show slide 1 (U13) from `GET /api/decks/:id/cover`, asked for per card as it nears the screen; K4.3 ✅ PDF export (`react/lib/slideRaster.js`): each page is the slide painted at twice its size and stored as a JPEG, which jsPDF keeps as it is. The 14-slide sample deck comes to 3 MB in about a second, against 87 MB in 3.4 s for the HTML screenshots, whose PNGs jsPDF unpacks. A picture from a site that does not let its pixels be read leaves the placeholder. | M | K3 |
| K5 | **Konva editor stage.** react-konva Stage + 3 layers; select/drag/smart guides/Transformer (single, multi, group)/marquee/shape draw/pen/context-menu hit/zoom + Fit + pan (U8)/rulers/collab cursors; text via the DOM overlay (§7 first cut). Parity checklist = today's `CanvasSlide` tests. Shipping in four PRs, behind the `editOnCanvas` setting that Settings offers since the last one: K5.1 ✅ the pointer gestures moved out of `CanvasSlide` into `react/hooks/useSlideGestures.js`, which draws nothing and works in slide px, so both surfaces share them; K5.2 ✅ the stage (`react/components/editor/stage/StageSlide.jsx`, chosen by `SlideSurface` and loaded only then): the slide, selection, marquee, context menu, move with guides, zoom and pinch, on a stage the size of the visible area; on a 60-element slide a drag frame takes about 4 ms (p95) for one element, and 7.5 ms (median; p95 10.6) with 60 text boxes selected, in a container without a GPU; K5.3 ✅ the handles and the rotate knob (`stage/Handles.jsx`), for one element and for several as one, shape drawing and the pen, and edits kept inside the deck's own slide size (`slideDims`) instead of 1080 px; resizing 60 text boxes at once, which lays each out again, takes about 9 ms a frame (median; p95 10.5–12), over the 8 ms budget; K5.4 ✅ typing in text boxes and table cells (`react/hooks/useSlideTyping.js`, `SlideField.jsx`, shared with the HTML surface) and in template text and chart and roadmap labels, with the FormatToolbar (then in the HTML slide, standing in for the background layer; until K7.2); Settings offers **Canvas editor**. Not yet there: reaching a template's text by Tab, as the HTML surface allows (K7, accessibility). The handles are ours, on the shared gestures, not Konva's Transformer: it scales a node, where ours resize to the grid, to a least size per type and along a rotated element's own axes. Rulers and collaborator cursors stay HTML: they already follow the slide's frame. | L | K4 |
| K6 | **Canvas-native text editing.** Caret map, hidden-textarea input + IME, selection rendering; the pure `lib/richText.js` edit operations (`insertText`, `deleteRange`, `applyRunStyle`, `splitParagraph`, …) with exhaustive tests; FormatToolbar on canvas selections (B/I/U, size, colour); template fields and text elements both. Covers F-TXT-1 and the editing half of F-TXT-3. Shipping in stages: K6.1 ✅ the F-TXT-3 model K2 left out (`core/lib/richText.js`: the shape, its gate and normalizer, the edit operations, and `textParagraphs`, the one place that works out bullets, indents and inherited type) drawn by the HTML slide and the canvas, with formatted text not opened in the K5 field; K6.2 ✅ PPTX export and import of runs and paragraphs (`pptx/lib/pptxText.js` writes them, `pptxImport.js` reads them); K6.3 ✅ typing in text boxes as they are drawn (`renderer/canvas/caretMap.js`, `SlideTextEditor.jsx`): all of them on the stage, formatted ones on the HTML surface too, and by touch the 16 px field, which keeps the formatting (`retypeText`); K6.4 ✅ formatting what is selected in a text box, or typed next (`FormatBar.jsx`, ⌘B/I/U; plain boxes on the HTML surface are typed as they are drawn from here on, so that they can be formatted); K6.5 template text and table cells, in three PRs: K6.5a ✅ part of a template field formatted (its `fmt` record's `runs`, core `lib/slideFmt.js`), drawn by both renderers, exported, unlocked and kept through typing; K6.5b ✅ typing in template text as it is drawn on the stage, with the format bar on the selection, Tab from field to field, and Enter with nothing selected to open the first; K6.5c ✅ the same for the cells of table elements, on both surfaces: their formatting (`fmt` on the element, `core/lib/tableText.js`) drawn by both renderers, exported, and kept by Unlock. Not in the model yet: `caps` and `link`. | L | K5 |
| K7 ✅ | **Cut-over.** Remove the DOM renderer (`SlideRenderer` render path, `ScaledSlide`, `ElementsLayer`, `.el-hit` overlay, `modern-screenshot`), delete the flags, update SPEC/CLAUDE.md ("Adding a slide layout" becomes: model schema + layout compiler + export builder). Shipping in stages: K7.1 ✅ both settings on by default, whatever was saved while they were off by default, with a way back to HTML in Settings; K7.2 ✅ what still opened the HTML slide typed on the canvas: template text by touch and from right to left, in a plain field over the stage, and chart and roadmap labels, which are fields of the layout now; K7.3 the DOM renderer and the settings removed, in three steps: K7.3a ✅ moving pictures play over the canvas in the slide show; K7.3b ✅ Unlock layout makes the slide of the elements its layout compiles to (`core/lib/unlockLayout.js`), not of a measured HTML slide, so it paints the same pixels (a table apart, which becomes a table element); K7.3c ✅ the removal, with the HTML PDF export: what each layout compiles to is held by a recording made while the DOM renderer still agreed with it, and the browser's own SVG and text layout stay the reference of the painter in the tests (`tests/helpers/htmlSlide.jsx`). | S | K6 |

Rough total: 7–10 weeks of focused work. K1–K4 already improve fidelity (presets, gradients, crisp zoom, real thumbnails, better PDF) before the editor itself switches.

## 10. Risks and open questions

**Risks**
- **Text editing on canvas (K6)** is the largest piece (caret, IME, selection, undo coalescing). Mitigations: officeview's recorded text ranges as the caret basis; pure `richText.js`; K5's DOM overlay is a working fallback that can ship indefinitely if K6 slips.
- **PowerPoint re-wraps text.** Even with export driven by the scene (decision 8), PowerPoint lays out text with its own engine on open, so line breaks can still differ from the canvas. Mitigation: officeview's PowerPoint-validated metrics; export sets explicit box insets, autofit and line spacing; round-trip parity tests per layout; a short list of reference decks checked in PowerPoint (`validation/office-reference` approach).
- **Fidelity is now owned by us, not the browser.** Wrapping, kerning and font fallback come from our layout; mismatches with PowerPoint show up everywhere at once. Mitigation: officeview's native-PowerPoint-validated line metrics; golden tests; the `validation/office-reference` approach for a handful of decks.
- **Memory and performance.** Stage sized to the viewport, ≤ 3 layers, background layer cached, `perfectDrawEnabled(false)`, thumbnails as cached bitmaps (never live stages), `Konva.pixelRatio` capped on low-memory devices.
- **Accessibility and browser features.** Canvas text is invisible to screen readers, browser find and spell-check. Mitigations: the hidden DOM mirror (§6.7), app-level find (F-TXT-4), spell-check deferred to F4 using the mirror.
- **Test migration.** ~300 tests move to scene/browser assertions; the gate must not drop. Mitigation: migrate per milestone, keep both paths behind flags until K7.
- **Two codebases.** officeview evolves independently. Mitigation: a pinned, unmodified vendored copy (`src/vendor/officeview`) re-synced with `npm run sync:officeview`; fixes go upstream first.

**Open questions (product owner)**
1. ~~Consume officeview as a dependency with a new `drawing` subpath export, or vendor a copy?~~ **Vendored** (K0, [ADR 0001](adr/0001-canvas-engine.md)).
2. Is option C (canvas painter, DOM interaction overlay) acceptable as an interim release if K5 runs long?
3. Should the import path later switch to officeview's `parsePptx` (masters, themes, 187 presets, rich runs) with a converter to the Stagecraft model, replacing most of `pptxImport.js`?
4. Is K6 (canvas-native text) required before Phase B content features, or may B3/B4 proceed on the K5 overlay?

---

## 11. K3/K3d native PPTX admission (experimental)

The canvas path is opt-in (`surface="konva"`); SVG remains the default and the whole-slide fallback. K3a/K3b added strict native appearance proofs and proof-backed admission for the supported subset: solid backgrounds/fills, simple centred outlines, supported presets/adjustments, resolved text colours and font slots, and empty inherited layout/master artwork. A missing, stale, or inconsistent proof refuses the whole slide with a fixed diagnostic; there is no partial canvas/DOM mixing.

### Stored-value autofit (K3c)

Native `a:spAutoFit` paints the stored `a:xfrm` geometry unchanged. Native `a:normAutofit` paints the stored `fontScale` and `lnSpcReduction`; it does not re-measure, re-fit, or run OfficeView autofit. The canonical `bodyLayout.fit` retains only attributes actually present in the package.

The schema-default policy is **shipped** (#172): absent `fontScale` resolves to `100000` and absent `lnSpcReduction` to `0` at display/proof time only. Existing exported bytes are unchanged because defaults are never written back. Red tests cover malformed values and the strict-to-default flip; the flip follows PowerPoint 16.115 open/render captures at 1280×720 with the bundled Calibri face.

Fit proofs bind appearance to run text plus width/height, not position; x/y/rotation-only moves preserve the proof. Text, width, or height edits invalidate it in the core transaction; direct mutation is caught by recomputation. Font-size snapping and the text line model are covered below.

### K3d fidelity fixes

- **#169 — real font availability:** `document.fonts.check` is not trusted for native text. A Canvas2D stacked probe compares `"Family", <generic>` with each generic-only face; a native font is admitted only when one pair differs. A missing face falls back to SVG with the existing plain `fonts-unavailable` message. Authored text keeps the previous behavior.
- **#170 — PowerPoint text line model:** canonical native text bodies use OfficeView's measured PowerPoint baseline model. The flag is set only in the native display adapter, never in authored content or export measurement. Same-Calibri captures moved first-ink rows to within +1 device px on the affected cases.
- **#171 — whole-point snap:** native shrink font sizes and paragraph `endProperties` snap to the nearest whole point, ties up (`17.5 → 18`, `13.5 → 14`); exact hundredth-point arithmetic avoids floating-point half-point errors. Sub-1-pt snapped faces fail closed instead of clamping. Export shrink measurement remains fractional.

Line-spacing and paragraph before/after changes remain out of scope for native shrink: admitted native shrink uses 100% spacing, where subtractive and multiplicative reduction agree, and non-default spacing/before/after proofs are refused.

### Measured admission

| View | Result |
|---|---|
| Node histogram, strict (absent shrink attribute refuses) | **28/100 PPTX slides**, 20 packages |
| Node histogram, shipped schema defaults | **44/100 PPTX slides**, 24 packages |
| ODP | **0/60** admitted (`unsupported-format`) |
| Chromium, browser default fonts (R3 head, shipped defaults) | **2/100** ready, 52 `fonts-unavailable` |
| Chromium, diagnostic Office Calibri loaded (R3 head, shipped defaults) | **42/100** ready, 4 `fonts-unavailable` |

All 65 K2a package hashes were verified. The evidence is described in PRs #167–#172: native proof admission, stored autofit display, the font gate, the PowerPoint text line model, whole-point snapping, and the approved schema-default flip. The R3 captures were made in PowerPoint 16.115 (open/render, no text edits), exported as 1280×720 PNGs, and compared with the same bundled Calibri face in Chromium; the capture PNGs, diff PNGs and histogram JSON are kept outside the repository.

Not verified: Windows PowerPoint, Windows/Linux font sets, fonts other than Calibri, and per-glyph coverage (the font probe establishes face availability, not glyph coverage). Tiny native sizes that round below 1 pt are refused and tracked as a follow-up.

---

## 12. KONVA-4 resize and rotate (experimental)

On the opt-in Konva surface (`surface="konva"`), single-selected eligible `text` and `shape` objects (`geometryEligible` and `object-geometry` capability) expose a Konva `Transformer` in the overlay layer (2 layers total):

- **Resize:** Built-in Transformer local-axis resize preserves the opposite anchor (including for rotated objects), clamps width and height to `>= 1 pt` (`12,700 EMU`) via `boundBoxFunc` with `flipEnabled={false}`, locks aspect ratio on `Shift` + corner handles (edge handles never lock), and cancels `Alt+drag` centered scaling so the opposite anchor is never shifted silently.
- **Rotate:** Free rotation rounds to `0.01°` and normalizes to `[0, 360)`; `Shift` snaps to `15°` increments; `rotation: 0` clears visual rotation; `canRotate` is wired as a defensive guard (ODP documents never reach the Konva surface because `sceneResult` is `null` for ODP and falls back to SVG).
- **One command / K3c fallback:** Each completed gesture resets node scale to `1` and dispatches at most one revisioned `presentation.setGeometry` command (no-ops dispatch nothing). Width/height edits on K3c fit-bound native objects invalidate the proof and fall back to SVG with `unresolved-appearance`; rotation-only edits and non-fit native text resizes remain on Konva.
- **Accepted SVG-guard asymmetry:** The legacy SVG surface still refuses pointer resizing of rotated objects (retaining inspector-only geometry edits for rotated objects). Konva allows pointer resizing of rotated `text` and `shape` objects directly on canvas.
