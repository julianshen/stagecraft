import React from 'react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AiDeckModal } from '../apps/playground/src/components/modals/AiDeckModal.jsx';
import SettingsView from '../apps/playground/src/components/views/SettingsView.jsx';
import SorterGrid from '../apps/playground/src/components/sorter/SorterGrid.jsx';
import Ruler from '../packages/react/src/components/editor/Ruler.jsx';
import ChartDataEditor from '../packages/react/src/components/editor/inspector/ChartDataEditor.jsx';
import { Input } from '../packages/react/src/ui/input.jsx';
import { GENERAL_STORAGE_KEY } from '../packages/react/src/lib/generalSettings.js';
import { injectChromeSheets, renderChrome, tokenColor } from './helpers/chromeCss.js';

beforeAll(() => injectChromeSheets());

const THEMES = ['light', 'dark'];
const borderOf = element => getComputedStyle(element).borderTopColor;

describe.each(THEMES)('input boundaries read the input-border token (%s)', theme => {
  it('draws every input-like control with --sc-input and leaves hairlines on --sc-border', () => {
    const { container } = renderChrome(
      <>
        <div className="input-group" data-probe="input-group"><span className="ico">X</span><input aria-label="x" /><span className="unit">px</span></div>
        <div className="seg" data-probe="seg"><button type="button" className="seg-btn">A</button></div>
        <input className="cell-input" data-probe="cell-input" aria-label="cell" />
        <textarea className="inspector-textarea" data-probe="inspector-textarea" aria-label="notes" />
        <Input data-probe="Input" aria-label="shadcn" />
        <div className="border border-border" data-probe="hairline" />
      </>,
      { theme },
    );
    const input = tokenColor(container.querySelector('.stagecraft-editor'), '--sc-input');
    const hairline = tokenColor(container.querySelector('.stagecraft-editor'), '--sc-border');
    expect(input).not.toBe(hairline);
    for (const name of ['input-group', 'seg', 'cell-input', 'inspector-textarea', 'Input']) {
      expect([name, borderOf(container.querySelector(`[data-probe="${name}"]`))]).toEqual([name, input]);
    }
    expect(borderOf(container.querySelector('[data-probe="hairline"]'))).toBe(hairline);
  });

  it('shows the input-group prefix and unit in the readable tertiary tone (--ink-2)', () => {
    const { container } = renderChrome(
      <div className="input-group"><span className="ico">X</span><input aria-label="x" /><span className="unit">px</span></div>,
      { theme },
    );
    const ink2 = tokenColor(container.querySelector('.stagecraft-editor'), '--ink-2');
    expect(getComputedStyle(container.querySelector('.ico')).color).toBe(ink2);
    expect(getComputedStyle(container.querySelector('.unit')).color).toBe(ink2);
  });
});

describe.each(THEMES)('product inputs outside the shared utilities (%s)', theme => {
  it('gives the Start with AI topic field the input-border token', () => {
    renderChrome(<AiDeckModal onClose={vi.fn()} onCreate={vi.fn()} />, { theme });
    const field = screen.getByRole('textbox', { name: 'Deck topic' });
    expect(borderOf(field)).toBe(tokenColor(field, '--sc-input'));
  });

  it('gives the Settings model-routing selects the input-border token', () => {
    const { container } = renderChrome(
      <SettingsView tw={{ theme, accent: 'indigo', density: 'default' }} setTw={vi.fn()} />,
      { theme },
    );
    const selects = container.querySelectorAll('.routing-select');
    expect(selects.length).toBeGreaterThan(0);
    for (const select of selects) expect(borderOf(select)).toBe(tokenColor(select, '--sc-input'));
  });
});

// The rulers number the slide they are given: a half-size slide frame is numbered every 100 px.
function RuledSlide() {
  const area = React.useRef(null);
  return (
    <div className="canvas-area" style={{ width: 1000, height: 600 }}>
      <Ruler area={area} slide={{ w: 1920, h: 1080 }} />
      <div ref={area} className="canvas-inner"><div className="slide-frame" style={{ width: 960, height: 540 }} /></div>
    </div>
  );
}

describe.each(THEMES)('readable tertiary text reads --ink-2 (%s)', theme => {
  const colorOf = element => getComputedStyle(element).color;

  it('draws both rulers and their numerals in --ink-2', async () => {
    localStorage.removeItem(GENERAL_STORAGE_KEY);
    const { container } = renderChrome(<RuledSlide />, { theme });
    await screen.findAllByText('100');
    const ink2 = tokenColor(container.querySelector('.stagecraft-editor'), '--ink-2');
    const rulers = container.querySelectorAll('.canvas-ruler');
    expect(rulers).toHaveLength(2);
    for (const ruler of rulers) expect(colorOf(ruler)).toBe(ink2);
    expect(colorOf(screen.getAllByText('100')[0])).toBe(ink2);
    expect(colorOf(screen.getAllByText('100')[1])).toBe(ink2);
  });

  it('ships the arbitrary --ink-2 text utility the Home labels and counts use', () => {
    const { container } = renderChrome(<span className="text-[var(--ink-2)]">Library</span>, { theme });
    const label = screen.getByText('Library');
    expect(colorOf(label)).toBe(tokenColor(label, '--ink-2'));
    expect(colorOf(label)).not.toBe(colorOf(container.querySelector('.stagecraft-editor')));
  });

  it('labels the chart data CATEGORY column in --ink-2', () => {
    renderChrome(<ChartDataEditor slide={{ id: 'c1', layout: 'chart', chartType: 'bar', title: 'T',
      chart: { categories: ['Q1'], series: [{ name: 'A', values: [1] }] } }} onApply={vi.fn()} />, { theme });
    const label = screen.getByText('CATEGORY');
    expect(colorOf(label)).toBe(tokenColor(label, '--ink-2'));
  });

  it('shows the sorter section count and empty drop hint in --ink-2', () => {
    renderChrome(<SorterGrid deck={{ sections: [{ id: 's1', name: 'Intro', slides: [] }] }} flat={[]}
      setActive={vi.fn()} onOpenSlide={vi.fn()} editable onReorder={vi.fn()} onRenameSection={vi.fn()} onDeleteSection={vi.fn()} />, { theme });
    for (const text of ['0 slides', 'Drop slides here']) {
      const node = screen.getByText(text);
      expect([text, colorOf(node)]).toEqual([text, tokenColor(node, '--ink-2')]);
    }
  });
});
