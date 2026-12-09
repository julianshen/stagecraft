import { beforeAll, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createDocument } from '@stagecraft/core/document';
import { createEditor } from '@stagecraft/core/editor';
import { SAMPLE_DECK } from '@stagecraft/core/data/deck.js';

import '../packages/react/test/presentationSheets.js';
import DefaultAIDrawer from '../apps/playground/src/components/editor/drawers/DefaultAIDrawer.jsx';
import { EditorProvider } from '../packages/react/src/EditorProvider.jsx';
import { PresentationEditor } from '../packages/react/src/PresentationEditor.jsx';
import CanvasSlide from '../packages/react/src/components/editor/CanvasSlide.jsx';
import CollabLayer from '../packages/react/src/components/editor/CollabLayer.jsx';
import FormatToolbar from '../packages/react/src/components/editor/FormatToolbar.jsx';
import DesignPanel from '../packages/react/src/components/editor/inspector/DesignPanel.jsx';
import { CommandPalette } from '../packages/react/src/components/ui/CommandPalette.jsx';
import { StagecraftEditor } from '../packages/react/src/StagecraftEditor.jsx';
import slidesCss from '../packages/react/src/styles/slides.css?raw';
import { expectAccentRing, injectChromeSheets, renderChrome, tokenColor } from './helpers/chromeCss.js';

beforeAll(() => injectChromeSheets(slidesCss));
const geometry = element => {
  const { width, height } = element.getBoundingClientRect();
  return [width, height];
};

function expectPaletteChrome() {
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
}

describe('C6b chrome', () => {

  it('keeps the canvas, both rulers, paper and collaboration overlays', () => {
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
    expect(getComputedStyle(paper).maxHeight).toBe('calc(100% - 32px)');
    expect(getComputedStyle(paper).borderRadius).toBe('2px');
    expect(getComputedStyle(paper).boxShadow).not.toBe('none');
    expect(getComputedStyle(paper).maxWidth).toBe('calc(100% - 32px)');
    const backdrop = inner.querySelector('.canvas-backdrop');
    expect(getComputedStyle(backdrop).backgroundSize).toBe('40px 40px, 40px 40px');
    expect(getComputedStyle(backdrop).backgroundImage.split('linear-gradient(')).toHaveLength(3);
    expect(getComputedStyle(backdrop).pointerEvents).toBe('none');

    const overlay = renderChrome(<>
      <CanvasSlide slide={{ id: 's1', elements: [{ id: 'a', type: 'rect', x: 100, y: 100, w: 200, h: 100 }] }}
        zoom={80} selectedIds={['a']} renderSlide={() => null} />
      <CollabLayer collaborators={[{ name: 'Ada', color: '#1542ab', pos: { x: '30%', y: '40%' } }]} />
    </>, { theme: null, hostTheme: 'dark' });
    const frame = overlay.container.querySelector('.slide-frame');
    expect(getComputedStyle(frame).color).toBe('rgb(17, 17, 17)');
    const handle = frame.querySelector('[data-handle="nw"]');
    expect(geometry(handle)).toEqual([8, 8]);
    const handleStyle = getComputedStyle(handle);
    // Chromium snaps the 1.5px border down to one physical pixel at DPR 1.
    expect(parseFloat(handleStyle.borderTopWidth)).toBe(Math.floor(1.5 * window.devicePixelRatio) / window.devicePixelRatio);
    expect(handleStyle.borderTopColor).toBe(tokenColor(handle, '--accent'));
    const cursor = overlay.container.querySelector('.cursor');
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

  it.each([
    { theme: 'light', hostTheme: 'dark', dark: false },
    { theme: 'dark', dark: true },
    { theme: null, hostTheme: 'dark', dark: true },
  ])('keeps swatch and token geometry with editor theme $theme and host $hostTheme', async ({ theme, hostTheme, dark }) => {
    const { container } = renderChrome(<DesignPanel deck={{ theme: 'indigo' }} />, { theme, hostTheme });
    const swatch = container.querySelector('.swatch:not(.active)');
    expect(geometry(swatch)).toEqual([24, 24]);
    expect(getComputedStyle(swatch).borderTopWidth).toBe('1px');
    expect(getComputedStyle(swatch).borderTopColor).toBe(dark ? 'oklch(1 0 0 / 0.18)' : 'oklch(0 0 0 / 0.1)');
    const selected = container.querySelector('.swatch.active');
    expect(getComputedStyle(selected).outlineOffset).toBe('1px');
    await userEvent.keyboard('{Shift}');
    swatch.focus();
    expect(getComputedStyle(swatch).outlineOffset).toBe('-2px');
    selected.focus();
    expect(selected.matches(':focus-visible')).toBe(true);
    expect(getComputedStyle(selected).outlineOffset).toBe('1px');
    expect(getComputedStyle(selected).outlineColor).toBe(tokenColor(selected, '--accent'));
    const row = container.querySelector('.tokens-row');
    expect(getComputedStyle(row).display).toBe('flex');
    expect(getComputedStyle(row).paddingTop).toBe('6px');
    expect(geometry(row.querySelector('.swatch-s'))).toEqual([18, 18]);
    expect(getComputedStyle(row.querySelector('.val')).color).toBe(tokenColor(row, '--ink-3'));
  });

  it.each([['compact', 20], ['default', 24], ['cozy', 26]])('keeps toolbar control sizes and outset focus at %s density', async (density, size) => {
    const user = userEvent.setup();
    const { container } = renderChrome(<>
      <input data-fmt-key="title" aria-label="Slide title field" />
      <FormatToolbar currentSlide={{ fmt: { title: { bold: true } } }} onFormat={() => {}} />
    </>, { density });
    act(() => screen.getByRole('textbox', { name: 'Slide title field' }).focus());
    const toolbar = container.querySelector('.format-toolbar');
    const toolbarStyle = getComputedStyle(toolbar);
    expect(toolbarStyle.borderRadius).toBe('6px');
    expect(toolbarStyle.boxShadow).not.toBe('none');
    expect(toolbarStyle.gap).toBe('6px');
    const controls = ['Bold', 'Italic', 'Underline', 'Decrease size', 'Increase size', 'Text color'];
    expect(geometry(toolbar.querySelector('.seg'))[1]).toBe(size);
    for (const label of controls) {
      await user.tab();
      const control = container.querySelector(`[aria-label="${label}"]`);
      expect(document.activeElement).toBe(control);
      expect(geometry(control)).toEqual([size, size]);
      expect(getComputedStyle(control).padding).toBe('0px');
      expect(getComputedStyle(control).cursor).toBe('pointer');
      expectAccentRing(control);
    }
    const colour = container.querySelector('[aria-label="Text color"]');
    expect(getComputedStyle(colour).appearance).toBe('auto');
  });

  it('keeps the drawer controls accessible with one accent ring per control', async () => {
    const user = userEvent.setup();
    const { container } = renderChrome(<DefaultAIDrawer onClose={() => {}} slideNum={1} slide={SAMPLE_DECK.slides[0]} />);
    const drawer = container.querySelector('.ai-drawer');
    expect(getComputedStyle(drawer).position).toBe('absolute');
    expect(geometry(drawer)[0]).toBe(320);
    expect(getComputedStyle(drawer).boxSizing).toBe('border-box');
    await user.tab();
    const close = screen.getByRole('button', { name: 'Close Co-pilot' });
    expect(close.title).toBe('Close Co-pilot');
    expect(document.activeElement).toBe(close);
    await vi.waitFor(() => expectAccentRing(close));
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
  });

  it('keeps only the palette row ring', expectPaletteChrome);

  it('inherits editor font-family on mounted PresentationEditor surface="konva" control buttons', async () => {
    const doc = createDocument({
      id: 'd6-konva-font',
      slides: [{ id: 's1', extensions: { stagecraftAuthored: true }, background: { type: 'solid', color: '#ffffff' }, objects: [] }],
    });
    const editor = createEditor({ document: doc });
    const { container } = renderChrome(
      <EditorProvider editor={editor}>
        <PresentationEditor surface="konva" showAttributePanel={false} />
      </EditorProvider>,
      { style: { fontFamily: 'Georgia, serif' } },
    );
    const escapeBtn = await vi.waitFor(() => {
      const el = container.querySelector('.stagecraft-konva-escape');
      expect(el).toBeTruthy();
      return el;
    });
    const presentationFont = getComputedStyle(escapeBtn.closest('.stagecraft-presentation')).fontFamily;
    expect(presentationFont).toContain('Inter');
    expect(getComputedStyle(escapeBtn).fontFamily).toBe(presentationFont);
  });
});
