import { describe, it, expect } from 'vitest';
import { completeElement, normalizeElement, normalizeSlide, normalizeDeck } from './normalizeDeck.js';

describe('normalizeElement', () => {
  it('moves a legacy text element\'s ink from `fill` to `color`', () => {
    const el = { id: 't', type: 'text', content: 'Hi', fill: '#112233', x: 0, y: 0, w: 1, h: 1 };
    expect(normalizeElement(el)).toEqual({ id: 't', type: 'text', content: 'Hi', color: '#112233', x: 0, y: 0, w: 1, h: 1 });
  });

  it('leaves an already-migrated text element alone (same object)', () => {
    const el = { id: 't', type: 'text', content: 'Hi', color: '#112233' };
    expect(normalizeElement(el)).toBe(el);
  });

  it('drops a text `fill` when `color` is already set — no text-box fill renders yet, and the gate rejects one', () => {
    const el = { id: 't', type: 'text', content: 'Hi', color: '#000000', fill: '#ffffff' };
    expect(normalizeElement(el)).toEqual({ id: 't', type: 'text', content: 'Hi', color: '#000000' });
  });

  it('leaves shapes, images and non-objects alone', () => {
    const rect = { id: 'r', type: 'rect', fill: '#4f46e5' };
    expect(normalizeElement(rect)).toBe(rect);
    expect(normalizeElement(null)).toBe(null);
    expect(normalizeElement('x')).toBe('x');
  });
});

describe('completeElement', () => {
  // Written by an agent or a host, unchecked: the HTML slide made do with it.
  it('gives an element without a box one it can be drawn, edited and exported in', () => {
    const text = { id: 't', type: 'text', x: 100, y: 100, w: 800, fontSize: 40, content: 'Q3\nresults', color: '#000000' };
    expect(completeElement(text)).toEqual({ ...text, h: 96 });
    expect(completeElement({ ...text, w: 90 }).h).toBeGreaterThan(96); // 'results' wraps
    expect(completeElement({ ...text, content: '' }).h).toBe(48);
    const large = { ...text, content: 'Q3\nresults', paragraphs: [{ runs: [{ text: 'Q3', fontSize: 100 }] }, { runs: [{ text: 'results' }] }] };
    expect(completeElement(large).h).toBe(168); // a line of 100 and one of 40, at 1.2
    // As its paragraphs are drawn: the space between them, their own line spacing and indents, a blank line in its type.
    const tall = (first, second = {}, over = {}) => completeElement({
      ...text, ...over, content: 'Q3\nresults', paragraphs: [{ runs: [{ text: 'Q3' }], ...first }, { runs: [{ text: 'results' }], ...second }],
    }).h;
    expect(tall({ spaceBefore: 50, spaceAfter: 100 }, { spaceBefore: 10, spaceAfter: 70 })).toBe(206);
    expect(tall({ lineSpacing: 2 }, {}, { lineSpacing: 1.5 })).toBe(140);
    expect(tall({ runs: [{ text: '', fontSize: 100 }] })).toBe(168);
    expect(tall({}, { indent: 700 })).toBe(144); // 'results' has 100 px left, and wraps
    expect(tall({}, { indent: 660, hanging: 60 })).toBe(96); // …but its first line starts further left
    expect(tall({}, { bullet: { kind: 'char', char: 'wide bullet' }, indent: 640, hanging: 40 })).toBe(144);
    expect(completeElement({ ...text, y: undefined, w: '800', h: 50 })).toEqual({ ...text, y: 0, w: 1820, h: 50 });
    expect(completeElement({ id: 'i', type: 'image', w: 320, src: 'data:,' })).toEqual({ id: 'i', type: 'image', x: 0, y: 0, w: 320, h: 180, src: 'data:,', fit: 'contain' });
    expect(completeElement({ id: 'i', type: 'image', x: 1, y: 2, h: 180, fit: 'cover' })).toEqual({ id: 'i', type: 'image', x: 1, y: 2, w: 320, h: 180, fit: 'cover' });
    expect(completeElement({ id: 'i', type: 'image', x: 1, y: 2 })).toMatchObject({ w: 640, h: 360 });
    const rect = { id: 'r', type: 'rect', w: 10, h: 20, fill: '#ff0000' };
    expect(completeElement(rect)).toEqual({ ...rect, x: 0, y: 0 });
    const flat = { id: 'r', type: 'rect', x: 0, y: 0, w: 10, fill: '#ff0000' };
    expect(completeElement(flat)).toBe(flat); // a shape with no height is nothing to see
  });
  it('writes a number in a text box as its words', () => {
    expect(completeElement({ id: 't', type: 'text', x: 0, y: 0, w: 9, h: 9, content: 42, color: '#000000' }).content).toBe('42');
  });
  it('gives a shape with no fill the one it was shown with', () => {
    const at = { x: 0, y: 0, w: 10, h: 10 };
    expect(completeElement({ id: 'r', type: 'rect', ...at }).fill).toBe('#537feb');
    expect(completeElement({ id: 'l', type: 'line', ...at }).fill).toBe('#15171C');
    expect(completeElement({ id: 'p', type: 'path', ...at })).not.toHaveProperty('fill');
  });
  it('leaves tables and junk alone, and is done to a whole deck, not to a slide a patch may be', () => {
    const table = { id: 'g', type: 'table' };
    for (const as of [table, null, 'x']) expect(completeElement(as)).toBe(as);
    const slide = { id: 's', elements: [{ id: 'r', type: 'rect', w: 1, h: 1 }] };
    expect(normalizeSlide(slide)).toBe(slide);
    expect(normalizeDeck({ slides: [slide] }).slides[0].elements[0]).toMatchObject({ x: 0, y: 0, fill: '#537feb' });
  });
});

describe('normalizeSlide', () => {
  it('returns the same slide when nothing needs migrating', () => {
    const slide = { id: 's', layout: 'blank', elements: [{ id: 'r', type: 'rect', fill: '#000000' }] };
    expect(normalizeSlide(slide)).toBe(slide);
    const bare = { id: 's', layout: 'cover' };
    expect(normalizeSlide(bare)).toBe(bare);
  });

  it('migrates its text elements into a new slide', () => {
    const slide = { id: 's', layout: 'blank', elements: [{ id: 'r', type: 'rect', fill: '#000000' }, { id: 't', type: 'text', content: 'x', fill: '#ff0000' }] };
    const out = normalizeSlide(slide);
    expect(out).not.toBe(slide);
    expect(out.elements[0]).toBe(slide.elements[0]);
    expect(out.elements[1]).toEqual({ id: 't', type: 'text', content: 'x', color: '#ff0000' });
    expect(slide.elements[1].fill).toBe('#ff0000'); // input not mutated
  });

  it('tolerates a malformed slide or elements list', () => {
    expect(normalizeSlide(null)).toBe(null);
    const odd = { id: 's', elements: 'nope' };
    expect(normalizeSlide(odd)).toBe(odd);
  });
});

describe('normalizeDeck', () => {
  it('returns the same deck when nothing needs migrating', () => {
    const deck = { title: 'D', sections: [], slides: [{ id: 's', layout: 'cover' }] };
    expect(normalizeDeck(deck)).toBe(deck);
  });

  it('migrates every slide that needs it, keeping the rest', () => {
    const keep = { id: 'a', layout: 'cover' };
    const legacy = { id: 'b', layout: 'blank', elements: [{ id: 't', type: 'text', content: 'x', fill: '#ff0000' }] };
    const deck = { title: 'D', sections: [], slides: [keep, legacy] };
    const out = normalizeDeck(deck);
    expect(out).not.toBe(deck);
    expect(out.slides[0]).toBe(keep);
    expect(out.slides[1].elements[0].color).toBe('#ff0000');
    expect(out.title).toBe('D');
  });

  it('tolerates a missing deck or slides list', () => {
    expect(normalizeDeck(null)).toBe(null);
    const d = { title: 'x' };
    expect(normalizeDeck(d)).toBe(d);
  });
});

describe('normalizeElement — rich text', () => {
  const box = { id: 't', type: 'text', x: 0, y: 0, w: 100, h: 50, color: '#000000' };
  const rich = [{ runs: [{ text: 'a', bold: true }, { text: 'b' }] }, { runs: [{ text: 'c' }] }];

  it('writes the words the paragraphs hold into content, over any others', () => {
    expect(normalizeElement({ ...box, paragraphs: rich })).toEqual({ ...box, content: 'ab\nc', paragraphs: rich });
    expect(normalizeElement({ ...box, content: 'stale', paragraphs: rich }).content).toBe('ab\nc');
  });
  it('gives back the same element when they agree', () => {
    const el = { ...box, content: 'ab\nc', paragraphs: rich };
    expect(normalizeElement(el)).toBe(el);
  });
  it('makes unformatted paragraphs plain text', () => {
    expect(normalizeElement({ ...box, paragraphs: [{ runs: [{ text: 'a' }] }, { runs: [{ text: 'b' }] }] })).toEqual({ ...box, content: 'a\nb' });
  });
  it('leaves paragraphs it cannot read for the gate to refuse', () => {
    const el = { ...box, content: 'a', paragraphs: [{ text: 'a' }] };
    expect(normalizeElement(el)).toBe(el);
  });
  it('upgrades a legacy ink and the paragraphs together', () => {
    const { color, ...legacy } = box;
    expect(normalizeElement({ ...legacy, fill: '#ff0000', paragraphs: rich })).toEqual({ ...legacy, color: '#ff0000', content: 'ab\nc', paragraphs: rich });
  });
});
