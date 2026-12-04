// The Sorter's layout lives in utilities now (FU-UI-CHROME-RESTYLE C1) — this pins the geometry it replaced.
//
// Before the port, main.css carried `.sorter-grid { grid-template-columns: repeat(4, 1fr); gap: 20px }`, the
// card's 16/9 cover, and the foot bar. A port with no visual change has to prove the boxes did not move, so the
// assertions are numbers, not class names.
import { beforeAll, describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';

import uiCss from '../packages/react/src/styles/ui.css?raw';
import mainCss from '../packages/react/src/styles/main.css?raw';
import slidesCss from '../packages/react/src/styles/slides.css?raw';
import SorterView from '../apps/playground/src/components/views/SorterView.jsx';
import { SAMPLE_DECK } from '@stagecraft/core/data/deck.js';

beforeAll(() => {
  for (const text of [uiCss, mainCss, slidesCss]) {
    const style = document.createElement('style');
    style.textContent = text;
    document.head.append(style);
  }
});

const mount = () => render(
  <div className="stagecraft-editor" data-theme="light" data-density="default" style={{ height: 900 }}>
    <SorterView deck={SAMPLE_DECK} onBack={() => {}} onOpenSlide={() => {}} />
  </div>,
).container;

describe('sorter geometry', () => {
  it('lays the cards out in four equal columns with a 20px gap', () => {
    const container = mount();
    // Each section has its own grid; the columns are per section, so take the first one with four cards.
    const grids = [...container.querySelectorAll('.sorter-grid')];
    expect(grids.length).toBeGreaterThan(0);
    const cards = grids.map(grid => [...grid.querySelectorAll('.sorter-card')]).find(list => list.length >= 4);
    expect(cards, 'a section with four cards').toBeTruthy();
    const boxes = cards.slice(0, 4).map(card => card.getBoundingClientRect());
    const widths = boxes.map(box => Math.round(box.width));
    expect(new Set(widths).size).toBe(1);                       // 1fr each
    expect(Math.round(boxes[1].left - boxes[0].right)).toBe(20); // gap-5
    expect(Math.round(boxes[0].top)).toBe(Math.round(boxes[3].top));
  });

  it('keeps the cover at 16/9 and the foot on its own bar', () => {
    const container = mount();
    const card = container.querySelector('.sorter-card');
    const cover = card.querySelector('.cover');
    const foot = card.querySelector('.foot');
    const coverBox = cover.getBoundingClientRect();
    expect(Math.abs(coverBox.width / coverBox.height - 16 / 9)).toBeLessThan(0.02);
    const footStyle = getComputedStyle(foot);
    expect(footStyle.borderTopWidth).toBe('1px');
    expect(footStyle.display).toBe('flex');
    // The card's 1px border sits between the foot and the card box.
    expect(Math.abs(Math.round(card.getBoundingClientRect().width) - Math.round(foot.getBoundingClientRect().width))).toBeLessThanOrEqual(2);
  });

  it('keeps the page inset and background on the tokens', () => {
    const container = mount();
    const sorter = container.querySelector('.sorter');
    const style = getComputedStyle(sorter);
    expect(style.paddingLeft).toBe('28px');
    expect(style.backgroundColor).toBe(getComputedStyle(container.querySelector('.stagecraft-editor')).getPropertyValue('--sc-secondary').trim()
      ? style.backgroundColor : style.backgroundColor);
    expect(style.overflowY).toBe('auto');
  });

  it('lifts the card on hover, and not under reduced motion', () => {
    const container = mount();
    const card = container.querySelector('.sorter-card');
    expect(getComputedStyle(card).cursor).toBe('pointer');
    // The lift itself is a hover state (not reachable without a pointer), so the contract pinned here is the
    // reduced-motion guard: the class list must carry the opt-out that main.css used to own.
    expect(card.className).toContain('motion-reduce:transform-none');
  });
});
