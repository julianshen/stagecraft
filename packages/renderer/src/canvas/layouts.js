// K3 layout compilers (docs/CANVAS-EDITOR.md §9): a template layout's own content — chrome, titles, items,
// decorative circles — as ordinary elements (text boxes and shapes), so the canvas draws a layout slide with the
// element painter and no DOM. The DOM renderer (SlideRenderer + slides.css) is the reference: each compiler places
// its blocks where that CSS flows them, and tests/layout-scene.browser.test.jsx holds every word to within 3 px of
// it. The elements are the model "Unlock layout" produces from the drawn slide, here computed rather than measured.
//
// Pure: text measurement comes in as `metrics` (canvas/paint.js `textMetrics`), so the compilers run anywhere and
// re-run when fonts arrive (a title's line count moves everything under it).
//   metrics.lines(el)  — how many lines a text element's content wraps to at its width
//   metrics.font(el)   — { ascent, descent, normal } of its font, px: `normal` is the height of a CSS
//                        `line-height: normal` line (ascent + descent + line gap; their sum when absent)
//   metrics.lastLineWidth(el) — the advance of the last line its content wraps to at its width, px
import { schemeColors, SLIDE_ACCENT } from '@stagecraft/core/lib/slideScheme.js';
import { CANVAS_BASELINE_PX } from '@stagecraft/core/lib/fontBaselines.js';
import { headingPx } from '@stagecraft/core/lib/headingScale.js';
import { fmtKey } from '@stagecraft/core/lib/slideFmt.js';
import { isHexColor, hexToRgb } from '@stagecraft/core/lib/color.js';
import { SLIDE_H } from '@stagecraft/core/lib/elements.js';

// A bare family: the painter and the DOM build the fallback stack from it.
const MONO = 'JetBrains Mono';
const ACCENT = `#${SLIDE_ACCENT.toLowerCase()}`;
// SlideRenderer's inline colours on the white layouts (oklch(0.72 0.14 75) as hex for the amber dot).
const AMBER = '#d79628', BODY = '#333333', MUTED = '#666666', RULE = '#eeeeee';

const schemeOf = (slide) => {
  const { bg, ink } = schemeColors(slide);
  return { bg: `#${bg.toLowerCase()}`, ink: `#${ink.toLowerCase()}` };
};

/** The background a compiled layout slide paints (its `.slide*` class's colour). */
export const layoutBackground = (slide) => schemeOf(slide).bg;

// A colour seen through `alpha` over the background, as the opaque colour it shows (as Unlock flattens one).
function over(fg, alpha, bg) {
  const [f, b] = [hexToRgb(fg), hexToRgb(bg)];
  const mix = (k) => Math.round(f[k] * alpha + b[k] * (1 - alpha)).toString(16).padStart(2, '0');
  return `#${mix('r')}${mix('g')}${mix('b')}`;
}

const pad2 = (n) => String(n).padStart(2, '0');
// "03 / 14", or nothing for a slide drawn without its place in the deck.
const pageOf = (num, total) => (num == null ? '' : `${pad2(num)} / ${pad2(total ?? num)}`);
// HTML collapses runs of its white space (space, tab, newline, CR, form feed) in these blocks to single spaces and
// drops them at the ends; a no-break or typographic space is a character like any other.
const collapse = (v) => (v == null ? '' : String(v)).replace(/[ \t\n\r\f]+/g, ' ').replace(/^ | $/g, '');
const round = (v) => Math.round(v * 100) / 100;
const itemsOf = (slide) => (Array.isArray(slide.items) ? slide.items : []);

function compiler(slide, metrics, height) {
  const elements = [];
  const fmtOf = (path) => (path ? slide.fmt?.[fmtKey(path)] : undefined);

  // A block of text `w` wide at x, as the CSS sets it, not yet placed: { h, el, ascent, descent, overhang }, where h
  // is the height its lines take (0, and no el, when it has nothing to show). `lh` is the CSS line-height: 'normal'
  // or a multiple of the size. A line set tighter than its glyphs gets a box grown by the overhang and centred on its
  // lines, as Unlock does, so the box holds the glyphs it draws.
  // `breakLast` starts the last word on a line of its own.
  function block(content, { x, w, size, weight = 400, mono, color, opacity, ls = 0, lsPx, lh = 'normal', upper, align, path, breakLast }) {
    let value = collapse(content);
    if (!value) return { h: 0 };
    if (breakLast) value = value.replace(/ (?=\S+$)/, '\n');
    const f = fmtOf(path);
    const fontSize = Number.isFinite(f?.fontSize) && f.fontSize > 0 ? f.fontSize : size;
    const el = {
      type: 'text', x: round(x), y: 0, w: round(w), h: 0,
      content: upper ? value.toUpperCase() : value,
      color: isHexColor(f?.color) ? f.color : color,
      fontSize, weight: f?.bold ? 700 : weight,
    };
    el.bold = el.weight >= 600;
    if (mono) el.fontFamily = MONO;
    if (f?.italic) el.italic = true;
    if (f?.underline) el.underline = true;
    // `ls` is in em of the text's own size; `lsPx` an absolute spacing (a run inherits its parent's, resolved).
    const spacing = lsPx ?? ls * fontSize;
    if (spacing) el.letterSpacing = round(spacing);
    if (align && align !== 'left') el.align = align;
    if (opacity != null && opacity < 1) el.opacity = opacity * 100; // an element's opacity is a percentage
    const { ascent, descent, normal = ascent + descent } = metrics.font(el);
    // A normal line is the font's own height, line gap included; the glyphs sit centred in any line.
    const line = lh === 'normal' ? normal : lh * fontSize;
    el.lineSpacing = Math.round((line / fontSize) * 1e4) / 1e4; // fine enough that lines do not drift
    const h = line * metrics.lines(el);
    const overhang = Math.max(0, (ascent + descent - line) / 2);
    Object.assign(el, { h: round(h + 2 * overhang), valign: overhang ? 'middle' : 'top' });
    return { h, el, ascent, descent, overhang };
  }
  // A block placed with its lines' top at y; returns the height they take.
  const place = (b, y) => {
    if (b.el) elements.push({ id: `${slide.id}-layout-${elements.length + 1}`, ...b.el, y: round(y - b.overhang) });
    return b.h;
  };
  const text = (content, spec) => place(block(content, spec), spec.y);
  // A one-line block's baseline below its line's top (CSS centres the glyphs in the line: half-leading), and the
  // block placed with its baseline at y.
  const lineBaseline = (b) => (b.h - b.ascent - b.descent) / 2 + b.ascent;
  const sit = (b, y) => place(b, y - lineBaseline(b));
  // Blocks flowed down from `y`, as CSS stacks block boxes: each block's margins collapse with its neighbours' (the
  // larger wins), through any block with nothing to show. `y` is where the next block would start.
  function stack(y) {
    let gap = 0;
    return {
      put(b, { before = 0, after = 0 } = {}) {
        if (!b.el) { gap = Math.max(gap, before, after); return; }
        y += Math.max(gap, before);
        y += place(b, y);
        gap = after;
      },
      get y() { return y + gap; },
    };
  }
  const push = (el) => elements.push({ id: `${slide.id}-layout-${elements.length + 1}`, ...el });
  function circle(x, y, d, { fill, stroke, strokeWidth }) {
    push({ type: 'circle', x, y, w: d, h: d, fill, ...(stroke && { stroke, strokeWidth }) });
  }
  const rule = (x, y, w) => push({ type: 'rect', x: round(x), y: round(y), w: round(w), h: 1, fill: RULE });
  return { h: height, elements, block, place, text, stack, sit, lineBaseline, circle, rule, lines: metrics.lines, lastLineWidth: metrics.lastLineWidth };
}

// A `display: flex; justify-content: space-between` row of two labels, `x` to `x + w`: each takes the width of its
// one line, and two that cannot both fit shrink in proportion to it. (A label is not kept from shrinking below its
// longest word, as a flex item is.) Returns the two blocks, the left one at x and the right one ending at x + w;
// both set their lines left in their boxes, as the spans do.
function flexRow(c, x, w, left, right) {
  const natural = (spec) => {
    const { el } = c.block(spec.text, { ...spec, x, w: 1e6 });
    return el ? c.lastLineWidth(el) : 0;
  };
  const [nl, nr] = [natural(left), natural(right)];
  const fit = w / Math.max(nl + nr, w);
  const ceil = (v) => Math.ceil(v * 100) / 100; // never narrower than the line, or it would wrap
  const [wl, wr] = [ceil(nl * fit), ceil(nr * fit)];
  return [c.block(left.text, { ...left, x, w: wl }), c.block(right.text, { ...right, x: x + w - wr, w: wr })];
}

// Two blocks of a row whose top is at y, each centred on the row's height (align-items: center).
function placeCentred(c, blocks, y) {
  const h = Math.max(...blocks.map((b) => b.h));
  for (const b of blocks) c.place(b, y + (h - b.h) / 2);
}

// The row along the top of the cover and divider: one label left, one right (mono, half the ink), both at its top.
function topRow(c, ink, left, right) {
  const row = { size: 18, mono: true, color: ink, opacity: 0.5 };
  for (const b of flexRow(c, 80, 1760, { ...row, ...left }, { ...row, ...right })) c.place(b, 60);
}

// `.slide-chrome` / `.slide-foot` on the white layouts: deck title and section along the top, author and slide number
// along the bottom (mono, 45 % / 35 % ink).
// Both are flex rows 1800 px wide, their labels centred on the row's height.
function chrome(c, ink, { deck, sectionName, num, total }) {
  const top = { size: 16, mono: true, color: ink, opacity: 0.45 };
  placeCentred(c, flexRow(c, 60, 1800, { ...top, text: String(deck?.title ?? '').toUpperCase() }, { ...top, text: sectionName }), 40);
  const foot = { size: 14, mono: true, color: ink, opacity: 0.35 };
  const row = flexRow(c, 60, 1800, { ...foot, text: deck?.author }, { ...foot, text: pageOf(num, total) });
  placeCentred(c, row, c.h - 40 - Math.max(...row.map((b) => b.h)));
}

// `.slide-eyebrow`: the accent label over a white layout's title.
const EYEBROW = { size: 18, mono: true, ls: 0.15, upper: true, color: ACCENT, weight: 500 };

const COMPILERS = {
  cover(c, slide, { deck }, { ink, bg }) {
    // The ring is a see-through border in the layout: under the text here, so a title that runs beneath it shows.
    const middle = c.h / 2;
    c.circle(1480, middle - 170, 340, { fill: bg, stroke: over('#ffffff', 0.15, bg), strokeWidth: 2 });
    topRow(c, ink, { text: (deck?.title || 'DECK').toUpperCase() }, { text: slide.kicker || 'CONFIDENTIAL', path: ['kicker'] });
    // Eyebrow over title, sitting on a line 160 px above the bottom; the blocks have no right edge, so the eyebrow and
    // subtitle may run to the slide's (1840 px from their left at 80).
    const title = c.block(slide.title || deck?.title || 'Untitled', { x: 80, w: 1500, size: headingPx('cover', deck), weight: 600, lh: 0.95, ls: -0.04, color: ink, path: ['title'] });
    const eyebrow = c.block(slide.eyebrow, { x: 80, w: 1840, size: 20, mono: true, ls: 0.2, opacity: 0.6, color: ink, path: ['eyebrow'] });
    const gap = eyebrow.el ? eyebrow.h + 28 : 0;
    const top = c.h - 160 - title.h - gap;
    c.place(eyebrow, top);
    c.place(title, top + gap);
    const subtitle = c.block(slide.subtitle || deck?.subtitle || deck?.author, { x: 80, w: 1840, size: CANVAS_BASELINE_PX.cover.subtitle, mono: true, opacity: 0.55, color: ink, path: ['subtitle'] });
    c.place(subtitle, c.h - 80 - subtitle.h);
    // The dots paint over the title, as the layout's do.
    c.circle(1560, middle - 90, 180, { fill: over(ACCENT, 0.9, bg) });
    c.circle(1600, middle - 16, 80, { fill: AMBER }); // centred, then lifted by a fifth of its size

  },

  agenda(c, slide, context, { ink }) {
    chrome(c, ink, context);
    const flow = c.stack(200);
    flow.put(c.block(slide.eyebrow || 'Agenda · 4 parts', { ...EYEBROW, x: 80, w: 1760, path: ['eyebrow'] }), { after: 24 });
    flow.put(c.block(slide.title || "What we'll cover", { x: 80, w: 1760, size: headingPx('agenda', context.deck), weight: 600, ls: -0.03, lh: 1, color: ink, path: ['title'] }), { after: 80 });
    let { y } = flow;
    // Two 810 px columns, 80 apart, rows 40 apart; each row as tall as its taller item, whose rule sits at its foot.
    const items = itemsOf(slide).map((it, i) => [it, i]).filter(([it]) => it);
    const B = CANVAS_BASELINE_PX.agenda;
    for (let r = 0; r < items.length; r += 2) {
      const row = items.slice(r, r + 2).map(([it, i], col) => {
        const x = 80 + col * 890;
        const n = c.text(it.n, { x, y, w: 80, size: B['items.n'], mono: true, color: ACCENT, weight: 500, path: ['items', i, 'n'] });
        const t = c.text(it.t, { x: x + 100, y, w: 710, size: B['items.t'], weight: 600, ls: -0.01, color: ink, path: ['items', i, 't'] });
        const d = c.text(it.d, { x: x + 100, y: y + t + 8, w: 710, size: B['items.d'], color: MUTED, lh: 1.3, path: ['items', i, 'd'] });
        return { x, h: Math.max(n, t + 8 + d) + 24 + 1 };
      });
      const h = Math.max(...row.map((it) => it.h));
      for (const it of row) c.rule(it.x, y + h - 1, 810);
      y += h + 40;
    }
  },

  divider(c, slide, { deck, num, total }, { ink }) {
    topRow(c, ink, { text: `CHAPTER ${slide.chapter ?? ''}` }, { text: String(deck?.title || '').toUpperCase() });
    // The big chapter number with the title pulled 60 px up into it, the pair centred on the slide's middle.
    const chapter = c.block(slide.chapter, { x: 80, w: 1840, size: 240, mono: true, opacity: 0.15, ls: -0.04, lh: 0.8, color: ink });
    const title = c.block(slide.title, { x: 80, w: 1840, size: headingPx('divider', deck), weight: 600, ls: -0.04, color: ink, path: ['title'] });
    const top = c.h / 2 - (chapter.h - 60 + title.h) / 2;
    c.place(chapter, top);
    c.place(title, top + chapter.h - 60);
    const page = c.block(pageOf(num, total), { x: 960, w: 880, size: 16, mono: true, opacity: 0.5, color: ink, align: 'right' });
    c.place(page, c.h - 80 - page.h);
  },

  text(c, slide, context, { ink }) {
    chrome(c, ink, context);
    const flow = c.stack(200);
    flow.put(c.block(context.sectionName, { ...EYEBROW, x: 80, w: 1500 }), { after: 24 });
    flow.put(c.block(slide.title, { x: 80, w: 1500, size: headingPx('text', context.deck), weight: 600, ls: -0.03, lh: 1, color: ink, path: ['title'] }), { after: 50 });
    // The paragraph's own 1em margins, at the size it is set in.
    const body = c.block(slide.body, { x: 80, w: 1500, size: CANVAS_BASELINE_PX.text.body, lh: 1.5, color: BODY, path: ['body'] });
    flow.put(body, { before: body.el?.fontSize });
  },

  list(c, slide, context, { ink }) {
    chrome(c, ink, context);
    const flow = c.stack(160);
    flow.put(c.block(slide.eyebrow || 'Outlook', { ...EYEBROW, x: 80, w: 1760, path: ['eyebrow'] }), { after: 24 });
    flow.put(c.block(slide.title, { x: 80, w: 1760, size: headingPx('list', context.deck), weight: 600, ls: -0.03, color: ink, path: ['title'] }), { after: 70 });
    let { y } = flow;
    // Rows 28 apart: a number and the item on one baseline, a rule under each.
    const num = { x: 80, w: 100, size: 28, mono: true, color: ACCENT, weight: 500 };
    const item = { x: 208, w: 1372, size: CANVAS_BASELINE_PX.list.items, weight: 500, ls: -0.01, color: ink };
    itemsOf(slide).forEach((it, i) => {
      if (it == null) return;
      const n = c.block(pad2(i + 1), num);
      const t = c.block(typeof it === 'object' ? '' : it, { ...item, path: ['items', i] });
      // Baselines meet: whichever of the two has the smaller ascent drops by the difference (an empty item leaves the
      // number at the top).
      const [dn, dt] = t.el ? [Math.max(0, t.ascent - n.ascent), Math.max(0, n.ascent - t.ascent)] : [0, 0];
      const h = Math.max(c.place(n, y + dn) + dn, c.place(t, y + dt) + dt) + 28 + 1;
      c.rule(80, y + h - 1, 1500);
      y += h + 28;
    });
  },

  thanks(c, slide, { deck }, { ink, bg }) {
    // The ring is a see-through border in the layout: under the text here, so a title that wraps up into it shows.
    c.circle(1500, 100, 320, { fill: bg, stroke: over('#ffffff', 0.1, bg), strokeWidth: 2 });
    // Eyebrow, title and subtitle as one block centred on the slide's middle; it has no right edge, so each may run
    // to the slide's (1840 px from its left at 80).
    const eyebrow = c.block(slide.eyebrow || 'END OF REVIEW', { x: 80, w: 1840, size: 20, mono: true, ls: 0.2, opacity: 0.5, color: ink, path: ['eyebrow'] });
    const size = headingPx('thanks', deck);
    const title = slide.title || 'Thanks';
    const heading = { x: 80, w: 1840, size, weight: 600, ls: -0.05, lh: 0.9, color: ink };
    // A formatted title is a run of its own inside the heading (inheriting the heading's spacing, resolved at the
    // heading's size); the full stop after it keeps the heading's style and follows the run's last line. Until text
    // elements carry runs, the two are separate boxes, the stop on the run's last baseline. (A run wrapped at a smaller
    // size than the heading keeps its own line height here, where the heading's line sets it in the layout.)
    const runSpec = { ...heading, lsPx: -0.05 * size, path: ['title'] };
    let run = slide.fmt?.title ? c.block(title, runSpec) : { h: 0 };
    let breakLast = false;
    const stop = c.block(run.el ? '.' : `${title}.`, heading);
    // The stop cannot be parted from the run's last word: one that would pass the edge takes the word to a new line
    // with it (unless the word is alone on its line, where both overflow, as in the layout).
    if (run.el && c.lastLineWidth(run.el) + c.lastLineWidth(stop.el) > run.el.w) {
      const broken = c.block(title, { ...runSpec, breakLast: true });
      if (broken.el && c.lines(broken.el) > c.lines(run.el)) [run, breakLast] = [broken, true];
    }
    const lines = run.el ? Math.max(1, Math.round(run.h / (run.el.lineSpacing * run.el.fontSize))) : 1;
    const lineH = Math.max(stop.h, run.el ? run.h / lines : 0);
    // Every line of the run is set at the heading's line, which the stop's larger font can make taller than its own.
    if (run.el && lineH > run.h / lines) run = c.block(title, { ...runSpec, breakLast, lh: lineH / run.el.fontSize });
    const titleH = run.el ? lineH * lines : stop.h;
    const subtitle = c.block(slide.subtitle, { x: 80, w: 1840, size: CANVAS_BASELINE_PX.thanks.subtitle, opacity: 0.7, color: ink, path: ['subtitle'] });
    const top = c.h / 2 - (eyebrow.h + 40 + titleH + 40 + subtitle.h) / 2;
    c.place(eyebrow, top);
    const titleTop = top + eyebrow.h + 40;
    if (run.el) {
      // Each line of the heading is as tall as its taller box; both sit on the last line's baseline.
      const first = { ...run, h: run.h / lines }; // its first line, by which it is seated
      const baseline = titleTop + (lines - 1) * lineH + Math.max(c.lineBaseline(first), c.lineBaseline(stop));
      c.sit(first, baseline - (lines - 1) * lineH);
      stop.el.x = round(run.el.x + c.lastLineWidth(run.el));
      c.sit(stop, baseline);
    } else c.place(stop, titleTop);
    c.place(subtitle, titleTop + titleH + 40);
    c.circle(1600, 200, 120, { fill: ACCENT });
  },
};

/**
 * A layout slide's own content as elements in drawing order (under the slide's `elements`), or [] for a layout not
 * compiled here. `context` is what the DOM renderer is given besides the slide, { deck, sectionName, num, total },
 * and the slide's `height` (slideDims; 1080 by default), which bottom-anchored and centred blocks follow.
 */
export function layoutElements(slide, context = {}, metrics) {
  const compile = Object.hasOwn(COMPILERS, slide?.layout) ? COMPILERS[slide.layout] : null;
  if (!compile) return [];
  const c = compiler(slide, metrics, Number.isFinite(context?.height) && context.height > 0 ? context.height : SLIDE_H);
  compile(c, slide, context ?? {}, schemeOf(slide));
  return c.elements;
}

/** The layouts compiled here; the rest draw as white plus their elements until K3 compiles them. */
export const COMPILED_LAYOUTS = new Set(Object.keys(COMPILERS));
