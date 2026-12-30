// The canvas painter (Phase K): scene nodes → Canvas2D, through the vendored
// officeview drawing engine (preset geometry, Office fills and lines, text
// layout). Framework-free — a plain `ctx` in — so the editor stage, thumbnails,
// the presenter and PDF export all paint with the same code.
//
// The caller sets the transform (fit scale × devicePixelRatio); everything here
// works in slide px. Each node is prepared once (geometry, style, text layout)
// on the paint env, so repainting a slide (a drag, a zoom) lays nothing out again.
import { resolvePreset } from '../vendor/officeview/drawing/geometry.ts';
import { paintGeometry } from '../vendor/officeview/drawing/paint.ts';
import { layoutTextBody } from '../vendor/officeview/drawing/text-layout.ts';
import { paintTextBody, fontShorthand } from '../vendor/officeview/drawing/text-paint.ts';
import { createMeasureCache } from '../text/measureCache.js';
import { elementNode } from './scene.js';
import { hexToRgb } from '@stagecraft/core/lib/color.js';
import { sectorPath } from '@stagecraft/core/lib/chartGraphic.js';
import { dashArray, fontStack, linAngle, FONT_SANS, FONT_MONO, IMAGE_PLACEHOLDER } from '@stagecraft/core/lib/elements.js';
import { TABLE_PLACEHOLDER, TABLE_STYLE } from '@stagecraft/core/lib/tableData.js';
import { sliceRuns } from '@stagecraft/core/lib/richText.js';

// The outline dashes as PowerPoint presets (what the export's dashType writes).
const SHAPE_DASH = { solid: 'solid', dashed: 'dash', dotted: 'sysDot' };
const ANCHOR = { top: 't', middle: 'ctr', bottom: 'b' };

/**
 * A fresh paint env: decoded images (src → drawable, or false once a decode
 * failed; at most `imageLimit`, least recently painted dropped first) with their in-flight decodes, each font spec's load (or 'done'), and
 * the epoch that bumps when fonts arrive (assets.js), and `prepared` — each
 * node's painter-ready form (officeview style, geometry, text layout), made
 * once per node. Scenes are immutable and rebuilt only when their slide
 * changes, so this lives exactly as long as the nodes it describes.
 */
export const createPaintEnv = ({ imageLimit = 256 } = {}) => ({
  images: new Map(), imageLimit, pending: new Map(), fonts: new Map(), fontEpoch: 0,
  prepared: new WeakMap(),
  // Text metrics, shared by every box this env lays out (the K2 measure cache), and the font epoch they were taken at.
  measures: createMeasureCache(), fontBoxes: new Map(), measuredEpoch: 0,
  metrics: null, // textMetrics on this env, made when first asked for (envMetrics)
  measuring: null, // the canvas context that text is measured on where none is being painted (measuringOn)
});

const rgba = (hex, a = 1) => ({ ...hexToRgb(hex), a });
const css = (hex, a = 1) => {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
};

// A node's painter-ready form, made on its first paint.
function prepared(env, node, make) {
  let p = env.prepared.get(node);
  if (!p) {
    p = make(node);
    env.prepared.set(node, p);
  }
  return p;
}

/**
 * Says `node` looks as `other` does and is only somewhere else or turned (x, y, rot), so it paints with what was
 * prepared for `other`: no part of that depends on the place. An element being dragged is a new node each frame.
 */
export function paintsAs(env, node, other) {
  const p = env.prepared.get(other);
  if (p) env.prepared.set(node, p);
}

/**
 * A text box's canvas font stack: its family (with the same substitutes the
 * canvas uses) over the app sans. A box with no family is given the app sans
 * stack itself as its family (officeview would read none as Calibri), and that
 * stack resolves to itself.
 */
export const canvasFont = (family) => (family && family !== FONT_SANS ? fontStack(family, FONT_SANS) : FONT_SANS);

// A CSS drop shadow in the element's frame, as canvas shadow settings: canvas
// shadows ignore the transform, so map the local offset (and the blur's
// scale) through it — the offset then turns and mirrors with the element, as
// the CSS filter does.
function deviceShadow(ctx, s) {
  const m = ctx.getTransform();
  return {
    color: css(s.color, s.alpha),
    offsetX: m.a * s.x + m.c * s.y,
    offsetY: m.b * s.x + m.d * s.y,
    blurPx: s.blur * Math.hypot(m.a, m.b),
  };
}

function applyShadow(ctx, s) {
  const d = deviceShadow(ctx, s);
  ctx.shadowColor = d.color;
  ctx.shadowOffsetX = d.offsetX;
  ctx.shadowOffsetY = d.offsetY;
  ctx.shadowBlur = d.blurPx;
}

function drawingFill(fill) {
  if (fill.kind === 'solid') return { kind: 'solid', color: rgba(fill.color, fill.alpha) };
  return {
    kind: 'gradient', gradient: 'linear', scaled: false,
    angle: (linAngle(fill.angle) / 60000) * (Math.PI / 180), // the export's a:lin ang, in radians
    stops: [{ position: 0, color: rgba(fill.from) }, { position: 1, color: rgba(fill.to) }],
  };
}

// A shape's shadow goes through officeview's silhouette pass (all shadows
// first, then the fill and outline over them), so an outline's shadow can't
// fall across its own fill; rotWithShape maps the offset through the frame.
// That pass fills the silhouette with the shadow colour itself, so its alpha
// applies twice (shadowColor × source): hand it √alpha so the shadow lands at
// exactly `alpha`, as the CSS filter and the export draw it. (Upstream fix
// pending — paint.paint.test.js pins the shadow's exact strength.)
const silhouetteAlpha = (alpha) => Math.sqrt(alpha);
const prepareShape = (node) => ({
  geometry: resolvePreset(node.preset, node.w, node.h, node.adjust),
  style: {
    ...(node.fill && { fill: drawingFill(node.fill) }),
    ...(node.line && { line: { width: node.line.width, fill: { kind: 'solid', color: rgba(node.line.color, node.line.alpha) }, dash: SHAPE_DASH[node.line.dash] } }),
    ...(node.shadow && { shadow: { color: rgba(node.shadow.color, silhouetteAlpha(node.shadow.alpha)), blurPx: node.shadow.blur, offsetX: node.shadow.x, offsetY: node.shadow.y, rotWithShape: true } }),
    issues: [],
  },
});

function paintShape(ctx, node, env) {
  const { geometry, style } = prepared(env, node, prepareShape);
  paintGeometry(ctx, geometry, style, node.w, node.h);
}

// A pen stroke: round caps and joins, and the canvas's own dash pattern.
function paintPath(ctx, node, env) {
  const { points, w, h, width } = node;
  if (!(width > 0)) return;
  const { stroke, dash } = prepared(env, node, (n) => ({ stroke: css(n.color, n.alpha), dash: dashArray(n.dash, n.width) }));
  ctx.beginPath();
  ctx.moveTo(points[0][0] * w, points[0][1] * h);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0] * w, points[i][1] * h);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash(dash);
  ctx.stroke();
}

function paintPlaceholder(ctx, { w, h }, placeholder = IMAGE_PLACEHOLDER) {
  ctx.fillStyle = placeholder.fill;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = placeholder.ink;
  ctx.font = `${placeholder.fontSize}px ${FONT_MONO}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(placeholder.label, w / 2, h / 2);
}

// How much of `text` is its longest start, in whole characters, that `fits(length)` says fits; 0 when none does.
function longestStart(text, fits) {
  const ends = [0];
  for (const character of text) ends.push(ends.at(-1) + character.length);
  let low = 0, high = ends.length - 1;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (fits(ends[mid])) low = mid; else high = mid - 1;
  }
  return ends[low];
}

/**
 * `text` if it is at most `maxWidth` wide by `measure`, else its longest start that fits with an ellipsis
 * after it; nothing when not even one character and the ellipsis fit. Cuts between whole characters.
 */
export function fitText(text, maxWidth, measure) {
  if (measure(text) <= maxWidth) return text;
  const start = longestStart(text, (n) => measure(`${text.slice(0, n)}…`) <= maxWidth);
  return start ? `${text.slice(0, start)}…` : '';
}

const RULE = 1;

/** A table's header and body CSS fonts at `size` px: what it paints with, and what `sceneAssets` loads. */
export const tableFonts = (size) => [TABLE_STYLE.headerWeight, TABLE_STYLE.bodyWeight].map((weight) => `${weight} ${size}px ${FONT_SANS}`);

// A cell's text node cut to its width, as fitText cuts plain words, with the ellipsis in the type of the cell. It is laid
// out once, and where to cut is read off that: a table can have hundreds of cells to cut.
function fitCell(ctx, node, env) {
  const [{ segments, baseline }] = preparedText(ctx, node, env).layout.lines;
  if (Math.max(0, ...segments.map(({ x, width }) => x + width)) <= node.w) return node;
  const [paragraph] = node.paragraphs, measure = measurerFor(env, ctx);
  const dots = { ...paragraph.runs[0], bold: node.bold, color: node.color, alpha: node.alpha, italic: false, underline: false, fontSize: paragraph.size, text: '…' };
  const room = node.w - measure('…', typeStyle(dots)).width;
  const widthTo = (n) => segments.filter((seg) => seg.sourceStart < n)
    .reduce((sum, seg) => sum + (n >= seg.sourceEnd ? seg.width : measure(seg.text.slice(0, n - seg.sourceStart), seg.style).width), 0);
  const start = longestStart(node.content, (n) => widthTo(n) <= room);
  if (!start) return null;
  const cut = { ...node, paragraphs: [{ ...paragraph, runs: [...sliceRuns(paragraph.runs, 0, start), dots] }] };
  // The words stay on the line they were on, also when a larger run after them is cut off.
  const off = baseline - preparedText(ctx, cut, env).layout.lines[0].baseline;
  return off ? { ...cut, y: cut.y + off } : cut;
}

// A table: the header band and the body, a rule round the outside and between tracks, and one line of text
// per cell, cut to the cell's width. Formatted cells are painted as text boxes are; the others, which a table can have
// hundreds of, in one go, on the baseline that a text box in the cell has. Equal tracks, as the DOM surface and the export lay it out.
function paintTable(ctx, node, env) {
  const { w, h, lines, rowH, colW, fontSize, padX, texts = [] } = node;
  if (!lines) { paintPlaceholder(ctx, node, TABLE_PLACEHOLDER); return; }
  const fonts = tableFonts(fontSize);
  // Each cell's text is cut to its width once per node, and again only when fonts arrive (as paintText lays out).
  const p = prepared(env, node, () => ({ fitted: null, below: null, cells: null, epoch: -1 }));
  if (p.epoch !== env.fontEpoch) {
    const measure = (text) => ctx.measureText(text).width;
    const formatted = new Set(texts.map(({ row, column }) => `${row}.${column}`));
    p.fitted = lines.map((line, row) => {
      ctx.font = fonts[Math.min(row, 1)];
      return line.map((cell, column) => (formatted.has(`${row}.${column}`) ? '' : fitText(cell, colW - 2 * padX, measure)));
    });
    // How far below the middle of a row its baseline is, in each font.
    p.below = fonts.map((font) => { ctx.font = font; const { ascent, descent } = fontReach(ctx, fontSize); return (ascent - descent) / 2; });
    p.cells = texts.map((cell) => ({ ...cell, node: fitCell(ctx, cell.node, env) })).filter((cell) => cell.node);
    p.epoch = env.fontEpoch;
  }
  ctx.fillStyle = TABLE_STYLE.headerFill;
  ctx.fillRect(0, 0, w, rowH);
  ctx.fillStyle = TABLE_STYLE.bodyFill;
  ctx.fillRect(0, rowH, w, h - rowH);

  ctx.fillStyle = TABLE_STYLE.rule;
  ctx.fillRect(0, 0, w, RULE);
  ctx.fillRect(0, h - RULE, w, RULE);
  ctx.fillRect(0, 0, RULE, h);
  ctx.fillRect(w - RULE, 0, RULE, h);
  for (let row = 1; row < lines.length; row++) ctx.fillRect(0, row * rowH - RULE / 2, w, RULE);
  for (let column = 1; column < lines[0].length; column++) ctx.fillRect(column * colW - RULE / 2, 0, RULE, h);

  ctx.fillStyle = TABLE_STYLE.ink;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  p.fitted.forEach((line, row) => {
    ctx.font = fonts[Math.min(row, 1)];
    const baseline = (row + 0.5) * rowH + p.below[Math.min(row, 1)];
    line.forEach((text, column) => {
      if (text) ctx.fillText(text, column * colW + padX, baseline);
    });
  });
  for (const { row, column, node: text } of p.cells) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(column * colW + padX, row * rowH, colW - 2 * padX, rowH);
    ctx.clip();
    ctx.translate(text.x, text.y);
    paintText(ctx, text, env);
    ctx.restore();
  }
}

/** A decoded image, marked as just used — the image cache drops the least recently used first. */
export function touchImage(env, src) {
  const img = env.images.get(src);
  if (img !== undefined) {
    env.images.delete(src);
    env.images.set(src, img);
  }
  return img;
}

// Fill / Fit / Stretch, as CSS object-fit cover / contain / fill draw them.
function paintImage(ctx, node, env) {
  const img = node.src ? touchImage(env, node.src) : null;
  if (img === undefined) return; // still decoding: nothing, as HTML shows, and no placeholder flashing by in a slide show
  if (!img) { paintPlaceholder(ctx, node); return; } // none, or it failed
  const { w, h, fit } = node;
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  if (fit === 'stretch' || !(iw > 0 && ih > 0)) { ctx.drawImage(img, 0, 0, w, h); return; }
  if (fit === 'contain') {
    const s = Math.min(w / iw, h / ih);
    ctx.drawImage(img, (w - iw * s) / 2, (h - ih * s) / 2, iw * s, ih * s);
    return;
  }
  const s = Math.max(w / iw, h / ih), sw = w / s, sh = h / s; // cover: crop the centre
  ctx.drawImage(img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, 0, 0, w, h);
}

// A run's type as officeview takes it (px → pt). A weight paints as regular or bold (officeview's font shorthand has
// no numeric weight; 600 and up is bold). What officeview does not draw, or not as a page does, rides along on the
// style, for drawnLines, bandsOf and rulesOf: `rules` (underline, strike), `band` (a highlight), and `script`, the size
// and height of a raised or lowered run, which has the size of its paragraph's lines (`lineSize`) while it is laid out,
// so that, as on a page, it takes no part in their height.
const typeStyle = (type) => ({
  fontSizePt: type.fontSize * 0.75, bold: type.bold, italic: type.italic, color: css(type.color, type.alpha), fontFamily: type.fontFamily ?? FONT_SANS,
  ...(type.letterSpacing ? { characterSpacingPt: type.letterSpacing * 0.75 } : {}),
});
const runStyle = (run, lineSize) => ({
  ...typeStyle(run),
  ...(run.highlight ? { band: css(run.highlight) } : {}),
  ...(run.underline || run.strike ? { rules: { underline: run.underline, strike: !!run.strike } } : {}),
  ...(run.raise ? { fontSizePt: lineSize * 0.75, script: { fontSizePt: run.fontSize * 0.75, raise: run.raise } } : {}),
});
// The style a run is painted in.
const drawnStyle = ({ script, ...style }) => (script ? { ...style, fontSizePt: script.fontSizePt } : style);
// The room a paragraph's bullet takes: the hanging indent, or all it needs if it is wider.
const labelRoom = (p, measure) => Math.max(p.hanging, measure(p.label, typeStyle(p.runs[0])).width + p.gap);
const EMU = 9525; // per px
const points = (px) => (px ? { kind: 'points', value: px * 0.75 } : undefined);

// A text node's paragraphs as an officeview body. The rest of the text model (insets, autofit) comes later.
// Each paragraph's end properties carry its type too: officeview sizes
// an empty paragraph (a blank line) from them, not from its empty run.
function textBody(node, measure) {
  return {
    paragraphs: node.paragraphs.map((p) => {
      const runs = p.runs.map((r) => ({ text: r.text, ...runStyle(r, p.size) }));
      const firstLine = p.label ? labelRoom(p, measure) - p.hanging : p.firstLine;
      return {
        runs, endProperties: runs.at(-1),
        align: p.align, level: 0,
        ...(p.left ? { marginLeftEmu: p.left * EMU } : {}), ...(firstLine ? { indentEmu: firstLine * EMU } : {}),
        spaceBefore: points(p.before), spaceAfter: points(p.after),
        lineSpacing: { kind: 'percent', value: p.lineSpacing / 1.2 }, // officeview's 100% is 1.2 em
      };
    }),
    anchor: ANCHOR[node.valign], insetLeftEmu: 0, insetRightEmu: 0, insetTopEmu: 0, insetBottomEmu: 0, wrap: node.wrap ?? true,
  };
}

// Drops metrics taken at an older font epoch (with a fallback face), and gives an env a host built by hand (from the
// public fields alone) the caches it lacks.
function freshMetrics(env) {
  env.measures ??= createMeasureCache();
  env.fontBoxes ??= new Map();
  if (env.measuredEpoch === env.fontEpoch) return;
  env.measures.clear();
  env.fontBoxes.clear();
  env.measuredEpoch = env.fontEpoch;
}

// How far the font set on a canvas reaches over and under its baseline, in whole px, as the browser rounds them.
function fontReach(ctx, size) {
  const { fontBoundingBoxAscent: ascent, fontBoundingBoxDescent: descent } = ctx.measureText('Hg');
  // A canvas without the font box (older engines) gets the usual 0.8 / 0.2 em split.
  return { ascent: Math.round(Number.isFinite(ascent) ? ascent : size * 0.8), descent: Math.round(Number.isFinite(descent) ? descent : size * 0.2) };
}

// The same for a run style, once for each font.
function fontBox(env, ctx, style) {
  const font = fontShorthand(style, canvasFont);
  let m = env.fontBoxes.get(font);
  if (!m) {
    ctx.font = font;
    m = fontReach(ctx, style.fontSizePt / 0.75);
    env.fontBoxes.set(font, m);
  }
  return m;
}

// The env's cached measurer on `ctx`. officeview centres a line on the ascent and descent it is given; its own
// measurer gives the ink of the letters, which sets a line about a tenth of an em too high. A page centres it on the
// font's box, which is also what the layout compilers place boxes by (`textMetrics().font`).
function measurerFor(env, ctx) {
  freshMetrics(env);
  const measure = env.measures.measurer(ctx, canvasFont);
  return (text, style) => ({ ...measure(text, drawnStyle(style)), ...fontBox(env, ctx, style) });
}

// A context to measure on when the caller has none (a 1×1 canvas: measuring needs no pixels).
const measuringContext = () => (typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(1, 1) : document.createElement('canvas')).getContext('2d');

// The height of a `line-height: normal` line in the element's font, as the page sets it, or null with no page (a
// worker, or a document without layout). It includes the font's line gap, which a canvas cannot report: only the layout engine knows it.
let lineProbe;
function normalLine({ fontSize, fontFamily, weight, italic }) {
  if (typeof document === 'undefined' || !document.body) return null;
  if (!lineProbe?.isConnected) {
    lineProbe = document.createElement('div');
    lineProbe.setAttribute('aria-hidden', 'true');
    Object.assign(lineProbe.style, { position: 'fixed', left: '-10000px', top: '0', visibility: 'hidden', lineHeight: 'normal', whiteSpace: 'nowrap', margin: '0', padding: '0', border: '0' });
    lineProbe.textContent = 'Hg';
    document.body.append(lineProbe);
  }
  Object.assign(lineProbe.style, { fontFamily: canvasFont(fontFamily), fontSize: `${fontSize}px`, fontWeight: String(weight), fontStyle: italic ? 'italic' : 'normal' });
  return lineProbe.getBoundingClientRect().height || null; // no layout (jsdom) measures 0
}

/**
 * Text metrics for the layout compilers (core lib/slideLayouts.js), taken as the painter takes them: a text element's
 * lines, the largest type on each and its last line's advance come from officeview's layout and measurer, through the env's measure cache — pass the env the
 * scene will be painted with, and painting finds the words already measured. `font` is the font's ascent and
 * descent in whole px, as the browser rounds them, and the height of its `line-height: normal` line (gap included).
 */
export function textMetrics(env = createPaintEnv(), ctx = measuringContext()) {
  let epoch = -1, measure, fonts;
  const fresh = () => {
    if (epoch !== env.fontEpoch) { measure = measurerFor(env, ctx); fonts = new Map(); epoch = env.fontEpoch; }
  };
  const bodyOf = (el) => textBody(elementNode({ x: 0, y: 0, w: 0, h: 0, ...el, type: 'text' }), measure);
  const layout = (el) => { fresh(); return layoutTextBody(bodyOf(el), el.w, Number.MAX_SAFE_INTEGER, measure); };
  return {
    lines: (el) => (el.content ? layout(el).lines.length : 0),
    lineSizes: (el) => layout(el).lines.map(({ segments }) => (segments.length ? Math.max(...segments.map((seg) => seg.style.fontSizePt / 0.75)) : el.fontSize)),
    font(el) {
      fresh();
      const weight = el.weight ?? (el.bold ? 700 : 400);
      const key = `${weight} ${el.italic ? 'i' : ''} ${el.fontSize} ${el.fontFamily ?? ''}`;
      let m = fonts.get(key);
      if (!m) {
        const { ascent, descent } = fontBox(env, ctx, bodyOf({ ...el, content: '' }).paragraphs[0].endProperties);
        fonts.set(key, (m = { ascent, descent, normal: normalLine({ ...el, weight }) ?? ascent + descent }));
      }
      return m;
    },
    lastLineWidth(el) {
      const last = layout(el).lines.at(-1);
      return last ? Math.max(0, ...last.segments.map((seg) => seg.x + seg.width)) - last.x : 0;
    },
  };
}

// Laid-out lines as they are painted: a bullet stands before its paragraph's first line, in the type of the text there,
// and raised or lowered runs sit on a line of their own at their height (officeview gives a line one baseline).
function drawnLines(node, lines, measure) {
  return lines.flatMap((line, i) => {
    const p = node.paragraphs[line.paragraphIndex];
    const rows = new Map(); // by how far they are raised
    for (const seg of line.segments) {
      const raise = seg.style.script?.raise ?? 0;
      if (!rows.has(raise)) rows.set(raise, []);
      rows.get(raise).push({ ...seg, style: drawnStyle(seg.style) });
    }
    const drawn = [...rows].map(([raise, segments]) => ({ ...line, segments, baseline: line.baseline - raise }));
    if (p.label && line.paragraphIndex !== lines[i - 1]?.paragraphIndex) {
      const style = typeStyle(p.runs[0]);
      drawn.push({ ...line, segments: [{
        text: p.label, x: line.x - labelRoom(p, measure), width: measure(p.label, style).width, style,
        sourceStart: 0, sourceEnd: 0, runIndex: 0, sourceRuns: [], graphemeBoundaries: [],
      }] });
    }
    return drawn;
  });
}

// Highlights, as high as their own type, whatever the line's height.
const bandsOf = (lines, measure) => lines.flatMap(({ segments, baseline }) => segments.filter((seg) => seg.style.band).map(({ x, width, style }) => {
  const { ascent, descent } = measure('', style);
  return { color: style.band, x, y: baseline - ascent, width, height: ascent + descent };
}));

// The rules under a line's words, a tenth of an em below the baseline (a canvas cannot read the font's own place for
// it), and through them. Neighbours in one type share one rule, and none hangs over the line's ends.
const RULE_AT = { underline: 0.1, strike: -0.28 };
function rulesOf(lines) {
  return lines.flatMap((line) => {
    if (!line.segments.some((seg) => seg.style.rules)) return [];
    const isWord = (seg) => seg.text.trim();
    const segments = line.segments.slice(line.segments.findIndex(isWord), line.segments.findLastIndex(isWord) + 1);
    return Object.entries(RULE_AT).flatMap(([kind, at]) => {
      const rules = [];
      for (const { style, x, width } of segments) {
        if (!style.rules?.[kind]) continue;
        const size = style.fontSizePt / 0.75, last = rules.at(-1);
        if (last && last.color === style.color && last.size === size && Math.abs(last.x + last.width - x) < 0.01) last.width += width;
        else rules.push({ color: style.color, size, x, y: line.baseline + size * at, width, height: Math.max(1, size * 0.06) });
      }
      return rules;
    });
  });
}

const measuringOn = (env) => { env.measuring ??= measuringContext(); return env.measuring; };

/** The env's own text metrics, shared by every scene built for it; null where the browser has no canvas to measure on. */
export function envMetrics(env) {
  const ctx = env.metrics ? null : measuringOn(env);
  if (ctx) env.metrics = textMetrics(env, ctx);
  return env.metrics;
}

function fillRects(ctx, rects) {
  for (const { color, x, y, width, height } of rects) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, width, height);
  }
}

// A text node laid out and ready to paint: once per node, and again only when fonts arrive (measured with the fallback before).
function preparedText(ctx, node, env) {
  const p = prepared(env, node, () => ({ body: null, layout: null, lines: null, bands: null, rules: null, epoch: -1 }));
  if (p.epoch !== env.fontEpoch) {
    const measure = measurerFor(env, ctx);
    p.body = textBody(node, measure);
    p.layout = layoutTextBody(p.body, node.w, node.h, measure);
    p.lines = drawnLines(node, p.layout.lines, measure);
    p.bands = bandsOf(p.lines, measure);
    p.rules = rulesOf(p.lines);
    p.epoch = env.fontEpoch;
  }
  return p;
}

/**
 * A text node's lines as they are painted, for the caret (caretMap.js): officeview's own, whose segments know their
 * place in the paragraph's text; and `typeOf(line, segment)`, a segment's type as drawn, or without one that an empty line
 * is typed in: how high and low its font reaches, how far it is raised, its size and colour, and how wide a text is in it.
 * Null where the browser has no canvas to measure on.
 */
export function textLines(node, env) {
  const ctx = measuringOn(env);
  if (!ctx) return null;
  const { body, layout } = preparedText(ctx, node, env);
  const measure = measurerFor(env, ctx);
  return {
    lines: layout.lines,
    typeOf(line, segment) {
      const style = segment?.style ?? body.paragraphs[line.paragraphIndex].endProperties;
      const drawn = drawnStyle(style);
      const { ascent, descent } = measure('', drawn);
      return { ascent, descent, raise: style.script?.raise ?? 0, fontSize: drawn.fontSizePt / 0.75, color: drawn.color, width: (text) => measure(text, drawn).width };
    },
  };
}

function paintText(ctx, node, env) {
  if (!node.content) return;
  const p = preparedText(ctx, node, env);
  // officeview sets each segment's shadow from its style (clearing it when there
  // is none), so the box's shadow rides on its laid-out segments, mapped
  // through this paint's transform (a thumbnail and the editor differ).
  if (node.shadow) {
    const textShadow = deviceShadow(ctx, node.shadow);
    for (const line of p.lines) for (const seg of line.segments) seg.style.textShadow = textShadow;
  }
  // Not clipped to the box: text that overflows spills out, as PowerPoint shows
  // the export (the DOM's overflow: hidden only approximated it). K2's autofit
  // is what keeps text inside its box.
  fillRects(ctx, p.bands);
  paintTextBody(p.body, ctx, 0, 0, node.w, node.h, canvasFont, undefined, { layout: { lines: p.lines } });
  fillRects(ctx, p.rules);
}

// ---- A chart or roadmap (core lib/chartGraphic.js), painted as its SVG draws it ----
// Its primitives are in its own box, scaled to the node's; colours are CSS colours, which the canvas takes as the SVG
// does. Strokes are SVG's: butt caps, mitred joins (limit 4), no dash unless one is given.

/** A graphic label's canvas font: its weight, size and family, as the SVG text sets them (no fallback stack). */
export const graphicFont = ({ fontSize, fontFamily, fontWeight = 400 }) => `${fontWeight} ${fontSize}px "${fontFamily}"`;

// A CSS colour at `alpha` (a gradient stop's opacity): the graphics' gradients are oklch, which takes an alpha.
const withAlpha = (color, alpha) => color.replace(/\)$/, ` / ${alpha})`);

function strokeWith(ctx, { stroke, width = 1, dash }) {
  if (!stroke) return;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = width;
  ctx.setLineDash(dash ?? []);
  ctx.stroke();
}

function faded(ctx, alpha, draw) {
  const before = ctx.globalAlpha;
  ctx.globalAlpha = before * alpha;
  draw();
  ctx.globalAlpha = before;
}

const GRAPHIC_PAINTERS = {
  rect(ctx, it) {
    if (!(it.w > 0 && it.h > 0)) return; // as SVG draws no rect without area
    ctx.beginPath();
    // SVG clamps a corner's radius to half the side it runs along, each way.
    ctx.roundRect(it.x, it.y, it.w, it.h, [{ x: Math.min(it.rx, it.w / 2), y: Math.min(it.rx, it.h / 2) }]);
    ctx.fillStyle = it.fill;
    faded(ctx, it.opacity ?? 1, () => ctx.fill());
  },
  line(ctx, it) {
    ctx.beginPath();
    ctx.moveTo(it.x1, it.y1);
    ctx.lineTo(it.x2, it.y2);
    strokeWith(ctx, it);
  },
  path(ctx, it, gradient) {
    ctx.beginPath();
    it.points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    if (it.closed) ctx.closePath();
    const fill = gradient ? gradientOn(ctx, gradient) : it.fill;
    if (fill) {
      ctx.fillStyle = fill;
      faded(ctx, it.fillOpacity ?? 1, () => ctx.fill());
    }
    strokeWith(ctx, it);
  },
  circle(ctx, it) {
    ctx.beginPath();
    ctx.arc(it.cx, it.cy, it.r, 0, 2 * Math.PI);
    ctx.fillStyle = it.fill;
    ctx.fill();
    strokeWith(ctx, it);
  },
  sector(ctx, { fill }, path) {
    ctx.fillStyle = fill;
    ctx.fill(path);
  },
  text(ctx, it, font) {
    ctx.font = font;
    ctx.textAlign = it.anchor === 'middle' ? 'center' : it.anchor === 'end' ? 'right' : 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = it.fill;
    ctx.fillText(it.text, it.x, it.y);
  },
};

// What each item needs that does not change between paints, worked out once per node: a label's font, a
// sector's path (the SVG's own, so every slice is the same shape, a negative one too), a gradient's span (top to bottom
// of the path's own bounds, SVG's objectBoundingBox) and its stops' colours. Values so large their points overflow have
// no span to fill, and a canvas throws on one: no gradient, so the rest of the slide still paints.
function prepareGraphic({ graphic }) {
  return graphic.items.map((it) => {
    if (it.kind === 'text') return graphicFont(it.font);
    if (it.kind === 'sector') return new Path2D(sectorPath(it));
    if (it.kind !== 'path' || !it.gradient) return null;
    const ys = it.points.map(([, y]) => y);
    if (!ys.every(Number.isFinite)) return null;
    return { y0: Math.min(...ys), y1: Math.max(...ys), stops: it.gradient.stops.map(([offset, alpha]) => [offset, withAlpha(it.gradient.color, alpha)]) };
  });
}

function gradientOn(ctx, { y0, y1, stops }) {
  const fill = ctx.createLinearGradient(0, y0, 0, y1);
  for (const [offset, color] of stops) fill.addColorStop(offset, color);
  return fill;
}

function paintGraphic(ctx, node, env) {
  const { w, h, graphic } = node;
  const prep = prepared(env, node, prepareGraphic);
  ctx.scale(w / graphic.w, h / graphic.h);
  // An SVG clips to its own box: a value below the axis, or a label too long, stops at the edge.
  ctx.beginPath();
  ctx.rect(0, 0, graphic.w, graphic.h);
  ctx.clip();
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'miter';
  ctx.miterLimit = 4;
  ctx.textRendering = 'optimizeLegibility'; // kerning across a space, as SVG text has it (geometricPrecision would also drop hinting)
  graphic.items.forEach((it, i) => GRAPHIC_PAINTERS[it.kind](ctx, it, prep[i]));
}

const PAINTERS = { shape: paintShape, path: paintPath, image: paintImage, text: paintText, table: paintTable, graphic: paintGraphic };

/** Paint one node in its frame: translated, turned about its centre, mirrored, faded and shadowed. */
export function paintNode(ctx, node, env) {
  ctx.save();
  try {
    ctx.translate(node.x + node.w / 2, node.y + node.h / 2);
    if (node.rot) ctx.rotate((node.rot * Math.PI) / 180);
    if (node.sx < 0 || node.sy < 0) ctx.scale(node.sx, node.sy);
    ctx.translate(-node.w / 2, -node.h / 2);
    // Opacity applies to each fill and outline, as PowerPoint applies the
    // export's per-fill and per-line transparency (where the DOM fades the
    // element as one group).
    ctx.globalAlpha *= node.opacity;
    // Shapes cast theirs in paintGeometry, and text through its segments.
    if (node.shadow && (node.kind === 'path' || node.kind === 'image')) applyShadow(ctx, node.shadow);
    PAINTERS[node.kind](ctx, node, env);
  } finally {
    ctx.restore();
  }
}

/** Paint a whole scene (background, then nodes in z-order) in slide px; one with no background, over nothing. */
export function paintSlide(ctx, scene, env) {
  ctx.save();
  try {
    if (scene.background == null) ctx.clearRect(0, 0, scene.w, scene.h);
    else {
      ctx.fillStyle = scene.background;
      ctx.fillRect(0, 0, scene.w, scene.h);
    }
    for (const node of scene.nodes) paintNode(ctx, node, env);
  } finally {
    ctx.restore();
  }
}
