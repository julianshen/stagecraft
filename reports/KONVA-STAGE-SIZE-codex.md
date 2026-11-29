# KONVA-STAGE-SIZE implementation report

Head: `5b365324b1521a19ab6bd968a1d32d79453e4aa2` (rebased on master `8283623`).

## Implementation and regression coverage

- The Konva stage and its scene/hit canvases are bounded by the visible scroll viewport. Slide objects remain in slide coordinates; the stage position follows `scrollLeft` / `scrollTop`, so Konva's normal pointer and hit-test transforms continue to apply. Scroll listeners update the stage imperatively and coalesce drawing to one `batchDraw()` per animation frame, without a React render per scroll.
- The stage-size browser tests cover hit testing at 100% and 400% after scroll, a slide smaller than the viewport at 25% zoom (centered at fit), and `ResizeObserver` resizing both stage and backing canvases.
- The snapshot is clipped to the viewport. Scrolling during an active drag cancels the drag and clears the clipped snapshot; stage translation/size are included in cache invalidation dependencies.
- Browser geometry assertions cover the inline text editor and ruler ticks at 100% and 400% with non-zero scroll. A PresentationEditor test commits inline text and verifies keyboard arrow nudging at 400%. There is no pointer-anchored zoom feature in this editor path to preserve.
- Existing and updated browser tests exercise marquee selection and Transformer interaction through scrolled viewports. The Transformer benchmark now mounts the same viewport-sized stage and scroll host used by the editor.

## DPR2 stage and snapshot memory

The browser memory test used a 1600×900 outer test host; the scroll viewport's measured client size was 1600×850 CSS pixels. It accounts for both scene and hit canvases for each layer, plus cached snapshot image pixels.

| Zoom | Stage backing | Gesture snapshot | Total |
|---:|---:|---:|---:|
| 100% | 19.78 MiB | 1.55 MiB | 21.32 MiB |
| 200% | 51.88 MiB | 10.74 MiB | 62.62 MiB |
| 400% | 51.88 MiB | 10.74 MiB | 62.62 MiB |

All totals are under the 90 MiB budget. The production benchmark uses a 1600×900 CSS viewport and reports 54.93 MiB stage backing plus a 21.97 MiB single-slice cache, totaling 76.90 MiB at DPR2.

## Gesture benchmark

Re-recorded on the final implementation head with the production Chromium benchmark (`Apple M4 Pro`, DPR1/2, 256-object scene, 20 pointerdown samples, 20 first-move samples, 80 drag and resize samples; 10 warmups). Full JSON: [konva-stage-size-transformer-bench.json](./konva-stage-size-transformer-bench.json).

At DPR2, zoom 166.7%, edge/middle cached pointerdown p95/max was 15.3/15.9 and 15.2/16.0 ms; cached first-move p95 was 3.4/4.0 ms. Uncached first-move p95 was 9.5/8.7 ms. At 400%, edge/middle cached pointerdown p95/max was 14.9/15.6 and 13.3/13.8 ms; cached first-move was 3.0/2.6 ms versus uncached 8.4/8.8 ms. Cached drag/resize p95 at 400% was 3.4/2.8 and 2.6/2.5 ms, versus uncached 7.5/7.5 and 7.3/7.3 ms. The cached production p95 rows meet their ADR budgets. Uncached DPR2 comparison controls at 166.7% have two slight misses: edge drag 8.2 ms and middle resize 8.1 ms (8 ms budget); these are called out in ADR 0001. Maxima are reported separately. The viewport-bounded 400% stage no longer incurs the old full-slide backing/cache-cap path.

## Playground runtime smoke

The local playground at `?mode=source` was exercised at 400% and DPR2: scrolled the canvas, selected and dragged a shape, resized it, and selected/inline-edited the text object. The run reported the shape geometry changing from 240×100 pt to 246×104.5 pt; text committed as “Viewport stage at 400 percent”. No browser console errors or app alerts were observed. Screenshots are retained with this report:

- [400% drag](./konva-stage-size-runtime-dpr2-drag.png)
- [400% resize](./konva-stage-size-runtime-dpr2-resize.png)
- [400% inline text edit](./konva-stage-size-runtime-dpr2-inline-edit.png)

Each screenshot is 2560×1600 pixels (1280×800 CSS viewport at DPR2).

## Gates

- `npm run coverage` — passed; aggregate branches 93.49% (12,999/13,903), statements 96.48%, functions 97.12%, lines 98.15%.
- `npm run test:canvas` — passed, 18 files / 228 tests.
- `npm run test:types` — passed.
- `npm run build` — passed.
- `npm run check:boundaries` — passed.
- `npm run test:consumer` — passed (standalone React consumer build and Node `@stagecraft/server` import).
- `git diff --check` — passed.
