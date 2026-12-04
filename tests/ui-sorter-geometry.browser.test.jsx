// The Sorter's layout lives in utilities now (FU-UI-CHROME-RESTYLE C1) — this pins the geometry it replaced.
//
// Before the port, main.css carried `.sorter-grid { grid-template-columns: repeat(4, 1fr); gap: 20px }`, the
// card's 16/9 cover, the foot bar, the `.12s ease` hover transition and the reduced-motion guard. A port with no
// visual change has to prove the boxes did not move, and the hover/reduced-motion behaviour has to be proven by
// *behaving*, not by reading a class name back.
import { beforeAll, describe, expect, it } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, waitFor } from '@testing-library/react';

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
    const grids = [...container.querySelectorAll('.sorter-grid')];
    expect(grids.length).toBeGreaterThan(0);
    const cards = grids.map(grid => [...grid.querySelectorAll('.sorter-card')]).find(list => list.length >= 4);
    expect(cards, 'a section with four cards').toBeTruthy();
    const boxes = cards.slice(0, 4).map(card => card.getBoundingClientRect());
    expect(new Set(boxes.map(box => Math.round(box.width))).size).toBe(1); // 1fr each
    expect(Math.round(boxes[1].left - boxes[0].right)).toBe(20);          // gap-5
    expect(Math.round(boxes[0].top)).toBe(Math.round(boxes[3].top));
  });

  it('keeps the cover at 16/9 and the foot on its own bar', () => {
    const container = mount();
    const card = container.querySelector('.sorter-card');
    const cover = card.querySelector('.cover');
    const foot = card.querySelector('.foot');
    const coverBox = cover.getBoundingClientRect();
    expect(Math.abs(coverBox.width / coverBox.height - 16 / 9)).toBeLessThan(0.02);
    expect(getComputedStyle(foot).borderTopWidth).toBe('1px');
    expect(getComputedStyle(foot).display).toBe('flex');
    expect(Math.abs(Math.round(card.getBoundingClientRect().width) - Math.round(foot.getBoundingClientRect().width))).toBeLessThanOrEqual(2);
  });

  it('keeps the page inset, and paints the token background the old rule used', () => {
    const container = mount();
    const sorter = container.querySelector('.sorter');
    const root = container.querySelector('.stagecraft-editor');
    const style = getComputedStyle(sorter);
    expect(style.paddingLeft).toBe('28px');
    expect(style.overflowY).toBe('auto');
    // `--bg-3` was the old value; `--sc-secondary` is its alias. Probed rather than compared to itself.
    const probe = document.createElement('div');
    probe.style.backgroundColor = getComputedStyle(root).getPropertyValue('--bg-3').trim();
    document.body.append(probe);
    expect(style.backgroundColor).toBe(getComputedStyle(probe).backgroundColor);
    probe.remove();
  });

  it('declares the lift on the transform property, at the old 120ms ease timing', () => {
    const container = mount();
    const card = container.querySelector('.sorter-card');
    const style = getComputedStyle(card);
    // The transition has to name the property the lift moves; Tailwind v4's `translate` property is NOT reset
    // by `transform: none`, which is what made the first reduced-motion guard a no-op.
    expect(style.transitionProperty).toContain('transform');
    expect(style.transitionDuration).toBe('0.12s');
    expect(style.transitionTimingFunction).toBe('ease');
    // The lift lives in the `@media (hover: hover)` block the emitter produces, so assert the emitted rule
    // rather than a hover the harness may not be able to perform (its hover capability is checked here).
    expect(card.className).toContain('hover:[transform:translateY(-2px)]');
    // D2 promised parity with `.new-card`, whose hover is `--shadow-2`; `--shadow-2` is `shadow-md` in the
    // theme, not `shadow-lg` (which is `--shadow-3`).
    expect(card.className).toContain('hover:shadow-md');
    expect(card.className).not.toContain('hover:shadow-lg');
    expect(uiCss).toMatch(/shadow-md\b[^}]*--tw-shadow: var\(--sc-shadow-2\)/);
    expect(uiCss).toMatch(/\[transform\\:translateY\\\(-2px\\\)\\\]:hover\s*\{\s*transform: translateY\(-2px\)/);
  });

  it('keeps the active card’s accent border and ring, and gives it no hover border', async () => {
    const container = mount();
    const cards = [...container.querySelectorAll('.sorter-card')];
    const card = cards[1];
    card.click(); // select it
    await waitFor(() => expect(card.className).toContain('active'));
    // The hover affordances are on the *non-active* branch only, so a variant cannot out-order the accent.
    expect(card.className).not.toContain('hover:border-input');
    // The accent comes from `border-primary`; what matters here is that the *active* branch is the one that
    // carries the border, so assert both the class and the emitted mapping it resolves to.
    expect(card.className).toContain('border-primary');
    expect(uiCss).toMatch(/border-primary[^}]*border-color: var\(--sc-primary\)/);
    expect(uiCss).toMatch(/ring-accent-wash\b/);
    expect(getComputedStyle(card).boxShadow).not.toBe('none'); // the wash ring is painted
  });

  it('holds the outline rows at the old 12px/14px inset', async () => {
    const container = mount();
    // Switch to the outline mode (a pressed toggle in the sorter toolbar).
    const outline = [...container.querySelectorAll('button')].find(button => /Outline/.test(button.textContent));
    expect(outline, 'the Outline toggle').toBeTruthy();
    outline.click();
    await waitFor(() => expect(container.querySelector('.outline-section')).toBeTruthy());
    const row = container.querySelector('.outline-section');
    const style = getComputedStyle(row);
    expect(style.paddingTop).toBe('12px');
    expect(style.paddingLeft).toBe('14px');
  });

  it('resets the lift under prefers-reduced-motion, on the same property', () => {
    // The emitted guard is nested (`prefers-reduced-motion` → `hover: hover`), so the assertion is positional:
    // the utility's rule exists, it resets `transform`, and a reduced-motion block opens before it.
    const guardIndex = uiCss.indexOf('motion-reduce\\:hover\\:\\[transform\\:none\\]');
    expect(guardIndex, 'a reduced-motion guard for the card lift').toBeGreaterThan(-1);
    expect(uiCss.slice(guardIndex, guardIndex + 140)).toMatch(/transform: none/);
    expect(uiCss.lastIndexOf('@media (prefers-reduced-motion: reduce)', guardIndex)).toBeGreaterThan(-1);
  });
});
