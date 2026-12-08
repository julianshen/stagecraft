// Rail and status bar geometry (UI-SHADCN PR-5).
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';

import { editorChromeCss } from './helpers/editorChromeCss.js';
import slidesCss from '../packages/react/src/styles/slides.css?raw';
import uiCss from '../packages/react/src/styles/ui.css?raw';
import { StagecraftEditor } from '../packages/react/src/StagecraftEditor.jsx';
import ExportModal from '../apps/playground/src/components/modals/ExportModal.jsx';
import { SAMPLE_DECK } from '@stagecraft/core/data/deck.js';

beforeAll(() => {
  for (const text of [uiCss, editorChromeCss, slidesCss]) {
    const style = document.createElement('style');
    style.textContent = text;
    document.head.append(style);
  }
});
afterEach(cleanup);

const mount = () => {
  const utils = render(
    <div style={{ position: 'fixed', inset: 0 }}>
      <StagecraftEditor defaultDeck={SAMPLE_DECK} style={{ height: '100%' }} />
    </div>,
  );
  return utils.container;
};

describe('slide rail', () => {
  it('keeps the section header at the top of the rail while it scrolls', () => {
    const container = mount();
    const rail = container.querySelector('.thumbs');
    const header = container.querySelector('.sec-row');
    expect(rail && header).toBeTruthy();
    expect(getComputedStyle(header).position).toBe('sticky');
    const railTop = rail.getBoundingClientRect().top;
    expect(Math.abs(header.getBoundingClientRect().top - railTop)).toBeLessThanOrEqual(2);
    rail.scrollTop = 120;
    expect(Math.abs(header.getBoundingClientRect().top - railTop)).toBeLessThanOrEqual(2);
    expect(rail.scrollTop).toBeGreaterThan(0);
  });

  it('rings the active slide instead of tinting the whole row', () => {
    const container = mount();
    const active = container.querySelector('.thumb.active .thumb-slide');
    expect(active).toBeTruthy();
    expect(getComputedStyle(active).boxShadow).toContain('2px');
  });
});

describe('status bar', () => {
  it('keeps its height, shows the three groups, and names every zoom control', () => {
    const container = mount();
    const bar = container.querySelector('.statusbar');
    expect(Math.round(bar.getBoundingClientRect().height)).toBe(28);
    expect(bar.textContent).toContain('1920×1080');
    expect(bar.textContent).toContain('Rulers:');
    for (const name of ['Zoom out', 'Zoom in', 'Fit slide']) {
      expect(bar.querySelector(`[aria-label="${name}"]`), `${name} must be named`).toBeTruthy();
    }
    // The editor root and the status bar end at the same place (nothing clipped below it).
    const root = container.querySelector('.stagecraft-editor').getBoundingClientRect();
    expect(Math.abs(bar.getBoundingClientRect().bottom - root.bottom)).toBeLessThanOrEqual(2);
  });
});

// Codex's PR-5 review (P2): the fixed-height bar lost the `flex-shrink: 0` the old `.statusbar` rule
// carried, so in a short column flex squashed it. The canvas column is the bar's flex parent, so the
// constraint is applied there — a short column, measured in pixels, not read off a class list.
describe('status bar in a constrained column', () => {
  it('keeps its height when the canvas column is short', () => {
    const container = mount();
    const area = container.querySelector('.canvas-area');
    const bar = container.querySelector('.statusbar');
    expect(area && bar).toBeTruthy();
    const declared = parseFloat(getComputedStyle(bar).getPropertyValue('--statusbar-h')) || 28;

    // Squeeze the column the bar lives in: the canvas above it can shrink to nothing, the bar cannot.
    area.style.flex = 'none';
    area.style.height = '20px';
    const canvas = [...area.children].find(child => child !== bar);
    if (canvas) { canvas.style.minHeight = '0'; canvas.style.flex = '1 1 0'; }

    const box = bar.getBoundingClientRect();
    // Not squashed: the column is shorter than the bar and the bar still gets its whole height.
    expect(box.height).toBeGreaterThanOrEqual(declared - 1);
    // The browser agrees with the stylesheet, too.
    expect(getComputedStyle(bar).flexShrink).toBe('0');
  });
});


describe('sorter mode switch', () => {
  it('keeps icon and label on one row inside the control height', async () => {
    const { default: SorterToolbar } = await import('../apps/playground/src/components/sorter/SorterToolbar.jsx');
    const utils = render(
      <div className="stagecraft-editor" data-theme="light" style={{ width: 1200 }}>
        <SorterToolbar mode="grid" setMode={() => {}} onBack={() => {}} />
      </div>,
    );
    const switchEl = utils.container.querySelector('.mode-switch');
    const options = [...utils.container.querySelectorAll('.mode-opt')];
    expect(switchEl).toBeTruthy();
    expect(options).toHaveLength(2);
    const switchBox = switchEl.getBoundingClientRect();
    // The control is one row at the dense control height (26px), not a stacked two-line block.
    expect(Math.round(switchBox.height)).toBe(26);
    for (const option of options) {
      const box = option.getBoundingClientRect();
      // One line of text: the option's height is the control's inner height, not two rows of content.
      expect(Math.round(box.height)).toBeLessThanOrEqual(22);
      // Icon and label are side by side: the label starts to the right of the icon.
      const [icon, label] = [...option.querySelectorAll('svg, span')];
      expect(icon).toBeTruthy();
      expect(getComputedStyle(option).flexDirection).toBe('row');
      expect(option.textContent).not.toBe('');
    }
    utils.unmount();
  });
});
