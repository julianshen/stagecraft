# ADR 0001 — Canvas engine: Konva stage + vendored officeview painters

- **Status:** accepted (K0, Phase K of [`POWERPOINT-SPEC.md`](../POWERPOINT-SPEC.md) §4)
- **Context:** [`CANVAS-EDITOR.md`](../CANVAS-EDITOR.md) — why slide rendering and editing move to `<canvas>`, and options A/B/C (§5).
- **Spike:** `spikes/k0/` (run on demand, never in CI).

## Decision

1. **Option B is confirmed.** The editor's interaction layer is a Konva stage (`konva` 10 + `react-konva` 18). Pixels come from officeview's drawing engine. A framework-free `paintSlide()` serves every surface that isn't the editor.
2. **officeview is vendored, not a dependency.** This answers open question 1 of `CANVAS-EDITOR.md`.
   - officeview isn't on npm, and its public exports don't include the drawing modules.
   - A pinned, unmodified copy of the import closure of the modules Phase K needs lives in `src/vendor/officeview/`.
   - It carries officeview's MIT licence, the Apache-2.0 POI notice for `presets.json` and the Unicode License V3 notice for the vertical-orientation data.
   - `node scripts/sync-officeview.mjs` re-syncs it (`--ref` moves the pin). Fixes go upstream first.
   - The files stay TypeScript, and Vite/Vitest strip the types with Oxc. Stagecraft gains no `tsc` step.
   - The pin is `9c9518e` (2026-10-10): 18 source files, about 5.7k lines.
3. **There are two Vitest projects** (`vitest.config.js`):
   - `unit`: the existing jsdom suite.
   - `chromium`: headless Chromium through Vitest browser mode + Playwright (`vitest.browser.js`). It runs the `*.paint.test.js` painter pixel probes and the `*.browser.test.jsx` Konva stage tests. The design doc's separate `paint` and `browser` projects are one project here, so a run launches one browser and pre-bundles dependencies once.
   - Locally, the lockfile's Playwright (1.56.1) matches the preinstalled browser. CI installs and caches its own.
   - `npm run coverage` (CI) runs both projects once. `npm run test:canvas` runs only `chromium`.
4. **The perf budget below binds K1–K6.** Each milestone that touches a measured path re-runs the spike and records the numbers in its PR.

## What the spike showed

The deck is synthetic but shaped like an imported one: 40 slides × 16 nodes. Each slide has 6 preset shapes (half gradient-filled, all outlined), 8 text boxes (2–3 paragraphs, 14–40 pt, mixed runs, about 250 characters) and 2 pictures. Measurements come from headless Chromium 1194 on a 4-core 2.8 GHz Xeon with software rasterisation, so the GPU paths of a real browser will be at least as fast. Medians of three runs; DPR 1 and DPR 2 agree within noise.

| Measure | Result | Reading |
|---|---|---|
| Full repaint, editor size (1600 CSS px wide, DPR 2), **cold** (text laid out) | 55–66 ms median, p95 ≈ 90 ms | Over a frame: text layout is ~90 % of it |
| Full repaint, **layouts cached** | 1.4–1.9 ms median | Painting itself is cheap at any DPR |
| Text layout, one slide (8 boxes) | ~50–60 ms (≈ 7 ms/box, **195 measurer calls/box**) | The cost is repeated `measureText` |
| ↳ with a measurer memoised on (font, text) | **≈ 1.05 ms/box** (≈ 7× faster; engine warmed, variants alternated, median of 3) | The synthetic deck's small vocabulary flatters the hit rate; real text still repeats words heavily |
| 40 thumbnails (320×180 CSS at DPR 2) — cold / warm | **2.6 s** / 0.2 s | Cold thumbnails need the measure cache and chunking |
| Thumbnail bitmaps at 640×360 | 37 MB | Size bitmaps to the displayed size × DPR |
| Konva stage, first draw of a slide (16 `Konva.Shape`s calling the painters) | 11–31 ms | One-time |
| Drag frame — whole content layer redrawn | 1.3–1.9 ms median, p95 ≤ 3.9 ms | Fine even without a drag layer |
| Drag frame — dragged node on its own layer | ≤ 0.3 ms | The pattern to use for large slides |
| Hit test (`getIntersection`) | < 0.1 ms median | Box hit regions; path `hitFunc`s will cost more but stay small |
| Stage backing store, 1600×900 viewport (scene at DPR², hit canvas at ratio 1) | 23 MB (DPR 1) · 58 MB (DPR 2, 2 layers) · 86 MB (DPR 2, 3 layers) | Matches the ≤ 3-layer cap in `CANVAS-EDITOR.md` §10 |

**Bundle** (`node spikes/k0/bundle.mjs`, minified + gzip, React external):

| | min | gzip |
|---|---|---|
| Today's app main chunk (for scale) | 814 kB | 268 kB |
| `react-konva` default entry (pulls all of Konva: every shape and filter) | 470 kB | 120 kB |
| `react-konva/es/ReactKonvaCore` + `konva/lib/Core` + `Rect`, `Transformer` | 382 kB | **96 kB** |
| Vendored painters (geometry, paint, text layout + paint) | 698 kB | 112 kB |
| ↳ of which `fast-xml-parser` | | 32 kB |

The design doc estimated Konva at 50–70 kB gzip. It measures 96 kB even with core imports, because `react-konva` brings its own `react-reconciler`.

## Why B still wins

- **Interaction is not the bottleneck.** A whole-layer redraw per drag frame takes under 4 ms (p95), and hit tests are free. Konva's overhead over a hand-written option A is lost in the noise. What Konva saves — a hit graph for arbitrary geometry, a multi-node Transformer with rotation snapping, drag constraints, cursors and touch — is the code that option A would have to write and test. It also makes the coming handles (shape adjust, crop, connector ends) cheap.
- **The real cost is text layout, and it's the same under every option.** A, B and C all paint text through the same officeview engine, so the measure cache is a K2 deliverable either way.
- **The bundle cost is bounded and avoidable on the paths that don't edit.** Konva is only the editor's shell (decision 1). It loads in the editor's lazy chunk, so Home, presenter and export never pay for it. The painters are needed everywhere and belong in the main chunk. They drop to about 80 kB gzip once the 32 kB XML parser leaves the paint path upstream. `core/xml.ts` (and so `fast-xml-parser`) is imported by `geometry.ts`, `style.ts` and `text.ts` for their DrawingML-parsing functions, so all three parse paths must move out (or load `core/xml` lazily).
- **Option C stays the fallback** if K5 runs long: canvas painters (K1–K4) under the existing DOM interaction overlay.

## Perf budget (DPR 2, mid-range laptop; checked by re-running the spike)

| Path | Budget | Today | Owner |
|---|---|---|---|
| Repaint of a representative laid-out slide (16-object workload) | ≤ 4 ms | Final-head production run at `5d130c5e7fd5a987206a53fd911f4fbbabe2df2d`: warm repaint p95 `0.9 ms` at DPR 1 and `0.3 ms` at DPR 2 ✅. | K1 |
| Cold slide: first paint with text laid out (16-object workload, `spikes/k1`) | ≤ 16 ms | With the K2 measure cache, 5 runs (3 at DPR 2, 2 at DPR 1; Chromium 1243, 4-core container): from an **empty** cache median `6.7–7.1 ms`, p95 `9.4–12.4 ms`; in deck order with one shared cache median `4.1–4.5 ms`, p95 `5.8–7.4 ms` ✅. Before the cache, the same spike measured median `12.9–13.8 ms`, p95 `18.1–23.1 ms` (**miss**). The spike's `darkPixels` count after the final paint is unchanged (a coarse check, not a pixel diff). | K2 |
| 256-object stress repaint (not a representative-slide gate) | ≤ 4 ms; stress comparison is non-gating for IMG-2 | **BUDGET MISS at both DPRs**: latest 3-run 192 shape/text + 64-image stress p95 worst `7.0 / 9.0 ms` at DPR 1 / 2, head `5d130c5e7fd5a987206a53fd911f4fbbabe2df2d`. Three run load averages (1/5/15 min) before → after: `4.52/5.46/5.71 → 4.72/5.27/5.62`; `4.45/5.19/5.59 → 4.49/5.05/5.50`; `4.31/4.98/5.47 → 4.41/4.89/5.40`. Shipped by user decision 2026-12-02; follow-up FU-IMG-PERF (stress repaint, uncached gesture frames, 400% capture outlier). | FU-IMG-PERF |
| Drag / transform frame (p95, cached + uncached controls) | ≤ 8 ms (flushed `draw + getImageData(0,0,1,1)`) | 64-image workload, final-head 3-run `run-transformer-bench.mjs` at `5d130c5e7fd5a987206a53fd911f4fbbabe2df2d` (Apple M4 Pro, 1600×900, 167%): cached edge/middle drag p95 worst `4.1 / 6.3 ms` and resize `2.9 / 5.1 ms` at DPR 1 / 2 (PASS). **BUDGET MISS in uncached DPR-2 controls**: middle drag p95 was `7.9 / 8.2 / 8.6 ms` over runs 1/2/3; edge resize p95 was `8.1 / 7.7 / 8.2 ms`. Run load averages (1/5/15 min) before → after: `4.52/5.46/5.71 → 4.72/5.27/5.62`; `4.45/5.19/5.59 → 4.49/5.05/5.50`; `4.31/4.98/5.47 → 4.41/4.89/5.40`. Shipped by user decision 2026-12-02; follow-up FU-IMG-PERF. | FU-IMG-PERF |
| Gesture start: pointerdown capture frame (p95 / max, 256-obj) | ≤ 16 ms p95 | Same 64-image run: worst across zoom/position was DPR-2 400% middle capture, p95 `16.4 ms`, max `30.7 ms` in run 1 of 3 (**BUDGET MISS**); runs 2/3 measured p95 `10.7 / 12.8 ms`. Across-run load averages (1/5/15 min) before → after: run 1 `4.52/5.46/5.71 → 4.72/5.27/5.62`; run 2 `4.45/5.19/5.59 → 4.49/5.05/5.50`; run 3 `4.31/4.98/5.47 → 4.41/4.89/5.40`. Head `5d130c5e7fd5a987206a53fd911f4fbbabe2df2d`. Shipped by user decision 2026-12-02; follow-up FU-IMG-PERF (400% capture outlier). | FU-IMG-PERF |
| Gesture start: first move frame after pointerdown (p95, 256-obj) | ≤ 16 ms | Same 64-image run: selected cached edge first-move p95 `1.1 / 2.6 ms` at DPR 1 / 2. The selection-changing editor press defers capture to first move; p95 was `8.3 ms` at DPR 2. | KONVA-IMG-2 |
| Editor selection render task after an unselected press (`selectionRenderTaskMs`) | ≤ 16 ms | 64-image editor case at 1062×511 CSS px, final-head 3-run worst p95 `8.7 ms` at DPR 1 and `8.9 ms` at DPR 2; attributed paint p95 `3.7 ms` at DPR 2. The stage-only rows use 1600×900. | KONVA-IMG-2 |
| Click-to-selection visible latency (`selectionLatencyMs`) | report only; spans multiple tasks | Same run, editor case at a 1062×552 CSS px viewport: DPR 1 p95 25.8 ms and DPR 2 27.2 ms. This spans multiple tasks, not a frame-budget measurement. Stage-only rows use a 1600×900 CSS px viewport. | KONVA-CACHE |
| Editor stage backing store | ≤ 3 layers, viewport-sized (≤ 90 MB at DPR 2) | 64-image final-head run: DPR-2 backing plus gesture cache `76.90 MiB` (54.93 MiB stage backing + 21.97 MiB cache), within 90 MiB. Decoded images are separate: `15.63 MiB` (`22.22 MiB` source bytes), under the 256 MiB decoded and 32 MiB source caps. | KONVA-IMG-2 |
| Gesture static-slice cache (DPR 2, native ratio only) | ≤ 30 MB (two slices over cap → larger slice only; one native slice over cap → skip) | 64-image final-head run: at 167% edge/middle and 400% edge/middle, cache memory is at most `21.97 MiB`; stage plus cache is `76.90 MiB` at 1600×900. | KONVA-IMG-2 |
| Bundle: main chunk growth (painters) | ≤ 85 kB gzip | Final bundle inventory: `+47,352 B` gzip (`429,545` with canonical vs `382,193` without), within budget. | KONVA-IMG-2 |
| Bundle: editor chunk (Konva) | ≤ 100 kB gzip, lazy | Final opt-in consumer lazy chunk `78,120 B` gzip; standalone shell `91,374 B`; both within 100 KiB. Default SVG consumer has zero Konva modules and zero Konva runtime requests. | KONVA-IMG-2 |

First-visit image work on the same 3-run final head used 20 cold samples: worst `coldPrepareWallMs` p95 was `53.4 ms` at DPR 1 and `47.8 ms` at DPR 2; `coldDecodeWorkMs` p95 was `202.0 / 184.0 ms`; first-visit `firstPaintMs` samples ranged `5.6–7.5 ms` at DPR 1 and `8.0–9.1 ms` at DPR 2. Benchmark coverage note: each image run used 20 cold samples, 10 warmups and 80 warm/gesture samples per workload; the 256-object workload has 192 shape/text objects and 64 images, at 1600×900, DPR 1/2; the transformer grid covers 167% at both DPRs and 400% at DPR 2. There is no 200% case and no 400%-at-DPR-1 case. The full raw JSON for all three runs is retained in the coordinator evidence report.

## Consequences

- K1 builds `src/canvas/` on `src/vendor/officeview/drawing/*`. A missing module goes into the manifest's `entries` and is re-synced, never copied by hand.
- K2's scope gains the **measure cache**, keyed by font shorthand + text + tracking and invalidated by the font epoch. Its acceptance test is the "one slide cold" budget. *Shipped:* `packages/renderer/src/text/measureCache.js` (its header lists the full key). Follow-ups: one cache shared by every paint env (each env holds its own today), and the autofit measurements (`measureShrinkFits`, `measureResizeFits`) and inline text metrics, which still measure uncached.
- K4 renders thumbnails visible-first and in chunks, or in a worker over `OffscreenCanvas`. It sizes bitmaps to the rail.
- K5 imports Konva only through `react-konva/es/ReactKonvaCore` + `konva/lib/Core` (and the shapes it uses), inside the lazily loaded editor chunk.
- **Upstream (officeview):** move the DrawingML-parsing functions (`parseGeometry`/`custGeom` in `geometry.ts`, and the parsers in `style.ts` and `text.ts`) into parse-only modules, or load `core/xml` lazily, so the painters don't pull in `fast-xml-parser`. Then re-sync and re-run `spikes/k0/bundle.mjs`.
- **Upstream (officeview), found in K1:** `paintGeometry`'s shadow pass fills the silhouette with the shadow colour, so the shadow's alpha applies twice. `src/canvas/paint.js` passes `√alpha` until that's fixed; `paint.paint.test.js` pins the exact shadow strength, so the fix shows up as a test failure there.
- **Upstream (officeview), found in K1:** `applyTextShadow` clamps a text shadow to ±200 px offset and 100 px blur in *device* pixels, so a very large text shadow shrinks as the paint scale grows. At DPR 2 full screen, the clamp starts at about 100 slide px of offset or 50 of blur; the default shadow is 8 and 16. Shapes, pictures and pen strokes aren't affected. Fix upstream (clamp in the caller's space, or let the caller opt out), or paint shadowed text through a layer in K2.
- **Unanswered here** (still with the product owner): `CANVAS-EDITOR.md` open questions 2–4.
