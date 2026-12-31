// K3 layout compilers (docs/CANVAS-EDITOR.md §9): a template layout's own content — chrome, titles, items,
// decorative circles — as ordinary elements (text boxes and shapes), so the canvas draws a layout slide with the
// element painter, and the PPTX export writes the same ones. "Unlock layout" (lib/unlockLayout.js) makes a slide of them.
// The layouts were HTML first, so each compiler places its blocks where that CSS flowed them (hence the CSS terms below);
// slideLayouts.golden.test.js holds them there.
//
// Pure: text measurement comes in as `metrics` (canvas/paint.js `textMetrics`), so the compilers run anywhere and
// re-run when fonts arrive (a title's line count moves everything under it).
//   metrics.lines(el)  — how many lines a text element's content wraps to at its width
//   metrics.lineSizes(el) — the size of the largest type on each of those lines (without it, the largest on any)
//   metrics.font(el)   — { ascent, descent, normal } of its font, px: `normal` is the height of a CSS
//                        `line-height: normal` line (ascent + descent + line gap; their sum when absent)
//   metrics.lastLineWidth(el) — the advance of the last line its content wraps to at its width, px
import { schemeColors, SLIDE_ACCENT } from './slideScheme.js';
import { CANVAS_BASELINE_PX } from './fontBaselines.js';
import { headingPx } from './headingScale.js';
import { drawnFmt, fmtKey, fmtRuns, shownRuns, wordsAt } from './slideFmt.js';
import { sliceRuns, toPlain, withParagraphs } from './richText.js';
import { isHexColor, cssHex, hexToRgb } from './color.js';
import { SLIDE_H } from './elements.js';
import { SEVERITY_HEX } from './riskSpec.js';
import { chartTypeOf, CHART_TYPE_LABELS } from './chartSpec.js';
import { ROADMAP_STATES, ROADMAP_LABELS, ROADMAP_OKLCH } from './roadmapSpec.js';
import { chartGraphic, roadmapGraphic, shown, collapse } from './chartGraphic.js';

// A bare family: the painter builds the fallback stack from it.
const MONO = 'JetBrains Mono';
const ACCENT = `#${SLIDE_ACCENT.toLowerCase()}`;
// The colours on the white layouts (oklch(0.72 0.14 75) as hex for the amber dot).
const AMBER = '#d79628', BODY = '#333333', MUTED = '#666666', RULE = '#eeeeee';
// …and on the boxed layouts: labels, the cream fill, a stat or table number that goes up or down (oklch(0.45 0.14 155)
// and oklch(0.55 0.18 25)), and a kpi delta's pill and ink by whether it is good.
const LABEL = '#888888', SECONDARY = '#555555', WHITE = '#ffffff', CREAM = '#f8f5ee', UP = '#006a2f', DOWN = '#c53637';
const PILL = { true: ['#daf7e3', UP], false: ['#ffe5e1', '#b32228'], other: ['#f0ede8', MUTED] };

const schemeOf = (slide, accent = ACCENT) => {
  const { bg, ink } = schemeColors(slide);
  return { bg: bg === SLIDE_ACCENT ? accent : `#${bg.toLowerCase()}`, ink: `#${ink.toLowerCase()}` };
};

/** The background a layout slide paints (its class's colour, lib/slideScheme.js), `accent` standing in for the slide accent. */
export const layoutBackground = (slide, accent) => schemeOf(slide, accent).bg;

// A colour seen through `alpha` over the background, as the opaque colour it shows.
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
// What React shows for a value written into the markup: nothing for null, undefined or a boolean.
const round = (v) => Math.round(v * 100) / 100;
// A graphic's height at width w: its own aspect, as an SVG 100 % wide is drawn.
const heightOf = (g, w) => round((w * g.h) / g.w);
const itemsOf = (slide) => (Array.isArray(slide.items) ? slide.items : []);

// Words in capitals; `typed` ones in as many letters as they have, so that a caret is where it is in the words.
const capitals = (text, typed) => (typed ? [...text].map((ch) => (ch.toUpperCase().length === ch.length ? ch.toUpperCase() : ch)).join('') : text.toUpperCase());

// Where a chart's or a roadmap's slide has the label that an item of its graphic draws (its `edit.field`).
const LABEL_PATHS = {
  category: (i) => ['chart', 'categories', i], series: (i) => ['chart', 'series', i, 'name'],
  month: (i) => ['months', i], lane: (i) => ['lanes', i, 'name'], milestone: (i, j) => ['lanes', i, 'items', j, 'lbl'],
};

// Words as they are typed: a line of them, with every space.
const spaced = (text) => shown(text).replace(/[\t\n\r\f]/g, ' ');

function compiler(slide, metrics, height, accent, marks, typing) {
  const elements = [], fields = new Map();
  const isTyped = (path) => typing != null && path != null && fmtKey(path) === typing;
  // The words of a block: a field's as the page shows them (`content`), and one typed in as it has them, every space of them.
  const wordsOf = (content, path) => (isTyped(path) ? spaced(wordsAt(slide, typing)) : collapse(content));
  const fmtOf = (path) => (path ? slide.fmt?.[fmtKey(path)] : undefined);

  // A block of text `w` wide at x, as the CSS sets it, not yet placed: { h, el, ascent, descent, overhang, line, size },
  // where h is the height its lines take (0, and no el, when it has nothing to show). `lh` is the CSS line-height:
  // 'normal' or a multiple of the size. A line set tighter than its glyphs gets a box grown by the overhang and centred
  // on its lines, so the box holds the glyphs it draws. A line is as high as the largest type on it
  // makes it: `size` is that of the first, and `line`, `ascent` and `descent` are of it.
  // `floor` is the least a line of it takes. `part` is a stretch { from, to } of the field's words, to measure.
  // `after` is the template's own text after a field's, in the block's style whatever the field's is.
  // `open` says its box has no edge of its own at the end of its lines: the layout makes it as wide as they are, up to `w`.
  // A field that is typed in has a line however empty it is.
  function block(given, { x, w, size: usual, weight = 400, mono, color, opacity, ls = 0, lsPx, lh = 'normal', upper, align, path, after = '', floor = 0, part, open }) {
    const typed = isTyped(path), content = typed ? wordsAt(slide, typing) : given;
    if (path && !part) fields.set(fmtKey(path), { key: fmtKey(path), path, words: collapse(content), closed: Boolean(after), el: null });
    const record = fmtOf(path), field = drawnFmt(record), f = after ? {} : field;
    const seen = (runs) => (typed ? runs.map((r) => ({ ...r, text: spaced(r.text) })) : shownRuns(runs));
    const all = fmtRuns(record, content), stretch = all && part ? sliceRuns(seen(all), part.from, part.to) : all;
    const own = after && record ? [...(stretch ?? [{ text: shown(content) }]).map((r) => ({ ...field, ...r })), { text: after }] : stretch;
    const runs = own && seen(own).map((r) => (upper ? { ...r, text: capitals(r.text, typed) } : r));
    const words = (typed ? spaced(content) + after : collapse(shown(content) + after)).slice(part?.from, part?.to);
    const value = runs ? toPlain([{ runs }]) : upper ? capitals(words, typed) : words;
    if (!value && (!typed || part)) return { h: 0 };
    const fontSize = f.fontSize ?? usual;
    const el = {
      type: 'text', x: round(x), y: 0, w: round(value ? w : Math.max(1, w)), h: 0,
      content: value,
      color: f.color ?? color,
      fontSize, weight: f.bold ? 700 : weight,
    };
    el.bold = el.weight >= 600;
    if (mono) el.fontFamily = MONO;
    if (f.italic) el.italic = true;
    if (f.underline) el.underline = true;
    // `ls` is in em of the text's own size; `lsPx` an absolute spacing (a run inherits its parent's, resolved).
    const spacing = lsPx ?? ls * fontSize;
    if (spacing) el.letterSpacing = round(spacing);
    if (align && align !== 'left') el.align = align;
    if (marks && open) el.open = true;
    if (opacity != null && opacity < 1) el.opacity = opacity * 100; // an element's opacity is a percentage
    // A normal line is the font's own height, line gap included; the glyphs sit centred in any line.
    const plain = { ...el }; // a font is the field's at a size, whatever its runs are
    const lineOf = (size) => {
      const { ascent, descent, normal = ascent + descent } = metrics.font({ ...plain, fontSize: size });
      const line = lh === 'normal' ? normal : lh * size;
      return { size, ascent, descent, line, overhang: Math.max(0, (ascent + descent - line) / 2) };
    };
    const usualLine = lineOf(fontSize);
    el.lineSpacing = Math.round((usualLine.line / fontSize) * 1e4) / 1e4; // fine enough that lines do not drift
    if (runs) Object.assign(el, withParagraphs(el, [{ runs }]));
    const sizes = el.paragraphs?.[0].runs.map((r) => r.fontSize ?? fontSize) ?? [fontSize];
    const largest = Math.max(...sizes);
    const sizeOfLines = !value ? [largest] : (el.paragraphs && metrics.lineSizes?.(el)) ?? Array(metrics.lines(el)).fill(largest);
    const lines = sizeOfLines.map((size) => (size === fontSize ? usualLine : lineOf(size)));
    const h = lines.reduce((sum, l) => sum + Math.max(l.line, floor), 0);
    const overhang = Math.max(lines[0].overhang, lines.at(-1).overhang);
    Object.assign(el, { h: round(h + 2 * overhang), valign: overhang ? 'middle' : 'top' });
    return { ...lines[0], h, el, path, overhang, tallest: lines.reduce((a, b) => (b.line > a.line ? b : a)) };
  }
  // A block placed with its lines' top at y; returns the height they take.
  const place = (b, y) => {
    if (b.el) {
      elements.push({ id: `${slide.id}-layout-${elements.length + 1}`, ...b.el, y: round(y - b.overhang) });
      if (b.path) Object.assign(fields.get(fmtKey(b.path)), { el: elements.at(-1), inset: b.overhang });
    }
    return b.h;
  };
  const text = (content, spec) => place(block(content, spec), spec.y);
  // A block's first baseline below its top (CSS centres the glyphs in each line: half-leading).
  const lineBaseline = (b) => (b.line - b.ascent - b.descent) / 2 + b.ascent;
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
  // Marks a text box sized to its one line, which PowerPoint must not wrap in whatever font it has. Only who asks for
  // the marks gets them: an element a deck can hold has no such field.
  const hug = (el) => { if (marks && el) el.nowrap = true; };
  const push = (el) => elements.push({ id: `${slide.id}-layout-${elements.length + 1}`, ...el });
  function circle(x, y, d, { fill, stroke, strokeWidth }) {
    push({ type: 'circle', x, y, w: d, h: d, fill, ...(stroke && { stroke, strokeWidth }) });
  }
  // A label of a graphic drawn at x, y and `scale`, as a field: the text box of one line that sets it where the graphic does.
  function label({ x: at, y: baseline, font: { fontSize, fontFamily, fontWeight = 400 }, fill, anchor, edit: { field: [kind, ...index], value, box } }, x, y, scale) {
    const path = LABEL_PATHS[kind](...index), key = fmtKey(path), left = anchor === 'middle' ? box.x : at;
    const size = fontSize * scale, mono = fontFamily === MONO, strut = strutOf({ size, weight: fontWeight, mono });
    fields.set(key, {
      key, path, words: collapse(value), closed: false,
      el: {
        id: `${slide.id}-label-${key}`, type: 'text', x: round(x + left * scale), y: round(y + baseline * scale - lineBaseline(strut)),
        w: round((box.x + box.w - left) * scale), h: round(strut.line), content: isTyped(path) ? spaced(wordsAt(slide, key) ?? value) : collapse(value),
        color: cssHex(fill), fontSize: size, weight: fontWeight, bold: fontWeight >= 600, ...(mono && { fontFamily }), lineSpacing: Math.round((strut.line / size) * 1e4) / 1e4, valign: 'top', nowrap: true, ...(anchor === 'middle' && { align: 'center' }),
      },
    });
    return key;
  }
  // A chart or roadmap (core lib/chartGraphic.js) drawn `w` wide at x, y, at its own aspect: as the SVG is, at 100 %
  // of its box's width. Not an element a deck can hold (the layout keeps it locked), so the painter draws it, but for a
  // label that is typed in. Returns its height.
  function graphic(g, x, y, w) {
    const h = heightOf(g, w);
    const items = g.items.filter((it) => !it.edit || label(it, x, y, w / g.w) !== typing);
    push({ type: 'graphic', x, y: round(y), w, h, graphic: { ...g, items } });
    return h;
  }
  const rule = (x, y, w) => push({ type: 'rect', x: round(x), y: round(y), w: round(w), h: 1, fill: RULE });
  // A painted box with CSS corners of `radius` px, as an element: square corners a `rect`, round
  // ones a `shape`, and a box whose corners meet across it a `circle`.
  function box(radius, x, y, w, h, style) {
    const type = radius && radius >= Math.min(w, h) / 2 - 1 ? 'circle' : radius > 3 ? 'shape' : 'rect';
    push({ type, x: round(x), y: round(y), w: round(w), h: round(h), ...style });
  }
  // Text in an inline run (a table cell's span) inside blocks set otherwise (`struts`, the cell and any badge round
  // it): each line is as tall as the tallest of them over and under their shared baseline. Returns the run's block,
  // to be placed `shift` below the line's top, and `above`, the baseline's depth in the line, and `line`, its height
  // (both as for the struts alone when the run is empty).
  // The `line-height: normal` line of a block's font (unformatted), and its ascent and descent: what an empty line in
  // it measures, read off the font without laying anything out.
  function strutOf({ size, weight = 400, mono }) {
    const { ascent, descent, normal = ascent + descent } = metrics.font({ fontSize: size, weight, bold: weight >= 600, ...(mono && { fontFamily: MONO }) });
    return { ascent, descent, line: normal };
  }
  function inline(content, spec, struts) {
    let b = block(content, spec);
    const parts = [...struts.map(strutOf), ...(b.el ? [b] : [])];
    const above = Math.max(...parts.map(lineBaseline));
    const line = above + Math.max(...parts.map((p) => p.line - lineBaseline(p)));
    // Every line is at least so high. A text has one spacing for all of its lines, set by the tallest: lines of
    // smaller type alone are drawn closer together than the layout has them.
    if (b.el && line !== b.line) b = block(content, { ...spec, floor: line, lh: Math.max(line, b.tallest.line) / b.tallest.size });
    return { b, shift: b.el ? above - lineBaseline(b) : 0, above, line };
  }
  return { h: height, accent, elements, fields, wordsOf, hug, push, block, place, text, stack, lineBaseline, circle, graphic, rule, box, inline, strutOf, lastLineWidth: metrics.lastLineWidth };
}

// A `display: flex; justify-content: space-between` row of two labels, `x` to `x + w`: each takes the width of its
// one line (and its `padX` either side), and two that cannot both fit shrink in proportion to it, but not below their
// longest word (a flex item's min-content width): one held there leaves the rest to the other. Returns the two blocks,
// the left one at x and the right one ending at x + w (or after the left one, if they cannot both fit), each with its
// box's `x` and `w`; both set their lines left in their boxes, as the spans do.
function flexRow(c, x, w, left, right) {
  const natural = (spec, part) => {
    const { el } = c.block(spec.text, { ...spec, x, w: 1e6, part });
    return (el ? c.lastLineWidth(el) : 0) + 2 * (spec.padX ?? 0);
  };
  // CSS may break at a space, after a hyphen, and on either side of an ideograph (text with no spaces, as Chinese or
  // Japanese is set). The canvas wraps only at spaces, and splits a word wider than its line, so the box matches.
  const longest = (spec) => {
    const text = c.wordsOf(spec.text, spec.path);
    let to = 0;
    return Math.max(...text.split(/ |(?<=-)|(?<=\p{Ideographic})|(?=\p{Ideographic})/u).map((word) => {
      const from = text.indexOf(word, to);
      to = from + word.length;
      return natural(spec, { from, to });
    }));
  };
  const [nl, nr] = [natural(left), natural(right)];
  let [wl, wr] = [nl, nr];
  if (nl + nr > w) { // shrink, each in proportion to its width, but not below its longest word
    const [ml, mr] = [longest(left), longest(right)];
    [wl, wr] = [nl * w / (nl + nr), nr * w / (nl + nr)];
    if (wl < ml) [wl, wr] = [ml, Math.max(mr, w - ml)];
    else if (wr < mr) [wl, wr] = [Math.max(ml, w - mr), mr];
  }
  const ceil = (v) => Math.ceil(v * 100) / 100; // never narrower than the line, or it would wrap
  [wl, wr] = [ceil(wl), ceil(wr)];
  const item = (spec, bx, bw) => {
    const pad = spec.padX ?? 0;
    const b = c.block(spec.text, { ...spec, x: bx + pad, w: bw - 2 * pad });
    if (bw >= natural(spec)) c.hug(b.el);
    return { ...b, x: bx, w: bw };
  };
  return [item(left, x, wl), item(right, Math.max(x + w - wr, x + wl), wr)];
}

// The blocks of a row aligned on their first baselines (align-items: baseline): its height, and `place(y)` to set
// them in it with the row's top at y. A block with nothing to show sits on its foot, as an empty flex item does.
function baselineRow(c, blocks) {
  const above = (b) => (b.el ? c.lineBaseline(b) : 0);
  const top = Math.max(...blocks.map(above));
  return {
    h: top + Math.max(...blocks.map((b) => b.h - above(b))),
    place: (y) => { for (const b of blocks) c.place(b, y + top - above(b)); },
  };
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

// `.slide-eyebrow`: the label over a white layout's title, in the accent.
const eyebrowOf = (c, content, spec) => c.block(content, { size: 18, mono: true, ls: 0.15, upper: true, weight: 500, color: c.accent, x: 80, ...spec });

// Eyebrow over title, flowed down from `top` across `w`: the title's own margin under it. Returns where the next
// block starts.
function heading(c, slide, context, ink, { top, w, eyebrow, title = slide.title, after, lh }) {
  const flow = c.stack(top);
  flow.put(eyebrowOf(c, slide.eyebrow || eyebrow, { w, path: ['eyebrow'] }), { after: 24 });
  flow.put(c.block(title, { x: 80, w, size: headingPx(slide.layout, context.deck), weight: 600, ls: -0.03, lh, color: ink, path: ['title'] }), { after });
  return flow;
}

// A number's colour by its sign, as the split stats and table cells colour theirs.
const signed = (v, otherwise) => (shown(v).startsWith('-') ? DOWN : shown(v).startsWith('+') ? UP : otherwise);

// A kpi card `w` wide at x: a label and a delta pill on a row (centred on it), the value, then the target, inside a
// 1 px border and 28 / 32 px of padding. Returns its height and `draw(y, h)`, which draws it at y stretched to h
// (its grid row's height).
function kpiCard(c, k, i, x, w, ink) {
  const B = CANVAS_BASELINE_PX.kpi;
  const inner = { x: x + 33, w: w - 66 };
  const [pillFill, pillInk] = PILL[typeof k.good === 'boolean' ? k.good : 'other'];
  const [label, delta] = flexRow(c, inner.x, inner.w,
    { text: k.label, size: B['kpis.label'], mono: true, ls: 0.08, upper: true, color: LABEL, path: ['kpis', i, 'label'] },
    { text: k.delta, size: B['kpis.delta'], mono: true, color: pillInk, padX: 8, path: ['kpis', i, 'delta'] });
  const pillH = delta.h + 4; // 2 px of padding over and under: an empty delta is still a pill of its padding
  const row = Math.max(label.h, pillH);
  const val = c.block(k.val, { ...inner, size: B['kpis.val'], weight: 600, ls: -0.03, lh: 1, color: ink, path: ['kpis', i, 'val'] });
  const target = c.block(k.target, { ...inner, size: 16, mono: true, color: LABEL, path: ['kpis', i, 'target'] });
  // The row's 20 px margin under it, the value's 14 under that (which an empty value lets collapse into the 20).
  const valTop = row + 20;
  const targetTop = val.el ? valTop + val.h + 14 : valTop;
  return {
    h: 1 + 28 + targetTop + target.h + 28 + 1,
    draw(y, h) {
      c.box(10, x, y, w, h, { fill: WHITE, stroke: '#e8e5df', strokeWidth: 1 });
      const top = y + 29;
      c.place(label, top + (row - label.h) / 2);
      const pillY = top + (row - pillH) / 2;
      c.box(4, delta.x, pillY, delta.w, pillH, { fill: pillFill });
      c.place(delta, pillY + 2);
      c.place(val, top + valTop);
      c.place(target, top + targetTop);
    },
  };
}

// The table's grid, 1698 px wide inside its border and 30 px of padding: equal columns, or the six-column template's.
const SIX_COLUMNS = [1.4, 1, 0.7, 0.6, 0.7, 0.8];
function columnsOf(ncol) {
  const fr = ncol === 6 ? SIX_COLUMNS : Array(ncol).fill(1);
  const unit = 1698 / fr.reduce((a, b) => a + b, 0);
  return fr.reduce((xs, f) => [...xs, xs.at(-1) + f * unit], [111]);
}

// The Table layout as one grid, for a surface with tables of its own, from its column edges and measured lines: a cell
// past the last column on a row of its own, the box's border and padding in the outer columns, each row's padding and
// rule in its height. `padTop` and `padBottom` are that padding, none where a line meets another of its own row (and so
// no rule); a `head` line's cells sit at its top, the others' in its middle.
function tableGrid({ xs, head, rows, y }) {
  const last = xs.length - 2, edge = xs[0] - 80; // the box starts at 80, its first column inside its border and padding
  const gridRows = (ls, pad, rule, fill, isHead) => (ls.length ? ls : [{ cells: [], h: 0 }]).map((l, i, { length }) => {
    const padTop = i === 0 ? pad : 0, padBottom = i === length - 1 ? pad : 0;
    return {
      fill, head: isHead, padTop, padBottom, h: round(l.h + padTop + padBottom + (padBottom ? rule : 0)),
      cells: xs.slice(1).map((_, k) => l.cells[k]?.b.el ?? null),
    };
  });
  // The header row takes the box's top border and its own rule, and the bottom border too when no row follows.
  const all = [...gridRows(head, 22, rows.length ? 2 : 3, CREAM, true), ...rows.flatMap((r) => gridRows(r, 28, 1, WHITE, false))];
  return {
    type: 'grid', x: 80, y: round(y), w: 1760, h: round(all.reduce((sum, r) => sum + r.h, 0)), pad: edge, rule: RULE, rows: all,
    colW: xs.slice(1).map((x, i) => round(x - xs[i] + (i === 0 ? edge : 0) + (i === last ? edge : 0))),
  };
}

// A title over a paragraph, the slide's `field`.
function titleAndBody(c, slide, context, { ink }, title = slide.title, field = 'body') {
  chrome(c, ink, context);
  const flow = c.stack(200);
  flow.put(eyebrowOf(c, context.sectionName, { w: 1500 }), { after: 24 });
  flow.put(c.block(title, { x: 80, w: 1500, size: headingPx('text', context.deck), weight: 600, ls: -0.03, lh: 1, color: ink, path: ['title'] }), { after: 50 });
  // The paragraph's own 1em margins, at the size it is set in.
  const body = c.block(slide[field], { x: 80, w: 1500, size: CANVAS_BASELINE_PX.text.body, lh: 1.5, color: BODY, path: [field] });
  flow.put(body, { before: body.el?.fontSize });
}

const COMPILERS = {
  cover(c, slide, { deck }, { ink, bg }) {
    // The ring is a see-through border in the layout: under the text here, so a title that runs beneath it shows.
    const middle = c.h / 2;
    c.circle(1480, middle - 170, 340, { fill: bg, stroke: over('#ffffff', 0.15, bg), strokeWidth: 2 });
    topRow(c, ink, { text: String(deck?.title || 'DECK').toUpperCase() }, { text: slide.kicker || 'CONFIDENTIAL', path: ['kicker'] });
    // Eyebrow over title, sitting on a line 160 px above the bottom; the blocks have no right edge, so the eyebrow and
    // subtitle may run to the slide's (1840 px from their left at 80).
    const eyebrow = c.block(slide.eyebrow, { x: 80, w: 1840, open: true, size: 20, mono: true, ls: 0.2, opacity: 0.6, color: ink, path: ['eyebrow'] });
    const title = c.block(slide.title || deck?.title || 'Untitled', { x: 80, w: 1500, open: true, size: headingPx('cover', deck), weight: 600, lh: 0.95, ls: -0.04, color: ink, path: ['title'] });
    const gap = eyebrow.el ? eyebrow.h + 28 : 0;
    const top = c.h - 160 - title.h - gap;
    c.place(eyebrow, top);
    c.place(title, top + gap);
    const subtitle = c.block(slide.subtitle || deck?.subtitle || deck?.author, { x: 80, w: 1840, open: true, size: CANVAS_BASELINE_PX.cover.subtitle, mono: true, opacity: 0.55, color: ink, path: ['subtitle'] });
    c.place(subtitle, c.h - 80 - subtitle.h);
    // The dots paint over the title, as the layout's do.
    c.circle(1560, middle - 90, 180, { fill: over(c.accent, 0.9, bg) });
    c.circle(1600, middle - 16, 80, { fill: AMBER }); // centred, then lifted by a fifth of its size

  },

  agenda(c, slide, context, { ink }) {
    chrome(c, ink, context);
    let { y } = heading(c, slide, context, ink, { top: 200, w: 1760, eyebrow: 'Agenda · 4 parts', title: slide.title || "What we'll cover", after: 80, lh: 1 });
    // Two 810 px columns, 80 apart, rows 40 apart; each row as tall as its taller item, whose rule sits at its foot.
    const items = itemsOf(slide).map((it, i) => [it, i]).filter(([it]) => it);
    const B = CANVAS_BASELINE_PX.agenda;
    for (let r = 0; r < items.length; r += 2) {
      const row = items.slice(r, r + 2).map(([it, i], col) => {
        const x = 80 + col * 890;
        const n = c.text(it.n, { x, y, w: 80, size: B['items.n'], mono: true, color: c.accent, weight: 500, path: ['items', i, 'n'] });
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
    const chapter = c.block(slide.chapter, { x: 80, w: 1840, open: true, size: 240, mono: true, opacity: 0.15, ls: -0.04, lh: 0.8, color: ink });
    const title = c.block(slide.title, { x: 80, w: 1840, open: true, size: headingPx('divider', deck), weight: 600, ls: -0.04, color: ink, path: ['title'] });
    const top = c.h / 2 - (chapter.h - 60 + title.h) / 2;
    c.place(chapter, top);
    c.place(title, top + chapter.h - 60);
    const page = c.block(pageOf(num, total), { x: 960, w: 880, open: true, size: 16, mono: true, opacity: 0.5, color: ink, align: 'right' });
    c.place(page, c.h - 80 - page.h);
  },

  text: titleAndBody,

  list(c, slide, context, { ink }) {
    chrome(c, ink, context);
    let { y } = heading(c, slide, context, ink, { top: 160, w: 1760, eyebrow: 'Outlook', after: 70 });
    // Rows 28 apart: a number and the item on one baseline, a rule under each.
    const num = { x: 80, w: 100, size: 28, mono: true, color: c.accent, weight: 500 };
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

  kpi(c, slide, context, { ink }) {
    chrome(c, ink, context);
    const flow = c.stack(140);
    flow.put(eyebrowOf(c, slide.eyebrow || 'Scorecard', { w: 1760, path: ['eyebrow'] }), { after: 24 });
    let { y } = flow;
    // The title and the note at the row's two ends, on one baseline.
    const titleRow = baselineRow(c, flexRow(c, 80, 1760,
      { text: slide.title, size: headingPx('kpi', context.deck), weight: 600, ls: -0.03, color: ink, path: ['title'] },
      { text: slide.note, size: 20, mono: true, color: LABEL, path: ['note'] }));
    titleRow.place(y);
    y += titleRow.h + 60;
    // Three cards to a row, 24 apart; each row as tall as its tallest card, which every card in it stretches to.
    const w = (1760 - 2 * 24) / 3;
    const cards = (Array.isArray(slide.kpis) ? slide.kpis : []).map((k, i) => [k, i]).filter(([k]) => k);
    for (let r = 0; r < cards.length; r += 3) {
      const row = cards.slice(r, r + 3).map(([k, i], col) => kpiCard(c, k, i, 80 + col * (w + 24), w, ink));
      const h = Math.max(...row.map((card) => card.h));
      for (const card of row) card.draw(y, h);
      y += h + 24;
    }
  },

  split(c, slide, context, { ink }) {
    chrome(c, ink, context);
    // Two 840 px columns, 80 apart: the words on the left, the stats on the right.
    const B = CANVAS_BASELINE_PX.split;
    const flow = heading(c, slide, context, ink, { top: 160, w: 840, eyebrow: 'Scorecard', after: 40, lh: 1 });
    // The paragraph's own 1em margins, at the size it is set in; it stops at 760 px.
    const body = c.block(slide.body, { x: 80, w: 760, size: B.body, lh: 1.5, color: BODY, path: ['body'] });
    flow.put(body, { before: body.el?.fontSize });
    // Cards 24 apart, each a label and a value at its two ends on one baseline, inside 36 / 40 px of padding.
    let y = 160;
    (Array.isArray(slide.stats) ? slide.stats : []).forEach((st, i) => {
      if (!st) return;
      const row = baselineRow(c, flexRow(c, 1040, 760,
        { text: st.lbl, size: B['stats.lbl'], mono: true, ls: 0.05, upper: true, color: SECONDARY, path: ['stats', i, 'lbl'] },
        { text: st.val, size: B['stats.val'], weight: 600, ls: -0.03, color: signed(st.val, UP), path: ['stats', i, 'val'] }));
      const h = 36 + row.h + 36;
      c.box(10, 1000, y, 840, h, { fill: CREAM });
      row.place(y + 36);
      y += h + 24;
    });
  },

  chart(c, slide, context, { ink }) {
    chrome(c, ink, context);
    const flow = heading(c, slide, context, ink, { top: 140, w: 1760, eyebrow: 'Scorecard', after: 8 });
    flow.put(c.block(slide.sub || `${CHART_TYPE_LABELS[chartTypeOf(slide)]} chart`, { x: 80, w: 1760, size: 22, mono: true, color: LABEL, path: ['sub'] }), { after: 40 });
    // The chart in a white box with a rule round it and 30 px of padding.
    const { y } = flow;
    const g = chartGraphic(slide);
    c.box(10, 80, y, 1760, 1 + 30 + heightOf(g, 1698) + 30 + 1, { fill: WHITE, stroke: RULE, strokeWidth: 1 }); // pushed first, so under it
    c.graphic(g, 111, y + 31, 1698);
  },

  roadmap(c, slide, context, { ink }) {
    chrome(c, ink, context);
    const { y } = heading(c, slide, context, ink, { top: 140, w: 1760, eyebrow: 'Product', after: 50 });
    const top = y + c.graphic(roadmapGraphic(slide), 80, y, 1760) + 24;
    // The states under it, 28 apart: a 14 px swatch and the name each, centred on the row.
    let x = 80;
    for (const state of ROADMAP_STATES) {
      const name = c.block(ROADMAP_LABELS[state], { x: x + 24, w: 1e6, size: 18, mono: true, color: ink });
      const w = Math.ceil(c.lastLineWidth(name.el) * 100) / 100;
      name.el.w = w;
      c.hug(name.el);
      c.box(2, x, top + (name.h - 14) / 2, 14, 14, { fill: cssHex(ROADMAP_OKLCH[state]) });
      c.place(name, top);
      x += 24 + w + 28;
    }
  },

  table(c, slide, context, { ink }) {
    chrome(c, ink, context);
    let { y } = heading(c, slide, context, ink, { top: 140, w: 1760, eyebrow: 'Segments', after: 50 });
    const T = CANVAS_BASELINE_PX.table;
    const columns = Array.isArray(slide.columns) ? slide.columns : [];
    const ncol = columns.length || 1;
    const xs = columnsOf(ncol);
    const badged = ncol === 6; // the six-column template's last column is a status, set as a badge
    // Each cell is a block in its column with the text in a span inside it (formatted on its own), so the cell's
    // font sets the line the text sits on.
    const header = { size: T.columns, mono: true, lsPx: 0.05 * T.columns, upper: true, color: MUTED };
    const BADGE = { size: 18, mono: true, color: SECONDARY };
    const cell = (value, ci, ri) => {
      const x = xs[ci % ncol], w = xs[ci % ncol + 1] - x;
      if (ri == null) return { ...c.inline(value, { ...header, x, w, path: ['columns', ci] }, [header]), x };
      const font = { size: T.rows, ...(ci === 0 ? { weight: 600 } : { mono: true }), color: ci > 0 ? signed(value, ink) : ink };
      if (!(badged && ci === ncol - 1)) return { ...c.inline(value, { ...font, x, w, path: ['rows', ri, ci] }, [font]), x };
      const text = c.inline(value, { ...BADGE, x: x + 12, w: w - 24, path: ['rows', ri, ci] }, [font, BADGE]);
      return { ...text, x, badge: c.strutOf(BADGE) }; // its background is the badge font's height, and 4 / 12 px of padding
    };
    // A row of cells as the grid lays them out, `ncol` to a line; each line as tall as its tallest cell.
    // A cell is as tall as its lines; an empty one takes none, but an empty badge keeps its line open.
    const height = (cell) => (cell.b.el ? cell.b.h : cell.badge ? cell.line : 0);
    const lines = (cells) => {
      const out = [];
      for (let i = 0; i < cells.length; i += ncol) {
        const line = cells.slice(i, i + ncol);
        out.push({ cells: line, h: Math.max(0, ...line.map(height)) });
      }
      return out;
    };
    const head = lines(columns.map((col, ci) => cell(col, ci)));
    const rows = (Array.isArray(slide.rows) ? slide.rows : []).map((r, ri) => lines((Array.isArray(r) ? r : []).map((v, ci) => cell(v, ci, ri))));
    const sum = (ls) => ls.reduce((a, l) => a + l.h, 0);
    const headH = 22 + sum(head) + 22 + 1;
    const rowHs = rows.map((r) => 28 + sum(r) + 28);
    const rowsH = rowHs.reduce((a, h) => a + h + 1, 0) - (rows.length ? 1 : 0); // a rule between rows
    if (context.grid) { c.push(tableGrid({ xs, head, rows, y })); return; }
    // The table's white box with a rule round it, the header a cream band over a rule, a rule under every row but the last.
    // (The layout clips the band to the box's rounded corners; elements cannot clip, so its square corners show a px or
    // two past the corner arcs. Exact once elements can clip or round single corners.)
    c.box(12, 80, y, 1760, 1 + headH + rowsH + 1, { fill: WHITE, stroke: RULE, strokeWidth: 1 });
    c.box(0, 81, y + 1, 1758, headH, { fill: CREAM });
    c.rule(81, y + headH, 1758);
    // The header's cells sit at the top of their line; a row's are centred on theirs.
    const draw = (ls, top, centre) => {
      for (const { cells, h } of ls) {
        for (const it of cells) {
          const cellTop = top + (centre ? (h - height(it)) / 2 : 0);
          if (it.badge) {
            const baseline = cellTop + it.above;
            const w = (it.b.el ? c.lastLineWidth(it.b.el) : 0) + 24;
            c.box(4, it.x, baseline - it.badge.ascent - 4, w, it.badge.ascent + it.badge.descent + 8, { fill: '#f5eee0' });
          }
          c.place(it.b, cellTop + it.shift);
        }
        top += h;
      }
    };
    draw(head, y + 1 + 22, false);
    y += 1 + headH;
    rows.forEach((r, i) => {
      const h = rowHs[i];
      if (i < rows.length - 1) c.rule(81, y + h, 1758);
      draw(r, y + 28, true);
      y += h + 1;
    });
  },

  risks(c, slide, context, { ink }) {
    chrome(c, ink, context);
    let { y } = heading(c, slide, context, ink, { top: 160, w: 1760, eyebrow: 'Outlook', after: 60 });
    const B = CANVAS_BASELINE_PX.risks;
    // Items 28 apart, each a white box with a 1 px rule round it, the left one 6 px in the severity's colour, holding
    // the severity in a 160 px column and the title over the description in the rest.
    itemsOf(slide).forEach((it, i) => {
      if (!it) return;
      const sev = `#${(Object.hasOwn(SEVERITY_HEX, it.sev) ? SEVERITY_HEX[it.sev] : SEVERITY_HEX.fallback).toLowerCase()}`;
      const label = c.block(`${shown(it.sev)} risk`, { x: 122, w: 160, size: 18, mono: true, ls: 0.08, upper: true, weight: 600, color: sev });
      const t = c.block(it.t, { x: 322, w: 1481, size: B['items.t'], weight: 600, color: ink, path: ['items', i, 't'] });
      const d = c.block(it.d, { x: 322, w: 1481, size: B['items.d'], color: SECONDARY, path: ['items', i, 'd'] });
      const h = 1 + 32 + Math.max(6 + label.h, t.h + 10 + d.h) + 32 + 1;
      // A box whose sides differ: the fill, then each side as a bar. (Square bars: the layout's 6 px
      // corners need a border that differs by side, which no element draws yet.)
      c.box(6, 80, y, 1760, h, { fill: WHITE });
      c.rule(80, y, 1760);
      c.box(0, 1839, y, 1, h, { fill: RULE });
      c.rule(80, y + h - 1, 1760);
      c.box(0, 80, y, 6, h, { fill: sev });
      c.place(label, y + 33 + 6);
      c.place(t, y + 33);
      c.place(d, y + 33 + t.h + 10);
      y += h + 28;
    });
  },

  thanks(c, slide, { deck }, { ink, bg }) {
    // The ring is a see-through border in the layout: under the text here, so a title that wraps up into it shows.
    c.circle(1500, 100, 320, { fill: bg, stroke: over('#ffffff', 0.1, bg), strokeWidth: 2 });
    // Eyebrow, title and subtitle as one block centred on the slide's middle; it has no right edge, so each may run
    // to the slide's (1840 px from its left at 80).
    const eyebrow = c.block(slide.eyebrow || 'END OF REVIEW', { x: 80, w: 1840, open: true, size: 20, mono: true, ls: 0.2, opacity: 0.5, color: ink, path: ['eyebrow'] });
    const heading = c.block(slide.title || 'Thanks', { x: 80, w: 1840, open: true, size: headingPx('thanks', deck), weight: 600, ls: -0.05, lh: 0.9, color: ink, path: ['title'], after: '.' });
    const subtitle = c.block(slide.subtitle, { x: 80, w: 1840, open: true, size: CANVAS_BASELINE_PX.thanks.subtitle, opacity: 0.7, color: ink, path: ['subtitle'] });
    const top = c.h / 2 - (eyebrow.h + 40 + heading.h + 40 + subtitle.h) / 2;
    c.place(eyebrow, top);
    c.place(heading, top + eyebrow.h + 40);
    c.place(subtitle, top + eyebrow.h + 40 + heading.h + 40);
    c.circle(1600, 200, 120, { fill: c.accent });
  },
};

// A layout not in COMPILERS (a deck can come with one that this version does not know), as a Text slide of what most have.
// Its paragraph is the body, or the subtitle where there is none; one being typed in stays, also when it is emptied.
function unknown(c, slide, context, scheme) {
  const field = ['body', 'subtitle'].find((key) => key === context.typing) ?? (slide.body || !slide.subtitle ? 'body' : 'subtitle');
  titleAndBody(c, slide, context, scheme, slide.title || 'Untitled', field);
}

/** Whether a slide has a layout's content under its elements, whichever layout: all have but Blank. */
export const hasLayout = (slide) => Boolean(slide) && slide.layout !== 'blank';

/** What of the deck a layout prints or is sized by: nothing else in it changes how a slide looks. */
export const DECK_FIELDS = Object.freeze(['title', 'author', 'subtitle', 'headingScale']);

/**
 * A layout slide's own content as elements in drawing order (under the slide's `elements`), or [] for a Blank one.
 * `context` is the slide's place in the deck, { deck, sectionName, num, total },
 * and the slide's `height` (slideDims; 1080 by default), which bottom-anchored and centred blocks follow. The PPTX
 * export also gives an `accent` (hex, the deck theme's) in place of the slide accent. The export and Unlock layout ask
 * for `marks`, text boxes sized to their one line marked `nowrap` and those with no edge of their own `open`, and `grid`, the Table layout as one
 * { type: 'grid', x, y, w, h, colW, pad, rule, rows: [{ h, fill, cells: [text element | null] }] }.
 */
export const layoutElements = (slide, context, metrics) => compileLayout(slide, context, metrics).elements;

/**
 * The same with the layout's fields, in the order they are read: { key, path, words, closed, el, inset }, the words each shows (its own,
 * or the layout's in place of none), whether the layout has text of its own after them in the same element, that element, null with nothing to show, and how
 * far its first line is into it. (A label's element is not among the layout's: the graphic draws it.) `context.typing` is the key (fmtKey) of a field being typed in: it is drawn letter
 * for letter, with every space, so that a place in its words is that place in what is drawn, and has a line even when empty.
 */
export function compileLayout(slide, context = {}, metrics) {
  if (!hasLayout(slide)) return { elements: [], fields: [] };
  const compile = Object.hasOwn(COMPILERS, slide.layout) ? COMPILERS[slide.layout] : unknown;
  const accent = context?.accent ?? ACCENT;
  const c = compiler(slide, metrics, Number.isFinite(context?.height) && context.height > 0 ? context.height : SLIDE_H, accent, context?.marks, context?.typing);
  compile(c, slide, context ?? {}, schemeOf(slide, accent));
  return { elements: c.elements, fields: [...c.fields.values()] };
}

/** The layouts there are, but Blank. */
export const COMPILED_LAYOUTS = new Set(Object.keys(COMPILERS));

/** Those with a `graphic` among their elements, which is not an element a deck can hold. */
export const GRAPHIC_LAYOUTS = new Set(['chart', 'roadmap']);
