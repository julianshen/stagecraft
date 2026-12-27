// Typing in a text box on the slide itself, with a mouse and with a finger: a press on the selected text box (or a
// double press on any) opens its text for typing in place; leaving keeps it, Escape gives it up.
import React, { useImperativeHandle } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { commands } from 'vitest/browser';

import { StagecraftEditor } from '../packages/react/src/StagecraftEditor.jsx';
import { useDeckHistory } from '../packages/react/src/hooks/useDeckHistory.js';
import { injectChromeSheets } from './helpers/chromeCss.js';
import { useDesktopPage } from './helpers/desktopPage.js';
import slidesCss from '../packages/react/src/styles/slides.css?raw';
import { settledRect } from './helpers/settled.js';
import { SURFACES, useSurface } from './helpers/slideSurfaces.js';

beforeAll(() => injectChromeSheets(slidesCss));
useDesktopPage();
afterEach(cleanup);

const box = { id: 'x1', type: 'text', x: 400, y: 400, w: 800, h: 200, content: 'Hello', color: '#15171C', fontSize: 48 };
const deck = { theme: 'indigo', title: 'Deck', sections: [{ id: 'sec', name: 'Main', slides: ['one'] }], slides: [{ id: 'one', layout: 'blank', elements: [box] }] };

const Live = React.forwardRef(function Live({ width, height }, ref) {
  const history = useDeckHistory(deck);
  useImperativeHandle(ref, () => history, [history]);
  return (
    <div style={{ position: 'fixed', left: 0, top: 0, width, height }}>
      <StagecraftEditor deck={history.deck} onDeckChange={history.commit} onUndo={history.undo} onRedo={history.redo}
        canUndo={history.canUndo} canRedo={history.canRedo} keyboardScope="window" style={{ height: '100%' }} />
    </div>
  );
});
let surface;
async function open({ width = 1280, height = 800 } = {}) {
  const live = React.createRef();
  const view = render(<Live ref={live} width={width} height={height} />);
  await surface.ready();
  const text = () => live.current.deck.slides[0].elements[0];
  const frame = () => view.container.querySelector('.slide-frame').getBoundingClientRect();
  const middle = () => { const f = frame(); const s = f.width / 1920; return { x: f.left + (box.x + box.w / 2) * s, y: f.top + (box.y + box.h / 2) * s }; };
  return { ...view, text, frame, middle, history: () => live.current };
}
const field = () => screen.queryByRole('textbox', { name: 'Text box' });
async function pressAt(point) {
  const target = document.elementFromPoint(point.x, point.y);
  await userEvent.setup().pointer({ keys: '[MouseLeft]', target, coords: { clientX: point.x, clientY: point.y } });
}

describe.each(SURFACES)('%s', (_, given) => {
  useSurface(given);
  beforeAll(() => { surface = given; });

  describe('typing in a text box on the slide', () => {
    it('opens the text in place on a press on the selected box, and keeps the typing when left', async () => {
      const view = await open();
      await pressAt(view.middle());
      expect(field()).toBeNull();
      await pressAt(view.middle());
      const input = await waitFor(() => { const node = field(); expect(node).not.toBeNull(); return node; });
      expect(input).toHaveFocus();
      expect(input).toHaveValue('Hello');
      const scale = view.frame().width / 1920;
      expect(parseFloat(getComputedStyle(input).fontSize)).toBeCloseTo(48 * scale, 0);
      await userEvent.setup().keyboard('{Control>}a{/Control}Hi there');
      await pressAt({ x: view.frame().left + 8, y: view.frame().top + 8 });
      expect(field()).toBeNull();
      expect(view.text().content).toBe('Hi there');
      act(() => view.history().undo());
      expect(view.text().content).toBe('Hello');
    });

    it('shows the text once while typing: the box on the slide gives its place to the field', async () => {
      const view = await open();
      await pressAt(view.middle());
      await pressAt(view.middle());
      await waitFor(() => expect(field()).toHaveFocus());
      const slideText = [...view.container.querySelector('.slide-frame').querySelectorAll('div')].filter((node) => node.textContent === 'Hello' && node.children.length === 0);
      expect(slideText).toEqual([]);
    });

    it('keeps line breaks typed with Enter, and gives the typing up on Escape', async () => {
      const view = await open();
      await pressAt(view.middle());
      await pressAt(view.middle());
      await waitFor(() => expect(field()).toHaveFocus());
      await userEvent.setup().keyboard('{Control>}a{/Control}One{Enter}Two{Escape}');
      expect(field()).toBeNull();
      expect(view.text().content).toBe('Hello');
      await pressAt(view.middle());
      await waitFor(() => expect(field()).toHaveFocus());
      await userEvent.setup().keyboard('{Control>}a{/Control}One{Enter}Two');
      await pressAt({ x: view.frame().left + 8, y: view.frame().top + 8 });
      expect(view.text().content).toBe('One\nTwo');
    });

    it('opens on a double press on a box that was not selected', async () => {
      const view = await open();
      const point = view.middle();
      const target = document.elementFromPoint(point.x, point.y);
      await userEvent.setup().pointer([{ keys: '[MouseLeft]', target, coords: { clientX: point.x, clientY: point.y } }, { keys: '[MouseLeft]', target, coords: { clientX: point.x, clientY: point.y } }]);
      await waitFor(() => expect(field()).toHaveFocus());
    });

    it('on a phone, opens a 16 px field big enough to type in, on a tap on the selected box', async () => {
      const view = await open({ width: 390, height: 844 });
      await commands.touchGesture([view.middle()]);
      // The second tap is on the selected box: it is pressed once the first tap's selection is drawn.
      await waitFor(() => expect(surface.handles()).toBeGreaterThan(0));
      await commands.touchGesture([view.middle()]);
      const input = await waitFor(() => { const node = field(); expect(node).not.toBeNull(); return node; });
      expect(input).toHaveFocus();
      expect(parseFloat(getComputedStyle(input).fontSize)).toBeGreaterThanOrEqual(16);
      const rect = input.getBoundingClientRect();
      expect(rect.width).toBeGreaterThanOrEqual(160);
      expect(rect.height).toBeGreaterThanOrEqual(64);
      expect(rect.left).toBeGreaterThanOrEqual(0);
      expect(rect.right).toBeLessThanOrEqual(390);
      await userEvent.setup().keyboard('{Control>}a{/Control}Phone');
      await commands.touchGesture([{ x: view.frame().left + 6, y: view.frame().top + 6 }]);
      expect(view.text().content).toBe('Phone');
    });
  });

  describe("typing in a slide's own text on a phone", () => {
    const cover = { theme: 'indigo', title: 'Deck', sections: [{ id: 'sec', name: 'Main', slides: ['c'] }], slides: [{ id: 'c', layout: 'cover', title: 'Quarterly review' }] };
    const Cover = React.forwardRef(function Cover(_, ref) {
      const history = useDeckHistory(cover);
      useImperativeHandle(ref, () => history, [history]);
      return (
        <div style={{ position: 'fixed', left: 0, top: 0, width: 390, height: 844 }}>
          <StagecraftEditor deck={history.deck} onDeckChange={history.commit} style={{ height: '100%' }} />
        </div>
      );
    });

    it('puts the caret in the title on a tap, as a double press does with a mouse', async () => {
      const live = React.createRef();
      const view = render(<Cover ref={live} />);
      await surface.ready();
      const frame = await settledRect(() => view.container.querySelector('.slide-frame').getBoundingClientRect());
      const scale = frame.width / 1920;
      // The cover's title stands 160 px above the foot, 80 px from the left.
      await commands.touchGesture([{ x: frame.left + 200 * scale, y: frame.top + 850 * scale }]);
      await waitFor(() => expect(document.activeElement).toBe(view.container.querySelector('.slide-frame h1')));
      await userEvent.setup().keyboard('{Control>}a{/Control}Year in review');
      await commands.touchGesture([{ x: view.container.querySelector('.slide-frame').getBoundingClientRect().left + 6, y: view.container.querySelector('.slide-frame').getBoundingClientRect().top + 6 }]);
      await waitFor(() => expect(live.current.deck.slides[0].title).toBe('Year in review'));
    });
  });
});
