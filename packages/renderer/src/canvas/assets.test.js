import { describe, it, expect, vi } from 'vitest';
import { ensureAssets, sceneAssets } from './assets.js';
import { setSharedFontAvailability } from '../index.js';
import { touchImage } from './paint.js';
import { createPaintEnv } from './paint.js';
import { buildScene } from './scene.js';

const box = { x: 0, y: 0, w: 100, h: 100 };
const scene = (elements) => buildScene({ layout: 'blank', elements });
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};
const noFonts = { check: () => false, load: vi.fn(async () => []) };

describe('sceneAssets', () => {
  it('lists each image source and each text font once', () => {
    const sc = scene([
      { id: 'a', type: 'image', ...box, src: 'data:a' },
      { id: 'b', type: 'image', ...box, src: 'data:a' },
      { id: 'c', type: 'image', ...box },
      { id: 'd', type: 'text', ...box, content: 'x', color: '#000000', fontFamily: 'Calibri', bold: true },
      { id: 'e', type: 'text', ...box, content: 'y', color: '#000000', fontFamily: 'Calibri', bold: true, fontSize: 12 },
      { id: 'f', type: 'text', ...box, content: 'z', color: '#000000' },
    ]);
    const { images, fonts } = sceneAssets(sc);
    expect(images).toEqual(['data:a']);
    expect(fonts).toHaveLength(2); // Calibri bold, and the default sans (size doesn't matter for loading)
    expect(fonts[0]).toMatch(/^normal bold 16px "Calibri", "Carlito"/);
  });

  it('lists the fonts of a chart or roadmap\'s labels, each once', () => {
    const graphic = { w: 10, h: 10, items: [
      { kind: 'rect', x: 0, y: 0, w: 1, h: 1, rx: 0, fill: '#000' },
      { kind: 'text', x: 0, y: 0, text: 'a', font: { fontSize: 18, fontFamily: 'JetBrains Mono' }, fill: '#000' },
      { kind: 'text', x: 0, y: 0, text: 'b', font: { fontSize: 44, fontFamily: 'JetBrains Mono', fontWeight: 600 }, fill: '#000' },
      { kind: 'text', x: 0, y: 0, text: 'c', font: { fontSize: 12, fontFamily: 'JetBrains Mono' }, fill: '#000' },
    ] };
    const { fonts } = sceneAssets({ nodes: [{ kind: 'graphic', graphic }] });
    expect(fonts).toEqual(['400 16px "JetBrains Mono"', '600 16px "JetBrains Mono"']);
  });
});

describe('ensureAssets', () => {
  it('decodes each image once, into the env, and reports that something changed', async () => {
    const env = createPaintEnv();
    const loadImage = vi.fn(async (src) => ({ decoded: src }));
    const sc = scene([{ id: 'a', type: 'image', ...box, src: 'data:a' }]);
    expect(await ensureAssets(sc, env, { loadImage, fonts: noFonts })).toBe(true);
    expect(env.images.get('data:a')).toEqual({ decoded: 'data:a' });
    expect(await ensureAssets(sc, env, { loadImage, fonts: noFonts })).toBe(false); // already there
    expect(loadImage).toHaveBeenCalledTimes(1);
  });

  it('shares one decode between callers that ask at the same time', async () => {
    const env = createPaintEnv();
    const d = deferred();
    const loadImage = vi.fn(() => d.promise);
    const sc = scene([{ id: 'a', type: 'image', ...box, src: 'data:a' }]);
    const first = ensureAssets(sc, env, { loadImage, fonts: noFonts });
    const second = ensureAssets(sc, env, { loadImage, fonts: noFonts });
    d.resolve('img');
    expect(await Promise.all([first, second])).toEqual([true, true]);
    expect(loadImage).toHaveBeenCalledTimes(1);
  });

  it('reports a failed decode once (its placeholder is due), and does not retry it on every paint', async () => {
    const env = createPaintEnv();
    const loadImage = vi.fn(async () => { throw new Error('bad image'); });
    const sc = scene([{ id: 'a', type: 'image', ...box, src: 'data:bad' }]);
    expect(await ensureAssets(sc, env, { loadImage, fonts: noFonts })).toBe(true);
    expect(env.images.get('data:bad')).toBe(false);
    expect(await ensureAssets(sc, env, { loadImage, fonts: noFonts })).toBe(false);
    expect(loadImage).toHaveBeenCalledTimes(1);
  });

  it('keeps a bounded number of decoded images, dropping the least recently used (never closing one a canvas may still draw)', async () => {
    const env = createPaintEnv({ imageLimit: 2 });
    const closed = [];
    const loadImage = async (src) => ({ src, close: () => closed.push(src) });
    const show = (src) => ensureAssets(scene([{ id: src, type: 'image', ...box, src }]), env, { loadImage, fonts: noFonts });
    await show('data:a');
    await show('data:b');
    touchImage(env, 'data:a'); // painted again: now the most recently used
    await show('data:c');
    expect([...env.images.keys()]).toEqual(['data:a', 'data:c']);
    expect(closed).toEqual([]);
  });

  it('loads each font once, and bumps the font epoch when one arrives (stale layouts go)', async () => {
    const env = createPaintEnv();
    const fonts = { check: () => false, load: vi.fn(async () => [{ family: 'Calibri' }]) };
    const sc = scene([{ id: 't', type: 'text', ...box, content: 'x', color: '#000000', fontFamily: 'Calibri' }]);
    expect(await ensureAssets(sc, env, { fonts })).toBe(true);
    expect(env.fontEpoch).toBe(1);
    expect(await ensureAssets(sc, env, { fonts })).toBe(false);
    expect(fonts.load).toHaveBeenCalledTimes(1);
    expect(env.fontEpoch).toBe(1);
  });

  it('uses the shared availability signal by default when provided', async () => {
    const env = createPaintEnv();
    const fonts = { check: () => false, load: vi.fn(async () => [{ family: 'Calibri' }]) };
    setSharedFontAvailability({ isAvailable: () => true });
    try {
      const sc = scene([{ id: 't', type: 'text', ...box, content: 'x', color: '#000000', fontFamily: 'Calibri' }]);
      expect(await ensureAssets(sc, env, { fonts })).toBe(false);
      expect(fonts.load).not.toHaveBeenCalled();
    } finally { setSharedFontAvailability(null); }
  });

  it('uses a shared availability signal instead of fonts.check when provided', async () => {
    const env = createPaintEnv();
    const fonts = { check: () => false, load: vi.fn(async () => [{ family: 'Calibri' }]) };
    const fontAvailability = { isAvailable: () => true };
    const sc = scene([{ id: 't', type: 'text', ...box, content: 'x', color: '#000000', fontFamily: 'Calibri' }]);
    expect(await ensureAssets(sc, env, { fonts, fontAvailability })).toBe(false);
    expect(fonts.load).not.toHaveBeenCalled();
  });

  it('leaves the epoch alone when nothing new loaded (a system font, or no font API at all)', async () => {
    const env = createPaintEnv();
    const sc = scene([{ id: 't', type: 'text', ...box, content: 'x', color: '#000000' }]);
    expect(await ensureAssets(sc, env, { fonts: noFonts })).toBe(false);
    expect(await ensureAssets(sc, createPaintEnv(), { fonts: undefined })).toBe(false);
    expect(env.fontEpoch).toBe(0);
  });

  it('loads the part of a web font that holds a text\'s characters: a font cut by script comes in pieces', async () => {
    const env = createPaintEnv(), loaded = new Set([' ']);
    const have = (text) => [...text].every((c) => c.codePointAt(0) < 0x100 || loaded.has(c));
    const fonts = {
      check: (_, text = ' ') => have(text),
      load: vi.fn(async (_, text) => { for (const c of text) loaded.add(c); return [{ family: 'Inter' }]; }),
    };
    const say = (content) => ensureAssets(scene([{ id: 't', type: 'text', ...box, content, color: '#000000' }]), env, { fonts, fontAvailability: { isAvailable: () => true } });
    expect(await say('Hello')).toBe(false);
    expect(await Promise.all([say('Привет'), say('Привет')])).toEqual([true, true]);
    expect(fonts.load).toHaveBeenCalledTimes(1);
    expect(fonts.load.mock.calls[0][1]).toBe('Привет');
    expect(env.fontEpoch).toBe(1);
    expect(await say('вет')).toBe(false); // already here
    expect(await say('Привет, Ωmega')).toBe(true); // only the letter not seen yet
    expect(fonts.load.mock.calls[1][1]).toBe('Ω');
  });

  it('asks for the characters of a table and of a chart\'s labels too', () => {
    const { text } = sceneAssets({ nodes: [
      { kind: 'table', lines: [['Год'], ['Ω']] },
      { kind: 'graphic', graphic: { items: [{ kind: 'text', text: 'Ж', font: { fontFamily: 'Inter', weight: 400 } }] } },
    ] });
    expect([...text.values()].map((chars) => [...chars].join(''))).toEqual(['Год', 'Ω', 'Ж']);
  });

  it('tells every caller waiting on a font when it arrives, and bumps the epoch once', async () => {
    const env = createPaintEnv();
    const d = deferred();
    const fonts = { check: () => false, load: vi.fn(() => d.promise) };
    const sc = scene([{ id: 't', type: 'text', ...box, content: 'x', color: '#000000', fontFamily: 'Calibri' }]);
    const first = ensureAssets(sc, env, { fonts });
    const second = ensureAssets(sc, env, { fonts }); // e.g. a second thumbnail, or a rebuilt scene
    d.resolve([{ family: 'Calibri' }]);
    expect(await Promise.all([first, second])).toEqual([true, true]);
    expect(fonts.load).toHaveBeenCalledTimes(1);
    expect(env.fontEpoch).toBe(1);
  });

  it('skips a font the browser already has (no load, no epoch bump, nothing to repaint)', async () => {
    const env = createPaintEnv();
    const fonts = { check: () => true, load: vi.fn(async () => [{ family: 'Inter' }]) };
    const sc = scene([{ id: 't', type: 'text', ...box, content: 'x', color: '#000000' }]);
    expect(await ensureAssets(sc, env, { fonts })).toBe(false);
    expect(fonts.load).not.toHaveBeenCalled();
    expect(env.fontEpoch).toBe(0);
  });

  it('treats a font that fails to load as loaded (the fallback is what gets measured)', async () => {
    const env = createPaintEnv();
    const fonts = { check: () => false, load: vi.fn(async () => { throw new Error('network'); }) };
    const sc = scene([{ id: 't', type: 'text', ...box, content: 'x', color: '#000000', fontFamily: 'Nope' }]);
    expect(await ensureAssets(sc, env, { fonts })).toBe(false);
    await ensureAssets(sc, env, { fonts });
    expect(fonts.load).toHaveBeenCalledTimes(1);
  });
});

describe('rich text fonts', () => {
  it('asks for each run\'s own face, with its characters', () => {
    const scene = buildScene({ layout: 'blank', elements: [{ id: 't', type: 'text', x: 0, y: 0, w: 100, h: 50, color: '#111111', content: 'a漢',
      paragraphs: [{ runs: [{ text: 'a', bold: true }, { text: '漢', fontFamily: 'Georgia', italic: true }] }] }] });
    const { fonts, text } = sceneAssets(scene);
    expect(fonts).toHaveLength(2);
    expect(fonts[0]).toMatch(/^normal bold .*Inter/);
    expect(fonts[1]).toMatch(/^italic normal .*Georgia/);
    expect([...text.get(fonts[1])]).toEqual(['漢']);
  });
});
