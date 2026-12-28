// Formatted text in a text box: the two surfaces set it alike, and neither opens it as plain text to type in, which
// would lose the formatting.
import React, { useImperativeHandle } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { buildScene } from '../packages/renderer/src/canvas/scene.js';
import { createPaintEnv, paintSlide } from '../packages/renderer/src/canvas/paint.js';
import { ElementsLayer } from '../packages/react/src/components/slides/SlideRenderer.jsx';
import { StagecraftEditor } from '../packages/react/src/StagecraftEditor.jsx';
import { useDeckHistory } from '../packages/react/src/hooks/useDeckHistory.js';
import { toPlain } from '../packages/core/src/lib/richText.js';
import { injectChromeSheets } from './helpers/chromeCss.js';
import { useDesktopPage } from './helpers/desktopPage.js';
import { SURFACES, pressAt, useSurface } from './helpers/slideSurfaces.js';
import slidesCss from '../packages/react/src/styles/slides.css?raw';

beforeAll(() => injectChromeSheets(slidesCss));
useDesktopPage();
afterEach(cleanup);

const textBox = (paragraphs, extra) => ({ id: 'x1', type: 'text', x: 400, y: 300, w: 800, h: 400, color: '#000000', fontSize: 48, valign: 'top', content: toPlain(paragraphs), paragraphs, ...extra });

describe('the HTML slide and the canvas', () => {
  // Each run is one 'H' of a colour of its own, whose ink on the canvas is held to where the page sets the letter.
  const COLOURS = ['#ff0000', '#0000ff', '#00aa00', '#aa00aa'];
  const H = (i, style) => ({ text: 'H', color: COLOURS[i], ...style });
  // Where each colour's ink starts and ends on a canvas that `paint` draws on.
  const inkOf = (paint) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1920; canvas.height = 1080;
    const ctx = canvas.getContext('2d');
    paint(ctx);
    const { data } = ctx.getImageData(0, 0, 1920, 1080);
    return COLOURS.map((hex) => {
      const want = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      const ink = { left: Infinity, bottom: -1 };
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 200 || want.some((v, k) => Math.abs(data[i + k] - v) > 40)) continue;
        ink.left = Math.min(ink.left, (i / 4) % 1920);
        ink.bottom = Math.max(ink.bottom, Math.floor(i / 4 / 1920) + 1);
      }
      return ink;
    });
  };
  const onCanvas = (el) => inkOf((ctx) => paintSlide(ctx, buildScene({ layout: 'blank', elements: [el] }), createPaintEnv()));
  // The page's letters, drawn where the page sets them. (No editor around them, so its font variable is given here.)
  const onPage = (el) => {
    const { container } = render(<div className="slide" style={{ '--f-sans': 'Arial', position: 'fixed', left: 0, top: 0, width: 1920, height: 1080 }}><ElementsLayer elements={[el]} /></div>);
    const origin = container.firstChild.getBoundingClientRect();
    return inkOf((ctx) => {
      for (const span of container.querySelectorAll('span')) {
        if (span.textContent !== 'H') continue;
        const box = span.getBoundingClientRect(), style = getComputedStyle(span);
        ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        ctx.fillStyle = style.color;
        ctx.fillText('H', box.left - origin.left, box.top - origin.top + ctx.measureText('H').fontBoundingBoxAscent);
      }
    });
  };
  it.each([
    ['runs of several sizes on a line', [{ runs: [H(0), H(1, { fontSize: 96 }), H(2, { fontSize: 24 })] }]],
    ['lines smaller than the box\'s own type', [{ runs: [H(0, { fontSize: 20 })] }, { runs: [H(1, { fontSize: 20 })] }]],
    ['a superscript and a subscript', [{ runs: [H(0), H(1, { baseline: 'super' }), H(2, { baseline: 'sub' })] }, { runs: [H(3)] }]],
    ['levels, indents and spacing', [{ runs: [H(0)], level: 2 }, { runs: [H(1)], indent: 90, spaceBefore: 30, spaceAfter: 10 }, { runs: [H(2)], indent: 90, hanging: 40, lineSpacing: 2 }]],
    ['an empty paragraph, as tall as the type it holds', [{ runs: [H(0)] }, { runs: [{ text: '', fontSize: 90 }] }, { runs: [H(1)] }]],
    ['alignment', [{ runs: [H(0)], align: 'center' }, { runs: [H(1)], align: 'right' }]],
    ['bulleted lines, aligned too', [{ runs: [{ text: '-' }, H(0)], bullet: { kind: 'char' } }, { runs: [{ text: '-' }, H(1)], bullet: { kind: 'number' }, align: 'center' }]],
    ['a line of a superscript alone', [{ runs: [H(0, { baseline: 'super' })] }, { runs: [H(1)] }]],
    ['a superscript larger than the text beside it', [{ runs: [H(0), H(1, { baseline: 'super', fontSize: 120 })] }, { runs: [H(2)] }]],
    ['a number wider than its room', [{ runs: [{ text: '-' }, H(0)], bullet: { kind: 'number', scheme: 'romanUcPeriod', startAt: 88 } }, { runs: [{ text: '-' }, H(1)], bullet: { kind: 'number', startAt: 10000 }, align: 'center' }]],
    ['bullets with no indent', [{ runs: [{ text: '-' }, H(0)], bullet: { kind: 'number' }, indent: 0 }]],
    ['a line break that ends a paragraph', [{ runs: [H(0), { text: '\n' }] }, { runs: [H(1)] }]],
    ['a soft line break', [{ runs: [H(0), { text: '\n' }, H(1)] }]],
  ])('place %s alike', (_, paragraphs) => {
    const el = textBox(paragraphs, { bold: true, fontFamily: 'Arial' }), ink = onCanvas(el), page = onPage(el);
    for (const i of COLOURS.keys()) {
      if (!paragraphs.some((p) => p.runs.some((r) => r.color === COLOURS[i]))) continue;
      expect(Math.abs(ink[i].left - page[i].left), `left of ${i}`).toBeLessThanOrEqual(2);
      expect(Math.abs(ink[i].bottom - page[i].bottom), `baseline of ${i}`).toBeLessThanOrEqual(2);
    }
  });
});

const paragraphs = [{ runs: [{ text: 'Bold', bold: true }, { text: ' words' }] }];
const deck = { theme: 'indigo', title: 'Deck', sections: [{ id: 'sec', name: 'Main', slides: ['one'] }], slides: [{ id: 'one', layout: 'cover', title: 'Behind', elements: [textBox(paragraphs)] }] };
const Live = React.forwardRef(function Live(_, ref) {
  const history = useDeckHistory(deck);
  useImperativeHandle(ref, () => history, [history]);
  return (
    <div style={{ position: 'fixed', left: 0, top: 0, width: 1280, height: 800 }}>
      <StagecraftEditor deck={history.deck} onDeckChange={history.commit} onUndo={history.undo} onRedo={history.redo}
        canUndo={history.canUndo} canRedo={history.canRedo} keyboardScope="window" style={{ height: '100%' }} />
    </div>
  );
});

describe.each(SURFACES)('%s', (_, surface) => {
  useSurface(surface);
  it('does not open formatted text as plain text to type in', async () => {
    const live = React.createRef();
    const view = render(<Live ref={live} />);
    await surface.ready();
    const f = view.container.querySelector('.slide-frame').getBoundingClientRect(), s = f.width / 1920;
    const middle = { x: f.left + 800 * s, y: f.top + 500 * s };
    const typing = () => screen.queryByRole('textbox', { name: 'Text box' }) ?? view.container.querySelector('.slide-frame [contenteditable]:focus');
    await pressAt(middle, 2);
    await waitFor(() => expect(surface.handles()).toBeGreaterThan(0)); // it is selected
    expect(typing()).toBeNull();
    await userEvent.setup().keyboard('{Enter}');
    expect(typing()).toBeNull();
    expect(live.current.deck.slides[0].elements[0]).toMatchObject({ content: 'Bold words', paragraphs });
  });
  it('gives up the typing in a box that is given formatted text meanwhile', async () => {
    const live = React.createRef();
    const view = render(<Live ref={live} />);
    const put = (el) => act(() => live.current.commit({ ...live.current.deck, slides: [{ ...live.current.deck.slides[0], elements: [el] }] }));
    const { paragraphs: rich, ...plain } = textBox(paragraphs);
    put(plain);
    await surface.ready();
    const f = view.container.querySelector('.slide-frame').getBoundingClientRect(), s = f.width / 1920;
    await pressAt({ x: f.left + 800 * s, y: f.top + 500 * s }, 2);
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Text box' })).toHaveFocus());
    await userEvent.setup().keyboard('typed');
    put({ ...plain, paragraphs: rich });
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Text box' })).toBeNull());
    expect(live.current.deck.slides[0].elements[0]).toMatchObject({ content: 'Bold words', paragraphs });
  });
});
