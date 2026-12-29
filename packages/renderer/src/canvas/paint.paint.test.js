// Pixel probes for the K1 painter (the `chromium` project): scenes from
// buildScene, painted at 1/4 scale onto a real canvas, sampled in slide px.
import { describe, it, expect, beforeAll } from 'vitest';
import { buildScene } from './scene.js';
import { paintSlide, createPaintEnv, canvasFont, paintsAs } from './paint.js';
import { resolveTextFamily } from '../vendor/officeview/drawing/text-layout.ts';
import { pixelAt, near } from '../../../../tests/helpers/pixels.js';
import { SHADOW_OPACITY, FONT_SANS } from '@stagecraft/core/lib/elements.js';
import { TABLE_PLACEHOLDER, TABLE_STYLE } from '@stagecraft/core/lib/tableData.js';

const SCALE = 0.25;
const scene = (elements, extra = {}) => buildScene({ layout: 'blank', elements, ...extra });

function paint(sc, env = createPaintEnv()) {
  const canvas = document.createElement('canvas');
  canvas.width = sc.w * SCALE;
  canvas.height = sc.h * SCALE;
  const ctx = canvas.getContext('2d');
  ctx.scale(SCALE, SCALE);
  paintSlide(ctx, sc, env);
  return (x, y) => pixelAt(ctx, SCALE, x, y);
}
const WHITE = [255, 255, 255];
const RED = [255, 0, 0];
const BLUE = [0, 0, 255];
const box = { x: 400, y: 200, w: 800, h: 400 }; // centre (800, 400)
// A black shadow at the shared softness over white: 255 × (1 − SHADOW_OPACITY).
const SHADOW_GREY = Array(3).fill(Math.round(255 * (1 - SHADOW_OPACITY)));

describe('background and shapes', () => {
  it('fills the slide background (blank bgColor)', () => {
    expect(near(paint(scene([], { bgColor: '#336699' }))(10, 10), [0x33, 0x66, 0x99])).toBe(true);
  });

  it('fills a rect, and leaves the slide outside it', () => {
    const at = paint(scene([{ id: 'r', type: 'rect', ...box, fill: '#ff0000' }]));
    expect(near(at(800, 400), RED)).toBe(true);
    expect(near(at(300, 400), WHITE)).toBe(true);
  });

  it('draws preset geometry: a star covers its centre, not the gap between its lower points', () => {
    const at = paint(scene([{ id: 's', type: 'star', x: 400, y: 100, w: 800, h: 800, fill: '#ff0000' }]));
    expect(near(at(800, 520), RED)).toBe(true);
    expect(near(at(800, 880), WHITE)).toBe(true);
  });

  it('rounds the corners of a "rounded" box, and keeps a "rect" sharp', () => {
    const rounded = paint(scene([{ id: 'a', type: 'rounded', ...box, fill: '#ff0000' }]));
    expect(near(rounded(box.x + 3, box.y + 3), WHITE)).toBe(true);
    expect(near(rounded(800, 400), RED)).toBe(true);
    const sharp = paint(scene([{ id: 'b', type: 'rect', ...box, fill: '#ff0000' }]));
    expect(near(sharp(box.x + 6, box.y + 6), RED)).toBe(true);
  });

  it('runs a gradient the CSS way: 90° goes left → right', () => {
    const at = paint(scene([{ id: 'g', type: 'rect', ...box, fill: '#ff0000', gradient: { from: '#000000', to: '#ffffff', angle: 90 } }]));
    const left = at(box.x + 10, 400)[0], mid = at(800, 400)[0], right = at(box.x + box.w - 10, 400)[0];
    expect(left).toBeLessThan(30);
    expect(right).toBeGreaterThan(225);
    expect(Math.abs(mid - 128)).toBeLessThan(25);
  });

  it('draws an outline centred on the edge, and dashes it', () => {
    const solid = paint(scene([{ id: 'o', type: 'rect', ...box, fill: '#ff0000', stroke: '#0000ff', strokeWidth: 16 }]));
    expect(near(solid(box.x, 400), BLUE)).toBe(true); // on the edge
    expect(near(solid(box.x - 4, 400), BLUE)).toBe(true); // half the width outside it
    const dashed = paint(scene([{ id: 'd', type: 'rect', ...box, fill: '#ffffff', stroke: '#0000ff', strokeWidth: 16, strokeDash: 'dashed' }]));
    const edge = Array.from({ length: 80 }, (_, i) => near(dashed(box.x + 40 + i * 8, box.y), BLUE));
    expect(edge.some(Boolean) && edge.some((b) => !b)).toBe(true); // dashes and gaps along the top edge
  });

  it('draws a line as a filled bar', () => {
    const at = paint(scene([{ id: 'l', type: 'line', x: 400, y: 500, w: 800, h: 16, fill: '#0000ff' }]));
    expect(near(at(800, 508), BLUE)).toBe(true);
    expect(near(at(800, 540), WHITE)).toBe(true);
  });
});

describe('a translucent colour', () => {
  const half = 'rgba(255, 0, 0, 0.5)', PINK = [255, 128, 128];
  it('lets the slide through a fill, an outline and a pen stroke', () => {
    const seen = paint(scene([
      { id: 'f', type: 'rect', x: 0, y: 0, w: 400, h: 400, fill: half },
      { id: 'o', type: 'rect', x: 800, y: 200, w: 400, h: 400, fill: 'transparent', stroke: half, strokeWidth: 80 },
      { id: 'p', type: 'path', x: 1400, y: 200, w: 400, h: 400, points: [[0, 0.5], [1, 0.5]], stroke: half, strokeWidth: 80 },
    ]));
    for (const [x, y] of [[200, 200], [800, 400], [1600, 400]]) expect(near(seen(x, y), PINK), `${x},${y}: ${seen(x, y)}`).toBe(true);
  });
  it('lets the slide through text', () => {
    const seen = paint(scene([{ id: 't', type: 'text', x: 0, y: 0, w: 1900, h: 600, fontSize: 500, bold: true, content: '███', color: half }]));
    expect(near(seen(300, 300), PINK), String(seen(300, 300))).toBe(true);
  });
});

describe('pen paths, opacity, orientation, shadows', () => {
  it('strokes a pen path through its 0..1 points', () => {
    const at = paint(scene([{ id: 'p', type: 'path', ...box, points: [[0, 0], [1, 1]], stroke: '#0000ff', strokeWidth: 16 }]));
    expect(near(at(800, 400), BLUE)).toBe(true); // the diagonal's midpoint
    expect(near(at(1100, 250), WHITE)).toBe(true); // off it
  });

  it('applies opacity', () => {
    expect(near(paint(scene([{ id: 'r', type: 'rect', ...box, fill: '#ff0000', opacity: 50 }]))(800, 400), [255, 128, 128], 4)).toBe(true);
  });

  it('rotates about the centre', () => {
    // An 800×100 bar turned 90° covers (800, 100) and leaves (500, 400).
    const at = paint(scene([{ id: 'r', type: 'rect', x: 400, y: 350, w: 800, h: 100, fill: '#ff0000', rot: 90 }]));
    expect(near(at(800, 100), RED)).toBe(true);
    expect(near(at(500, 400), WHITE)).toBe(true);
  });

  it('mirrors a flipped shape: a right arrow flipped H points left', () => {
    // rightArrow (800×400) is a mid-height tail band to x = 600, then a full-height head tapering to the tip.
    // 60 px from the top the head spans local x 600–660; the tail band isn't there.
    const arrow = (flipH) => paint(scene([{ id: 'a', type: 'arrow', ...box, fill: '#ff0000', flipH }]));
    const y = box.y + 60;
    expect(near(arrow(false)(box.x + 630, y), RED)).toBe(true);
    expect(near(arrow(false)(box.x + 170, y), WHITE)).toBe(true);
    expect(near(arrow(true)(box.x + 170, y), RED)).toBe(true); // mirrored: local 630 ↔ 170
    expect(near(arrow(true)(box.x + 630, y), WHITE)).toBe(true);
  });

  it('casts one shadow from the whole silhouette: an outline\'s shadow never darkens its own fill', () => {
    const at = paint(scene([{ id: 's', type: 'rect', ...box, fill: '#ff0000', stroke: '#0000ff', strokeWidth: 8, shadow: { color: '#000000', blur: 0, x: 0, y: 40 } }]));
    expect(near(at(800, box.y + 20), RED)).toBe(true); // just inside the top outline, where its shadow would fall
    expect(near(at(800, box.y + box.h + 30), SHADOW_GREY, 4)).toBe(true); // the shadow below the shape, at exactly its strength
  });

  it('shadows a pen stroke, a picture or text too, at the same strength', () => {
    const at = paint(scene([{ id: 'p', type: 'path', x: 400, y: 400, w: 800, h: 0, points: [[0, 0], [1, 0]], stroke: '#000000', strokeWidth: 16, shadow: { color: '#000000', blur: 0, x: 0, y: 60 } }]));
    expect(near(at(800, 460), SHADOW_GREY, 4)).toBe(true);
    expect(near(at(800, 520), WHITE)).toBe(true);
  });

  it('shadows text at the same strength, offset through the frame (officeview clears an unstyled run\'s shadow)', () => {
    const at = paint(scene([{ id: 't', type: 'text', ...box, content: 'MMMM', color: '#000000', fontSize: 160, valign: 'top', shadow: { color: '#000000', blur: 0, x: 0, y: 300 } }]));
    const xs = Array.from({ length: 50 }, (_, i) => box.x + i * 8), ys = Array.from({ length: 15 }, (_, i) => box.y + 320 + i * 8);
    const shadowed = xs.flatMap((x) => ys.map((y) => at(x, y))).filter((px) => near(px, SHADOW_GREY, 4));
    expect(shadowed.length).toBeGreaterThan(20); // the glyphs' shadow, 300 px below them
  });

  it('casts the drop shadow in the element\'s own frame (it turns with the rotation)', () => {
    const shadow = { color: '#000000', blur: 0, x: 60, y: 0 };
    const flat = paint(scene([{ id: 's', type: 'rect', ...box, fill: '#ff0000', shadow }]));
    expect(near(flat(box.x + box.w + 30, 400), SHADOW_GREY, 4)).toBe(true); // shadow to the right, at exactly its strength
    expect(near(flat(800, box.y - 30), WHITE)).toBe(true);
    // Turned 90°, the local +x offset points down the slide.
    const turned = paint(scene([{ id: 's', type: 'rect', x: 600, y: 200, w: 400, h: 400, fill: '#ff0000', shadow, rot: 90 }]));
    expect(near(turned(800, 630), SHADOW_GREY, 4)).toBe(true);
    expect(near(turned(1030, 400), WHITE)).toBe(true);
  });
});

describe('images', () => {
  // A 200×100 source in four 50-px vertical stripes: red, green, blue, black.
  const STRIPES = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [0, 0, 0]];
  let env;
  const SRC = 'data:stripes';
  beforeAll(async () => {
    const c = document.createElement('canvas');
    c.width = 200;
    c.height = 100;
    const g = c.getContext('2d');
    STRIPES.forEach(([r, gr, b], i) => { g.fillStyle = `rgb(${r},${gr},${b})`; g.fillRect(i * 50, 0, 50, 100); });
    env = createPaintEnv();
    env.images.set(SRC, await createImageBitmap(c));
  });
  // A 400×400 box at (600, 200): sample its four quarter-columns at mid-height, and its top band.
  const img = (fit) => paint(scene([{ id: 'i', type: 'image', x: 600, y: 200, w: 400, h: 400, src: SRC, fit }]), env);
  const columns = (at, y = 400) => [650, 750, 850, 950].map((x) => at(x, y));

  it('stretch distorts the whole picture into the box', () => {
    columns(img('stretch')).forEach((px, i) => expect(near(px, STRIPES[i])).toBe(true));
  });

  it('cover (Fill) crops the middle to fill the box', () => {
    const [a, b, c, d] = columns(img('cover'));
    [a, b].forEach((px) => expect(near(px, STRIPES[1])).toBe(true));
    [c, d].forEach((px) => expect(near(px, STRIPES[2])).toBe(true));
  });

  it('contain (Fit) letterboxes the whole picture', () => {
    const at = img('contain');
    columns(at).forEach((px, i) => expect(near(px, STRIPES[i])).toBe(true));
    expect(near(at(800, 220), WHITE)).toBe(true); // above the 400×200 picture
  });

  it('draws the placeholder for a missing or undecodable picture, and nothing while one decodes', () => {
    const PLACEHOLDER = [0xec, 0xea, 0xe4];
    const picture = { id: 'i', type: 'image', x: 600, y: 200, w: 400, h: 400 };
    expect(near(paint(scene([picture]))(610, 210), PLACEHOLDER)).toBe(true);
    const failed = createPaintEnv();
    failed.images.set('data:bad', false);
    expect(near(paint(scene([{ ...picture, src: 'data:bad' }]), failed)(610, 210), PLACEHOLDER)).toBe(true);
    expect(near(paint(scene([{ ...picture, src: 'data:not-loaded' }]))(610, 210), [255, 255, 255])).toBe(true);
  });
});

describe('text', () => {
  const ink = (at, xs, ys) => xs.some((x) => ys.some((y) => at(x, y)[0] < 128));
  const range = (a, b, step = 8) => Array.from({ length: Math.ceil((b - a) / step) }, (_, i) => a + i * step);

  it('paints the text inside its box, aligned and anchored', () => {
    const text = { id: 't', type: 'text', ...box, content: 'MMMM', color: '#000000', fontSize: 80 };
    const topLeft = paint(scene([{ ...text, align: 'left', valign: 'top' }]));
    expect(ink(topLeft, range(box.x, box.x + 200), range(box.y, box.y + 100))).toBe(true);
    expect(ink(topLeft, range(box.x + 500, box.x + box.w), range(box.y + 200, box.y + box.h))).toBe(false);
    const bottomRight = paint(scene([{ ...text, align: 'right', valign: 'bottom' }]));
    expect(ink(bottomRight, range(box.x + 600, box.x + box.w), range(box.y + 300, box.y + box.h))).toBe(true);
    expect(ink(bottomRight, range(box.x, box.x + 200), range(box.y, box.y + 200))).toBe(false);
  });

  it('sets every line on the baseline the page sets it on, at any line height, size, font and anchor', () => {
    // The foot of the capital Hs painted, against the foot of an empty inline block, which stands on the baseline.
    const pageBaseline = (family, size, lineHeight) => {
      const line = document.createElement('div');
      line.style.cssText = `position:absolute;left:0;top:0;white-space:nowrap;font:400 ${size}px/${lineHeight} ${canvasFont(family)}`;
      line.innerHTML = 'H<span style="display:inline-block;width:1px;height:0"></span>';
      document.body.append(line);
      const at = line.lastChild.getBoundingClientRect().bottom - line.getBoundingClientRect().top;
      line.remove();
      return at;
    };
    const canvas = Object.assign(document.createElement('canvas'), { width: 400, height: 700 });
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const feet = (el) => {
      paintSlide(ctx, scene([el]), createPaintEnv());
      const { data } = ctx.getImageData(0, 0, 400, 700);
      const inked = (y) => { for (let x = 0; x < 400; x += 1) if (data[(y * 400 + x) * 4] < 128) return true; return false; };
      return Array.from({ length: 699 }, (_, y) => y).filter((y) => inked(y) && !inked(y + 1)).map((y) => y + 1);
    };
    for (const fontFamily of ['Inter', 'JetBrains Mono', 'Arial', 'Georgia']) for (const fontSize of [40, 140]) for (const lineHeight of [1, 1.2, 1.5]) {
      const baseline = 20 + pageBaseline(fontFamily, fontSize, lineHeight), advance = fontSize * lineHeight;
      const el = { id: 't', type: 'text', x: 10, y: 20, w: 380, h: advance * 2, content: 'H\nH', fontFamily, fontSize, lineSpacing: lineHeight, color: '#000000' };
      for (const valign of ['top', 'bottom']) {
        const got = feet({ ...el, valign });
        expect(got, `${fontFamily} ${fontSize}/${lineHeight} ${valign}`).toHaveLength(2);
        expect(Math.abs(got[0] - baseline), `${fontFamily} ${fontSize}/${lineHeight} ${valign}`).toBeLessThanOrEqual(1);
        expect(Math.abs(got[1] - baseline - advance)).toBeLessThanOrEqual(1);
      }
    }
  });

  it('underlines each line of underlined text, as wide as its words', () => {
    const el = { id: 't', type: 'text', x: 200, y: 200, w: 1200, h: 480, content: 'HHHH\nHH', fontSize: 200, lineSpacing: 1.2, color: '#ff0000' };
    const canvas = Object.assign(document.createElement('canvas'), { width: 1920, height: 1080 });
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    // The rows inked in the gap between the first two letters, where only an underline can be.
    const run = (extra) => {
      paintSlide(ctx, scene([{ ...el, ...extra }]), createPaintEnv());
      const { data } = ctx.getImageData(0, 0, 1920, 1080);
      const red = (x, y) => data[(y * 1920 + x) * 4 + 1] < 128;
      const rows = Array.from({ length: 1080 }, (_, y) => y).filter((y) => { for (let x = 210; x < 480; x += 1) if (!red(x, y)) return false; return true; });
      const width = (y) => { let last = 0; for (let x = 0; x < 1920; x += 1) if (red(x, y)) last = x; return last - 200; };
      return { rows, width };
    };
    expect(run({}).rows).toEqual([]);
    const { rows, width } = run({ underline: true });
    const first = rows.filter((y) => y < 440), second = rows.filter((y) => y >= 440);
    expect(first.length).toBeGreaterThan(4);
    expect(second.length).toBe(first.length);
    expect(second[0] - first[0]).toBe(240);
    expect(Math.abs(width(first[1]) - 2 * width(second[1]))).toBeLessThan(20);
  });

  it('draws nothing for an empty text box or a zero-width pen stroke (and prepares nothing to)', () => {
    const env = createPaintEnv();
    const sc = scene([
      { id: 't', type: 'text', ...box, content: '', color: '#000000' },
      { id: 'p', type: 'path', ...box, points: [[0, 0], [1, 1]], stroke: '#0000ff', strokeWidth: 0 },
    ]);
    expect(near(paint(sc, env)(800, 400), WHITE)).toBe(true);
    sc.nodes.forEach((n) => expect(env.prepared.has(n)).toBe(false));
  });

  it('prepares each node once, so a repaint lays nothing out again', () => {
    const env = createPaintEnv();
    const sc = scene([{ id: 't', type: 'text', ...box, content: 'Hello', color: '#000000' }, { id: 's', type: 'star', ...box, fill: '#ff0000' }]);
    paint(sc, env);
    const first = sc.nodes.map((n) => ({ ...env.prepared.get(n) }));
    paint(sc, env);
    sc.nodes.forEach((n, i) => {
      expect(env.prepared.get(n).layout ?? null).toBe(first[i].layout ?? null);
      expect(env.prepared.get(n).geometry ?? null).toBe(first[i].geometry ?? null);
    });
    expect(first[0].layout).toBeTruthy();
    expect(first[1].geometry).toBeTruthy();
  });

  it('sets a text box with no family in the app sans (as its asset gate loads it), not officeview\'s Calibri default', () => {
    const env = createPaintEnv();
    const sc = scene([{ id: 't', type: 'text', ...box, content: 'Hello', color: '#000000' }]);
    paint(sc, env);
    const [run] = env.prepared.get(sc.nodes[0]).body.paragraphs[0].runs;
    expect(canvasFont(resolveTextFamily(run))).toBe(FONT_SANS);
  });

  it('keeps a blank line at the box\'s size: "A\\n\\nB" is three equal lines', () => {
    const env = createPaintEnv();
    const sc = scene([{ id: 't', type: 'text', ...box, content: 'A\n\nB', color: '#000000', fontSize: 80 }]);
    paint(sc, env);
    const [a, blank, b] = env.prepared.get(sc.nodes[0]).layout.lines.map((l) => l.baseline);
    expect(blank - a).toBeCloseTo(96, 0); // 80 px × 1.2
    expect(b - blank).toBeCloseTo(96, 0);
  });

  it('measures each word once across text boxes: another box with the same words lays out from the cache', () => {
    const env = createPaintEnv();
    paint(scene([{ id: 'a', type: 'text', ...box, content: 'Revenue grew again', color: '#000000' }]), env);
    const { misses } = env.measures.stats();
    expect(misses).toBeGreaterThan(0);
    paint(scene([{ id: 'b', type: 'text', ...box, w: 500, content: 'Revenue grew again', color: '#000000' }]), env);
    expect(env.measures.stats()).toMatchObject({ misses });
    expect(env.measures.stats().hits).toBeGreaterThan(0);
  });

  it('measures afresh at a new font epoch (metrics taken with the fallback face are dropped)', () => {
    const env = createPaintEnv();
    const sc = scene([{ id: 't', type: 'text', ...box, content: 'Hello', color: '#000000' }]);
    paint(sc, env);
    const { misses } = env.measures.stats();
    env.fontEpoch += 1;
    paint(sc, env);
    expect(env.measures.stats()).toMatchObject({ misses: misses * 2, entries: misses });
  });

  it('lays text out again once fonts arrive (a new font epoch), and only then', () => {
    const env = createPaintEnv();
    const sc = scene([{ id: 't', type: 'text', ...box, content: 'Hello', color: '#000000' }]);
    paint(sc, env);
    const before = env.prepared.get(sc.nodes[0]).layout;
    env.fontEpoch += 1;
    paint(sc, env);
    expect(env.prepared.get(sc.nodes[0]).layout).not.toBe(before);
  });

  it('paints a node said to be another one moved without laying it out again', () => {
    const env = createPaintEnv();
    const at = (x) => scene([{ id: 't', type: 'text', ...box, x, content: 'Hello', color: '#000000' }]);
    const [here, there] = [at(0), at(900)];
    paintsAs(env, there.nodes[0], here.nodes[0]); // not painted yet: nothing to share
    paint(here, env);
    paintsAs(env, there.nodes[0], here.nodes[0]);
    const measured = env.measures.stats();
    paint(there, env);
    expect(env.measures.stats()).toEqual(measured);
    expect(env.prepared.get(there.nodes[0])).toBe(env.prepared.get(here.nodes[0]));
  });
});

describe('a table element', () => {
  const hexRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const table = (over = {}) => ({ id: 't', type: 'table', ...box, columns: ['', ''], rows: [['', '']], ...over });

  it('paints its header band and its body over the slide, whatever the slide colour', () => {
    const at = paint(scene([table()], { bgColor: '#101010' }));
    expect(near(at(600, 300), hexRgb(TABLE_STYLE.headerFill))).toBe(true);
    expect(near(at(1000, 500), hexRgb(TABLE_STYLE.bodyFill))).toBe(true);
    expect(near(at(300, 300), [0x10, 0x10, 0x10])).toBe(true);
  });

  it('keeps a long cell inside its own column', () => {
    const at = paint(scene([table({ columns: ['W'.repeat(300), ''] })]));
    const header = hexRgb(TABLE_STYLE.headerFill);
    const inked = (from, to) => {
      for (let x = from; x < to; x += 2) if (!near(at(x, 300), header)) return true;
      return false;
    };
    expect(inked(box.x + 20, box.x + box.w / 2 - 20)).toBe(true);
    expect(inked(box.x + box.w / 2 + 4, box.x + box.w - 4)).toBe(false);
  });

  it('paints the placeholder for a table whose stored data is malformed', () => {
    const at = paint(scene([table({ rows: [['only one']] })]));
    expect(near(at(box.x + 10, box.y + 10), hexRgb(TABLE_PLACEHOLDER.fill))).toBe(true);
  });
});

describe('rich text', () => {
  const at = { id: 't', type: 'text', x: 200, y: 200, w: 1200, h: 400, color: '#000000', fontSize: 100, valign: 'top', lineSpacing: 1.2 };
  const rich = (paragraphs, extra) => ({ ...at, ...extra, content: paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n'), paragraphs });
  // The box of the pixels near `colour` in the slide, in slide px, or null.
  const inked = (el, colour) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1920; canvas.height = 1080;
    const ctx = canvas.getContext('2d');
    paintSlide(ctx, scene([el]), createPaintEnv());
    const { data } = ctx.getImageData(0, 0, 1920, 1080);
    let left = Infinity, top = Infinity, right = -1, bottom = -1;
    for (let i = 0; i < data.length; i += 4) {
      if (!near([data[i], data[i + 1], data[i + 2]], colour)) continue;
      const x = (i / 4) % 1920, y = Math.floor(i / 4 / 1920);
      left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
    return right < 0 ? null : { left, top, right, bottom, width: right - left, height: bottom - top };
  };

  it('paints each run in its own colour and size, side by side on one line', () => {
    const el = rich([{ runs: [{ text: 'HH', color: '#ff0000' }, { text: 'HH', color: '#0000ff', fontSize: 50 }] }]);
    const red = inked(el, RED), blue = inked(el, BLUE);
    expect(blue.left).toBeGreaterThan(red.right);
    expect(Math.abs(blue.bottom - red.bottom)).toBeLessThanOrEqual(1); // one baseline
    expect(blue.height / red.height).toBeCloseTo(0.5, 1);
  });

  it('lays out unstyled paragraphs just as it does plain text', () => {
    const text = 'Several words that wrap over more than one line of the box\nand another paragraph';
    const plain = { ...at, content: text, color: '#ff0000' };
    const styled = rich(text.split('\n').map((line) => ({ runs: [{ text: line }], spaceAfter: 0 })), { color: '#ff0000' });
    expect(inked(styled, RED)).toEqual(inked(plain, RED));
  });

  it('aligns each paragraph on its own, and spaces them', () => {
    const lines = (props) => rich([{ runs: [{ text: 'H', color: '#ff0000' }] }, { runs: [{ text: 'H', color: '#0000ff' }], ...props }]);
    const red = inked(lines({ align: 'right' }), RED), blue = inked(lines({ align: 'right' }), BLUE);
    expect(red.left).toBeLessThan(230);
    expect(blue.right).toBeGreaterThan(1370);
    expect(blue.top - red.top).toBeCloseTo(120, 0);
    expect(inked(lines({ spaceBefore: 80 }), BLUE).top - red.top).toBeCloseTo(200, 0);
    expect(inked(lines({ lineSpacing: 2.4 }), BLUE).top - red.top).toBeCloseTo(180, 0); // half of the 120 more is above it
  });

  it('underlines and strikes only the runs that say so, in their colour', () => {
    const word = (style) => rich([{ runs: [{ text: 'xx ' }, { text: '..', color: '#ff0000', ...style }] }]);
    const dots = inked(word({}), RED), under = inked(word({ underline: true }), RED), struck = inked(word({ strike: true }), RED);
    expect(under.bottom).toBeGreaterThan(dots.bottom + 4);
    expect(struck.top).toBeLessThan(dots.top - 10);
    expect(Math.abs(under.left - dots.left)).toBeLessThan(20);
    expect(inked(rich([{ runs: [{ text: 'xx', underline: false }, { text: '..', color: '#ff0000' }] }], { underline: true }), RED).bottom).toBe(under.bottom);
  });

  it('paints a highlight behind its run', () => {
    const el = rich([{ runs: [{ text: 'a ' }, { text: ' ', highlight: '#ff0000' }, { text: 'b' }] }]);
    const band = inked(el, RED);
    expect(band.height).toBeGreaterThan(100);
    expect(band.left).toBeGreaterThan(250);
    // As high as its own type, on a line of any height.
    const small = inked(rich([{ runs: [{ text: 'a', fontSize: 200 }, { text: ' ', highlight: '#ff0000' }, { text: 'b' }], lineSpacing: 2 }]), RED);
    expect(Math.abs(small.height - band.height)).toBeLessThanOrEqual(1);
    const raised = inked(rich([{ runs: [{ text: 'a ' }, { text: ' ', highlight: '#ff0000', baseline: 'super' }, { text: 'b' }] }]), RED);
    expect(raised.height / band.height).toBeCloseTo(2 / 3, 1);
  });

  it('raises a superscript and lowers a subscript, smaller, without moving the line', () => {
    const el = (baseline) => rich([{ runs: [{ text: 'H', color: '#ff0000' }, { text: 'H', color: '#0000ff', ...(baseline && { baseline }) }] }]);
    const flat = inked(el(), BLUE), up = inked(el('super'), BLUE), down = inked(el('sub'), BLUE);
    expect(up.bottom).toBeLessThan(flat.bottom - 20);
    expect(down.bottom).toBeGreaterThan(flat.bottom + 10);
    expect(up.height / flat.height).toBeCloseTo(2 / 3, 1);
    expect(inked(el('super'), RED)).toEqual(inked(el(), RED));
  });

  it('sets a bullet before the first line only, in the style of the text after it, with the lines indented', () => {
    const words = 'HHHH HHHH HHHH HHHH HHHH HHHH';
    const el = rich([{ runs: [{ text: words, color: '#ff0000' }], bullet: { kind: 'char', char: 'I' }, indent: 300, hanging: 200 }]);
    const plain = inked(rich([{ runs: [{ text: words, color: '#ff0000' }], indent: 300 }]), RED);
    const all = inked(el, RED);
    expect(plain.left).toBeGreaterThanOrEqual(500);
    expect(all.left).toBeGreaterThanOrEqual(300);
    expect(all.left).toBeLessThan(330);
    expect({ ...all, left: 0, width: 0 }).toEqual({ ...plain, left: 0, width: 0 });
    // Only at the first line's height is there ink left of the text.
    const env = createPaintEnv(), canvas = document.createElement('canvas');
    canvas.width = 1920; canvas.height = 1080;
    const ctx = canvas.getContext('2d');
    paintSlide(ctx, scene([el]), env);
    const { data, width } = ctx.getImageData(200, 320, 290, 280); // beside the second line on
    expect(width).toBe(290);
    expect(data.every((v) => v === 255)).toBe(true);
  });

  it('keeps a bullet beside text that is centred', () => {
    const el = rich([{ runs: [{ text: 'H', color: '#ff0000' }], bullet: { kind: 'char', char: 'H' }, hanging: 200, indent: 200, align: 'center' }]);
    expect(inked(el, RED).width).toBeGreaterThan(200);
    expect(inked(el, RED).width).toBeLessThan(300);
  });
});
