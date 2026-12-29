import { describe, it, expect } from 'vitest';
import { toHex, alphaOf, isHexColor, mixHex, hexToRgb, cssHex } from './color.js';

describe('isHexColor', () => {
  it('accepts #rgb and #rrggbb (any case)', () => {
    expect(isHexColor('#abc')).toBe(true);
    expect(isHexColor('#AABBCC')).toBe(true);
    expect(isHexColor('#1a1a2e')).toBe(true);
  });
  it('rejects CSS names, malformed hex, and non-strings', () => {
    expect(isHexColor('red')).toBe(false);
    expect(isHexColor('#12')).toBe(false);
    expect(isHexColor('#12345')).toBe(false);
    expect(isHexColor('1a1a2e')).toBe(false); // missing #
    expect(isHexColor(42)).toBe(false);
    expect(isHexColor(null)).toBe(false);
  });
});

describe('toHex', () => {
  it('passes a #rrggbb value through, lowercased', () => {
    expect(toHex('#AB12CD')).toBe('#ab12cd');
  });
  it('expands #rgb shorthand to #rrggbb', () => {
    expect(toHex('#08f')).toBe('#0088ff');
  });
  it('trims surrounding whitespace', () => {
    expect(toHex('  #ffffff  ')).toBe('#ffffff');
  });
  it('reads the other ways CSS writes a colour, which a deck written by an agent can have', () => {
    for (const [css, hex] of [
      ['red', '#ff0000'], [' RebeccaPurple ', '#663399'], ['yellowgreen', '#9acd32'], ['#ff000080', '#ff0000'], ['#F008', '#ff0000'],
      ['rgb(18, 52, 86)', '#123456'], ['rgba(255, 0, 0, 0.5)', '#ff0000'], ['rgb(18 52 86 / 50%)', '#123456'], ['rgb(100%, 0%, 50%)', '#ff0080'], ['rgb(300, -5, 0)', '#ff0000'],
      ['hsl(120, 100%, 25%)', '#008000'], ['hsla(-120deg 100% 50% / 0.5)', '#0000ff'], ['hsl(0 0% 50%)', '#808080'], ['hsl(0 0 50)', '#808080'], ['hsl(0.5turn 100% 50% / 20%)', '#00ffff'], ['hsl(200grad 100% 50%)', '#00ffff'], ['hsl(3.14159265rad 100% 50%)', '#00ffff'], ['hsl(none none 50%)', '#808080'], ['hsl(120 100 25)', '#008000'],
      ['oklch(0.62 0.17 265)', '#537feb'], ['oklch(62% 0.17 265deg / 1)', '#537feb'],
    ]) expect(toHex(css), css).toBe(hex);
  });
  it('keeps an oklch() to what CSS allows, however small its numbers', () => {
    for (const [css, hex] of [
      ['oklch(0.0000001 0.1 30)', toHex('oklch(0 0.1 30)')], ['oklch(1e-7 0.1 30)', toHex('oklch(0 0.1 30)')], ['oklch(-0.5 0 0)', '#000000'],
      ['oklch(0.5 0.0000001 30)', toHex('oklch(0.5 0 30)')], ['oklch(0.5 -0.2 30)', toHex('oklch(0.5 0 30)')], ['oklch(7 0 0)', '#ffffff'],
      ['oklch(0.62 0.17 -95)', '#537feb'], ['oklch(0.62 0.17 0.0000001)', toHex('oklch(0.62 0.17 0)')],
    ]) expect(toHex(css), css).toBe(hex);
  });
  it('turns down a very long number that is none without delay', () => {
    const start = performance.now();
    expect(toHex(`rgb(${'1'.repeat(64_000)}x 0 0)`)).toBe('#4f46e5');
    expect(performance.now() - start).toBeLessThan(200);
  });
  it('falls back to indigo for what is no colour', () => {
    for (const none of ['reddish', 'rgb(1, 2)', 'hsl(a b c)', 'var(--ink)', 'constructor']) expect(toHex(none), none).toBe('#4f46e5');
    expect(toHex(undefined)).toBe('#4f46e5');
    expect(toHex('#12')).toBe('#4f46e5');
  });
});

describe('alphaOf', () => {
  it('is the part of a CSS colour a hex leaves out', () => {
    for (const clear of ['transparent', ' Transparent', 'rgba(0, 0, 0, 0)', 'rgb(1 2 3 / 0%)', '#ff000000', '#f000']) expect(alphaOf(clear), clear).toBe(0);
    for (const solid of ['red', '#000000', '#000', 'rgb(0, 0, 0)', 'rgba(0, 0, 0, 7)', undefined, 0]) expect(alphaOf(solid), String(solid)).toBe(1);
    for (const half of ['rgba(0, 0, 0, 0.5)', 'hsl(0 0% 0% / 50%)', 'hsl(0.5turn 100% 50% / 50%)']) expect(alphaOf(half), half).toBe(0.5);
    expect(alphaOf('#00000080')).toBeCloseTo(0.5, 2);
    expect(alphaOf('#0008')).toBeCloseTo(0.53, 2);
  });
});

describe('hexToRgb', () => {
  it('splits a colour into 0–255 channels, expanding shorthand and falling back like toHex', () => {
    expect(hexToRgb('#ff8000')).toEqual({ r: 255, g: 128, b: 0 });
    expect(hexToRgb('#0f0')).toEqual({ r: 0, g: 255, b: 0 });
    expect(hexToRgb('nope')).toEqual(hexToRgb('#4f46e5'));
  });
});

describe('mixHex', () => {
  it('averages the two colours channel-by-channel', () => {
    expect(mixHex('#000000', '#ffffff')).toBe('#808080'); // round(255/2)=128
    expect(mixHex('#4f46e5', '#06b6d4')).toBe('#2b7edd');  // (79,70,229)+(6,182,212) → (43,126,221)
  });
  it('is symmetric', () => {
    expect(mixHex('#112233', '#445566')).toBe(mixHex('#445566', '#112233'));
  });
  it('expands shorthand first, returns the same colour for equal inputs', () => {
    expect(mixHex('#000', '#fff')).toBe('#808080');
    expect(mixHex('#123456', '#123456')).toBe('#123456');
  });
  it('falls back via toHex for a non-hex input (no NaN channels)', () => {
    expect(mixHex('reddish', '#000000')).toBe('#282373'); // toHex('reddish')=#4f46e5 → (40,35,115)
  });
});

describe('cssHex', () => {
  it('converts the CSS colours the slide graphics use to hex', () => {
    expect(cssHex('oklch(0.62 0.17 265)')).toBe('#537feb');
    expect(cssHex('white')).toBe('#ffffff');
    expect(cssHex('#eee')).toBe('#eeeeee');
    expect(cssHex('nonsense')).toBe(toHex('nonsense'));
  });
});
