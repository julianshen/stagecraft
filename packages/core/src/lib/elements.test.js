import { describe, it, expect } from 'vitest';
import { snap, SHADOW_OPACITY, dropShadowCss, isRenderableShadow, DEFAULT_GRADIENT, linearGradientCss, isRenderableGradient, expandToGroups, groupElements, ungroupElements, resizeGroup, rotateGroup, createElement, moveElement, resizeElement, updateSlideElements, clampElement, alignElements, distributeElements, autoArrangeElements, elementsInMarquee, rotateElement, reorderElement, duplicateElements, cloneElements, assignElementIds, mergeOverlay, hitBox, snapDrawnBox, pathFromStroke, dashArray, dashType, borderStyle, STROKE_DASHES, lineSpacingOf, textWeightOf, textTypeStyle, SLIDE_W, SLIDE_H, GRID, MIN_SIZE, MIN_LINE_THICKNESS, HIT_MIN } from './elements.js';
import { turnedBounds, fontStack, elementTransform, shadowAngle, opacityOf, FONT_SANS } from './elements.js';

describe('snap', () => {
  it('snaps to the nearest grid multiple', () => {
    expect(snap(0)).toBe(0);
    expect(snap(3)).toBe(0);
    expect(snap(5)).toBe(8);
    expect(snap(20)).toBe(24);
  });
  it('accepts a custom grid', () => {
    expect(snap(13, 10)).toBe(10);
    expect(snap(16, 10)).toBe(20);
  });
});

describe('createElement', () => {
  it('creates a text element centered with default size and content', () => {
    const el = createElement('text', { id: 't1' });
    expect(el).toMatchObject({ id: 't1', type: 'text', content: 'Text' });
    expect(el.w).toBeGreaterThan(0);
    expect(el.h).toBeGreaterThan(0);
    // centered + snapped
    expect(el.x).toBe(snap((SLIDE_W - el.w) / 2));
    expect(el.y).toBe(snap((SLIDE_H - el.h) / 2));
  });
  it('creates a rect element with no content and honors overrides', () => {
    const el = createElement('rect', { id: 'r1', x: 100, y: 200, w: 300, h: 150 });
    expect(el).toEqual({ id: 'r1', type: 'rect', x: 104, y: 200, w: 300, h: 150, fill: '#4f46e5' });
    expect(el).not.toHaveProperty('content');
  });

  it('gives text a default ink `color` (no `fill` — that would be a box fill)', () => {
    const t = createElement('text', { id: 't' });
    expect(t.color).toBe('#15171C');
    expect(t).not.toHaveProperty('fill');
    expect(createElement('text', { id: 't', color: '#abcdef' }).color).toBe('#abcdef');
  });

  it('gives shapes a default fill (matching the render)', () => {
    expect(createElement('triangle', { id: 'g' }).fill).toBe('#4f46e5');
    expect(createElement('rect', { id: 'r', fill: '#abcdef' }).fill).toBe('#abcdef');
  });

  it('creates a line as a thin rule (a comfortable default thickness, wide)', () => {
    const el = createElement('line', { id: 'l' });
    expect(el.type).toBe('line');
    expect(el.w).toBe(320);
    expect(el.h).toBe(8);  // a thin default rule — now an adjustable thickness, not a hard cap
  });

  it('clamps a new element to the slide bounds (a draw/click past the right/bottom edge)', () => {
    // Like every other element op, a created element must stay fully on-slide —
    // moveElement clamps, so creation must too (a draw released off-frame, or a
    // default-size shape clicked near the edge, would otherwise be partly clipped).
    const el = createElement('rect', { id: 'e', x: 1900, y: 1000, w: 320, h: 200 });
    expect(el).toMatchObject({ x: 1600, y: 880, w: 320, h: 200 }); // 1920-320, 1080-200
  });

  it('clamps a default-size element clicked near the edge (no explicit w/h)', () => {
    const el = createElement('rect', { id: 'e', x: 1900, y: 1000 }); // defaults 320×200
    expect(el.x).toBe(1600);
    expect(el.y).toBe(880);
  });

  it('creates an image element carrying its src and no fill', () => {
    const el = createElement('image', { id: 'i1', src: 'data:image/png;base64,AAA' });
    expect(el).toMatchObject({ id: 'i1', type: 'image', src: 'data:image/png;base64,AAA' });
    expect(el).not.toHaveProperty('fill'); // an image isn't filled with a colour
    expect(el).not.toHaveProperty('content');
    expect(el.w).toBeGreaterThan(0);
    expect(el.h).toBeGreaterThan(0);
    expect(el.x).toBe(snap((SLIDE_W - el.w) / 2)); // centered + snapped
  });

  it('defaults an image with no src to an empty string', () => {
    expect(createElement('image', { id: 'i2' }).src).toBe('');
  });

  it('creates a path element carrying its normalized points + a default stroke, no fill', () => {
    const el = createElement('path', { id: 'p1', x: 100, y: 200, w: 200, h: 160, points: [[0, 0], [1, 1]] });
    expect(el).toMatchObject({ id: 'p1', type: 'path', x: 104, y: 200, w: 200, h: 160, points: [[0, 0], [1, 1]], stroke: '#15171C', strokeWidth: 2 });
    expect(el).not.toHaveProperty('fill');    // a freehand stroke is stroked, not filled
    expect(el).not.toHaveProperty('content');
  });
});

describe('mergeOverlay', () => {
  const img = (id) => ({ id, type: 'image', x: 0, y: 0, w: 64, h: 64, src: 'data:image/png;base64,AAA' });
  const txt = (id) => ({ id, type: 'text', x: 0, y: 0, w: 100, h: 40, content: id });

  it('keeps existing images at their original stack position (paint order)', () => {
    // A background image (first) stays behind the new overlay…
    expect(mergeOverlay([img('i1'), txt('old')], [txt('new')])).toEqual([img('i1'), txt('new')]);
    // …and a foreground image (last) stays in front — not forced to the back.
    expect(mergeOverlay([txt('old'), img('i1')], [txt('new')])).toEqual([txt('new'), img('i1')]);
  });

  it('preserves multiple images interleaved with the replaced overlay', () => {
    const out = mergeOverlay([txt('a'), img('i1'), txt('b'), img('i2')], [txt('c'), txt('d')]);
    expect(out).toEqual([txt('c'), img('i1'), txt('d'), img('i2')]); // images hold slots 1 & 3
  });

  it('keeps a foreground image frontmost even when the overlay grows', () => {
    // i1 is the last (frontmost) element; a larger incoming overlay must fill in
    // BEHIND it, not push a new element on top of the user's foreground image.
    const out = mergeOverlay([txt('a'), img('i1')], [txt('b'), txt('c')]);
    expect(out).toEqual([txt('b'), txt('c'), img('i1')]);
  });

  it('paints a new overlay ON TOP of an all-image slide (a lone image is not a deliberate foreground)', () => {
    expect(mergeOverlay([img('i1')], [txt('t')])).toEqual([img('i1'), txt('t')]);          // sole image (from the image button) → text visible on top
    expect(mergeOverlay([img('i1'), img('i2')], [txt('t')])).toEqual([img('i1'), img('i2'), txt('t')]);
  });

  it('drops any image in the incoming array (originals are the source of truth)', () => {
    const out = mergeOverlay([img('i1'), txt('keep')], [img('i2'), txt('t')]);
    expect(out).toEqual([img('i1'), txt('t')]); // i2 dropped; i1 kept at its slot; `keep` replaced by `t`
  });

  it('tolerates missing/empty arrays', () => {
    expect(mergeOverlay(undefined, [txt('a')])).toEqual([txt('a')]);
    expect(mergeOverlay([img('i1')], [])).toEqual([img('i1')]); // clearing keeps images
    expect(mergeOverlay(undefined, undefined)).toEqual([]);
  });

  it('treats a malformed non-array `existing`/`incoming` as empty (no throw)', () => {
    // A malformed deck/MCP write could leave `elements` as {} or a string; the
    // renderer/exporter already coerce that to [], so the merge must too.
    expect(mergeOverlay({}, [txt('a')])).toEqual([txt('a')]);
    expect(mergeOverlay('oops', [txt('a')])).toEqual([txt('a')]);
    expect(mergeOverlay([img('i1')], 'oops')).toEqual([img('i1')]);
  });
});

describe('assignElementIds', () => {
  // A deterministic id generator so the test can assert exact ids.
  const seqGen = () => { let n = 0; return () => `gen-${++n}`; };

  it('assigns a fresh id to every element, overriding any provided id', () => {
    const out = assignElementIds([
      { type: 'text', x: 0, y: 0, w: 100, h: 40, content: 'A' },
      { id: 'llm-supplied', type: 'shape', x: 0, y: 0, w: 50, h: 50 },
    ], seqGen());
    expect(out.map((e) => e.id)).toEqual(['gen-1', 'gen-2']); // unique, ours — not the LLM's
  });

  it('preserves all other fields and does NOT clamp (clamping happens after validation)', () => {
    const [el] = assignElementIds([{ type: 'text', x: 5000, y: 100, w: 200, h: 80, content: 'Hi', bold: true }], seqGen());
    expect(el).toMatchObject({ type: 'text', x: 5000, content: 'Hi', bold: true, id: 'gen-1' }); // x kept raw (not clamped here)
  });

  it('returns an empty array unchanged', () => {
    expect(assignElementIds([], seqGen())).toEqual([]);
  });

  it('passes non-object entries through untouched (no char-indexed spread)', () => {
    const gen = seqGen();
    const out = assignElementIds(['junk', null, { type: 'text', x: 0, y: 0, w: 10, h: 10 }], gen);
    expect(out[0]).toBe('junk');                 // string left as-is, not spread into {0:'j',...}
    expect(out[1]).toBe(null);
    expect(out[2]).toMatchObject({ type: 'text', id: 'gen-1' }); // only the real object got an id
  });
});

describe('moveElement', () => {
  it('moves by a delta, snapping to the grid', () => {
    const el = { id: 'a', type: 'rect', x: 100, y: 100, w: 200, h: 100 };
    expect(moveElement(el, 13, 5)).toMatchObject({ x: 112, y: 104 });
  });
  it('clamps within the slide bounds', () => {
    const el = { id: 'a', type: 'rect', x: 0, y: 0, w: 200, h: 100 };
    expect(moveElement(el, -50, -50)).toMatchObject({ x: 0, y: 0 });
    const moved = moveElement(el, 5000, 5000);
    expect(moved.x).toBe(SLIDE_W - 200);
    expect(moved.y).toBe(SLIDE_H - 100);
  });
  it('does not mutate the input', () => {
    const el = { id: 'a', type: 'rect', x: 100, y: 100, w: 200, h: 100 };
    moveElement(el, 40, 40);
    expect(el.x).toBe(100);
  });
});

describe('resizeElement', () => {
  const el = { id: 'a', type: 'rect', x: 200, y: 200, w: 400, h: 200 };

  it('se handle grows width and height, keeping the top-left anchored', () => {
    const r = resizeElement(el, 'se', 80, 40);
    expect(r).toMatchObject({ x: 200, y: 200, w: 480, h: 240 });
  });
  it('nw handle moves the top-left and shrinks the box', () => {
    const r = resizeElement(el, 'nw', 80, 40);
    expect(r).toMatchObject({ x: 280, y: 240, w: 320, h: 160 });
  });
  it('e handle changes only width', () => {
    expect(resizeElement(el, 'e', -80, 999)).toMatchObject({ x: 200, y: 200, w: 320, h: 200 });
  });
  it('n handle changes only top/height', () => {
    expect(resizeElement(el, 'n', 999, 40)).toMatchObject({ x: 200, y: 240, w: 400, h: 160 });
  });
  it('enforces a minimum size', () => {
    const r = resizeElement(el, 'se', -10000, -10000);
    expect(r.w).toBe(MIN_SIZE);
    expect(r.h).toBe(MIN_SIZE);
  });
  it('keeps the element within the slide bounds', () => {
    const r = resizeElement({ ...el, x: 0, y: 0 }, 'se', 100000, 100000);
    expect(r.x + r.w).toBeLessThanOrEqual(SLIDE_W);
    expect(r.y + r.h).toBeLessThanOrEqual(SLIDE_H);
  });
  it('snaps the resized geometry to the grid', () => {
    const r = resizeElement(el, 'se', 13, 13);
    expect(r.w % GRID).toBe(0);
    expect(r.h % GRID).toBe(0);
  });

  describe('rotate-aware resize', () => {
    // A 90°-rotated box: its local +x axis points screen-DOWN, local +y points
    // screen-LEFT. center = (200,150).
    const rotEl = { id: 'r', type: 'rect', x: 100, y: 100, w: 200, h: 100, rot: 90 };

    it('resizes along the element local axes (e handle grows width on a screen-down drag)', () => {
      // Dragging the e (local-right) handle DOWN by 40 grows local width by 40,
      // and the local-left edge stays fixed in screen space.
      const r = resizeElement(rotEl, 'e', 0, 40);
      expect(r).toMatchObject({ x: 80, y: 120, w: 240, h: 100, rot: 90 });
    });

    it('keeps the anchored (opposite) edge fixed in screen space', () => {
      // Local-left edge midpoint in screen coords = center + Rot(90)·(-w/2,0).
      const before = rotEl, after = resizeElement(rotEl, 'e', 0, 40);
      const leftMidScreen = (b) => {
        const cx = b.x + b.w / 2, cy = b.y + b.h / 2, t = (b.rot * Math.PI) / 180;
        // Rot(t)·(-w/2, 0)
        return [cx + (-b.w / 2) * Math.cos(t), cy + (-b.w / 2) * Math.sin(t)];
      };
      const [bx, by] = leftMidScreen(before), [ax, ay] = leftMidScreen(after);
      expect(ax).toBeCloseTo(bx, 6);
      expect(ay).toBeCloseTo(by, 6);
    });

    it('resizes from a corner handle, anchoring the opposite corner in screen space', () => {
      // grid-aligned size so snapping doesn't shift the unchanged dimension
      const el2 = { id: 'r', type: 'rect', x: 100, y: 100, w: 200, h: 96, rot: 90 };
      const r = resizeElement(el2, 'nw', 0, -40); // local width grows by 40
      expect(r).toMatchObject({ x: 80, y: 80, w: 240, h: 96, rot: 90 });
      // the bottom-right (anchored) corner stays put in screen coords
      const brScreen = (b) => {
        const cx = b.x + b.w / 2, cy = b.y + b.h / 2, t = (b.rot * Math.PI) / 180;
        return [cx + (b.w / 2) * Math.cos(t) - (b.h / 2) * Math.sin(t),
          cy + (b.w / 2) * Math.sin(t) + (b.h / 2) * Math.cos(t)];
      };
      const [bx, by] = brScreen(el2), [ax, ay] = brScreen(r);
      expect(ax).toBeCloseTo(bx, 6);
      expect(ay).toBeCloseTo(by, 6);
    });

    it('leaves an unrotated element on the existing axis-aligned path', () => {
      const r = resizeElement({ ...rotEl, rot: 0 }, 'se', 80, 40);
      expect(r).toMatchObject({ x: 100, y: 100, w: 280, h: 144 }); // snap(140)=144
    });

    it('is a strict no-op for an unknown handle (no edges to move)', () => {
      const odd = { id: 'r', type: 'rect', x: 100.5, y: 100.5, w: 200, h: 100, rot: 90 };
      expect(resizeElement(odd, 'zzz', 50, 50)).toEqual(odd); // not even x/y rounded
    });
  });
});

describe('updateSlideElements', () => {
  const deck = () => ({
    slides: [
      { id: 'a', layout: 'text', elements: [{ id: 'e1', type: 'rect', x: 0, y: 0, w: 10, h: 10 }] },
      { id: 'b', layout: 'kpi' },
    ],
  });

  it('transforms the target slide\'s elements and seeds [] when absent', () => {
    const added = updateSlideElements(deck(), 'b', (els) => [...els, { id: 'n', type: 'text' }]);
    expect(added.slides[1].elements).toEqual([{ id: 'n', type: 'text' }]);
  });

  it('maps existing elements and leaves other slides untouched', () => {
    const next = updateSlideElements(deck(), 'a', (els) => els.map((e) => ({ ...e, x: 99 })));
    expect(next.slides[0].elements[0].x).toBe(99);
    expect(next.slides[1]).toEqual({ id: 'b', layout: 'kpi' });
  });

  it('returns a new deck for a real change, the same deck for a no-op, and tolerates a null deck', () => {
    const d = deck();
    expect(updateSlideElements(d, 'a', (els) => [...els])).not.toBe(d); // new array → new deck (immutable)
    expect(updateSlideElements(d, 'a', (els) => els)).toBe(d);          // same array → same deck (no sync write)
    expect(updateSlideElements(null, 'a', (e) => e)).toBe(null);
  });
});

describe('cloneElements', () => {
  const src = () => [{ id: 'a', type: 'rect', x: 10, y: 20, w: 100, h: 50, fill: '#abc' }, { id: 'b', type: 'text', x: 30, y: 40, w: 60, h: 60, content: 'Hi' }];

  it('clones each source with its supplied id and a uniform offset (relative layout preserved)', () => {
    const out = cloneElements(src(), ['a2', 'b2'], { dx: 16, dy: 16 });
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ id: 'a2', type: 'rect', x: 26, y: 36, w: 100, h: 50, fill: '#abc' });
    expect(out[1]).toMatchObject({ id: 'b2', type: 'text', x: 46, y: 56, content: 'Hi' });
  });

  it('defaults the offset and does not mutate the sources', () => {
    const s = src();
    const out = cloneElements(s, ['a2', 'b2']);
    expect(out[0].x).toBe(10 + GRID * 2); // default offset
    expect(s[0]).toEqual({ id: 'a', type: 'rect', x: 10, y: 20, w: 100, h: 50, fill: '#abc' });
  });

  it('returns an empty array for no sources', () => {
    expect(cloneElements([], [])).toEqual([]);
  });

  it('re-keys a cloned group to a fresh shared id — the copy is its own group, not merged with the source', () => {
    const s = [{ id: 'a', x: 0, y: 0, w: 10, h: 10, groupId: 'g1' }, { id: 'b', x: 0, y: 0, w: 10, h: 10, groupId: 'g1' }, { id: 'c', x: 0, y: 0, w: 10, h: 10 }];
    const out = cloneElements(s, ['a2', 'b2', 'c2']);
    expect(out[0].groupId).toBeTruthy();
    expect(out[0].groupId).toBe(out[1].groupId); // both clones of g1 → ONE new group
    expect(out[0].groupId).not.toBe('g1');        // not fused with the original
    expect('groupId' in out[2]).toBe(false);       // ungrouped clone stays ungrouped
  });

  it('gives two distinct source groups two distinct cloned groups', () => {
    const s = [{ id: 'a', x: 0, y: 0, w: 10, h: 10, groupId: 'g1' }, { id: 'd', x: 0, y: 0, w: 10, h: 10, groupId: 'g2' }];
    const out = cloneElements(s, ['a2', 'd2']);
    expect(out[0].groupId).not.toBe(out[1].groupId);
  });

  it('consumes newIds compactly across a falsy source — no index shift / undefined id', () => {
    // filter(Boolean) yields a compact array whose .map index is the sequential
    // truthy index, and callers size newIds to the truthy/matched count — so a
    // dropped falsy entry never mis-assigns an id.
    const out = cloneElements([{ id: 'a', x: 0, y: 0, w: 1, h: 1 }, null, { id: 'b', x: 0, y: 0, w: 1, h: 1 }], ['a2', 'b2']);
    expect(out.map((e) => e.id)).toEqual(['a2', 'b2']);
  });
});

describe('hitBox (padded click/selection target for thin elements)', () => {
  it('pads a thin element to HIT_MIN in the small dimension, centered', () => {
    const hb = hitBox({ x: 100, y: 200, w: 320, h: 2 }); // a hairline rule
    expect(hb.w).toBe(320);                 // length already ≥ HIT_MIN — unchanged
    expect(hb.h).toBe(HIT_MIN);             // thickness padded up
    expect(hb.y).toBe(200 - (HIT_MIN - 2) / 2); // centered on the real line
    expect(hb.y + hb.h / 2).toBe(201);      // same centre as the 2px line (200..202)
  });

  it('leaves a normal element (≥ HIT_MIN in both dims) unchanged', () => {
    expect(hitBox({ x: 10, y: 20, w: 100, h: 50 })).toEqual({ x: 10, y: 20, w: 100, h: 50 });
    expect(hitBox({ x: 0, y: 0, w: 16, h: 16 })).toEqual({ x: 0, y: 0, w: 16, h: 16 }); // exactly MIN_SIZE → no pad
  });
});

describe('duplicateElements', () => {
  const els = () => [{ id: 'a', x: 10, y: 20, w: 100, h: 50 }, { id: 'b', x: 30, y: 40, w: 60, h: 60 }, { id: 'c', x: 0, y: 0, w: 80, h: 80 }];

  it('appends offset clones with the supplied ids, leaving originals untouched', () => {
    const out = duplicateElements(els(), ['a', 'c'], ['a2', 'c2']);
    expect(out.map((e) => e.id)).toEqual(['a', 'b', 'c', 'a2', 'c2']); // clones appended (on top)
    expect(out[3]).toMatchObject({ id: 'a2', x: 26, y: 36, w: 100, h: 50 }); // +16 offset
    expect(out[4]).toMatchObject({ id: 'c2', x: 16, y: 16, w: 80, h: 80 });
    expect(out[0]).toEqual({ id: 'a', x: 10, y: 20, w: 100, h: 50 }); // original unchanged
  });

  it('honors a custom offset', () => {
    const out = duplicateElements(els(), ['b'], ['b2'], { dx: 5, dy: 0 });
    expect(out[3]).toMatchObject({ id: 'b2', x: 35, y: 40 });
  });

  it('clones in array order (id mapping independent of the ids-array order)', () => {
    const out = duplicateElements(els(), ['c', 'a'], ['first', 'second']);
    expect(out[3].id).toBe('first');  // 'a' comes first in the array → gets newIds[0]
    expect(out[3].x).toBe(26);        // a.x + 16
    expect(out[4].id).toBe('second'); // 'c' → newIds[1]
  });

  it('returns the same array reference when nothing matches (no-op)', () => {
    const arr = els();
    expect(duplicateElements(arr, ['zzz'], ['z2'])).toBe(arr);
    expect(duplicateElements(arr, [], [])).toBe(arr);
  });
});

describe('reorderElement (z-order)', () => {
  const els = () => [{ id: 'a' }, { id: 'b' }, { id: 'c' }]; // paint order: a bottom … c top

  it('brings an element to the front (end of the array = painted last)', () => {
    expect(reorderElement(els(), 'a', 'front').map((e) => e.id)).toEqual(['b', 'c', 'a']);
  });
  it('sends an element to the back (start of the array = painted first)', () => {
    expect(reorderElement(els(), 'c', 'back').map((e) => e.id)).toEqual(['c', 'a', 'b']);
  });
  it('is a no-op (same reference) when already at the target end', () => {
    const arr = els();
    expect(reorderElement(arr, 'c', 'front')).toBe(arr); // already top
    expect(reorderElement(arr, 'a', 'back')).toBe(arr);  // already bottom
  });
  it('returns the input unchanged for an unknown id or op', () => {
    const arr = els();
    expect(reorderElement(arr, 'zzz', 'front')).toBe(arr);
    expect(reorderElement(arr, 'b', 'sideways')).toBe(arr);
  });
  it('does not mutate the input array', () => {
    const arr = els();
    reorderElement(arr, 'a', 'front');
    expect(arr.map((e) => e.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('element edge cases (defaults & fallbacks)', () => {
  it('createElement falls back to rect defaults for an unknown type', () => {
    const el = createElement('squiggle', { id: 'z' });
    expect(el.type).toBe('squiggle');
    expect(el).not.toHaveProperty('content');
    expect(el.w).toBeGreaterThan(0);
  });

  it('createElement honors an explicit content override', () => {
    expect(createElement('text', { id: 't', content: 'Hi' }).content).toBe('Hi');
  });

  it('resizeElement with an unknown handle moves no edges (only snaps)', () => {
    const el = { id: 'a', type: 'rect', x: 96, y: 96, w: 200, h: 96 }; // already grid-aligned
    expect(resizeElement(el, 'zzz', 50, 50)).toMatchObject({ x: 96, y: 96, w: 200, h: 96 });
  });
});

describe('resizeElement anchor + clampElement', () => {
  it('preserves the opposite edge on an off-grid left resize', () => {
    const el = { id: 'a', type: 'rect', x: 200, y: 200, w: 400, h: 200 }; // right = 600
    const r = resizeElement(el, 'w', 5, 0);
    expect(r.x + r.w).toBe(600); // right edge unchanged despite snapping x
    expect(r.x % GRID).toBe(0);
  });

  it('preserves the bottom edge on an off-grid top resize', () => {
    const el = { id: 'a', type: 'rect', x: 0, y: 200, w: 400, h: 400 }; // bottom = 600
    const r = resizeElement(el, 'n', 0, 5);
    expect(r.y + r.h).toBe(600);
  });

  it('anchors the right edge when a left resize hits min size', () => {
    const el = { id: 'a', type: 'rect', x: 200, y: 200, w: 400, h: 200 }; // right = 600
    const r = resizeElement(el, 'w', 100000, 0);
    expect(r.w).toBe(MIN_SIZE);
    expect(r.x).toBe(600 - MIN_SIZE);
  });

  it('anchors the bottom edge when a top resize hits min size', () => {
    const el = { id: 'a', type: 'rect', x: 0, y: 200, w: 400, h: 400 }; // bottom = 600
    const r = resizeElement(el, 'n', 0, 100000);
    expect(r.h).toBe(MIN_SIZE);
    expect(r.y).toBe(600 - MIN_SIZE);
  });

  it('anchors the right edge when a left resize is pushed past the slide edge', () => {
    const el = { id: 'a', type: 'rect', x: 200, y: 0, w: 400, h: 100 }; // right = 600
    const r = resizeElement(el, 'w', -100000, 0);
    expect(r.x).toBe(0);
    expect(r.x + r.w).toBe(600); // right edge stays anchored, not drifted to the slide edge
  });
});

describe('clampElement', () => {
  it('clamps position and size to the slide bounds and min size', () => {
    const el = { id: 'a', type: 'rect', x: -500, y: -10, w: 5000, h: 5 };
    const c = clampElement(el);
    expect(c.x).toBe(0);
    expect(c.y).toBe(0);
    expect(c.w).toBe(SLIDE_W);
    expect(c.h).toBe(MIN_SIZE);
  });

  it('keeps an in-bounds element unchanged and does not snap', () => {
    const el = { id: 'a', type: 'rect', x: 101, y: 99, w: 300, h: 150 };
    expect(clampElement(el)).toMatchObject({ x: 101, y: 99, w: 300, h: 150 });
  });

  it('treats a line height as a real adjustable thickness, floored at MIN_LINE_THICKNESS', () => {
    // A larger thickness is kept as-is (the model == the visual == the export now).
    expect(clampElement({ id: 'l', type: 'line', x: 0, y: 0, w: 320, h: 50 }).h).toBe(50);
    // Below the floor clamps up to MIN_LINE_THICKNESS (lines may go thinner than MIN_SIZE).
    expect(clampElement({ id: 'l', type: 'line', x: 0, y: 0, w: 320, h: 1 }).h).toBe(MIN_LINE_THICKNESS);
    expect(MIN_LINE_THICKNESS).toBeLessThan(MIN_SIZE);
    // A huge thickness still clamps to the slide bounds; width keeps the normal min.
    expect(clampElement({ id: 'l', type: 'line', x: 0, y: 0, w: 8, h: 99999 }).h).toBe(SLIDE_H);
    expect(clampElement({ id: 'l', type: 'line', x: 0, y: 0, w: 8, h: 8 }).w).toBe(MIN_SIZE);
  });

  it('resizes a line thinner than MIN_SIZE (down to MIN_LINE_THICKNESS) while width keeps MIN_SIZE', () => {
    const line = { id: 'l', type: 'line', x: 0, y: 0, w: 320, h: 24 };
    // Drag the bottom edge up past MIN_SIZE — a line may become a hairline.
    expect(resizeElement(line, 's', 0, -100).h).toBe(MIN_LINE_THICKNESS);
    // Drag the right edge in — width still floors at MIN_SIZE, not the line floor.
    expect(resizeElement(line, 'e', -1000, 0).w).toBe(MIN_SIZE);
    // A non-line shape's height keeps the normal MIN_SIZE floor.
    expect(resizeElement({ id: 'r', type: 'rect', x: 0, y: 0, w: 100, h: 100 }, 's', 0, -1000).h).toBe(MIN_SIZE);
  });

  it('thins a ROTATED line down to MIN_LINE_THICKNESS (the rotated-resize path, the original caveat)', () => {
    const line = { id: 'l', type: 'line', x: 100, y: 100, w: 320, h: 24, rot: 30 };
    // Drag a height edge hard inward — the rotated resize floors thickness at the line min,
    // so a rotated rule's handles track its real (now-thin) visual instead of a phantom box.
    expect(resizeElement(line, 's', 0, -1000).h).toBe(MIN_LINE_THICKNESS);
  });

  it('clamps opacity to 0-100 and normalizes rotation to 0-360', () => {
    expect(clampElement({ x: 0, y: 0, w: 100, h: 100, opacity: 500 }).opacity).toBe(100);
    expect(clampElement({ x: 0, y: 0, w: 100, h: 100, opacity: -20 }).opacity).toBe(0);
    expect(clampElement({ x: 0, y: 0, w: 100, h: 100, rot: 450 }).rot).toBe(90);
    expect(clampElement({ x: 0, y: 0, w: 100, h: 100, rot: -90 }).rot).toBe(270);
  });

  it('coerces non-numeric opacity/rot to safe defaults (no NaN)', () => {
    const c = clampElement({ x: 0, y: 0, w: 100, h: 100, opacity: 'oops', rot: 'spin' });
    expect(c.opacity).toBe(100);
    expect(c.rot).toBe(0);
  });
});

describe('alignElements', () => {
  const els = () => [
    { id: 'a', type: 'rect', x: 100, y: 100, w: 200, h: 100 }, // right=300, bottom=200
    { id: 'b', type: 'rect', x: 500, y: 300, w: 100, h: 80 },  // right=600, bottom=380
  ];

  it('returns the input unchanged for fewer than two elements', () => {
    const one = [{ id: 'a', x: 0, y: 0, w: 10, h: 10 }];
    expect(alignElements(one, 'left')).toBe(one);
    expect(alignElements([], 'left')).toEqual([]);
  });

  it('aligns left edges to the selection bounding box', () => {
    const r = alignElements(els(), 'left');
    expect(r.map(e => e.x)).toEqual([100, 100]);
  });

  it('aligns right edges (x = maxRight - w)', () => {
    const r = alignElements(els(), 'right');
    expect(r.map(e => e.x + e.w)).toEqual([600, 600]);
  });

  it('aligns horizontal centers to the bbox center', () => {
    const r = alignElements(els(), 'hcenter');
    const cx = (100 + 600) / 2; // bbox center x = 350
    expect(r[0].x + r[0].w / 2).toBe(cx);
    expect(r[1].x + r[1].w / 2).toBe(cx);
  });

  it('aligns top, bottom, and vertical middle', () => {
    expect(alignElements(els(), 'top').map(e => e.y)).toEqual([100, 100]);
    expect(alignElements(els(), 'bottom').map(e => e.y + e.h)).toEqual([380, 380]);
    const cy = (100 + 380) / 2; // 240
    const mid = alignElements(els(), 'vmiddle');
    expect(mid[0].y + mid[0].h / 2).toBe(cy);
  });

  it('leaves the cross-axis untouched', () => {
    const r = alignElements(els(), 'left');
    expect(r[1].y).toBe(300); // y unchanged by a left align
  });

  it('rounds fractional center alignment to whole pixels (no subpixel blur)', () => {
    const e = [
      { id: 'a', x: 0, y: 0, w: 100, h: 100 },
      { id: 'b', x: 101, y: 51, w: 100, h: 100 }, // bbox cx=100.5, cy=75.5 → halves are fractional
    ];
    const h = alignElements(e, 'hcenter');
    const v = alignElements(e, 'vmiddle');
    expect(h.every(el => Number.isInteger(el.x))).toBe(true);
    expect(v.every(el => Number.isInteger(el.y))).toBe(true);
  });
});

describe('autoArrangeElements', () => {
  const byId = (arr) => Object.fromEntries(arr.map((e) => [e.id, e]));

  it('returns the input unchanged for fewer than two elements', () => {
    const one = [{ id: 'a', x: 0, y: 0, w: 10, h: 10 }];
    expect(autoArrangeElements(one)).toBe(one);
    expect(autoArrangeElements([])).toEqual([]);
  });

  it('packs two equal elements into one centred row with a GRID*2 gap', () => {
    const els = [
      { id: 'a', x: 0, y: 0, w: 100, h: 100 },
      { id: 'b', x: 300, y: 0, w: 100, h: 100 },
    ]; // bbox 0..400 × 0..100, centroid (200, 50); block 216×100 → x0 = 200-108 = 92
    const r = byId(autoArrangeElements(els));
    expect(r.a).toMatchObject({ x: 92, y: 0 });
    expect(r.b).toMatchObject({ x: 208, y: 0 });
    expect(r.b.x - (r.a.x + r.a.w)).toBe(GRID * 2); // 16px gap
  });

  it('lays four elements into a 2x2 grid centred on the selection', () => {
    const els = [
      { id: 'a', x: 0, y: 0, w: 100, h: 100 },
      { id: 'b', x: 400, y: 0, w: 100, h: 100 },
      { id: 'c', x: 0, y: 400, w: 100, h: 100 },
      { id: 'd', x: 400, y: 400, w: 100, h: 100 },
    ]; // centroid (250,250); block 216×216 → origin (142,142)
    const r = byId(autoArrangeElements(els));
    expect(r.a).toMatchObject({ x: 142, y: 142 });
    expect(r.b).toMatchObject({ x: 258, y: 142 });
    expect(r.c).toMatchObject({ x: 142, y: 258 });
    expect(r.d).toMatchObject({ x: 258, y: 258 });
  });

  it('reads positions into the grid by (y, x), independent of array order', () => {
    const a = { id: 'a', x: 0, y: 0, w: 100, h: 100 };
    const b = { id: 'b', x: 300, y: 0, w: 100, h: 100 };
    const r1 = byId(autoArrangeElements([a, b]));
    const r2 = byId(autoArrangeElements([b, a]));
    expect(r1.a).toEqual(r2.a);
    expect(r1.b).toEqual(r2.b);
  });

  it('uses uniform max-size cells and centres each element within its cell', () => {
    const els = [
      { id: 'a', x: 0, y: 0, w: 100, h: 100 },
      { id: 'b', x: 300, y: 0, w: 200, h: 60 },
    ]; // cellW=200, cellH=100; bbox 0..500 × 0..100, centroid (250,50); block 416×100 → x0=42
    const r = byId(autoArrangeElements(els));
    expect(r.a).toMatchObject({ x: 92, y: 0 });   // 42 + (200-100)/2 centred in wide cell
    expect(r.b).toMatchObject({ x: 258, y: 20 });  // 0 + (100-60)/2 centred in tall cell
  });

  it('only touches x/y, preserving every other element field', () => {
    const els = [
      { id: 'a', type: 'rect', x: 0, y: 0, w: 100, h: 100, rot: 30, fill: '#abc' },
      { id: 'b', type: 'text', x: 300, y: 0, w: 100, h: 100, content: 'hi' },
    ];
    const r = autoArrangeElements(els);
    expect(r[0]).toMatchObject({ type: 'rect', w: 100, h: 100, rot: 30, fill: '#abc' });
    expect(r[1]).toMatchObject({ type: 'text', w: 100, h: 100, content: 'hi' });
  });

  it('keeps the grid on the slide (origin never negative)', () => {
    const els = [
      { id: 'a', x: 0, y: 0, w: 100, h: 100 },
      { id: 'b', x: 0, y: 0, w: 100, h: 100 },
    ]; // centroid (50,50); a centred 216-wide block would start at -58 → clamp to 0
    const r = autoArrangeElements(els);
    expect(Math.min(...r.map((e) => e.x))).toBeGreaterThanOrEqual(0);
    expect(Math.min(...r.map((e) => e.y))).toBeGreaterThanOrEqual(0);
  });
});

describe('distributeElements', () => {
  it('returns the input unchanged for fewer than three elements', () => {
    const two = [{ id: 'a', x: 0, y: 0, w: 10, h: 10 }, { id: 'b', x: 100, y: 0, w: 10, h: 10 }];
    expect(distributeElements(two, 'h')).toBe(two);
    expect(distributeElements([], 'v')).toEqual([]);
  });

  it('equalizes horizontal gaps, holding the outer edges fixed', () => {
    const e = [
      { id: 'a', x: 0, y: 0, w: 100, h: 50 },
      { id: 'b', x: 120, y: 0, w: 100, h: 50 }, // free space = 600-300 = 300, gap = 150
      { id: 'c', x: 500, y: 0, w: 100, h: 50 },
    ];
    const byId = Object.fromEntries(distributeElements(e, 'h').map(x => [x.id, x]));
    expect(byId.a.x).toBe(0);   // first edge unchanged
    expect(byId.b.x).toBe(250); // gap of 150 on each side
    expect(byId.c.x).toBe(500); // last edge unchanged
  });

  it('equalizes vertical gaps', () => {
    const e = [
      { id: 'a', x: 0, y: 0, w: 50, h: 100 },
      { id: 'b', x: 0, y: 120, w: 50, h: 100 },
      { id: 'c', x: 0, y: 500, w: 50, h: 100 },
    ];
    const byId = Object.fromEntries(distributeElements(e, 'v').map(x => [x.id, x]));
    expect(byId.a.y).toBe(0);
    expect(byId.b.y).toBe(250);
    expect(byId.c.y).toBe(500);
  });

  it('sorts by position before distributing and preserves input order', () => {
    const e = [
      { id: 'c', x: 500, y: 0, w: 100, h: 50 },
      { id: 'a', x: 0, y: 0, w: 100, h: 50 },
      { id: 'b', x: 120, y: 0, w: 100, h: 50 },
    ];
    const r = distributeElements(e, 'h');
    expect(r.map(x => x.id)).toEqual(['c', 'a', 'b']); // order preserved
    const byId = Object.fromEntries(r.map(x => [x.id, x]));
    expect([byId.a.x, byId.b.x, byId.c.x]).toEqual([0, 250, 500]);
  });

  it('leaves the cross-axis untouched', () => {
    const e = [
      { id: 'a', x: 0, y: 7, w: 100, h: 50 },
      { id: 'b', x: 120, y: 9, w: 100, h: 50 },
      { id: 'c', x: 500, y: 11, w: 100, h: 50 },
    ];
    expect(distributeElements(e, 'h').map(x => x.y)).toEqual([7, 9, 11]);
  });

  it('uses the true outer far edge when the widest element is not the last', () => {
    // b is widest (far edge 400) but starts before c (far edge 380). The
    // selection bounding box is [0, 400], not [0, 380].
    const e = [
      { id: 'a', x: 0, y: 0, w: 50, h: 50 },   // far edge 50
      { id: 'b', x: 100, y: 0, w: 300, h: 50 }, // far edge 400 (outermost)
      { id: 'c', x: 350, y: 0, w: 30, h: 50 },  // far edge 380, but max x
    ];
    const byId = Object.fromEntries(distributeElements(e, 'h').map(x => [x.id, x]));
    // span 400, sumW 380 → gap 10 each
    expect(byId.a.x).toBe(0);
    expect(byId.b.x).toBe(60);
    expect(byId.c.x).toBe(370);
    expect(byId.c.x + 30).toBe(400); // far edge of the box preserved
  });
});

describe('elementsInMarquee', () => {
  const els = () => [
    { id: 'a', x: 100, y: 100, w: 200, h: 100 }, // 100..300 × 100..200
    { id: 'b', x: 500, y: 100, w: 200, h: 100 }, // 500..700 × 100..200
    { id: 'c', x: 100, y: 400, w: 200, h: 100 }, // 100..300 × 400..500
  ];

  it('returns ids of elements overlapping the rectangle', () => {
    expect(elementsInMarquee(els(), 0, 0, 400, 250)).toEqual(['a']);
  });

  it('selects every element the rectangle overlaps', () => {
    expect(elementsInMarquee(els(), 0, 0, 800, 600)).toEqual(['a', 'b', 'c']);
  });

  it('normalizes a rectangle dragged up-and-left (reversed corners)', () => {
    // Same box as the first case but dragged from bottom-right to top-left.
    expect(elementsInMarquee(els(), 400, 250, 0, 0)).toEqual(['a']);
  });

  it('returns an empty array when nothing overlaps', () => {
    expect(elementsInMarquee(els(), 0, 0, 10, 10)).toEqual([]);
    expect(elementsInMarquee([], 0, 0, 999, 999)).toEqual([]);
  });

  it('treats edge-only contact as non-overlapping (strict)', () => {
    // Rectangle right edge at x=100 exactly touches a's left edge — not a hit.
    expect(elementsInMarquee(els(), 0, 100, 100, 200)).toEqual([]);
  });
});

describe('rotateElement', () => {
  const el = { id: 'a', type: 'rect', x: 0, y: 0, w: 100, h: 100 }; // center (50, 50)

  it('reads 0° when the pointer is directly above the center', () => {
    expect(rotateElement(el, 50, -50).rot).toBe(0);
  });

  it('reads 90° to the right, 180° below, 270° to the left', () => {
    expect(rotateElement(el, 150, 50).rot).toBe(90);
    expect(rotateElement(el, 50, 150).rot).toBe(180);
    expect(rotateElement(el, -50, 50).rot).toBe(270); // normalized, not -90
  });

  it('rounds to whole degrees and leaves the other fields untouched', () => {
    const r = rotateElement(el, 60, -50); // slightly right of straight-up
    expect(Number.isInteger(r.rot)).toBe(true);
    expect({ x: r.x, y: r.y, w: r.w, h: r.h, id: r.id }).toEqual({ x: 0, y: 0, w: 100, h: 100, id: 'a' });
  });
});

describe('snapDrawnBox', () => {
  it('snaps position and size to the grid and floors a dimension to MIN_SIZE', () => {
    // A drawn box carries raw pointer coords; align it to the grid like the
    // move/resize gestures, and don't let a thin sweep make a sub-MIN_SIZE shape.
    expect(snapDrawnBox('rect', { x: 100, y: 60, w: 203, h: 4 })).toEqual({ x: 104, y: 64, w: 200, h: MIN_SIZE });
  });

  it('floors a line\'s height at MIN_LINE_THICKNESS, not MIN_SIZE (its height is a thickness)', () => {
    expect(snapDrawnBox('line', { x: 0, y: 0, w: 320, h: 1 })).toEqual({ x: 0, y: 0, w: 320, h: MIN_LINE_THICKNESS });
  });

  // AC-5.2: with grid 1 (snap-to-grid off) the box stays raw — only integer
  // rounding and the per-type minimums apply.
  it('honors a grid option: grid 1 keeps the raw box (minimums still floor)', () => {
    expect(snapDrawnBox('rect', { x: 101, y: 61, w: 203, h: 4 }, { grid: 1 }))
      .toEqual({ x: 101, y: 61, w: 203, h: MIN_SIZE });
  });
});

describe('createElement grid option (AC-5.2: snap-to-grid off)', () => {
  it('grid 1 keeps a raw off-grid position (default re-snaps to the 8px grid)', () => {
    expect(createElement('rect', { id: 'r', x: 101, y: 203 }).x).toBe(104);       // default: snapped
    const el = createElement('rect', { id: 'r', x: 101, y: 203, grid: 1 });
    expect(el.x).toBe(101);
    expect(el.y).toBe(203);
  });

  it('does not stamp the grid option onto the created element', () => {
    expect(createElement('rect', { id: 'r', x: 101, y: 203, grid: 1 })).not.toHaveProperty('grid');
  });
});

describe('pathFromStroke', () => {
  it('returns the stroke bbox and points normalized 0..1 relative to it', () => {
    // A freehand stroke (absolute slide coords) → a box + points relative to it,
    // so move/resize/rotate (which only touch x/y/w/h) carry the path untouched.
    expect(pathFromStroke([[100, 100], [300, 200], [200, 300]])).toEqual({
      x: 100, y: 100, w: 200, h: 200,
      points: [[0, 0], [1, 0.5], [0.5, 1]],
    });
  });

  it('floors a zero-range axis to MIN_SIZE and collapses that axis to 0', () => {
    // A perfectly horizontal stroke has no height span — floor h so the box isn't
    // degenerate, and map every y to 0 (no divide-by-zero).
    expect(pathFromStroke([[10, 50], [110, 50]])).toEqual({
      x: 10, y: 50, w: 100, h: MIN_SIZE,
      points: [[0, 0], [1, 0]],
    });
  });

  it('returns a safe fallback for an empty or all-malformed stroke (no Infinity, no throw)', () => {
    // An exported helper shouldn't emit Infinity geometry or throw on junk input —
    // filter to finite pairs and fall back when none remain (the pen never feeds
    // this, but the gate would reject an Infinity-positioned element anyway).
    const fallback = { x: 0, y: 0, w: MIN_SIZE, h: MIN_SIZE, points: [] };
    expect(pathFromStroke([])).toEqual(fallback);
    expect(() => pathFromStroke([null, [NaN, 1]])).not.toThrow();
    expect(pathFromStroke([null, [NaN, 1]])).toEqual(fallback);
  });

  it('handles a long stroke without a spread/argument-limit overflow', () => {
    // The pen feeds raw pointermove points — a real stroke is thousands of points.
    // Math.min(...xs) over that throws RangeError; the bbox must fold, not spread.
    const big = Array.from({ length: 200000 }, (_, i) => [i, i * 2]);
    let res;
    expect(() => { res = pathFromStroke(big); }).not.toThrow();
    expect(res).toMatchObject({ x: 0, y: 0, w: 199999, h: 399998 });
    expect(res.points[0]).toEqual([0, 0]);
    expect(res.points[199999]).toEqual([1, 1]); // last point maps to the far corner
  });
});

describe('stroke dash', () => {
  it('lists the dash options solid/dashed/dotted for the inspector (frozen — shared const)', () => {
    expect(STROKE_DASHES).toEqual(['solid', 'dashed', 'dotted']);
    expect(Object.isFrozen(STROKE_DASHES)).toBe(true);
  });
  it('maps a dash style to a dash pattern in px scaled by the stroke width (empty for solid)', () => {
    expect(dashArray('solid', 2)).toEqual([]);
    expect(dashArray(undefined, 2)).toEqual([]);
    expect(dashArray('dashed', 2)).toEqual([6, 4]);  // 3w 2w
    expect(dashArray('dotted', 3)).toEqual([0, 6]);  // round-cap dots, 2w apart
    expect(dashArray('dashed', 0)).toEqual([6, 4]);  // a non-positive width uses the default 2
  });
  it('reads opacity as 0–1: clamped, absent or junk → opaque', () => {
    expect(opacityOf({ opacity: 40 })).toBe(0.4);
    expect(opacityOf({ opacity: 250 })).toBe(1);
    expect(opacityOf({ opacity: -3 })).toBe(0);
    expect(opacityOf({})).toBe(1);
    expect(opacityOf({ opacity: 'half' })).toBe(1);
  });
  it('maps a dash style to a pptxgen line dashType (undefined for solid)', () => {
    expect(dashType('solid')).toBeUndefined();
    expect(dashType(undefined)).toBeUndefined();
    expect(dashType('dashed')).toBe('dash');
    expect(dashType('dotted')).toBe('sysDot');
  });
  it('clamps the CSS border-style to a known keyword (unknown → solid)', () => {
    // A bad border-style invalidates the whole `border` shorthand (the outline
    // vanishes), so an unknown dash (a gate-bypassing write) degrades to solid —
    // matching the export's dashType fallback.
    expect(borderStyle('dashed')).toBe('dashed');
    expect(borderStyle('dotted')).toBe('dotted');
    expect(borderStyle('solid')).toBe('solid');
    expect(borderStyle(undefined)).toBe('solid');
    expect(borderStyle('wavy')).toBe('solid');
  });
});

describe('textTypeStyle', () => {
  it('carries the weight and letter spacing the slide and the typing field draw with', () => {
    expect(textTypeStyle({ weight: 300, letterSpacing: -2 })).toMatchObject({ fontWeight: 300, letterSpacing: -2 });
    expect(textTypeStyle({ bold: true })).toMatchObject({ fontWeight: 700 });
    expect(textTypeStyle({ letterSpacing: 'wide' })).not.toHaveProperty('letterSpacing');
  });
});

describe('textWeightOf', () => {
  it('draws regular at 500 and bold at 700 without a weight', () => {
    expect(textWeightOf({})).toBe(500);
    expect(textWeightOf({ bold: true })).toBe(700);
  });

  it('uses a weight that agrees with the bold choice, so the Bold toggle always shows', () => {
    expect(textWeightOf({ bold: true, weight: 600 })).toBe(600);
    expect(textWeightOf({ bold: false, weight: 400 })).toBe(400);
    expect(textWeightOf({ bold: false, weight: 600 })).toBe(500); // un-bolded: regular, not the bold weight it had
    expect(textWeightOf({ bold: true, weight: 400 })).toBe(700);  // bolded: bold, not the regular weight it had
  });

  it('ignores a weight that is not 100–900 in whole numbers', () => {
    expect(textWeightOf({ bold: true, weight: 1000 })).toBe(700);
    expect(textWeightOf({ weight: 450.5 })).toBe(500);
    expect(textWeightOf({ weight: '300' })).toBe(500);
  });
});

describe('lineSpacingOf', () => {
  it('returns a text element line-spacing multiplier, clamped positive (default 1.2)', () => {
    // Single-sourced default so the canvas (line-height) and export
    // (lineSpacingMultiple) agree; a degenerate value falls back, not overlaps.
    expect(lineSpacingOf({})).toBe(1.2);                  // absent
    expect(lineSpacingOf({ lineSpacing: 1.5 })).toBe(1.5);
    expect(lineSpacingOf({ lineSpacing: 0 })).toBe(1.2);  // 0 would overlap text → default
    expect(lineSpacingOf({ lineSpacing: -1 })).toBe(1.2);
    expect(lineSpacingOf({ lineSpacing: Infinity })).toBe(1.2); // non-finite → default (else a corrupt <a:spcPct val="Infinity"> export)
  });
});

describe('dropShadowCss', () => {
  const alpha = Math.round(SHADOW_OPACITY * 255).toString(16).padStart(2, '0');
  it('builds a drop-shadow filter from a shadow object at the fixed soft opacity', () => {
    // The canvas filter and the export shadow share SHADOW_OPACITY (a soft alpha),
    // appended as an 8-digit hex so the same value reaches both surfaces.
    expect(dropShadowCss({ color: '#112233', blur: 16, x: 4, y: 8 })).toBe(`drop-shadow(4px 8px 16px #112233${alpha})`);
  });
  it('expands a shorthand hex colour first (#abc + alpha would be an invalid 5-digit hex)', () => {
    expect(dropShadowCss({ color: '#abc', blur: 8, x: 0, y: 4 })).toBe(`drop-shadow(0px 4px 8px #aabbcc${alpha})`);
  });
});

describe('isRenderableShadow', () => {
  // The render predicate shared by the canvas and the PPTX export: a shadow is
  // renderable iff every field converts to a valid value. The server write paths
  // (PUT /api/deck, MCP update_slide) bypass the deckUtils gate, so a malformed
  // shadow can persist — both surfaces must skip it rather than emit `NaN`px / a
  // corrupt pptx outer shadow. It is intentionally LOOSER than the gate's
  // `isShadow` (no plain-object / no-extra-keys check): the canvas ignores extra
  // keys, so the export must too, for parity.
  it('accepts a fully-valid shadow', () => {
    expect(isRenderableShadow({ color: '#112233', blur: 16, x: 4, y: 8 })).toBe(true);
  });
  it('accepts a shorthand colour (isHexColor allows it; dropShadowCss/pxHex expand it)', () => {
    expect(isRenderableShadow({ color: '#abc', blur: 8, x: 0, y: 0 })).toBe(true);
  });
  it('accepts extra keys (the canvas renders it, ignoring them — parity over the strict gate)', () => {
    expect(isRenderableShadow({ color: '#000000', blur: 8, x: 0, y: 8, spread: 4 })).toBe(true);
  });
  it('rejects a missing field (an empty object cannot render)', () => {
    expect(isRenderableShadow({})).toBe(false);
  });
  it('rejects a non-finite offset (would emit NaNpx / a corrupt offset)', () => {
    expect(isRenderableShadow({ color: '#000000', blur: 16, x: 'bad', y: 8 })).toBe(false);
  });
  it('rejects a non-hex colour', () => {
    expect(isRenderableShadow({ color: 'nope', blur: 16, x: 0, y: 8 })).toBe(false);
  });
  it('rejects a negative blur (an invalid CSS blur radius / pptx blur)', () => {
    expect(isRenderableShadow({ color: '#000000', blur: -4, x: 0, y: 8 })).toBe(false);
  });
  it('rejects non-object values without throwing', () => {
    for (const v of [null, undefined, 'big', 5, true, [1, 2]]) expect(isRenderableShadow(v)).toBe(false);
  });
});

describe('linearGradientCss', () => {
  it('builds a CSS linear-gradient from a 2-stop gradient', () => {
    expect(linearGradientCss({ from: '#4f46e5', to: '#06b6d4', angle: 135 })).toBe('linear-gradient(135deg, #4f46e5, #06b6d4)');
  });
  it('seeds a frozen { from, to, angle } default', () => {
    expect(DEFAULT_GRADIENT).toEqual({ from: '#4f46e5', to: '#06b6d4', angle: 135 });
    expect(Object.isFrozen(DEFAULT_GRADIENT)).toBe(true);
  });
});

describe('isRenderableGradient', () => {
  // The fill predicate shared by the canvas (real CSS gradient) and the export
  // (a solid midpoint blend — pptxgen has no shape gradient). A gate-bypassing
  // write can persist any JSON; a malformed gradient falls back to the solid
  // `fill` on BOTH surfaces. Looser than the gate's isGradient (allows extras).
  it('accepts a fully-valid gradient', () => {
    expect(isRenderableGradient({ from: '#000000', to: '#ffffff', angle: 90 })).toBe(true);
  });
  it('accepts shorthand stop colours (isHexColor allows them)', () => {
    expect(isRenderableGradient({ from: '#abc', to: '#def', angle: 0 })).toBe(true);
  });
  it('accepts extra keys (the canvas renders it, ignoring them — parity over the strict gate)', () => {
    expect(isRenderableGradient({ from: '#000', to: '#fff', angle: 45, stops: 3 })).toBe(true);
  });
  it('rejects a missing stop', () => {
    expect(isRenderableGradient({ from: '#000000', angle: 90 })).toBe(false);
  });
  it('rejects a non-hex stop', () => {
    expect(isRenderableGradient({ from: 'red', to: '#fff', angle: 90 })).toBe(false);
  });
  it('rejects a non-finite angle', () => {
    expect(isRenderableGradient({ from: '#000', to: '#fff', angle: 'x' })).toBe(false);
  });
  it('rejects non-object values without throwing', () => {
    for (const v of [null, undefined, 'grad', 5, true, [1, 2]]) expect(isRenderableGradient(v)).toBe(false);
  });
});

describe('element grouping', () => {
  // A group is the set of elements sharing a non-null `groupId`. Grouping is a
  // canvas-editing relationship only — the export flattens it (each element keeps
  // its absolute position), so no group geometry lives here.
  const els = () => [
    { id: 'a', x: 0, y: 0, w: 10, h: 10, groupId: 'g1' },
    { id: 'b', x: 0, y: 0, w: 10, h: 10, groupId: 'g1' },
    { id: 'c', x: 0, y: 0, w: 10, h: 10 },
    { id: 'd', x: 0, y: 0, w: 10, h: 10, groupId: 'g2' },
    { id: 'e', x: 0, y: 0, w: 10, h: 10, groupId: 'g2' },
  ];

  describe('expandToGroups', () => {
    it('expands a selected member to its whole group', () => {
      expect(expandToGroups(els(), ['a'])).toEqual(['a', 'b']);
    });
    it('leaves an ungrouped selection untouched', () => {
      expect(expandToGroups(els(), ['c'])).toEqual(['c']);
    });
    it('mixes grouped and ungrouped, and unions multiple touched groups', () => {
      expect(expandToGroups(els(), ['a', 'c'])).toEqual(['a', 'b', 'c']);
      expect(expandToGroups(els(), ['a', 'd'])).toEqual(['a', 'b', 'd', 'e']);
    });
    it('returns ids in element order and dedupes when two members are already selected', () => {
      expect(expandToGroups(els(), ['b', 'a'])).toEqual(['a', 'b']);
    });
    it('handles empty / missing input', () => {
      expect(expandToGroups(els(), [])).toEqual([]);
      expect(expandToGroups(undefined, ['a'])).toEqual([]);
    });
    it('treats an empty-string groupId as ungrouped — no phantom coupling', () => {
      // The gate accepts any string; the app never mints '', but a stray external
      // '' must not couple unrelated elements (only a truthy groupId is a group).
      const e = [{ id: 'a', groupId: '' }, { id: 'b', groupId: '' }, { id: 'c' }];
      expect(expandToGroups(e, ['a'])).toEqual(['a']);
    });
  });

  describe('groupElements', () => {
    it('stamps the new groupId onto every selected element, leaving others untouched', () => {
      const out = groupElements(els(), ['c', 'a'], 'g9');
      expect(out.find((e) => e.id === 'c').groupId).toBe('g9');
      expect(out.find((e) => e.id === 'a').groupId).toBe('g9'); // reassigned from g1
      expect(out.find((e) => e.id === 'd').groupId).toBe('g2'); // unselected, unchanged
    });
    it('gathers the members at the topmost one\'s z-position, keeping their order (as PowerPoint does)', () => {
      const flat = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
      expect(groupElements(flat, ['c', 'a'], 'g').map((e) => e.id)).toEqual(['b', 'a', 'c', 'd']);
    });
    it('returns the same element reference for unselected elements (no needless copies)', () => {
      const input = els();
      const out = groupElements(input, ['a'], 'g9');
      expect(out.find((e) => e.id === 'c')).toBe(input.find((e) => e.id === 'c'));
    });
  });

  describe('resizeGroup', () => {
    // Two 100×100 boxes side by side: bbox 0,0 → 300,100 (bw=300, bh=100).
    const pair = () => [
      { id: 'a', x: 0, y: 0, w: 100, h: 100 },
      { id: 'b', x: 200, y: 0, w: 100, h: 100 },
    ];
    it("scales children proportionally from the anchored (opposite) edge — 'se' doubles width from the left", () => {
      const out = resizeGroup(pair(), ['a', 'b'], 'se', 300, 0); // bw 300 + 300 = 600 → sx 2
      const byId = Object.fromEntries(out.map((e) => [e.id, e]));
      expect(byId.a).toMatchObject({ x: 0, w: 200, y: 0, h: 100 });   // left-anchored: a stays at x0, w doubles
      expect(byId.b).toMatchObject({ x: 400, w: 200 });               // b's offset (200) doubles → 400
    });
    it("anchors the bottom-right for an 'nw' drag (scales toward the fixed corner)", () => {
      const out = resizeGroup(pair(), ['a', 'b'], 'nw', 150, 0); // left moves +150 → bw 150 → sx 0.5, anchor x2=300
      const byId = Object.fromEntries(out.map((e) => [e.id, e]));
      expect(byId.b).toMatchObject({ x: 300 - 50, w: 50 }); // b right edge (300) fixed; w halves to 50 → x 250
      expect(byId.a).toMatchObject({ x: 150, w: 50 });      // a scales toward the right anchor
    });
    it('leaves the cross axis untouched and only scales the dragged axis', () => {
      const out = resizeGroup(pair(), ['a', 'b'], 'e', 300, 999); // only the right edge → sy stays 1
      expect(out.find((e) => e.id === 'a')).toMatchObject({ h: 100, y: 0 }); // dy ignored on the e handle
    });
    it('floors the scale so the SMALLEST child stays >= MIN_SIZE (no collapse/invert)', () => {
      // a is 100 wide; a hard shrink would drive it to 0 without the per-child floor.
      const out = resizeGroup(pair(), ['a', 'b'], 'e', -10000, 0); // would invert
      expect(out.find((e) => e.id === 'a').w).toBeGreaterThanOrEqual(MIN_SIZE);
    });
    it('protects a small child in a large group (smallest stays >= MIN_SIZE)', () => {
      const mixed = [{ id: 'big', x: 0, y: 0, w: 400, h: 100 }, { id: 'tiny', x: 600, y: 0, w: 40, h: 100 }];
      const out = resizeGroup(mixed, ['big', 'tiny'], 'e', -600, 0); // shrink hard
      expect(out.find((e) => e.id === 'tiny').w).toBeGreaterThanOrEqual(MIN_SIZE);
    });
    it("uses each child's own height floor — a thin line doesn't force the group to double", () => {
      // A line's height floor is MIN_LINE_THICKNESS, not MIN_SIZE; otherwise an 8px
      // rule would force sy >= 16/8 = 2 and double every element on a vertical drag.
      const withLine = [
        { id: 'box', type: 'rect', x: 0, y: 0, w: 100, h: 100 },
        { id: 'line', type: 'line', x: 0, y: 200, w: 100, h: 8 },
      ];
      const out = resizeGroup(withLine, ['box', 'line'], 's', 10, 0); // small south drag
      expect(out.find((e) => e.id === 'box').h).toBeLessThan(150); // ~105, NOT doubled to 200
    });
    it('does not divide by a zero-extent bbox (no NaN/Infinity geometry)', () => {
      // Two stacked zero-width elements (gate-bypass): bw = 0. Must not produce NaN.
      const zero = [{ id: 'a', x: 50, y: 0, w: 0, h: 100 }, { id: 'b', x: 50, y: 200, w: 0, h: 100 }];
      const out = resizeGroup(zero, ['a', 'b'], 'e', 80, 0);
      expect(Number.isFinite(out.find((e) => e.id === 'a').w)).toBe(true);
      expect(Number.isFinite(out.find((e) => e.id === 'a').x)).toBe(true);
    });
    it('returns the input unchanged for fewer than two selected', () => {
      const els = pair();
      expect(resizeGroup(els, ['a'], 'se', 50, 50)).toBe(els);
    });
  });

  describe('rotateGroup', () => {
    // a left, b right; bbox center [150, 50].
    const pair = () => [
      { id: 'a', x: 0, y: 0, w: 100, h: 100 },
      { id: 'b', x: 200, y: 0, w: 100, h: 100 },
    ];
    it('orbits each child around the group centre and adds the delta to its rot (90°)', () => {
      const out = rotateGroup(pair(), ['a', 'b'], 90, [150, 50]);
      const byId = Object.fromEntries(out.map((e) => [e.id, e]));
      // a centre (50,50) → (150,-50); b centre (250,50) → (150,150). Both rot 90.
      expect(byId.a).toMatchObject({ x: 100, y: -100, rot: 90 });
      expect(byId.b).toMatchObject({ x: 100, y: 100, rot: 90 });
    });
    it('is 360°-periodic, so an atan2 delta that wraps past ±180° gives the same result (no snap)', () => {
      // The knob handler computes a raw atan2 delta in (-180,180]; crossing the
      // boundary jumps the VALUE by ~360°, but rotateGroup is mod-360, so the
      // geometry is identical — there is no visible snap / wrong commit.
      const at = (d) => rotateGroup(pair(), ['a', 'b'], d, [150, 50]);
      expect(at(270)).toEqual(at(-90));
      expect(at(269)).toEqual(at(-91));
    });
    it('accumulates onto an existing rot and normalises to [0,360)', () => {
      const out = rotateGroup([{ id: 'a', x: 0, y: 0, w: 10, h: 10, rot: 350 }], ['a'], 20, [5, 5]);
      expect(out[0].rot).toBe(10); // 350 + 20 = 370 → 10
    });
    it('coerces a string rot (gate-bypass) numerically rather than concatenating', () => {
      const out = rotateGroup([{ id: 'a', x: 0, y: 0, w: 10, h: 10, rot: '45' }], ['a'], 0, [5, 5]);
      expect(out[0].rot).toBe(45); // +'45' + 0 = 45, not '45'+0 = '450' → 90
    });
    it('leaves unselected elements untouched', () => {
      const out = rotateGroup([{ id: 'a', x: 0, y: 0, w: 10, h: 10 }, { id: 'z', x: 50, y: 50, w: 10, h: 10 }], ['a'], 90, [5, 5]);
      expect(out.find((e) => e.id === 'z')).toMatchObject({ x: 50, y: 50 });
    });
  });

  describe('ungroupElements', () => {
    it('removes the groupId key from selected grouped elements', () => {
      const out = ungroupElements(els(), ['a', 'b']);
      expect('groupId' in out.find((e) => e.id === 'a')).toBe(false);
      expect('groupId' in out.find((e) => e.id === 'b')).toBe(false);
    });
    it('is a no-op for ungrouped or unselected elements (same reference)', () => {
      const input = els();
      const out = ungroupElements(input, ['c', 'a']);
      expect(out.find((e) => e.id === 'c')).toBe(input.find((e) => e.id === 'c')); // ungrouped → untouched
      expect(out.find((e) => e.id === 'd')).toBe(input.find((e) => e.id === 'd')); // unselected → untouched
    });
    it('returns the SAME array reference when nothing was ungrouped (no redundant deck write)', () => {
      const input = [{ id: 'a', x: 0, y: 0, w: 1, h: 1 }, { id: 'b', x: 0, y: 0, w: 1, h: 1 }]; // both ungrouped
      expect(ungroupElements(input, ['a', 'b'])).toBe(input); // no grouped member → unchanged ref (like reorderElement)
    });
  });
});

describe('fontStack (Office font fallbacks on the canvas)', () => {
  it('follows an Office font with its metric-compatible substitute and a sans fallback', () => {
    expect(fontStack('Calibri')).toBe('"Calibri", "Carlito", var(--f-sans), sans-serif');
  });
  it('falls back to serif for serif families and monospace for mono ones', () => {
    expect(fontStack('Cambria')).toBe('"Cambria", "Caladea", serif');
    expect(fontStack('Georgia')).toBe('"Georgia", serif');
    expect(fontStack('Consolas')).toBe('"Consolas", monospace');
  });
  it('keeps an unknown family first with the app sans behind it', () => {
    expect(fontStack('Brand Sans')).toBe('"Brand Sans", var(--f-sans), sans-serif');
  });
  it('takes the sans fallback as a parameter, for surfaces without CSS variables', () => {
    expect(fontStack('Calibri', FONT_SANS)).toBe(`"Calibri", "Carlito", ${FONT_SANS}`);
    expect(fontStack('Cambria', FONT_SANS)).toBe('"Cambria", "Caladea", serif');
  });
  it('returns undefined for no family, and strips quotes that would break the stack', () => {
    expect(fontStack(undefined)).toBeUndefined();
    expect(fontStack('')).toBeUndefined();
    expect(fontStack('Evil", x')).toBe('"Evil, x", var(--f-sans), sans-serif');
  });
});

describe('elementTransform (rotation + flips, as the canvas draws them)', () => {
  it('is undefined for an unrotated, unflipped element', () => {
    expect(elementTransform({ type: 'rect' })).toBeUndefined();
    expect(elementTransform({ type: 'rect', rot: 0, flipH: false })).toBeUndefined();
  });

  it('rotates, then mirrors in the element\'s own frame (CSS applies the right-most first, like OOXML)', () => {
    expect(elementTransform({ type: 'rect', rot: 30 })).toBe('rotate(30deg)');
    expect(elementTransform({ type: 'rect', flipH: true })).toBe('scale(-1, 1)');
    expect(elementTransform({ type: 'image', rot: 30, flipV: true })).toBe('rotate(30deg) scale(1, -1)');
    expect(elementTransform({ type: 'path', flipH: true, flipV: true })).toBe('scale(-1, -1)');
  });

  it('follows PowerPoint for text: flipH leaves it readable, flipV turns it 180°', () => {
    expect(elementTransform({ type: 'text', flipH: true })).toBeUndefined();
    expect(elementTransform({ type: 'text', flipV: true })).toBe('rotate(180deg)');
    expect(elementTransform({ type: 'text', rot: 30, flipH: true, flipV: true })).toBe('rotate(210deg)');
  });
});

describe('shadowAngle (the direction the canvas draws a shadow, after flips and rotation)', () => {
  const sh = (x, y) => ({ color: '#000000', blur: 4, x, y });
  it('is the offset\'s own direction (clockwise from +x, y-down) for a plain element', () => {
    expect(shadowAngle({ type: 'rect', shadow: sh(10, 0) })).toBe(0);
    expect(shadowAngle({ type: 'rect', shadow: sh(0, 10) })).toBe(90);
  });
  it('mirrors the offset with the element\'s flips, then adds its rotation', () => {
    expect(shadowAngle({ type: 'rect', flipH: true, shadow: sh(10, 0) })).toBe(180);
    expect(shadowAngle({ type: 'image', flipV: true, shadow: sh(0, 10) })).toBe(270);
    expect(shadowAngle({ type: 'rect', rot: 30, flipH: true, shadow: sh(10, 0) })).toBe(210);
  });
  it('turns with flipped text the way the text turns (flipH none, flipV 180°)', () => {
    expect(shadowAngle({ type: 'text', flipH: true, shadow: sh(10, 0) })).toBe(0);
    expect(shadowAngle({ type: 'text', flipV: true, shadow: sh(10, 0) })).toBe(180);
  });
});

describe('createElement on a slide of another height', () => {
  it('centres, keeps and limits a new element by the bounds it is given', () => {
    const bounds = { w: SLIDE_W, h: 1440 };
    expect(createElement('rect', { bounds })).toMatchObject({ y: 624, h: 200 }); // (1440 − 200) / 2, on the grid
    expect(createElement('rect', { y: 1200, bounds }).y).toBe(1200);
    expect(createElement('rect', { y: 700, bounds: { w: SLIDE_W, h: 800 } }).y).toBe(600);
    expect(createElement('rect', { bounds })).not.toHaveProperty('bounds');
  });
});

describe('turnedBounds', () => {
  it('is the box itself, or the upright one round it when turned', () => {
    expect(turnedBounds({ x: 10, y: 20, w: 100, h: 40 })).toEqual({ l: 10, t: 20, r: 110, b: 60 });
    const { l, t, r, b } = turnedBounds({ x: 10, y: 20, w: 100, h: 40, rot: 90 });
    [l, t, r, b].forEach((v, i) => expect(v).toBeCloseTo([40, -10, 80, 90][i]));
  });
});
