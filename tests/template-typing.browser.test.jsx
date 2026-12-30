// Typing in a template's own text as it is drawn on the canvas stage (docs/CANVAS-EDITOR.md, K6.5b): the title, an item,
// a cell of the Table layout. The painter draws the field in its place in the layout, which moves as it grows; the keys
// here are the browser's real ones.
import React, { useImperativeHandle } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';

import { StagecraftEditor } from '../packages/react/src/StagecraftEditor.jsx';
import { useDeckHistory } from '../packages/react/src/hooks/useDeckHistory.js';
import { buildScene, elementNode } from '../packages/renderer/src/canvas/scene.js';
import { envMetrics, paintNode, paintSlide } from '../packages/renderer/src/canvas/paint.js';
import { sharedPaintEnv } from '../packages/renderer/src/canvas/assets.js';
import { caretMap } from '../packages/renderer/src/canvas/caretMap.js';
import { IS_MAC } from '../packages/react/src/lib/commands.js';
import { injectChromeSheets } from './helpers/chromeCss.js';
import { useDesktopPage } from './helpers/desktopPage.js';
import slidesCss from '../packages/react/src/styles/slides.css?raw';
import { HTML, STAGE, SURFACES, press, pressAt, useSurface } from './helpers/slideSurfaces.js';

beforeAll(() => injectChromeSheets(slidesCss));
useDesktopPage();
afterEach(cleanup);

const MOD = IS_MAC ? 'Meta' : 'Control';
const RED = '#ff0000';
const Live = React.forwardRef(function Live({ deck, width = 1280, height = 800 }, ref) {
  const history = useDeckHistory(deck);
  useImperativeHandle(ref, () => history, [history]);
  return (
    <div style={{ position: 'fixed', left: 0, top: 0, width, height }}>
      <StagecraftEditor deck={history.deck} onDeckChange={history.commit} onUndo={history.undo} onRedo={history.redo}
        canUndo={history.canUndo} canRedo={history.canRedo} style={{ height: '100%' }} />
    </div>
  );
});
async function open(slide, surface = STAGE, size) {
  const live = React.createRef();
  const deck = { theme: 'indigo', title: 'Deck', sections: [{ id: 'sec', name: 'Main', slides: ['one'] }], slides: [{ id: 'one', elements: [], ...slide }] };
  const view = render(<Live ref={live} deck={deck} {...size} />);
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
const plain = () => document.querySelector('.slide-frame textarea.text-box-field'); // over what it types in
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

  describe('from right to left', () => {
    const typeIn = (input, words) => act(() => { input.setRangeText(words, 0, 0, 'end'); fireEvent.input(input); });

    it('goes on in a plain field, with the caret where it was', async () => {
      const view = await open(cover);
      await typeAt(view, 'title', 0);
      typeIn(field(), 'שלום ');
      await waitFor(() => expect(plain()).toHaveFocus());
      expect(html()).toBeNull();
      expect(plain()).toHaveValue('שלום Quarterly review');
      expect(plain()).toHaveAccessibleName('Title');
      expect([plain().selectionStart, plain().selectionEnd]).toEqual([5, 5]);
      await press('x{Enter}');
      expect(view.now().title).toBe('שלום xQuarterly review');
      act(() => view.live().undo());
      expect(view.live().canUndo).toBe(false);
    });

    it('has the caret after the words in a browser that does not tell where it is pressed', async () => {
      const view = await open({ ...cover, title: 'Plan שלום' });
      const place = vi.spyOn(document, 'caretPositionFromPoint').mockReturnValue(null);
      try { await pressAt(view.at(100, 860), 2); } finally { place.mockRestore(); }
      expect([plain().selectionStart, plain().selectionEnd]).toEqual([9, 9]);
    });

    it('opens in one where it has such text, with the caret where it is pressed, and goes on from there with Tab', async () => {
      const view = await open({ ...cover, title: 'Plan שלום' });
      await pressAt(view.at(100, 860), 2);
      expect(plain()).toHaveFocus();
      expect(plain().selectionStart).toBe(plain().selectionEnd);
      expect(plain().selectionStart).toBeLessThan(3);
      // Where the title is drawn, to the line.
      const { h } = view.elOf('title');
      expect(parseFloat(plain().style.height) / parseFloat(plain().style.fontSize)).toBeCloseTo(h / view.elOf('title').fontSize, 1);
      await press('{Tab}');
      expect(field()).toHaveAccessibleName('Subtitle');
      await press('{Shift>}{Tab}{/Shift}');
      expect(plain()).toHaveAccessibleName('Title');
      expect(view.live().canUndo).toBe(false);
    });

    it('gives up all that was typed and formatted before it turned, too', async () => {
      const view = await open(cover);
      await typeAt(view, 'title', 0);
      await press('{Shift>}{ArrowRight}{/Shift}');
      await press(`{${MOD}>}b{/${MOD}}`);
      typeIn(field(), 'של');
      await waitFor(() => expect(plain()).toHaveFocus());
      await press('{Escape}');
      expect(view.now()).toMatchObject({ title: 'Quarterly review' });
      expect(view.live().canUndo).toBe(false);
      expect(view.container.querySelector('.stagecraft-editor')).toHaveFocus();
    });

    it('keeps what was formatted before it turned', async () => {
      const view = await open(cover);
      await typeAt(view, 'title', 0);
      await press('{Shift>}' + '{ArrowRight}'.repeat(9) + '{/Shift}');
      await press(`{${MOD}>}i{/${MOD}}{End}`);
      act(() => { const input = field(), at = input.value.length; input.setRangeText(' של', at, at, 'end'); fireEvent.input(input); });
      await waitFor(() => expect(plain()).toHaveFocus());
      await press('{Enter}');
      expect(view.now().fmt.title.runs).toEqual([{ text: 'Quarterly', italic: true }, { text: ' review של' }]);
    });
  });

  describe('by touch', () => {
    const phone = { width: 390, height: 844 };
    const tap = (view, key) => { const el = view.elOf(key); return pressAt(view.at(el.x + Math.min(el.w, 200) / 2, el.y + el.h / 2), 2); };

    it('is typed in a field large enough to read, over where it is drawn, as one step', async () => {
      const view = await open(cover, STAGE, phone);
      await tap(view, 'title');
      expect(html()).toBeNull();
      expect(plain()).toHaveFocus();
      expect(plain()).toHaveValue('Quarterly review');
      expect(parseFloat(getComputedStyle(plain()).fontSize)).toBeGreaterThanOrEqual(16);
      await press('Year{Enter}');
      expect(plain()).toBeNull();
      expect(view.now().title).toBe('Year');
      act(() => view.live().undo());
      expect(view.live().canUndo).toBe(false);
    });

    it('is formatted as a whole from the bar, an empty one too, with its words', async () => {
      const view = await open(cover, STAGE, phone);
      await tap(view, 'title');
      const button = (name) => bar().querySelector(`[aria-label="${name}"]`);
      expect(button('Bold')).toHaveAttribute('aria-pressed', 'true'); // a title is
      act(() => button('Italic').click());
      expect(button('Italic')).toHaveAttribute('aria-pressed', 'true');
      expect(getComputedStyle(plain()).fontStyle).toBe('italic');
      const size = view.elOf('title').fontSize;
      act(() => button('Increase size').click());
      expect(view.live().canUndo).toBe(false);
      await press('{Enter}');
      expect(view.now().fmt).toEqual({ title: { italic: true, fontSize: size + 2 } });
      await tap(view, 'title');
      await press('{Backspace}');
      act(() => button('Underline').click());
      await press('New{Enter}');
      expect(view.now()).toMatchObject({ title: 'New', fmt: { title: { italic: true, underline: true } } });
    });

    it('is a chart\'s label too, with nothing to format it by', async () => {
      const view = await open({ layout: 'chart', title: 'T', chartType: 'bar', chart: { categories: ['North', 'South'], series: [{ name: 'A', values: [1, 2] }] } }, STAGE, phone);
      const el = view.elOf('chart.categories.0');
      await pressAt(view.at(el.x + el.w / 2, el.y + el.h / 2), 2);
      expect(plain()).toHaveAccessibleName('Category 1');
      expect(bar()).toBeNull();
      await press('East{Enter}');
      expect(view.now().chart.categories).toEqual(['East', 'South']);
    });
  });

  describe('a label', () => {
    const chart = { layout: 'chart', title: 'T', chartType: 'bar', chart: { categories: ['North', 'South'], series: [{ name: 'A', values: [1, 2] }, { name: 'B', values: [2, 1] }] } };
    const middle = (view, key) => { const el = view.elOf(key); return view.at(el.x + el.w / 2, el.y + el.h / 2); };

    it('of a chart is typed in where it is drawn, and Tab goes to the next', async () => {
      const view = await open(chart);
      await pressAt(middle(view, 'chart.categories.0'), 2);
      expect(html()).toBeNull();
      expect(field()).toHaveAccessibleName('Category 1');
      expect(field().selectionStart).toBeGreaterThan(0);
      expect(field().selectionStart).toBeLessThan(5);
      await press('{End}ern{Tab}');
      expect(field()).toHaveAccessibleName('Category 2');
      expect(view.now().chart).toEqual({ ...chart.chart, categories: ['Northern', 'South'] });
      await press('{Tab}');
      expect(field()).toHaveAccessibleName('Series 1 name');
      await press('All{Enter}');
      expect(view.now().chart.series.map((s) => s.name)).toEqual(['All', 'B']);
    });

    // The words put on a canvas by `draw`: where their ink is, in slide px.
    function inkOf(under, draw) {
      const pixels = (paint) => {
        const ctx = new OffscreenCanvas(1920, 1080).getContext('2d', { willReadFrequently: true });
        paintSlide(ctx, under, sharedPaintEnv);
        paint?.(ctx);
        return ctx.getImageData(0, 0, 1920, 1080).data;
      };
      const a = pixels(), b = pixels(draw), ink = [Infinity, Infinity, -1, -1];
      for (let i = 0; i < a.length; i += 4) {
        if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) < 90) continue;
        const x = (i / 4) % 1920, y = Math.floor(i / 4 / 1920);
        ink[0] = Math.min(ink[0], x); ink[1] = Math.min(ink[1], y); ink[2] = Math.max(ink[2], x); ink[3] = Math.max(ink[3], y);
      }
      return ink;
    }
    it.each([
      ['bar chart', 'chart.categories.1', chart], ['bar chart', 'chart.series.1.name', chart], ['donut', 'chart.categories.0', { ...chart, chartType: 'donut' }],
      ...['months.3', 'lanes.1.name', 'lanes.0.items.0.lbl', 'lanes.1.items.2.lbl'].map((key) => ['roadmap', key, { layout: 'roadmap' }]),
    ])('of a %s is typed in where it is drawn: %s', (_, key, slide) => {
      const scene = (typing) => buildScene({ id: 's', title: 'T', elements: [], ...slide }, undefined, { deck: {}, num: 1, total: 1, typing, metrics: envMetrics(sharedPaintEnv) });
      const bare = scene(key), node = elementNode(bare.fields.find((f) => f.key === key).el);
      const itemsOf = ({ nodes }) => nodes.find((n) => n.kind === 'graphic').graphic.items.map((it) => JSON.stringify(it));
      const whole = scene().nodes.find((n) => n.kind === 'graphic'), others = itemsOf(bare);
      const label = { ...whole, graphic: { ...whole.graphic, items: whole.graphic.items.filter((it) => !others.includes(JSON.stringify(it))) } };
      expect(label.graphic.items).toHaveLength(1);
      const typed = inkOf(bare, (ctx) => paintNode(ctx, node, sharedPaintEnv)), drawn = inkOf(bare, (ctx) => paintNode(ctx, label, sharedPaintEnv));
      expect(drawn[2]).toBeGreaterThan(drawn[0]);
      // On its baseline, from where it starts or round its middle. (How wide it is depends on the font: the graphic has
      // another one where the slide's is not installed.)
      const where = ([left, , right, bottom]) => [node.paragraphs[0].align === 'center' ? (left + right) / 2 : left, bottom];
      where(typed).forEach((at, i) => expect(Math.abs(at - where(drawn)[i]), `${typed} / ${drawn}`).toBeLessThanOrEqual(i ? 1 : 2));
    });

    it('of a roadmap writes the whole of it, as one step', async () => {
      const view = await open({ layout: 'roadmap', title: 'T' });
      await pressAt(view.point('lanes.0.items.0.lbl', 2), 2);
      expect(field()).toHaveAccessibleName('Lane 1, item 1');
      expect(field().selectionStart).toBe(2);
      await press('{Home}The {Enter}');
      expect(view.now().lanes[0].items[0].lbl).toBe('The Workflow GA');
      expect(view.now().lanes).toHaveLength(4);
      expect(view.now().todayIndex).toBe(3.5);
      act(() => view.live().undo());
      expect(view.now().lanes).toBeUndefined();
    });

    it('stays on one line, and has no formatting', async () => {
      const view = await open({ layout: 'roadmap', title: 'T' });
      await pressAt(view.point('months.0', 0), 2);
      const { height } = box();
      expect(bar()).toBeNull();
      await press(`{${MOD}>}a{/${MOD}}{${MOD}>}b{/${MOD}}{End} and a good deal more than fits`);
      expect(box().height).toBeCloseTo(height, 1);
      await press('{Enter}');
      expect(view.now().months[0]).toBe('Jul and a good deal more than fits');
      expect(view.now().fmt).toBeUndefined();
    });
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
    expect(surface === STAGE ? plain() : html()).toHaveFocus();
    await press(`x${key}`);
    expect(root).toHaveFocus();
    expect(view.now().eyebrow).toBe(key === '{Enter}' ? 'x' : 'שלום');
  });
});

describe('a template\'s text on the HTML surface', () => {
  useSurface(HTML);

  it('keeps the colour between two edits made in it before it is left', async () => {
    const runs = [{ text: 'One ' }, { text: 'red', color: RED }, { text: ' word' }];
    const view = await open({ ...cover, title: 'One red word', fmt: { title: { runs } } }, HTML);
    const title = view.container.querySelector('.slide-frame h1');
    act(() => title.focus());
    getSelection().collapse(title, 0);
    await press('x{End}y{Enter}');
    expect(view.now().fmt.title.runs).toEqual([{ text: 'xOne ' }, { text: 'red', color: RED }, { text: ' wordy' }]);
  });

  it('opens the first field with Enter when nothing is selected', async () => {
    const view = await open(agenda, HTML);
    act(() => view.container.querySelector('.stagecraft-editor').focus());
    await press('{Enter}');
    expect(document.activeElement).toHaveTextContent('Today');
    expect(getSelection().toString().toLowerCase()).toBe('today'); // (shown in capitals)
  });

  it('lets the mouse into a field that was opened with Enter', async () => {
    const view = await open({ ...agenda, eyebrow: 'Today' }, HTML);
    act(() => view.container.querySelector('.stagecraft-editor').focus());
    await press('{Enter}');
    const under = () => { const r = html().getBoundingClientRect(); return document.elementFromPoint(r.left + 5, r.top + r.height / 2); };
    expect(under()).toBe(html());
    await press('{Escape}');
    expect(under().closest('.elements-overlay')).not.toBeNull();
  });

  it('takes the mouse back when the field is gone without a blur, as in Firefox', async () => {
    const view = await open({ ...agenda, eyebrow: 'Today' }, HTML);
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
