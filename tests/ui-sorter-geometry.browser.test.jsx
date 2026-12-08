// The Sorter's layout lives in utilities now (FU-UI-CHROME-RESTYLE C1) — this pins the geometry it replaced.
//
// Before the port, main.css carried `.sorter-grid { grid-template-columns: repeat(4, 1fr); gap: 20px }`, the
// card's 16/9 cover, the foot bar, the `.12s ease` hover lift and its reduced-motion guard. The boxes must not
// move, and hover is proven by hovering.
import { beforeAll, describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render, waitFor } from '@testing-library/react';

import uiCss from '../packages/react/src/styles/ui.css?raw';
import { editorChromeCss } from './helpers/editorChromeCss.js';
import slidesCss from '../packages/react/src/styles/slides.css?raw';
import SorterView from '../apps/playground/src/components/views/SorterView.jsx';
import { SAMPLE_DECK } from '@stagecraft/core/data/deck.js';

beforeAll(() => {
  for (const text of [uiCss, editorChromeCss, slidesCss]) {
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

  it('lifts an idle card on hover with the old --shadow-2, on the .12s ease transition', async () => {
    const container = mount();
    const card = container.querySelectorAll('.sorter-card')[2];
    const style = getComputedStyle(card);
    expect(style.transitionProperty).toContain('transform');
    expect(style.transitionDuration.split(', ').every(d => d === '0.12s')).toBe(true);
    expect(style.transitionTimingFunction.split(', ').every(t => t === 'ease')).toBe(true);
    expect(style.transform).toBe('none');
    await userEvent.hover(card);
    await waitFor(() => expect(getComputedStyle(card).transform).toBe('matrix(1, 0, 0, 1, 0, -2)'));
    // .new-card's hover shadow is --shadow-2 (0 8px 24px); --shadow-3 would be 0 24px 80px.
    expect(getComputedStyle(card).boxShadow).toContain('0px 8px 24px');
  });

  it('keeps the active card’s accent border and wash ring under the pointer, without the lift', async () => {
    const container = mount();
    const card = container.querySelectorAll('.sorter-card')[1];
    card.click();
    await waitFor(() => expect(card.className).toContain('active'));
    await userEvent.hover(card);
    const accent = document.createElement('div');
    accent.style.borderColor = 'var(--accent)';
    accent.style.borderStyle = 'solid';
    container.querySelector('.stagecraft-editor').append(accent);
    // The border animates to the accent on the .12s transition; wait it out.
    await waitFor(() => expect(getComputedStyle(card).borderTopColor).toBe(getComputedStyle(accent).borderTopColor));
    const style = getComputedStyle(card);
    expect(style.transform).toBe('none');
    // The wash ring main.css drew (`0 0 0 2px var(--accent-wash)`), in the colour it resolves to.
    accent.style.boxShadow = '0 0 0 2px var(--accent-wash)';
    const ring = getComputedStyle(accent).boxShadow;
    expect(style.boxShadow).toContain(ring.slice(0, ring.indexOf(')') + 1));
    expect(style.boxShadow).toContain('0px 0px 0px 2px');
    accent.remove();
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
    expect(style.transitionDuration.split(', ').every(d => d === '0.12s')).toBe(true);
  });

  it('resets the lift under prefers-reduced-motion, after the lift so it wins', () => {
    // Reduced motion cannot be emulated from inside the page, so read the shipped sheet: the guard must exist,
    // reset the property the lift moves, and come later than the lift at the same specificity.
    const top = [...document.styleSheets].flatMap(sheet => [...sheet.cssRules]);
    const flat = top.flatMap(rule => (rule instanceof CSSMediaRule
      ? [...rule.cssRules].map(inner => ({ media: rule.conditionText, rule: inner }))
      : [{ media: '', rule }]));
    const isLift = ({ rule }) => rule.selectorText === '.stagecraft-editor .hover-lift:hover';
    const lift = flat.findIndex(entry => isLift(entry) && !entry.media.includes('reduce'));
    const guard = flat.findIndex(entry => isLift(entry) && entry.media.includes('prefers-reduced-motion'));
    expect(lift, 'the lift rule').toBeGreaterThan(-1);
    expect(guard, 'a reduced-motion rule for .hover-lift').toBeGreaterThan(lift);
    expect(flat[lift].rule.style.transform).toBe('translateY(-2px)');
    expect(flat[guard].rule.style.transform).toBe('none');
  });

  it('keeps the slide paper white behind the scaled thumbnail, in dark theme too', () => {
    const { container } = render(
      <div className="stagecraft-editor" data-theme="dark" style={{ height: 900 }}>
        <SorterView deck={SAMPLE_DECK} onBack={() => {}} onOpenSlide={() => {}} />
      </div>,
    );
    expect(getComputedStyle(container.querySelector('.sorter-card .cover')).backgroundColor).toBe('rgb(255, 255, 255)');
  });
});
