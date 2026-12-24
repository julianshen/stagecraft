// The shipped colours match the design file. Figma is the source of truth; docs/figma/colors.json is a
// snapshot of its Color variables (refresh with docs/figma/export-colors.js), each naming the CSS custom
// property that carries it. Every colour is resolved by the real stylesheets in a browser and painted, so
// what is compared is the sRGB a screen shows, after oklch conversion and gamut clipping.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import snapshot from '../docs/figma/colors.json';
import slidesCss from '../packages/react/src/styles/slides.css?raw';
import presentationScopeCss from '../packages/react/src/styles/presentation-scope.css?raw';
import presentationSlidesCss from '../packages/react/src/styles/presentation-slides.css?raw';
import { injectChromeSheets, tokenColor } from './helpers/chromeCss.js';

// The package stylesheet, in index.css order.
let removeSheets;
beforeAll(() => { removeSheets = injectChromeSheets(slidesCss, presentationScopeCss, presentationSlidesCss); });
afterAll(() => removeSheets());

// One step of an 8-bit channel: Figma stores k/255, and the browser rounds its own conversion.
const STEP = 1;

// [r, g, b, a] bytes of Figma's #rrggbb or #rrggbbaa.
const figmaColor = (hex) => { const [r, g, b, a = 255] = hex.slice(1).match(/../g).map((pair) => parseInt(pair, 16)); return [r, g, b, a]; };

const canvas = Object.assign(document.createElement('canvas'), { width: 1, height: 1 });
const context = canvas.getContext('2d', { willReadFrequently: true });
function paint(color) {
  context.clearRect(0, 0, 1, 1);
  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);
  return [...context.getImageData(0, 0, 1, 1).data];
}

// [r, g, b, a] of the colour a property resolves to under a root. The channels are painted opaque (relative
// colour syntax with an alpha of 1), because a translucent paint cannot give them back to one step; the alpha is
// painted alone.
function shownColor(root, property) {
  const color = tokenColor(root, property);
  const [r, g, b] = paint(`rgb(from ${color} r g b / 1)`);
  return [r, g, b, paint(color)[3]];
}

function mount(className, theme) {
  const root = Object.assign(document.createElement('div'), { className });
  root.dataset.theme = theme;
  document.body.append(root);
  return root;
}

const tokens = Object.entries(snapshot.tokens);
const cases = (filter) => snapshot.modes.flatMap((mode) => tokens.filter(([, token]) => filter(token)).map(([name, token]) => [mode, name, token]));

// The editor carries every token. A PresentationEditor root carries the shadcn layer (--sc-*), which is
// what its chrome is drawn with.
describe.each([
  ['the editor', 'stagecraft-editor', () => true],
  ['a presentation editor', 'stagecraft-presentation', (token) => token.css.startsWith('--sc-')],
])('%s', (_, className, carries) => {
  it.each(cases(carries))('in %s, shows %s as Figma draws it', (mode, name, token) => {
    const root = mount(className, mode);
    try {
      expect(getComputedStyle(root).getPropertyValue(token.css).trim(), `${token.css} is set`).not.toBe('');
      const shown = shownColor(root, token.css);
      const expected = figmaColor(token[mode]);
      shown.forEach((channel, i) => {
        expect(Math.abs(channel - expected[i]), `${token.css} is rgba(${shown}), Figma ${token[mode]}`).toBeLessThanOrEqual(STEP);
      });
    } finally {
      root.remove();
    }
  });
});
