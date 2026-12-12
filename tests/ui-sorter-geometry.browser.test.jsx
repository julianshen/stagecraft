// The Sorter's layout lives in utilities now (FU-UI-CHROME-RESTYLE C1) — this pins the geometry it replaced.
//
// Before the port, main.css carried `.sorter-grid { grid-template-columns: repeat(4, 1fr); gap: 20px }`, the
// card's 16/9 cover, the foot bar, the `.12s ease` hover lift and its reduced-motion guard. The boxes must not
// move, and hover is proven by hovering.
import { beforeAll, describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render, waitFor } from '@testing-library/react';

import { injectChromeSheets } from './helpers/chromeCss.js';
import slidesCss from '../packages/react/src/styles/slides.css?raw';
import SorterView from '../apps/playground/src/components/views/SorterView.jsx';
import { SAMPLE_DECK } from '@stagecraft/core/data/deck.js';

beforeAll(() => injectChromeSheets(slidesCss));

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

  // The keyboard ring is an outline and the selection is a box-shadow, so a focused, selected card shows both.
  const ringOf = container => {
    const probe = document.createElement('div');
    probe.style.outline = '2px solid var(--sc-ring)';
    container.querySelector('.stagecraft-editor').append(probe);
    const color = getComputedStyle(probe).outlineColor;
    probe.remove();
    return color;
  };
  const expectKeyboardRing = (element, ring) => {
    const style = getComputedStyle(element);
    expect(element.matches(':focus-visible')).toBe(true);
    expect([style.outlineStyle, style.outlineWidth, style.outlineOffset, style.outlineColor]).toEqual(['solid', '2px', '2px', ring]);
  };

  it('reaches the grid with Tab and rings a focused card, keeping the selected card’s wash ring', async () => {
    const container = mount();
    const cards = container.querySelectorAll('.sorter-card');
    cards[1].click();
    await waitFor(() => expect(cards[1].className).toContain('active'));
    // The wash ring grows in on the .12s transition; read it once it is whole.
    await waitFor(() => expect(getComputedStyle(cards[1]).boxShadow).toContain('0px 0px 0px 2px'));
    const selection = getComputedStyle(cards[1]).boxShadow;
    container.querySelector('button').focus();
    let guard = 0;
    while (document.activeElement !== cards[1] && guard++ < 40) await userEvent.tab();
    expect(document.activeElement, 'Tab lands on the selected card').toBe(cards[1]);
    expectKeyboardRing(cards[1], ringOf(container));
    expect(getComputedStyle(cards[1]).boxShadow).toBe(selection);
    expect(getComputedStyle(cards[0]).outlineStyle).toBe('none');
  });

  it('selects a card on a mouse click without the keyboard ring', async () => {
    const container = mount();
    const card = container.querySelectorAll('.sorter-card')[2];
    await userEvent.click(card);
    await waitFor(() => expect(card.className).toContain('active'));
    expect(document.activeElement).toBe(card);
    expect(card.matches(':focus-visible')).toBe(false);
    expect(getComputedStyle(card).outlineStyle).toBe('none');
  });

  it.each(['Meta', 'Control'])('does not open a card or outline row on %s+Enter', async modifier => {
    const opened = [];
    const { container } = render(
      <div className="stagecraft-editor" data-theme="light" data-density="default" style={{ height: 900 }}>
        <SorterView deck={SAMPLE_DECK} onBack={() => {}} onOpenSlide={index => opened.push(index)} />
      </div>,
    );
    const press = async element => {
      element.focus();
      await userEvent.keyboard(`{${modifier}>}{Enter}{/${modifier}}`);
    };
    await press(container.querySelector('.sorter-card'));
    [...container.querySelectorAll('button')].find(button => /Outline/.test(button.textContent)).click();
    await waitFor(() => expect(container.querySelector('.outline-section')).toBeTruthy());
    await press(container.querySelector('.outline-section'));
    expect(opened).toEqual([]);
  });

  it('moves ArrowDown to the card drawn below, across a section break', async () => {
    const container = mount();
    const cards = [...container.querySelectorAll('.sorter-card')];
    const below = async (from, to) => {
      cards[from].focus();
      await userEvent.keyboard('{ArrowDown}');
      expect(document.activeElement).toBe(cards[to]);
      const [a, b] = [cards[from], cards[to]].map(card => card.getBoundingClientRect());
      expect(b.left).toBe(a.left);
      expect(b.top).toBeGreaterThan(a.bottom);
    };
    // SAMPLE_DECK sections hold 2, 4, 4, 3 and 1 slides, each section starting a new row.
    await below(1, 3);
    await below(3, 7);
    await below(8, 12);
  });

  it('rings a keyboard-focused outline row without moving its inset', async () => {
    const container = mount();
    [...container.querySelectorAll('button')].find(button => /Outline/.test(button.textContent)).click();
    await waitFor(() => expect(container.querySelectorAll('.outline-section').length).toBeGreaterThan(2));
    const rows = container.querySelectorAll('.outline-section');
    rows[0].focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(rows[1]);
    expectKeyboardRing(rows[1], ringOf(container));
    const style = getComputedStyle(rows[1]);
    expect([style.paddingTop, style.paddingLeft, style.textAlign, style.borderTopStyle]).toEqual(['12px', '14px', 'left', 'solid']);
    expect(rows[1].getBoundingClientRect().width).toBe(rows[1].parentElement.getBoundingClientRect().width);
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
