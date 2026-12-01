// Rail and status bar geometry (UI-SHADCN PR-5).
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';

import mainCss from '../packages/react/src/styles/main.css?raw';
import uiCss from '../packages/react/src/styles/ui.css?raw';
import { StagecraftEditor } from '../packages/react/src/StagecraftEditor.jsx';
import { SAMPLE_DECK } from '@stagecraft/core/data/deck.js';

beforeAll(() => {
  for (const text of [uiCss, mainCss]) {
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
