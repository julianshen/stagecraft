// Typing on the canvas (docs/CANVAS-EDITOR.md, K6.3): formatted text on both surfaces, and plain text on the canvas stage.
// The words are drawn as they are on the slide, with a caret and a selection of the editor's own over them; a textarea
// nobody sees takes the keys, which here are the browser's real ones.
import React, { useImperativeHandle } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { commands, userEvent } from 'vitest/browser';

import { StagecraftEditor } from '../packages/react/src/StagecraftEditor.jsx';
import { useDeckHistory } from '../packages/react/src/hooks/useDeckHistory.js';
import { elementNode } from '../packages/renderer/src/canvas/scene.js';
import { sharedPaintEnv } from '../packages/renderer/src/canvas/assets.js';
import { caretMap } from '../packages/renderer/src/canvas/caretMap.js';
import { IS_MAC } from '../packages/react/src/lib/commands.js';
import { toPlain } from '../packages/core/src/lib/richText.js';
import { injectChromeSheets } from './helpers/chromeCss.js';
import { useDesktopPage } from './helpers/desktopPage.js';
import slidesCss from '../packages/react/src/styles/slides.css?raw';
import { SURFACES, pressAt, useSurface } from './helpers/slideSurfaces.js';

beforeAll(() => injectChromeSheets(slidesCss));
useDesktopPage();
afterEach(cleanup);

const MOD = IS_MAC ? 'Meta' : 'Control'; // a Mac's Ctrl keys are its own in a text
const B = { bold: true };
const paragraphs = [{ runs: [{ text: 'One ' }, { text: 'bold', ...B }, { text: ' word' }] }, { runs: [{ text: 'second' }], align: 'right' }];
const box = (props) => {
  const el = { id: 'x1', type: 'text', x: 400, y: 300, w: 800, h: 300, color: '#15171C', fontSize: 48, fontFamily: 'Arial', valign: 'top', paragraphs, ...props };
  return { ...el, content: el.paragraphs ? toPlain(el.paragraphs) : el.content };
};

const Live = React.forwardRef(function Live({ deck, width, height }, ref) {
  const history = useDeckHistory(deck);
  useImperativeHandle(ref, () => history, [history]);
  return (
    <div style={{ position: 'fixed', left: 0, top: 0, width, height }}>
      <StagecraftEditor deck={history.deck} onDeckChange={history.commit} onUndo={history.undo} onRedo={history.redo}
        canUndo={history.canUndo} canRedo={history.canRedo} style={{ height: '100%' }} />
    </div>
  );
});
let surface;
async function open(el, { width = 1280, height = 800 } = {}) {
  const live = React.createRef();
  const deck = { theme: 'indigo', title: 'Deck', sections: [{ id: 'sec', name: 'Main', slides: ['one'] }], slides: [{ id: 'one', layout: 'blank', elements: [el] }] };
  const view = render(<Live ref={live} deck={deck} width={width} height={height} />);
  await surface.ready();
  const frame = () => view.container.querySelector('.slide-frame').getBoundingClientRect();
  const at = (x, y) => { const f = frame(), s = f.width / 1920; return { x: f.left + x * s, y: f.top + y * s }; };
  const map = caretMap(elementNode(el), sharedPaintEnv);
  // Where on the screen the caret stands at an offset of the text, just past it, in a box that is not turned.
  const caretPoint = (offset) => { const c = map.caretAt(offset); return at(el.x + Math.min(c.x + 2, el.w - 3), el.y + c.y + c.height / 2); };
  return { ...view, frame, at, caretPoint, live: () => live.current, text: () => live.current.deck.slides[0].elements[0] };
}
const field = () => screen.queryByRole('textbox', { name: 'Text box' });
const editor = () => document.querySelector('.slide-text-editor');
const caret = () => document.querySelector('.slide-text-caret');
const swept = () => [...document.querySelectorAll('.slide-text-swept')];
// The browser's own keys come outside React's act(), a frame before what they change is drawn.
async function press(keys) {
  const was = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.IS_REACT_ACT_ENVIRONMENT = false;
  try {
    await userEvent.keyboard(keys);
    await new Promise((done) => { requestAnimationFrame(() => setTimeout(done)); });
  } finally {
    globalThis.IS_REACT_ACT_ENVIRONMENT = was;
  }
}
// Opens the box with the caret at an offset: a press selects it, the next types in it.
async function typeAt(view, offset) {
  await pressAt(view.caretPoint(offset));
  await pressAt(view.caretPoint(offset));
  await waitFor(() => expect(field()).toHaveFocus());
  expect(editor()).not.toBeNull();
}
// What an input method does with the keys: each of `words` in the place of the last.
function compose(input, at, words) {
  fireEvent.compositionStart(input);
  let length = 0;
  for (const word of words) {
    input.setSelectionRange(at, at + length);
    fireEvent(input, new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertCompositionText' }));
    input.setRangeText(word, at, at + length, 'end');
    length = word.length;
    fireEvent.input(input);
  }
  fireEvent.compositionEnd(input, { data: words.at(-1) });
}
// The box as somebody else changes it.
const changeBox = (view, patch) => act(() => view.live().commit((deck) => (
  { ...deck, slides: deck.slides.map((s) => ({ ...s, elements: s.elements.map((e) => ({ ...e, ...patch })) })) })));
const leave = (view) => pressAt(view.at(20, 20));
const sweep = (from, to) => {
  const target = document.elementFromPoint(from.x, from.y), of = ({ x, y }) => ({ clientX: x, clientY: y, button: 0, buttons: 1, pointerId: 1, isPrimary: true, bubbles: true });
  fireEvent.pointerDown(target, of(from));
  fireEvent.pointerMove(window, of({ x: (from.x + to.x) / 2, y: from.y }));
  fireEvent.pointerMove(window, of(to));
  fireEvent.pointerUp(window, { ...of(to), buttons: 0 });
};

describe.each(SURFACES)('formatted text %s', (_, given) => {
  useSurface(given);
  beforeAll(() => { surface = given; });

  it('types where it was pressed, in the style there, and keeps the rest as it was, as one undo step', async () => {
    const view = await open(box());
    await typeAt(view, 6);
    await press('XY');
    await leave(view);
    expect(editor()).toBeNull();
    expect(view.text()).toMatchObject({ content: 'One boXYld word\nsecond', paragraphs: [{ runs: [{ text: 'One ' }, { text: 'boXYld', ...B }, { text: ' word' }] }, paragraphs[1]] });
    act(() => view.live().undo());
    expect(view.text()).toEqual(box());
    expect(view.live().canUndo).toBe(false);
  });

  it('draws the words as they are typed, the caret after them, and neither a second time', async () => {
    const view = await open(box());
    await typeAt(view, 8);
    const before = caret().getBoundingClientRect();
    const words = view.caretPoint(8);
    expect(before.left).toBeCloseTo(words.x - 2 * (view.frame().width / 1920), 0);
    expect(before.top).toBeLessThan(words.y);
    expect(before.bottom).toBeGreaterThan(words.y);
    await press('MM');
    expect(caret().getBoundingClientRect().left).toBeGreaterThan(before.left + 10);
    const canvas = editor().querySelector('canvas');
    expect(canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.some((v) => v > 0)).toBe(true);
    expect([...view.container.querySelectorAll('.slide-frame span, .slide-frame div')].filter((n) => !n.children.length && n.textContent.includes('bold'))).toEqual([]);
  });

  it('leaves the box alone when nothing was typed, and gives the typing up on Escape', async () => {
    const view = await open(box());
    await typeAt(view, 3);
    await leave(view);
    await typeAt(view, 3);
    await press('no{Escape}');
    expect(field()).toBeNull();
    expect(view.text()).toEqual(box());
    expect(view.live().canUndo).toBe(false);
  });

  it('selects with a sweep, and what is typed replaces it in its style', async () => {
    const view = await open(box());
    await typeAt(view, 0);
    sweep(view.caretPoint(4), view.caretPoint(8));
    await waitFor(() => expect(swept()).toHaveLength(1));
    expect([field().selectionStart, field().selectionEnd]).toEqual([4, 8]);
    expect(caret()).toBeNull();
    await press('new');
    await leave(view);
    expect(view.text().paragraphs[0].runs).toEqual([{ text: 'One ' }, { text: 'new', ...B }, { text: ' word' }]);
  });

  it('selects a word with a double press and its paragraph with a third', async () => {
    const view = await open(box());
    await typeAt(view, 0);
    await pressAt(view.caretPoint(6), 2);
    expect([field().selectionStart, field().selectionEnd]).toEqual([4, 8]);
    await pressAt(view.caretPoint(6), 3);
    expect([field().selectionStart, field().selectionEnd]).toEqual([0, 13]);
    expect(field()).toHaveFocus();
  });

  it('starts a paragraph like the one it is in with Enter, and joins them with Backspace', async () => {
    const view = await open(box());
    await typeAt(view, 20);
    await press('{Enter}third');
    await leave(view);
    expect(view.text().paragraphs.slice(1)).toEqual([paragraphs[1], { runs: [{ text: 'third' }], align: 'right' }]);
    await pressAt(view.at(410, 320));
    await press('{Enter}'); // from the keyboard: all of it selected
    await waitFor(() => expect(field()).toHaveFocus());
    expect([field().selectionStart, field().selectionEnd]).toEqual([0, 26]);
    await press('{Control>}{Home}{/Control}{ArrowDown}{Home}{Backspace}');
    await leave(view);
    expect(view.text().content).toBe('One bold wordsecond\nthird');
  });

  it('undoes and redoes the typing with its formatting, word by word, before it is kept', async () => {
    const view = await open(box());
    await typeAt(view, 8);
    await press('{Shift>}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{/Shift}{Delete}');
    expect(field()).toHaveValue('One  word\nsecond');
    await press('a b');
    await press('{Control>}z{/Control}');
    expect(field()).toHaveValue('One a  word\nsecond');
    await press('{Control>}z{/Control}');
    expect(field()).toHaveValue('One  word\nsecond');
    await press('{Control>}z{/Control}');
    expect(field()).toHaveValue('One bold word\nsecond');
    await press('{Control>}{Shift>}z{/Shift}{/Control}');
    expect(field()).toHaveValue('One  word\nsecond');
    await press('{Control>}z{/Control}{Control>}z{/Control}');
    await press('{Control>}{End}{/Control}!');
    await leave(view);
    expect(view.text().paragraphs).toEqual([paragraphs[0], { ...paragraphs[1], runs: [{ text: 'second!' }] }]);
  });

  it('underlines what an input method composes, holds a press meanwhile, and writes it once', async () => {
    const view = await open(box());
    await typeAt(view, 8);
    const input = field();
    fireEvent.compositionStart(input);
    fireEvent.compositionUpdate(input, { data: 'にほ' });
    input.setRangeText('にほ', 8, 8, 'end');
    fireEvent.input(input);
    await waitFor(() => expect(document.querySelectorAll('.slide-text-composed')).toHaveLength(1));
    await pressAt(view.caretPoint(1));
    expect(input.selectionStart).toBe(10);
    await leave(view);
    expect(view.text()).toEqual(box());
    input.setRangeText('日本', 8, 10, 'end');
    fireEvent.input(input);
    fireEvent.compositionEnd(input, { data: '日本' });
    await waitFor(() => expect(field()).toBeNull());
    expect(view.text().paragraphs[0].runs).toEqual([{ text: 'One ' }, { text: 'bold日本', ...B }, { text: ' word' }]);
  });

  it('undoes a whole composition at once, and words typed over others with them', async () => {
    const view = await open(box());
    await typeAt(view, 8);
    const input = field();
    compose(input, 8, ['に', 'にほ', 'にほん', '日本']);
    expect(field()).toHaveValue('One bold日本 word\nsecond');
    await press('{Control>}z{/Control}');
    expect(field()).toHaveValue('One bold word\nsecond');
    await press('{Shift>}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{/Shift}new');
    expect(field()).toHaveValue('One new word\nsecond');
    await press('{Control>}z{/Control}');
    expect(field()).toHaveValue('One bold word\nsecond');
  });

  it("selects the word a double press is on, at its last letter's far half too", async () => {
    const view = await open(box());
    await typeAt(view, 0);
    const { x, y } = view.caretPoint(8);
    await pressAt({ x: x - 4 * (view.frame().width / 1920), y }, 2);
    expect([field().selectionStart, field().selectionEnd]).toEqual([4, 8]);
  });

  it("has the browser's own menu, with the words that are selected", async () => {
    const view = await open(box());
    await typeAt(view, 0);
    sweep(view.caretPoint(4), view.caretPoint(8));
    const { x, y } = view.caretPoint(6), at = { clientX: x, clientY: y, button: 2, buttons: 2, bubbles: true, cancelable: true };
    fireEvent.pointerDown(document.elementFromPoint(x, y), at);
    const target = document.elementFromPoint(x, y);
    expect(target).toBe(field());
    target.setSelectionRange(0, 3); // a Mac's browser selects the word it takes to be there
    expect(fireEvent.contextMenu(target, at)).toBe(true); // nobody kept it from opening
    expect([field().selectionStart, field().selectionEnd]).toEqual([4, 8]);
    await waitFor(() => expect(document.elementFromPoint(x, y)).not.toBe(field()));
    // Outside the selection, the caret goes to the press.
    const other = view.caretPoint(11);
    fireEvent.pointerDown(document.elementFromPoint(other.x, other.y), { ...at, clientX: other.x, clientY: other.y });
    expect([field().selectionStart, field().selectionEnd]).toEqual([11, 11]);
  });

  it('scrolls to the caret when the keys take it out of sight', async () => {
    const lines = Array.from({ length: 14 }, (_, i) => ({ runs: [{ text: `line ${i}`, ...B }] }));
    const view = await open(box({ y: 40, h: 1000, paragraphs: lines }), { height: 420 });
    for (let i = 0; i < 12; i += 1) fireEvent.click(screen.getByTitle(/Zoom in/i));
    view.container.querySelector('.canvas-inner').scrollTo(0, 0);
    await typeAt(view, 1);
    const area = view.container.querySelector('.canvas-inner'), sees = () => {
      const a = area.getBoundingClientRect(), c = caret().getBoundingClientRect();
      return c.top >= a.top && c.bottom <= a.bottom && c.left >= a.left && c.right <= a.right;
    };
    expect(area.scrollHeight).toBeGreaterThan(area.clientHeight + 100);
    await press('{ArrowDown}'.repeat(13));
    await waitFor(() => expect(sees()).toBe(true));
    await press('{ArrowUp}'.repeat(13));
    await waitFor(() => expect(sees()).toBe(true));
  });

  it('types text that runs from right to left in the plain field, which keeps its formatting', async () => {
    const view = await open(box({ paragraphs: [{ runs: [{ text: 'שלום', ...B }, { text: ' עולם' }] }] }));
    await pressAt(view.at(800, 330));
    await press('{Enter}');
    await waitFor(() => expect(field()).toHaveFocus());
    expect(editor()).toBeNull();
    await press('{End}!');
    await leave(view);
    expect(view.text().paragraphs[0].runs).toEqual([{ text: 'שלום', ...B }, { text: ' עולם!' }]);
  });

  it('finds the place under a press in a turned box', async () => {
    const el = box({ rot: 90 });
    const view = await open(el);
    const c = caretMap(elementNode({ ...el, rot: 0 }), sharedPaintEnv).caretAt(6);
    // A quarter turn clockwise about the middle (800, 450): right is down, and down is left.
    const point = view.at(800 - (c.y + c.height / 2 - 150), 450 + (c.x + 2 - 400));
    await pressAt(point);
    await pressAt(point);
    await waitFor(() => expect(field()).toHaveFocus());
    expect(field().selectionStart).toBe(6);
  });

  it('puts the typed words into formatting that changed meanwhile', async () => {
    const view = await open(box());
    await typeAt(view, 20);
    await press('!');
    changeBox(view, { paragraphs: [{ runs: [{ text: 'One bold word', color: '#FF0000' }] }, paragraphs[1]] });
    await leave(view);
    expect(view.text().paragraphs).toEqual([{ runs: [{ text: 'One bold word', color: '#FF0000' }] }, { ...paragraphs[1], runs: [{ text: 'second!' }] }]);
  });

  it('on a phone brings a deleted word back as it was with the browser\'s undo', async () => {
    const view = await open(box(), { width: 390, height: 844 });
    const point = view.at(800, 450);
    await commands.touchGesture([point]);
    await waitFor(() => expect(surface.handles()).toBeGreaterThan(0));
    await commands.touchGesture([point]);
    await waitFor(() => expect(field()).toHaveFocus());
    act(() => field().setSelectionRange(4, 8));
    await press('{Delete}');
    expect(field()).toHaveValue('One  word\nsecond');
    await press('{Control>}z{/Control}');
    expect(field()).toHaveValue('One bold word\nsecond');
    await press('{Control>}{End}{/Control}!');
    await commands.touchGesture([view.at(30, 30)]);
    expect(view.text().paragraphs).toEqual([paragraphs[0], { ...paragraphs[1], runs: [{ text: 'second!' }] }]);
  });

  it('on a phone is typed in the 16 px field, and keeps its formatting', async () => {
    const view = await open(box(), { width: 390, height: 844 });
    const point = view.at(800, 450);
    await commands.touchGesture([point]);
    await waitFor(() => expect(surface.handles()).toBeGreaterThan(0));
    await commands.touchGesture([point]);
    await waitFor(() => expect(field()).toHaveFocus());
    expect(editor()).toBeNull();
    expect(parseFloat(getComputedStyle(field()).fontSize)).toBeGreaterThanOrEqual(16);
    act(() => field().setSelectionRange(8, 8));
    await press('er');
    await commands.touchGesture([view.at(30, 30)]);
    expect(view.text().paragraphs[0].runs).toEqual([{ text: 'One ' }, { text: 'bolder', ...B }, { text: ' word' }]);
  });
});

describe.each(SURFACES)('plain text %s', (_, given) => {
  useSurface(given);
  beforeAll(() => { surface = given; });
  const plain = box({ paragraphs: undefined, content: 'aaaaaaaaaaaaaaaaaaaaaaaaaaa bbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' });

  it('is typed on the canvas, by the lines it is drawn in, and stays plain', async () => {
    const view = await open(plain);
    await typeAt(view, 5);
    await press('{ArrowDown}');
    const down = field().selectionStart;
    expect(down).toBeGreaterThan(30);
    await press('{ArrowUp}');
    expect(field().selectionStart).toBe(5);
    const top = caret().getBoundingClientRect().top;
    await press('{End}'); // the line's, not the text's
    expect(field().selectionStart).toBe(28);
    await waitFor(() => expect(caret().getBoundingClientRect().top).toBeCloseTo(top, 0));
    await press('{Home}{Shift>}{ArrowDown}{/Shift}');
    expect([field().selectionStart, field().selectionEnd]).toEqual([0, 28]);
    await press('x');
    await leave(view);
    expect(view.text().content).toBe(`x${'b'.repeat(30)}`);
    expect(view.text().paragraphs).toBeUndefined();
  });

  it('deletes to the end of the line it is drawn in, as a Mac does', async () => {
    const view = await open(plain);
    await typeAt(view, 33);
    const deletes = (inputType) => fireEvent(field(), new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType }));
    expect(deletes('deleteSoftLineBackward')).toBe(false);
    expect(field()).toHaveValue(`${'a'.repeat(27)} ${'b'.repeat(25)}`);
    await press('{Control>}z{/Control}');
    expect(field()).toHaveValue(plain.content);
    deletes('deleteSoftLineForward');
    expect(field()).toHaveValue(`${'a'.repeat(27)} ${'b'.repeat(6)}`); // the last of them is drawn on a line of its own
  });

  it('can be typed into an empty box', async () => {
    const view = await open(box({ paragraphs: undefined, content: 'x' }));
    await typeAt(view, 0);
    await press('{Delete}');
    expect(caret()).not.toBeNull();
    await press('new');
    await leave(view);
    expect(view.text().content).toBe('new');
  });
});

describe.each(SURFACES)('formatting part of a text %s', (_, given) => {
  useSurface(given);
  beforeAll(() => { surface = given; });
  const plain = (props) => box({ paragraphs: undefined, content: 'One two three', ...props });
  const bar = () => document.querySelector('.format-toolbar');
  const button = (name) => screen.getByRole('button', { name });
  const runs = (view) => view.text().paragraphs?.[0].runs;
  const choose = (from, to) => act(() => { field().setSelectionRange(from, to); document.dispatchEvent(new Event('selectionchange')); });

  it('has the bar over the box while it is typed in, with the formatting of what is selected', async () => {
    const view = await open(box());
    expect(bar()).toBeNull();
    await typeAt(view, 6);
    const { bottom, left } = bar().getBoundingClientRect(), text = editor().getBoundingClientRect();
    expect(bottom).toBeLessThanOrEqual(text.top);
    expect(left).toBeCloseTo(text.left, 0);
    expect(button('Bold')).toHaveAttribute('aria-pressed', 'true');
    choose(0, 8);
    expect(button('Bold')).toHaveAttribute('aria-pressed', 'false');
    choose(4, 8);
    expect(button('Bold')).toHaveAttribute('aria-pressed', 'true');
    await leave(view);
    expect(bar()).toBeNull();
  });

  it('formats the words selected in a plain box, keeps them selected, and takes it off again', async () => {
    const view = await open(plain());
    await typeAt(view, 0);
    choose(4, 7);
    await userEvent.click(button('Bold'));
    await userEvent.click(button('Italic'));
    expect(field()).toHaveFocus();
    expect([field().selectionStart, field().selectionEnd]).toEqual([4, 7]);
    await userEvent.click(button('Italic'));
    await leave(view);
    expect(runs(view)).toEqual([{ text: 'One ' }, { text: 'two', ...B }, { text: ' three' }]);
    await typeAt(view, 5);
    await press(`{Control>}a{/Control}{${MOD}>}b{/${MOD}}{${MOD}>}b{/${MOD}}`);
    await leave(view);
    expect(view.text()).toEqual(plain());
  });

  it('formats what is typed next at a caret, by the keys', async () => {
    const view = await open(plain());
    await typeAt(view, 3);
    await press(`{${MOD}>}b{/${MOD}}`);
    expect(button('Bold')).toHaveAttribute('aria-pressed', 'true');
    await press(`XY{${MOD}>}b{/${MOD}}{${MOD}>}u{/${MOD}}z`);
    await leave(view);
    expect(runs(view)).toEqual([{ text: 'One' }, { text: 'XY', ...B }, { text: 'z', underline: true }, { text: ' two three' }]);
  });

  it('forgets what was to be typed when the caret goes elsewhere, and keeps it over a new line', async () => {
    const view = await open(plain());
    await typeAt(view, 3);
    await press(`{${MOD}>}i{/${MOD}}{ArrowLeft}{ArrowRight}a`);
    expect(button('Italic')).toHaveAttribute('aria-pressed', 'false');
    await press(`{Control>}{End}{/Control}{${MOD}>}i{/${MOD}}{Enter}b`);
    await leave(view);
    expect(view.text().paragraphs).toEqual([{ runs: [{ text: 'Onea two three' }] }, { runs: [{ text: 'b', italic: true }] }]);
  });

  it('keeps what is to be typed when Delete takes what is after the caret, and not when Backspace moves it', async () => {
    const view = await open(plain());
    await typeAt(view, 3);
    await press(`{${MOD}>}b{/${MOD}}{Delete}`);
    expect(button('Bold')).toHaveAttribute('aria-pressed', 'true');
    await press(`X{${MOD}>}b{/${MOD}}{${MOD}>}i{/${MOD}}{Backspace}`);
    expect(button('Italic')).toHaveAttribute('aria-pressed', 'false');
    await press('{Control>}z{/Control}');
    await leave(view);
    expect(runs(view)).toEqual([{ text: 'One' }, { text: 'X', ...B }, { text: 'two three' }]);
  });

  it('steps each size from its own, and tells no size where they differ', async () => {
    const view = await open(box({ paragraphs: [{ runs: [{ text: 'big', fontSize: 60 }, { text: ' small' }] }] }));
    await typeAt(view, 1);
    const size = () => bar().querySelector('.fmt-size').textContent;
    expect(size()).toBe('60');
    choose(0, 9);
    expect(size()).toBe('—');
    await userEvent.click(button('Increase size'));
    await leave(view);
    expect(runs(view)).toEqual([{ text: 'big', fontSize: 62 }, { text: ' small', fontSize: 50 }]);
  });

  it('colours the words with the picker, as one step of undo, and goes back to typing', async () => {
    const view = await open(plain());
    await typeAt(view, 0);
    choose(0, 3);
    const color = screen.getByLabelText('Text color');
    act(() => color.focus());
    expect(editor()).not.toBeNull();
    for (const value of ['#ff0000', '#00ff00']) fireEvent.input(color, { target: { value } });
    act(() => { color.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(field()).toHaveFocus();
    await press('{Control>}z{/Control}');
    expect(color).toHaveValue('#15171c');
    await press('{Control>}{Shift>}z{/Shift}{/Control}');
    expect(color).toHaveValue('#00ff00');
    await leave(view);
    expect(runs(view)).toEqual([{ text: 'One', color: '#00ff00' }, { text: ' two three' }]);
    act(() => view.live().undo());
    expect(view.text()).toEqual(plain());
  });

  it('undoes formatting chosen at a caret as a step too, apart from the typing on either side', async () => {
    const view = await open(plain());
    await typeAt(view, 3);
    const undo = () => press('{Control>}z{/Control}'), redo = () => press('{Control>}{Shift>}z{/Shift}{/Control}');
    const bold = () => button('Bold').getAttribute('aria-pressed') === 'true';
    await press(`b{${MOD}>}b{/${MOD}}`);
    await undo();
    expect([field().value, bold()]).toEqual(['Oneb two three', false]);
    await redo();
    expect([field().value, bold()]).toEqual(['Oneb two three', true]);
    await press('c');
    await undo();
    expect([field().value, bold()]).toEqual(['Oneb two three', true]);
    await redo();
    expect([field().value, bold()]).toEqual(['Onebc two three', true]);
    await undo();
    await press('{ArrowLeft}'); // the choice goes with the caret, and leaves nothing to undo
    await undo();
    expect(field()).toHaveValue('One two three');
  });

  it('undoes formatting by itself, before the typing it came after', async () => {
    const view = await open(plain());
    await typeAt(view, 3);
    await press(`x{Shift>}{ArrowLeft}{/Shift}{${MOD}>}b{/${MOD}}`);
    await press('{Control>}z{/Control}');
    expect(button('Bold')).toHaveAttribute('aria-pressed', 'false');
    expect(field()).toHaveValue('Onex two three');
    await press('{Control>}z{/Control}');
    expect(field()).toHaveValue('One two three');
  });

  it('keeps the formatting when the box changed meanwhile, and the typing when the focus goes on from the bar', async () => {
    const view = await open(plain());
    await typeAt(view, 0);
    choose(0, 3);
    await userEvent.click(button('Bold'));
    changeBox(view, { content: 'Other words' });
    act(() => screen.getByLabelText('Text color').focus());
    await press('{Escape}');
    expect(field()).toHaveFocus();
    act(() => screen.getByLabelText('Text color').focus());
    const other = screen.getByTitle(/Zoom in/i);
    act(() => other.focus());
    expect(field()).toBeNull();
    expect(runs(view)).toEqual([{ text: 'One', ...B }, { text: ' two three' }]);
  });

  it('formats what an input method composes', async () => {
    const view = await open(plain());
    await typeAt(view, 3);
    await press(`{${MOD}>}b{/${MOD}}`);
    compose(field(), 3, ['に', '日本']);
    await leave(view);
    expect(runs(view)).toEqual([{ text: 'One' }, { text: '日本', ...B }, { text: ' two three' }]);
  });

  it('keeps the focus in the text when the bar is pressed between its buttons', async () => {
    const view = await open(plain());
    await typeAt(view, 3);
    await userEvent.click(bar().querySelector('.fmt-size'));
    expect(field()).toHaveFocus();
    await press('{Backspace}');
    await leave(view);
    expect(view.text().content).toBe('On two three');
  });

  it('goes on typing where the text is pressed after the picker was left without a colour', async () => {
    const view = await open(plain());
    await typeAt(view, 3);
    act(() => screen.getByLabelText('Text color').focus());
    await pressAt(view.caretPoint(3));
    expect(field()).toHaveFocus();
    await press('x');
    expect(field()).toHaveValue('Onex two three');
  });

  it('goes on in the plain field once text from right to left is typed, at the same place and with its formatting', async () => {
    const view = await open(plain());
    await typeAt(view, 0);
    choose(0, 3);
    await press(`{${MOD}>}b{/${MOD}}`);
    choose(7, 7);
    await press('ש');
    await waitFor(() => expect(editor()).toBeNull());
    expect(bar()).toBeNull();
    expect(field()).toHaveFocus();
    expect([field().selectionStart, field().selectionEnd]).toEqual([8, 8]);
    await press('ל');
    await leave(view);
    expect(runs(view)).toEqual([{ text: 'One', ...B }, { text: ' twoשל three' }]);
  });

  it('keeps what somebody else formatted once its own formatting is undone', async () => {
    const view = await open(plain());
    await typeAt(view, 0);
    choose(0, 3);
    await press(`{${MOD}>}b{/${MOD}}{Control>}z{/Control}`);
    changeBox(view, { paragraphs: [{ runs: [{ text: 'One two ' }, { text: 'three', color: '#FF0000' }] }] });
    choose(0, 0);
    await press('x');
    await leave(view);
    expect(runs(view)).toEqual([{ text: 'xOne two ' }, { text: 'three', color: '#FF0000' }]);
  });
});

describe('a box with no colour of its own', () => {
  useSurface(SURFACES[0][1]);
  beforeAll(() => { surface = SURFACES[0][1]; });

  it('is typed in the ink the slide shows it in', async () => {
    const view = await open(box({ paragraphs: undefined, content: 'Note', color: undefined }));
    view.container.querySelector('.stagecraft-editor').style.setProperty('--ink', '#ff0000');
    await typeAt(view, 2);
    expect(getComputedStyle(caret()).backgroundColor).toBe('rgb(255, 0, 0)');
    const { width, height } = editor().querySelector('canvas'), { data } = editor().querySelector('canvas').getContext('2d').getImageData(0, 0, width, height);
    expect(data.some((v, i) => i % 4 === 0 && v > 200 && data[i + 1] < 60 && data[i + 3] > 200)).toBe(true);
    await press('x');
    await leave(view);
    expect(view.text().color).toBeUndefined();
  });
});
