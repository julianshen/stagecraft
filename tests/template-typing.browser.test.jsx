// Typing in a template's own text as it is drawn on the canvas stage (docs/CANVAS-EDITOR.md, K6.5b): the title, an item,
// a cell of the Table layout. The painter draws the field in its place in the layout, which moves as it grows; the keys
// here are the browser's real ones.
import React, { useImperativeHandle } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';

import { StagecraftEditor } from '../packages/react/src/StagecraftEditor.jsx';
import { useDeckHistory } from '../packages/react/src/hooks/useDeckHistory.js';
import { buildScene, elementNode } from '../packages/renderer/src/canvas/scene.js';
import { envMetrics } from '../packages/renderer/src/canvas/paint.js';
import { sharedPaintEnv } from '../packages/renderer/src/canvas/assets.js';
import { caretMap } from '../packages/renderer/src/canvas/caretMap.js';
import { IS_MAC } from '../packages/react/src/lib/commands.js';
import { injectChromeSheets } from './helpers/chromeCss.js';
import { useDesktopPage } from './helpers/desktopPage.js';
import slidesCss from '../packages/react/src/styles/slides.css?raw';
import { SURFACES, press, pressAt, useSurface } from './helpers/slideSurfaces.js';

beforeAll(() => injectChromeSheets(slidesCss));
useDesktopPage();
afterEach(cleanup);
const STAGE = SURFACES[1][1];

const MOD = IS_MAC ? 'Meta' : 'Control';
const RED = '#ff0000';
const Live = React.forwardRef(function Live({ deck }, ref) {
  const history = useDeckHistory(deck);
  useImperativeHandle(ref, () => history, [history]);
  return (
    <div style={{ position: 'fixed', left: 0, top: 0, width: 1280, height: 800 }}>
      <StagecraftEditor deck={history.deck} onDeckChange={history.commit} onUndo={history.undo} onRedo={history.redo}
        canUndo={history.canUndo} canRedo={history.canRedo} style={{ height: '100%' }} />
    </div>
  );
});
async function open(slide, surface = STAGE) {
  const live = React.createRef();
  const deck = { theme: 'indigo', title: 'Deck', sections: [{ id: 'sec', name: 'Main', slides: ['one'] }], slides: [{ id: 'one', elements: [], ...slide }] };
  const view = render(<Live ref={live} deck={deck} />);
  await surface.ready();
  const now = () => live.current.deck.slides[0];
  const at = (x, y) => { const f = view.container.querySelector('.slide-frame').getBoundingClientRect(), s = f.width / 1920; return { x: f.left + x * s, y: f.top + y * s }; };
  const elOf = (key) => buildScene(now(), undefined, { deck: live.current.deck, sectionName: 'Main', num: 1, total: 1, metrics: envMetrics(sharedPaintEnv) }).fields.find((f) => f.path.join('.') === key).el;
  // Where on the screen the caret stands at an offset of a field.
  const point = (key, offset) => {
    const el = elOf(key), c = caretMap(elementNode({ ...el, x: 0, y: 0 }), sharedPaintEnv).caretAt(offset);
    return at(el.x + Math.max(3, Math.min(c.x + 2, el.w - 3)), el.y + c.y + c.height / 2);
  };
  return { ...view, live: () => live.current, now, at, elOf, point };
}
const field = () => document.querySelector('.slide-text-editor textarea');
const box = () => { const s = document.querySelector('.slide-frame').getBoundingClientRect().width / 1920, { style } = document.querySelector('.slide-text-editor'); return Object.fromEntries(['left', 'top', 'width', 'height'].map((k) => [k, parseFloat(style[k]) / s])); };
const bar = () => document.querySelector('.format-toolbar');
const html = () => document.querySelector('.slide-frame [contenteditable="true"]');
async function typeAt(view, key, offset) {
  await pressAt(view.point(key, offset), 2);
  await waitFor(() => expect(field()).toHaveFocus());
}
const cover = { layout: 'cover', title: 'Quarterly review', eyebrow: 'Q3', subtitle: 'Sub' };
const agenda = { layout: 'agenda', eyebrow: 'Today', title: 'Plan', items: [{ n: '01', t: 'One', d: 'First' }, { n: '02', t: 'Two', d: 'Second' }] };

describe('typing in a template\'s text on the canvas stage', () => {
  useSurface(STAGE);

  it('puts the caret where the title is pressed, and writes what is typed as one step', async () => {
    const view = await open(cover);
    await typeAt(view, 'title', 9);
    expect(html()).toBeNull();
    expect(field()).toHaveAccessibleName('Title');
    expect(field().selectionStart).toBe(9);
    await press(' big{Enter}');
    expect(field()).toBeNull();
    expect(view.now().title).toBe('Quarterly big review');
    expect(view.container.querySelector('.stagecraft-editor')).toHaveFocus();
    act(() => view.live().undo());
    expect(view.now().title).toBe('Quarterly review');
  });

  it('draws the field once, and moves what follows as it grows', async () => {
    const view = await open({ layout: 'text', title: 'Short', body: 'Body' });
    const before = view.elOf('title');
    await typeAt(view, 'title', 5);
    expect(box().height).toBeCloseTo(before.h, 0);
    await press(' and then a title that is a good deal longer than one line of it');
    expect(box().height).toBeGreaterThan(before.h * 1.8);
    const y = view.elOf('body').y;
    await press('{Enter}');
    expect(view.elOf('body').y).toBeGreaterThan(y + before.h * 0.8);
  });

  it('gives up on Escape, writes on a press elsewhere, and writes nothing where nothing was typed', async () => {
    const view = await open({ ...cover, title: undefined });
    await typeAt(view, 'title', 2);
    expect(field().value).toBe('Deck'); // the deck's title, shown in place of none
    await press('{Enter}');
    expect(view.live().canUndo).toBe(false);
    await typeAt(view, 'title', 4);
    await press('s{Escape}');
    expect(view.live().canUndo).toBe(false);
    await typeAt(view, 'title', 4);
    await press('s');
    await pressAt(view.at(1700, 300));
    expect(field()).toBeNull();
    expect(view.now().title).toBe('Decks');
  });

  it('formats the words selected in it, from the bar and the keys, and goes back by its own undo', async () => {
    const view = await open(cover);
    await typeAt(view, 'title', 0);
    expect(bar()).not.toBeNull();
    await press('{Shift>}' + '{ArrowRight}'.repeat(9) + '{/Shift}');
    expect(field().selectionEnd).toBe(9);
    await press(`{${MOD}>}i{/${MOD}}`);
    act(() => bar().querySelector('[aria-label="Increase size"]').click());
    await press(`{${MOD}>}z{/${MOD}}{Enter}`);
    expect(view.now().fmt).toEqual({ title: { runs: [{ text: 'Quarterly', italic: true }, { text: ' review' }] } });
    expect(view.now().title).toBe('Quarterly review');
  });

  it('keeps the colour between two edits made in it', async () => {
    const runs = [{ text: 'One ' }, { text: 'red', color: RED }, { text: ' word' }];
    const view = await open({ ...cover, title: 'One red word', fmt: { title: { runs } } });
    await typeAt(view, 'title', 0);
    await press('x{End}y{Enter}');
    expect(view.now().fmt.title.runs).toEqual([{ text: 'xOne ' }, { text: 'red', color: RED }, { text: ' wordy' }]);
  });

  it('goes from field to field with Tab and Shift+Tab, all of each selected, an empty one too, and out past the last', async () => {
    const view = await open(agenda);
    await typeAt(view, 'items.0.t', 3);
    await press('!{Tab}');
    expect(view.now().items[0].t).toBe('One!');
    expect(field()).toHaveAccessibleName('Items 1 description');
    expect([field().selectionStart, field().selectionEnd]).toEqual([0, 5]);
    await press('Changed{Shift>}{Tab}{/Shift}');
    expect(field().value).toBe('One!');
    expect(view.now().items[0]).toEqual({ n: '01', t: 'One!', d: 'Changed' });
    await press('{Tab}'.repeat(5));
    expect(field()).toBeNull();
    expect(view.container.querySelector('.stagecraft-editor')).toHaveFocus();
    expect(view.now().items[1]).toEqual(agenda.items[1]);
  });

  it('types in a field with nothing in it that Tab comes to', async () => {
    const view = await open({ ...cover, eyebrow: undefined });
    await typeAt(view, 'title', 0);
    await press('{Shift>}{Tab}{/Shift}');
    expect(field()).toHaveAccessibleName('Eyebrow');
    expect(box().height).toBeGreaterThan(10);
    await press('New{Enter}');
    expect(view.now().eyebrow).toBe('New');
  });

  it('opens the first field with Enter when nothing is selected', async () => {
    const view = await open(agenda);
    act(() => view.container.querySelector('.stagecraft-editor').focus());
    await press('{Enter}');
    expect(field()).toHaveAccessibleName('Eyebrow');
    await press('Now{Enter}');
    expect(view.now().eyebrow).toBe('Now');
  });

  it('is one paragraph: lines pasted in it are joined by spaces', async () => {
    const view = await open(cover);
    await typeAt(view, 'title', 0);
    const input = field();
    act(() => { input.setRangeText('a\nb\n', 0, 0, 'end'); fireEvent.input(input, { inputType: 'insertFromPaste' }); });
    expect(input.value).toBe('a b Quarterly review');
    expect(input.selectionStart).toBe(4);
    await press('{Enter}');
    expect(view.now().title).toBe('a b Quarterly review');
  });

  it('types in capitals as they are kept, and before the full stop that is the layout\'s', async () => {
    const view = await open({ layout: 'thanks', title: 'So long', eyebrow: 'the end' });
    await typeAt(view, 'title', 7);
    await press('{End}');
    expect(field().selectionStart).toBe(7);
    await press(' all{Enter}');
    expect(view.now().title).toBe('So long all');
    const kpi = await (cleanup(), open({ layout: 'kpi', title: 'T', eyebrow: 'low', kpis: [{ label: 'revenue', val: '1' }] }));
    await typeAt(kpi, 'kpis.0.label', 7);
    await press('s{Enter}');
    expect(kpi.now().kpis[0].label).toBe('revenues');
  });

  it('types in a cell of the Table layout', async () => {
    const view = await open({ layout: 'table', title: 'T', columns: ['A', 'B'], rows: [['one', 'two'], ['three', 'four']] });
    await typeAt(view, 'rows.0.1', 3);
    expect(field()).toHaveAccessibleName('Row 1, column 2');
    await press('!{Tab}');
    expect(field()).toHaveAccessibleName('Row 2, column 1');
    expect(view.now().rows).toEqual([['one', 'two!'], ['three', 'four']]);
  });

  it('closes, writing nothing, when the field\'s place goes', async () => {
    const view = await open(agenda);
    await typeAt(view, 'items.1.t', 3);
    await press('!');
    act(() => view.live().commit((deck) => ({ ...deck, slides: [{ ...deck.slides[0], items: [{ t: 'New' }, ...agenda.items] }] })));
    await waitFor(() => expect(field()).toBeNull());
    expect(view.now().items.map((it) => it.t)).toEqual(['New', 'One', 'Two']);
  });

  it('writes an input method\'s words when the field is left while it composes', async () => {
    const view = await open(cover);
    await typeAt(view, 'title', 0);
    const input = field();
    fireEvent.compositionStart(input);
    input.setRangeText('年度', 0, 0, 'end');
    fireEvent.input(input);
    await pressAt(view.at(1700, 300));
    expect(view.live().canUndo).toBe(false);
    fireEvent.compositionEnd(input, { data: '年度' });
    await waitFor(() => expect(view.now().title).toBe('年度Quarterly review'));
  });

  it('goes on in the HTML slide for text from right to left', async () => {
    const view = await open(cover);
    await typeAt(view, 'title', 0);
    const input = field();
    act(() => { input.setRangeText('שלום ', 0, 0, 'end'); fireEvent.input(input); });
    await waitFor(() => expect(html()).not.toBeNull());
    expect(field()).toBeNull();
    expect(document.activeElement).toHaveTextContent('שלום Quarterly review');
    expect(getSelection().focusOffset).toBe(5);
    await press('{Enter}');
    expect(view.now().title).toBe('שלום Quarterly review');
    // And from the start, where it has such text.
    await pressAt(view.at(200, 860), 2);
    expect(field()).toBeNull();
    expect(html()).not.toBeNull();
  });

  it('gives up what was typed before the text turned right to left, too', async () => {
    const view = await open(cover);
    await typeAt(view, 'title', 0);
    const input = field();
    act(() => { input.setRangeText('של', 0, 0, 'end'); fireEvent.input(input); });
    await waitFor(() => expect(html()).not.toBeNull());
    await press('{Escape}');
    expect(view.now().title).toBe('Quarterly review');
    expect(view.live().canUndo).toBe(false);
    expect(view.container.querySelector('.stagecraft-editor')).toHaveFocus();
  });
});

describe.each(SURFACES)('a template\'s text from the keyboard, %s', (_, surface) => {
  useSurface(surface);

  it('leaves Enter to an open menu', async () => {
    const view = await open(agenda, surface);
    const { x, y } = view.at(1700, 900);
    fireEvent.contextMenu(document.elementFromPoint(x, y), { clientX: x, clientY: y, button: 2 });
    await waitFor(() => expect(document.querySelector('[role="menu"]')).not.toBeNull());
    await press('{ArrowDown}{Enter}');
    expect(document.querySelector('[role="menu"]')).toHaveAccessibleName('Change layout'); // the first item's own menu
    expect(field() ?? html()?.matches(':focus') ?? null).toBeFalsy();
  });

  it.each(['{Enter}', '{Escape}'])('gives the focus back to the editor on %s', async (key) => {
    const view = await open({ ...agenda, eyebrow: 'שלום' }, surface);
    const root = view.container.querySelector('.stagecraft-editor');
    act(() => root.focus());
    await press('{Enter}');
    expect(html()).toHaveFocus();
    await press(`x${key}`);
    expect(root).toHaveFocus();
    expect(view.now().eyebrow).toBe(key === '{Enter}' ? 'x' : 'שלום');
  });
});

describe('a template\'s text on the HTML surface', () => {
  useSurface(SURFACES[0][1]);

  it('keeps the colour between two edits made in it before it is left', async () => {
    const runs = [{ text: 'One ' }, { text: 'red', color: RED }, { text: ' word' }];
    const view = await open({ ...cover, title: 'One red word', fmt: { title: { runs } } }, SURFACES[0][1]);
    const title = view.container.querySelector('.slide-frame h1');
    act(() => title.focus());
    getSelection().collapse(title, 0);
    await press('x{End}y{Enter}');
    expect(view.now().fmt.title.runs).toEqual([{ text: 'xOne ' }, { text: 'red', color: RED }, { text: ' wordy' }]);
  });

  it('opens the first field with Enter when nothing is selected', async () => {
    const view = await open(agenda, SURFACES[0][1]);
    act(() => view.container.querySelector('.stagecraft-editor').focus());
    await press('{Enter}');
    expect(document.activeElement).toHaveTextContent('Today');
    expect(getSelection().toString().toLowerCase()).toBe('today'); // (shown in capitals)
  });

  it('lets the mouse into a field that was opened with Enter', async () => {
    const view = await open({ ...agenda, eyebrow: 'Today' }, SURFACES[0][1]);
    act(() => view.container.querySelector('.stagecraft-editor').focus());
    await press('{Enter}');
    const under = () => { const r = html().getBoundingClientRect(); return document.elementFromPoint(r.left + 5, r.top + r.height / 2); };
    expect(under()).toBe(html());
    await press('{Escape}');
    expect(under().closest('.elements-overlay')).not.toBeNull();
  });

  it('takes the mouse back when the field is gone without a blur, as in Firefox', async () => {
    const view = await open({ ...agenda, eyebrow: 'Today' }, SURFACES[0][1]);
    act(() => view.container.querySelector('.stagecraft-editor').focus());
    await press('{Enter}');
    const mute = (e) => e.stopImmediatePropagation();
    window.addEventListener('blur', mute, true);
    try {
      act(() => view.live().commit((deck) => ({ ...deck, slides: [{ ...deck.slides[0], layout: 'blank' }] })));
    } finally { window.removeEventListener('blur', mute, true); }
    expect(html()).toBeNull();
    expect(getComputedStyle(view.container.querySelector('.elements-overlay')).pointerEvents).not.toBe('none');
  });
});
