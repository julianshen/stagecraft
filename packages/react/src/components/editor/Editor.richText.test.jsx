// Properties sets the type of formatted text for the whole box, in the deck itself.
import React, { useImperativeHandle } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import Editor from './Editor.jsx';
import { useDeckHistory } from '../../hooks/useDeckHistory.js';

const origRO = globalThis.ResizeObserver;
beforeAll(() => { globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }; });
afterAll(() => { globalThis.ResizeObserver = origRO; });
// Every edit in a test lands in the same instant, so only isolated commits make separate undo steps.
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(0); });
afterEach(() => vi.useRealTimers());

const deckOf = (slides) => ({ theme: 'indigo', title: 'D', sections: [{ id: 's', name: 'S', slides: slides.map((slide) => slide.id) }], slides });
const textSlide = (id, elements = []) => ({ id, layout: 'text', title: id, body: '', elements });

const Live = React.forwardRef(function Live({ deck, layoutVariant = 'standard' }, ref) {
  const history = useDeckHistory(deck);
  useImperativeHandle(ref, () => history, [history]);
  return (
    <Editor deck={history.deck} onDeckChange={history.commit} accent="indigo" layoutVariant={layoutVariant}
      density="comfortable" onPresent={() => {}} onOpenExport={() => {}} onUndo={history.undo} onRedo={history.redo}
      canUndo={history.canUndo} canRedo={history.canRedo} />
  );
});
function open(deck, props) {
  const live = React.createRef();
  const view = render(<Live ref={live} deck={deck} {...props} />);
  return { ...view, deck: () => live.current.deck, undo: () => act(() => live.current.undo()), canUndo: () => live.current.canUndo };
}

it('takes the last formatting off a text box when its type is set for all of it', () => {
  const text = { id: 't', type: 'text', x: 0, y: 0, w: 400, h: 100, color: '#000000', content: 'Title', paragraphs: [{ runs: [{ text: 'Title', color: '#ff0000' }] }] };
  const view = open(deckOf([textSlide('one', [text])]));
  fireEvent(view.container.querySelector('.el-hit'), new MouseEvent('pointerdown', { bubbles: true, cancelable: true, clientX: 0, clientY: 0 }));
  fireEvent(window, new MouseEvent('pointerup', { bubbles: true }));
  fireEvent.click(screen.getByRole('tab', { name: 'Properties' }));
  fireEvent.change(screen.getByLabelText('Text color'), { target: { value: '#0000ff' } });
  const [el] = view.deck().slides[0].elements;
  expect(el).toMatchObject({ color: '#0000ff', content: 'Title' });
  expect(el).not.toHaveProperty('paragraphs');
});

describe('a template field formatted in part', () => {
  const RUNS = [{ text: 'Big ' }, { text: 'news', color: '#ff0000' }];
  const openList = () => open(deckOf([{ id: 'one', layout: 'list', title: 'Big news', items: ['Big news'], elements: [], fmt: { title: { runs: RUNS }, 'items.0': { runs: RUNS } } }]));
  const slideOf = (view) => view.deck().slides[0];
  const type = (view, key, words) => {
    const field = view.container.querySelector(`[contenteditable][data-fmt-key="${key}"]`);
    act(() => field.focus());
    field.textContent = words;
    fireEvent.blur(field);
  };

  it('keeps its formatting through typing on the slide, as one undo step', () => {
    const view = openList();
    type(view, 'title', 'Big good news');
    expect(slideOf(view)).toMatchObject({ title: 'Big good news', fmt: { title: { runs: [{ text: 'Big good ' }, RUNS[1]] }, 'items.0': { runs: RUNS } } });
    view.undo();
    expect(slideOf(view)).toMatchObject({ title: 'Big news', fmt: { title: { runs: RUNS } } });
    expect(view.canUndo()).toBe(false);
  });

  it('and through typing in the inspector', () => {
    const view = openList();
    fireEvent.click(screen.getByRole('tab', { name: 'Data' }));
    fireEvent.change(screen.getByTitle('Item text'), { target: { value: 'Big newses' } });
    expect(slideOf(view)).toMatchObject({ items: ['Big newses'], fmt: { 'items.0': { runs: [RUNS[0], { text: 'newses', color: '#ff0000' }] } } });
  });

  it('takes what the format bar sets for the whole field', () => {
    const view = openList();
    act(() => view.container.querySelector('[data-fmt-key="title"]').focus());
    fireEvent.click(screen.getByRole('button', { name: 'Italic' }));
    expect(slideOf(view).fmt.title).toEqual({ italic: true, runs: RUNS });
    fireEvent.change(screen.getByLabelText('Text color', { selector: '.fmt-bar input, .fmt-color input, input[type="color"]' }), { target: { value: '#0000ff' } });
    expect(slideOf(view).fmt.title).toEqual({ italic: true, color: '#0000ff' });
  });
});
