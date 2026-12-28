# PowerPoint compatibility & feature parity — design review

> Status: review + phase 1, shipped in #112, with the experimental Konva canvas parity re-audited at K3c-R3 head `2a50307`. Companion to `SPEC.md` (per-feature
> status tags), `PRODUCT-SPEC.md` (vision/UX) and `design.md` (tokens).

## 1. Verdict

Stagecraft's editor core is solid — one renderer for every surface, a validated patch gate
shared by the UI / Co-pilot / MCP, a real element layer with direct manipulation, and a
native (editable) PPTX export for every layout. But until this change it was **not
PowerPoint-compatible in the sense users mean**:

1. **It could not open a PowerPoint file.** Export-only interop means every deck has to start
   in Stagecraft; nobody can bring an existing deck, a corporate template, or a colleague's
   revision back in. (The Home "Import · .pptx · .key" card silently created a *blank* deck.)
2. **The export did not look like the canvas.** Content slides render white-with-ink on the
   canvas but exported dark-navy-with-white-text — the single largest WYSIWYG break, and the
   first thing anyone opening the `.pptx` in PowerPoint would see.
3. **Deck structure was lost on export.** Sections (a first-class Stagecraft concept) were
   flattened; PowerPoint has the same concept natively.

Phase 1 (this change) fixes all three and lays the foundation (a `blank` layout + element
model extensions) that the rest of the parity roadmap builds on.

**Positioning.** `PRODUCT-SPEC.md` §1 says Stagecraft is "not a document-camera clone of
PowerPoint". That still holds for the *interaction model* (dense, keyboard-first,
agent-driven). It does **not** excuse the file boundary: `.pptx` is the lingua franca decks
travel in, so round-tripping it faithfully is table stakes, and the PowerPoint feature set is
the checklist users will hold the editor to. The recommendation is **compatibility first,
then parity on the features decks actually use** — not ribbon-for-ribbon cloning.

## 2. Design review findings

Severity: **P0** blocks PowerPoint interop · **P1** visible fidelity loss / common feature
missing · **P2** less common or polish. ✅ = fixed in this change.

| # | Sev | Finding | Where | Recommendation |
|---|---|---|---|---|
| 1 | P0 | No `.pptx` import; the Import card made a blank deck | `HomeView.jsx`, `App.jsx` | ✅ `lib/pptxImport.js` + Home "Import PowerPoint" |
| 2 | P0 | Export colour scheme ≠ canvas (dark export of light slides) | `pptxExport.js` `THEME_COLORS` | ✅ each layout exports the compiled canvas layout, background included (`core/lib/slideLayouts.js`) |
| 3 | P1 | Sections not exported | `pptxExport.js` | ✅ one PowerPoint section per deck section |
| 4 | P1 | No freeform slide: every slide carries template chrome | `SlideRenderer.jsx` | ✅ `blank` layout (PowerPoint "Blank") + `bgColor` |
| 5 | P1 | Text boxes always vertically centred | `ElementView`, export `valign:'middle'` | ✅ `valign` (top/middle/bottom) on canvas, gate, export, Properties |
| 6 | P1 | Office fonts (Calibri…) fell back to the browser's serif | `ElementView` | ✅ `fontStack()` — metric-compatible substitutes + generic family |
| 7 | P1 | **Layouts are code, not data.** PowerPoint's model is theme → master → layout → placeholder; Stagecraft's 12 semantic layouts are a `switch` in the renderer, so an imported deck can't keep its master and re-theming imported content isn't possible | `SlideRenderer.jsx`, `data/deck.js` | Introduce a data-driven **master/layout** model (theme colours + fonts + placeholder boxes); express the built-in layouts as built-in masters; import maps PowerPoint masters onto it |
| 8 | P1 | **Single-style text.** A text element has one font/size/colour in the editor; PowerPoint text is paragraphs → runs with per-run style and per-paragraph level/bullets/spacing. 🟡 The model, drawing, import and export carry them (K6.1, K6.2), and typing keeps them (K6.3); the format bar sets bold, italic, underline, size and colour of a part of a text box (K6.4); the rest have no control yet | `elements.js`, `ElementView` | A rich-text value (`paragraphs[].runs[]`) shared by canvas + export (pptxgenjs accepts run arrays) |
| 9 | P1 | Fixed 16:9 canvas; 4:3 / custom sizes letterbox on import | `SLIDE_W/H` | `deck.size` (16:9, 4:3, custom); the 1920-wide authoring space generalises to a width × height |
| 10 | P1 | Imported charts are placeholders | `pptxImport.js` | Parse `c:chartSpace` (categories + series) into the existing `chart` model — the export already writes native charts |
| 11 | P1 | Imported tables become cell grids, not an editable table | `pptxImport.js` | The `table` element type now exists for inserted tables (TABLE-EL); the importer does not emit it yet. Next: import unmerged, equal-track tables as that element; apply table styles |
| 12 | P2 | Transitions/animations don't export (pptxgenjs has no API). ✅ Shape gradients and groups now do, via the post-processor (A4) | `pptxExport.js`, `pptxPost.js` | `lib/pptxPost.js` (A4) patches the generated zip with JSZip; next it injects `<p:transition>` (E1) and `<p:timing>` (E3) |
| 13 | P2 | Text insets / autofit not modelled (a text element sets its text to its edges: import shrinks its box by the source's insets, and export writes none) | `ElementView`, import | `inset` on text elements (PowerPoint default 0.1″ / 0.05″), honoured on both surfaces |
| 14 | P2 | Hidden slides, slide numbers/footers/date, hyperlinks, comments, media, SmartArt, equations not modelled | — | See matrix §3; import warns rather than drops silently |
| 16 | P1 | **No shared asset store.** Every image element carries its own data URL, so a master logo/background imported onto 40 slides is stored 40× in the deck JSON (re-PUT on every sync, kept in undo history). Import decodes once and warns | `elements` model, `pptxImport.js` | A deck-level `assets` map (id → data URL) referenced by image elements / slide backgrounds; export embeds each once |
| 15 | P2 | Home "Start with AI" card also creates a plain blank deck (same honesty issue as #1) | `HomeView.jsx` | ✅ A2: a "make a deck about…" dialog drafts a reviewable outline, then generates the slides into a new deck (`lib/aiDeck.js`, `AiDeckModal`) |

## 3. Feature matrix vs PowerPoint

Legend: 🟢 supported · 🟡 partial/approximated · 🔴 missing · — n/a. "Import"/"Export" is
what survives the `.pptx` boundary in each direction.

**Scorecard** (45 PowerPoint features below):

| Surface | 🟢 supported | 🟡 partial | 🔴 missing | — n/a |
|---|---|---|---|---|
| Editor | 24 | 9 | 12 | 0 |
| Import | 14 | 14 | 9 | 8 |
| Export | 17 | 6 | 13 | 9 |

The editor covers about half of the checklist fully. The `.pptx` boundary is mostly honest:
everything the importer *detects* as unrepresentable is warned about, with a placeholder where it
took space. Detection isn't complete yet. Shape **effects** (`a:effectLst`: shadow, glow, soft
edges, reflection) and **3-D** (`a:scene3d`/`a:sp3d`) are still ignored without a warning. Closing
that is the "Unsupported-feature sweep" quick win in `POWERPOINT-SPEC.md` §4. The largest
remaining gaps cluster in four places, which phase 2–3 target:
1. **Text model:** a single style per text box (#8), no insets of its own or autofit (#13), no hyperlinks.
2. **Template model:** no data-driven masters, themes or slide sizes (#7, #9).
3. **Object types:** charts and tables don't import as editable objects (#10, #11).
4. **Export post-processing:** ✅ gradients, groups and flips (A4, `lib/pptxPost.js`); transitions and animations next (#12).

| Area | PowerPoint feature | Editor | Import | Export | Next |
|---|---|---|---|---|---|
| **File** | Open .pptx | 🟢 | 🟢 | — | — |
| | Save as .pptx | 🟢 | — | 🟢 | — |
| | PDF export | 🟢 | — | — | — |
| | Templates (.potx) | 🟡 built-in skeletons | 🔴 | 🔴 | after masters (#7) |
| | Slide size 16:9 / 4:3 / custom | 🔴 16:9 only | 🟡 letterbox | 🟡 16:9 | #9 |
| | Document properties (title, author) | 🟢 | 🟢 | 🟢 | — |
| **Slides** | New / duplicate / delete / reorder | 🟢 | — | — | — |
| | Sections | 🟢 | 🟢 | 🟢 | — |
| | Layouts (Title, Title+Content, Blank…) | 🟡 12 semantic + Blank | 🟡 → Blank | 🟢 | #7 |
| | Slide masters / themes | 🔴 (deck theme = accent only) | 🟡 resolved, not kept | 🔴 | #7 |
| | Background (solid / picture / gradient) | 🟡 solid on Blank | 🟢 solid / picture (incl. transparency); gradient → first stop; translucent colour blended over white; pattern/tiled warned | 🟡 | gradient bg |
| | Hide slide | 🔴 | 🟡 imported as visible (warned) | 🔴 | P2 |
| | Slide number / footer / date | 🟡 chrome on templates | 🟡 dropped, warned when the slide shows them | 🔴 | P2 |
| | Speaker notes | 🟢 | 🟢 | 🟢 | rich notes |
| **Text** | Text boxes, placeholders | 🟢 | 🟢 (geometry + style inheritance) | 🟢 | — |
| | Font family / size / B / I / U / colour | 🟢 per element | 🟡 first run | 🟢 | #8 |
| | Per-run mixed formatting | 🟡 | 🟢 | 🟢 | #8 |
| | Bullets & levels | 🟡 list layout | 🟢 | 🟢 | #8 |
| | Alignment H / V | 🟢 | 🟢 | 🟢 | — |
| | Line spacing | 🟢 | 🟢 | 🟢 | — |
| | Autofit / insets / columns | 🟡 native canvas display of stored shrink/resize; no authored autofit UI or columns | 🟡 stored `fontScale`/`lnSpcReduction` retained for native display; columns absent | 🔴 export unchanged | authoring/export parity; columns |
| | Hyperlinks | 🔴 | 🟡 plain text / inert shape (warned) | 🔴 | P2 |
| **Shapes** | Preset shapes | 🟡 11 presets | 🟡 common presets mapped (rounded outlines kept), rest → rect (warned) | 🟢 | more presets |
| | Fill solid / gradient / transparency | 🟢 | 🟢 every colour form; fill and outline alpha kept separately; radial and per-stop alpha approximated (warned) | 🟢 real linear `gradFill` (A4) | — |
| | Outline colour / width / dash | 🟢 | 🟢 | 🟢 | — |
| | Shadow | 🟢 | 🔴 | 🟢 | effectLst import |
| | Lines / connectors | 🟡 straight | 🟢 straight, dashed, elbow; curved → elbow and arrowheads dropped (both warned) | 🟢 | arrowheads |
| | Freeform / pen | 🟢 | 🔴 custGeom → rect | 🟢 | custGeom paths |
| | Group / ungroup | 🟢 (⌘G gathers members at the topmost one's z-position, as PowerPoint does) | 🟢 | 🟢 `p:grpSp` (A4) when its members are adjacent in z-order; an older group with another object between members exports ungrouped, so the stacking stays as drawn | — |
| | Rotate / flip | 🟡 rotate; flips render (text as PowerPoint: flipV turns it 180°), no flip UI yet | 🟢 rotate incl. rotated groups and tables; flips kept (tables: cells mirrored, text upright, warned) | 🟢 rotate + flips (A4) | flip UI (C1) |
| | Align / distribute / z-order | 🟢 | — | — | — |
| **Images** | Insert / move / resize / transparency | 🟢 | 🟢 PNG/JPEG/GIF/SVG/WebP, stretch fit, transparency; tiled → stretched (warned); a JPEG's EXIF rotation reset (drawn unrotated, as PowerPoint does) | 🟢 (rotated (EXIF) JPEGs export upright, as the canvas shows them) | — |
| | Fit (Fill / Fit / Stretch) | 🟢 Properties → Picture | 🟡 stretch only | 🟢 cover/contain via pptx sizing (A3) | — |
| | Crop | 🔴 | 🔴 imported uncropped (warned) | 🔴 | P2 |
| | EMF/WMF | 🔴 | 🔴 skipped (warned) | — | rasterise |
| **Tables** | Insert / edit cells / rows / cols | 🟢 a `table` element inserted on the current slide (cells edited in Properties; equal tracks, no cell formatting or merges yet), plus the table layout | 🟡 as cell grid | 🟢 native (element and layout) | #11 |
| | Table styles / merged cells | 🔴 | 🟡 spans, cell fills/borders (incl. transparency) kept; styles dropped (warned) | 🔴 | #11 |
| **Charts** | Bar / line / area / pie-donut | 🟢 | 🔴 placeholder (warned) | 🟢 native, editable | #10 |
| **SmartArt / equations / media** | — | 🔴 | 🔴 placeholder (warned) | 🔴 | later |
| **Transitions** | Fade / push / morph… | 🟢 fade / slide / morph (presenter) | 🟢 mapped | 🔴 | #12 |
| **Animations** | Entrance builds | 🟡 stored, not played | 🔴 | 🔴 | #12 |
| **Slide show** | Present, presenter notes, laser, blackout | 🟢 | — | — | — |
| **Review** | Comments | 🔴 (planned) | 🔴 | 🔴 | P2 |
| **View** | Sorter, rulers, grid/snap, zoom | 🟢 | — | — | — |
| **Automation** | (VBA) | 🟢 MCP / REST + Co-pilot | — | — | — |
| **Editing** | Find & replace, format painter, smart guides | 🔴 | — | — | phase 3 |

## 4. What phase 1 ships (this change)

- **`.pptx` import** — `lib/pptxImport.js`, client-side (JSZip + DOMParser), no upload.
  Every slide becomes a `blank` slide whose `elements` reproduce the source:
  - geometry from `xfrm` scaled uniformly into 1920×1080 (other aspect ratios letterbox);
    groups map their child coordinate space and tag members with a shared `groupId`;
  - placeholders inherit position and text style slide → layout → master → `txStyles`
    (size, colour, font incl. `+mj-lt`/`+mn-lt` theme fonts, alignment, bullets per level,
    `normAutofit` font scale, anchor, line spacing);
  - colours resolve `srgbClr`/`schemeClr`/`sysClr`/`prstClr` through the master colour map,
    slide `clrMapOvr`, and theme, applying `lumMod`/`lumOff`/`tint`/`shade`/`alpha`;
  - preset shapes with solid / gradient / style (`fillRef`/`lnRef`/`fontRef`) fills and
    outlines; outline-only shapes become closed stroked paths; connectors become rotated lines;
  - pictures (and picture backgrounds) embed as data URLs; master/layout art shows unless
    `showMasterSp="0"`; footer/date/number placeholders are skipped;
  - native tables become a grouped grid of cells (fills, spans, anchors);
  - speaker notes, transitions (fade/push→slide/morph), sections, title and author.
  - Everything not representable is **reported** (`warnings`, toasted in the app) with an
    honest placeholder where it occupied space — never silently dropped. Every element passes
    the same `isValidElement` gate the Co-pilot and MCP writes go through.
- **Home → Import PowerPoint** opens a `.pptx` picker; the deck is saved to the library and
  opened, with the slide count and warnings toasted.
- **`blank` layout** (PowerPoint's Blank) with a hex `bgColor`, wired through the renderer,
  layout picker, factories, patch gate, Co-pilot prompts and export.
- **Export parity**: per-slide colour scheme matching the canvas; PowerPoint sections;
  text `valign`.
- **Canvas**: `fontStack()` Office font fallbacks; Properties panel ANCHOR control and
  imported font families.

Verified beyond unit tests by (a) round-tripping the sample deck through real pptxgenjs
output into the importer, (b) importing a PowerPoint-authored template (Office master,
theme, placeholders, table) in the running app, and (c) re-exporting that import and
rendering both in LibreOffice Impress side by side.

## 5. Roadmap

> Superseded in detail by [`POWERPOINT-SPEC.md`](POWERPOINT-SPEC.md), which has the UI review, the per-feature spec (data model, UI, canvas, export, import, acceptance criteria) and the phased delivery plan (milestones A1–F4). The summary below is kept for orientation.

**Phase 2 — round-trip fidelity** (makes "open → edit → save" lossless for typical decks)
1. Rich text runs/paragraphs (#8) — the biggest remaining fidelity gap.
2. Chart import into the native `chart` model (#10).
3. `table` element type + table styles (#11).
4. Export post-processing via JSZip: transitions, gradient fills, group shapes (#12).
5. Text insets + autofit (#13).
6. Shared asset store for pictures (#16) — imported master art is currently copied per slide.

**Phase 3 — PowerPoint authoring parity**
1. Data-driven themes/masters/layouts (#7) — import keeps the source master; "Design" panel
   edits theme colours/fonts like PowerPoint's Design tab; `.potx` templates.
2. Slide size (#9), hide slide, slide number / footer / date, hyperlinks.
3. Editor conveniences users expect from PowerPoint: format painter, find & replace,
   duplicate-with-Ctrl-drag, smart guides, image crop, more preset shapes + arrowheads.

**Phase 4 — motion & review**
Animation playback + export (`p:timing`), comments (the ⚪ collaboration item), media.

### Compatibility principles (apply to every phase)
- **Round-trip what we model, warn on what we don't.** No silent drops — a warning and, where
  space was occupied, a labelled placeholder.
- **One gate.** Imported content goes through the same validation as UI, Co-pilot and MCP
  writes, so an import can never produce a deck the editor couldn't.
- **Canvas == export.** Any new visual property lands on the renderer, the export and the gate
  together (the existing single-sourcing convention).

## 6. K3/K3d experimental canvas parity

The experimental `surface="konva"` path admits a measured native PowerPoint subset; SVG remains the default and whole-slide fallback. Proof-backed slides only: a missing, stale, malformed, or unsupported native appearance refuses the complete slide with a fixed diagnostic. Geometry and export-writing rules are unchanged.

### Native autofit display

- `a:spAutoFit` paints the stored `a:xfrm` frame; it is not resized or re-measured on open.
- `a:normAutofit` paints the stored `fontScale` and `lnSpcReduction` exactly. No remeasurement or OfficeView autofit pass runs. Canonical `bodyLayout.fit` stores only present attributes; absent attributes resolve to ECMA-376 defaults at display/proof time only.
- The schema-default policy is **shipped** in #172 after PowerPoint evidence: PowerPoint 16.115 open/render captures at 1280×720 with the bundled Calibri face. Cases 2/5/6/8 have matching line counts, ≤1 device-px line-start and bound differences, dilated ink mismatch `0.1309% / 0.0197% / 0.3909% / 0.0197%`, and outside-text differences below `0.05%`.
- Native shrink font sizes and paragraph `endProperties` snap to the nearest whole point, ties up; `17.5 → 18`, `13.5 → 14`. Sizes below 1 pt fail closed. Export shrink measurement remains fractional. The PNG widths supporting nearest-whole snapping are in #171.
- Line-spacing formula changes and paragraph before/after scaling remain out of scope: admitted native shrink uses 100% spacing where subtractive and multiplicative reduction agree, and non-default metrics are refused.

### Native text fidelity gates

- **Real font availability (#169):** native text falls back to SVG when the resolved face is not measurably available. `document.fonts.check` alone is not trusted. Authored text is unaffected.
- **PowerPoint line model (#170):** native PPTX display uses OfficeView's measured PowerPoint baseline model; authored text and export measurement keep their existing model. Same-Calibri captures place first-ink rows within +1 device px on the affected cases.
- **Whole-point snap (#171):** see above; the snap applies to runs and empty-paragraph end properties, with no unproven clamp.

### Corpus status

All 65 K2a package hashes were verified. The strict/default histograms are **28/100 slides across 20 packages** and **44/100 across 24 packages**; #172 ships the default-resolved result. ODP remains **0/60** (`unsupported-format`). Browser admission also depends on actual font availability (#169): re-measured on the R3 head with shipped defaults, **2/100** are ready with Chromium default fonts and **42/100** with the diagnostic Office Calibri loaded; 4 slides remain font-unavailable. The evidence is described in PRs #167–#172; the PowerPoint 16.115 open/render captures, Calibri-loaded Chromium comparisons, capture PNGs, diff PNGs and histogram JSON are kept outside the repository.

Not verified: Windows PowerPoint, Windows/Linux font sets, fonts other than Calibri, or per-glyph coverage. The font gate proves face availability only; tiny native sizes that round below 1 pt are refused and tracked as a follow-up.
