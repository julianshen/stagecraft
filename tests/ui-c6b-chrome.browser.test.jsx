import { afterEach, beforeAll, expect, it } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SAMPLE_DECK } from '@stagecraft/core/data/deck.js';

import DefaultAIDrawer from '../apps/playground/src/components/editor/drawers/DefaultAIDrawer.jsx';
import CanvasSlide from '../packages/react/src/components/editor/CanvasSlide.jsx';
import CollabLayer from '../packages/react/src/components/editor/CollabLayer.jsx';
import FormatToolbar from '../packages/react/src/components/editor/FormatToolbar.jsx';
import DesignPanel from '../packages/react/src/components/editor/inspector/DesignPanel.jsx';
import { CommandPalette } from '../packages/react/src/components/ui/CommandPalette.jsx';
import { StagecraftEditor } from '../packages/react/src/StagecraftEditor.jsx';
import mainCss from '../packages/react/src/styles/main.css?raw';
import slidesCss from '../packages/react/src/styles/slides.css?raw';
import { expectAccentRing, injectChromeSheets, tokenColor } from './helpers/chromeCss.js';

let legacy;
beforeAll(() => {
  legacy = injectChromeSheets();
  const style = document.createElement('style');
  style.textContent = slidesCss;
  document.head.append(style);
});
afterEach(() => {
  cleanup();
  legacy.textContent = '';
  legacy.textContent = mainCss;
});

const selector = rule => (rule.selectorText || '').replace(/\s+/g, ' ').replace(/\*::/g, '::').trim();
const baseRules = new Set([
  '.stagecraft-editor button',
  '.stagecraft-editor input, .stagecraft-editor textarea',
  '.stagecraft-editor *, .stagecraft-editor ::before, .stagecraft-editor ::after',
]);
const legacyReset = rule => baseRules.has(selector(rule)) ||
  (selector(rule).startsWith('.stagecraft-editor :is(') && selector(rule).endsWith('):focus-visible'));

function stripRules(matches, count) {
  const sheet = legacy.sheet;
  let removed = 0;
  for (let i = sheet.cssRules.length - 1; i >= 0; i -= 1) {
    if (!matches(sheet.cssRules[i])) continue;
    sheet.deleteRule(i);
    removed += 1;
  }
  expect(removed).toBe(count);
  expect([...sheet.cssRules].filter(matches)).toEqual([]);
}

const renderChrome = (child, theme = 'light', density = 'default', hostTheme = undefined) => render(
  <div data-theme={hostTheme}>
    <div className="stagecraft-editor" data-theme={theme || undefined} data-density={density}>{child}</div>
  </div>,
);

const geometry = element => {
  const { width, height } = element.getBoundingClientRect();
  return [width, height];
};

it('keeps the canvas, both rulers, paper and collaboration overlays after the base box reset is removed', () => {
  stripRules(legacyReset, 4);
  const { container } = render(<StagecraftEditor defaultDeck={SAMPLE_DECK} style={{ height: 720, width: 1200 }} />);
  const area = container.querySelector('.canvas-area');
  const inner = area.querySelector('.canvas-inner');
  const paper = inner.querySelector('.slide-frame');
  const h = area.querySelector('.canvas-ruler-h');
  const v = area.querySelector('.canvas-ruler-v');
  expect(getComputedStyle(area).display).toBe('flex');
  expect(getComputedStyle(area).backgroundColor).toBe(tokenColor(area, '--bg-3'));
  expect(getComputedStyle(inner).display).toBe('grid');
  expect(getComputedStyle(inner).paddingLeft).toBe('20px');
  expect(geometry(h)[1]).toBe(20);
  expect(geometry(v)[0]).toBe(20);
  expect(v.getBoundingClientRect().top - area.getBoundingClientRect().top).toBe(20);
  expect(getComputedStyle(v).bottom).toBe('28px');
  expect(getComputedStyle(paper).backgroundColor).toBe('rgb(255, 255, 255)');
  expect(getComputedStyle(paper).aspectRatio).toBe('16 / 9');
  expect(getComputedStyle(paper).maxWidth).toBe('calc(100% - 32px)');
  const backdrop = inner.querySelector('.canvas-backdrop');
  expect(getComputedStyle(backdrop).backgroundSize).toBe('40px 40px, 40px 40px');
  expect(getComputedStyle(backdrop).backgroundImage.split('linear-gradient(')).toHaveLength(3);
  expect(getComputedStyle(backdrop).pointerEvents).toBe('none');

  const overlay = renderChrome(<>
    <CanvasSlide slide={{ id: 's1', elements: [{ id: 'a', type: 'rect', x: 100, y: 100, w: 200, h: 100 }] }}
      zoom={80} selectedIds={['a']} renderSlide={() => null} />
    <CollabLayer collaborators={[{ name: 'Ada', color: '#1542ab', pos: { x: '30%', y: '40%' } }]} />
  </>, '', 'default', 'dark');
  const frame = overlay.container.querySelector('.slide-frame');
  expect(getComputedStyle(frame).color).toBe('rgb(17, 17, 17)');
  const handle = frame.querySelector('[data-handle="nw"]');
  expect(geometry(handle)).toEqual([8, 8]);
  expect(getComputedStyle(handle).cursor).toBe('nwse-resize');
  const cursor = overlay.container.querySelector('.cursor');
  expect(getComputedStyle(cursor).transitionProperty).toBe('transform');
  expect(getComputedStyle(cursor).transitionDuration).toBe('0.3s');
  expect(getComputedStyle(cursor).zIndex).toBe('30');
  expect(getComputedStyle(cursor).pointerEvents).toBe('none');
  expect(geometry(cursor.querySelector('svg'))).toEqual([16, 16]);
  expect(getComputedStyle(cursor.querySelector('.cursor-label')).fontSize).toBe('10.5px');
  overlay.rerender(
    <div data-theme="dark"><div className="stagecraft-editor" data-theme="light"><div className="slide-frame" /></div></div>,
  );
  const lightPaper = overlay.container.querySelector('.slide-frame');
  expect(getComputedStyle(lightPaper).color).toBe(tokenColor(lightPaper, '--ink'));
});

it.each([['compact', 20], ['default', 24], ['cozy', 26]])('keeps toolbar control sizes and outset focus at %s density', async (density, size) => {
  stripRules(legacyReset, 4);
  const user = userEvent.setup();
  const { container } = renderChrome(<>
    <input data-fmt-key="title" aria-label="Slide title field" />
    <FormatToolbar currentSlide={{ fmt: { title: { bold: true } } }} onFormat={() => {}} />
  </>, 'light', density);
  act(() => screen.getByRole('textbox', { name: 'Slide title field' }).focus());
  const toolbar = container.querySelector('.format-toolbar');
  expect(getComputedStyle(toolbar).overflow).toBe('visible');
  const controls = ['Bold', 'Italic', 'Underline', 'Decrease size', 'Increase size', 'Text color'];
  expect(geometry(toolbar.querySelector('.seg'))[1]).toBe(size);
  for (const label of controls) {
    await user.tab();
    const control = container.querySelector(`[aria-label="${label}"]`);
    expect(document.activeElement).toBe(control);
    expect(geometry(control)).toEqual([size, size]);
    expectAccentRing(control);
  }
  const colour = container.querySelector('[aria-label="Text color"]');
  expect(getComputedStyle(colour).appearance).toBe('auto');
});

it.each(['light', 'dark'])('keeps swatch and token geometry with the legacy dark border removed in %s', async theme => {
  stripRules(legacyReset, 4);
  stripRules(rule => selector(rule).includes('.theme-sw') && selector(rule).includes('.swatch'), 1);
  const { container } = renderChrome(<DesignPanel deck={{ theme: 'indigo' }} />, theme);
  const swatch = container.querySelector('.swatch:not(.active)');
  expect(geometry(swatch)).toEqual([24, 24]);
  expect(getComputedStyle(swatch).borderTopWidth).toBe('1px');
  expect(getComputedStyle(swatch).borderTopColor).toBe(theme === 'dark' ? 'oklch(1 0 0 / 0.18)' : 'oklch(0 0 0 / 0.1)');
  const selected = container.querySelector('.swatch.active');
  expect(getComputedStyle(selected).outlineOffset).toBe('1px');
  await userEvent.keyboard('{Shift}');
  swatch.focus();
  expect(getComputedStyle(swatch).outlineOffset).toBe('-2px');
  const row = container.querySelector('.tokens-row');
  expect(getComputedStyle(row).display).toBe('flex');
  expect(getComputedStyle(row).paddingTop).toBe('6px');
  expect(geometry(row.querySelector('.swatch-s'))).toEqual([18, 18]);
  expect(getComputedStyle(row.querySelector('.val')).color).toBe(tokenColor(row, '--ink-3'));
});

it('keeps the drawer controls independent of legacy resets and the input-group outline pair', async () => {
  stripRules(legacyReset, 4);
  stripRules(rule => selector(rule).includes('.input-group :is(input, textarea):focus-visible'), 1);
  const user = userEvent.setup();
  const { container } = renderChrome(<DefaultAIDrawer onClose={() => {}} slideNum={1} slide={SAMPLE_DECK.slides[0]} />);
  const drawer = container.querySelector('.ai-drawer');
  expect(getComputedStyle(drawer).position).toBe('absolute');
  expect(geometry(drawer)[0]).toBe(320);
  expect(getComputedStyle(drawer).boxSizing).toBe('border-box');
  await user.tab();
  const close = drawer.querySelector('.iconbtn');
  const ringColor = tokenColor(close, '--accent');
  await waitFor(() => expect(getComputedStyle(close).outlineColor).toBe(ringColor));
  expectAccentRing(close);
  await user.tab();
  const prompt = screen.getByPlaceholderText(/Ask Co-pilot/);
  expect(document.activeElement).toBe(prompt);
  expect(getComputedStyle(prompt).appearance).toBe('auto');
  expect(getComputedStyle(prompt).outlineStyle).toBe('none');
  expect(getComputedStyle(prompt.closest('.input-group')).outlineStyle).toBe('solid');
  await user.tab();
  const send = screen.getByRole('button', { name: 'Send' });
  expect(document.activeElement).toBe(send);
  expectAccentRing(send);
  expect(getComputedStyle(send).borderTopWidth).toBe('0px');
  expect(getComputedStyle(send).padding).toBe('0px 8px');
});

it.each([false, true])('keeps only the palette row ring with legacy controls stripped = %s', stripped => {
  if (stripped) stripRules(legacyReset, 4);
  renderChrome(<CommandPalette getCommands={() => [{ id: 'a', label: 'Add slide', run() {} }]} onClose={() => {}} />);
  const input = screen.getByRole('combobox');
  input.focus();
  const row = input.closest('.palette-search');
  expect(getComputedStyle(row).outlineStyle).toBe('solid');
  expect(getComputedStyle(row).outlineWidth).toBe('2px');
  expect(getComputedStyle(row).outlineOffset).toBe('-2px');
  expect(getComputedStyle(row).outlineColor).toBe(tokenColor(input, '--accent'));
  expect(getComputedStyle(input).outlineStyle).toBe('none');
  expect(getComputedStyle(input).borderTopWidth).toBe('0px');
  expect(getComputedStyle(input).appearance).toBe('auto');
});
