import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { userEvent as browserUserEvent } from 'vitest/browser';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

import HomeView from '../apps/playground/src/components/views/HomeView.jsx';
import mainCss from '../packages/react/src/styles/main.css?raw';
import uiCss from '../packages/react/src/styles/ui.css?raw';

beforeAll(() => {
  for (const text of [mainCss, uiCss]) {
    const style = document.createElement('style');
    style.textContent = text;
    document.head.append(style);
  }
});

afterEach(cleanup);

const decks = Array.from({ length: 8 }, (_, index) => ({
  id: `deck-${index}`,
  name: `Deck ${index}`,
  slides: index + 1,
  updatedAt: 1_700_000_000_000 - index * 86_400_000,
  theme: 'ocean',
  active: index === 0,
}));

function mountHome(theme = 'light') {
  return render(
    <div className="stagecraft-editor" data-theme={theme} data-density="default" style={{ width: 1440, height: 1000 }}>
      <HomeView
        decks={decks}
        onOpenDeck={() => {}}
        onNewDeck={() => {}}
        onOpenTemplates={() => {}}
      />
    </div>,
  );
}

describe('Home utility layout', () => {
  it('keeps the dashboard grids, card ratios and open hit target at their approved geometry', async () => {
    const { container } = mountHome();
    const home = container.querySelector('.home');
    const main = container.querySelector('.home-main');
    const heading = main.querySelector('h1');
    const intro = main.querySelector('.home-sub');
    const actions = container.querySelector('.home-actions');
    const newCard = container.querySelector('.new-card');
    const grid = container.querySelector('.deck-grid');
    const card = container.querySelector('.deck-card');
    const open = card.querySelector('.deck-card-open');

    expect(home.className).toContain('grid-cols-[220px_1fr]');
    expect(getComputedStyle(home).gridTemplateColumns).toBe('220px 1220px');
    expect(heading.getBoundingClientRect().top - main.getBoundingClientRect().top).toBe(28);
    expect(intro.getBoundingClientRect().top - heading.getBoundingClientRect().bottom).toBe(2);
    expect(actions.getBoundingClientRect().top - intro.getBoundingClientRect().bottom).toBe(24);
    expect(actions.className).toContain('grid-cols-4');
    expect(getComputedStyle(actions).gridTemplateColumns.trim().split(/\s+/)).toHaveLength(4);
    expect(getComputedStyle(actions).columnGap).toBe('10px');
    expect(newCard.className).toContain('aspect-[4/3]');
    expect(newCard.className).toContain('hover:[transform:translateY(-2px)]');
    expect(newCard.className).toContain('hover:shadow-md');
    expect(newCard.className).toContain('motion-reduce:hover:[transform:none]');
    expect(getComputedStyle(newCard).aspectRatio).toBe('4 / 3');
    expect(grid.className).toContain('grid-cols-4');
    expect(getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/)).toHaveLength(4);
    expect(getComputedStyle(grid).columnGap).toBe('14px');

    const cardRect = card.getBoundingClientRect();
    const openRect = open.getBoundingClientRect();
    expect(openRect.x).toBe(cardRect.x + 1);
    expect(openRect.y).toBe(cardRect.y + 1);
    expect(openRect.width).toBe(cardRect.width - 2);
    expect(openRect.height).toBe(cardRect.height - 2);
    expect(open.className).toContain('focus-visible:outline-offset-[-2px]');
    expect(uiCss.includes('outline-offset: -2px')).toBe(true);
    expect(screen.getByRole('button', { name: 'Blank deck, 16:9 · 1920×1080' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open Deck 0' })).toBeTruthy();

    await browserUserEvent.hover(newCard);
    await waitFor(() => expect(getComputedStyle(newCard).transform).toBe('matrix(1, 0, 0, 1, 0, -2)'));
    expect(getComputedStyle(newCard).boxShadow).not.toBe('none');
    expect(getComputedStyle(newCard).transitionDuration).toBe('0.12s');
    expect(getComputedStyle(newCard).transitionTimingFunction).toBe('ease');
    expect(getComputedStyle(newCard).borderTopColor).toBe(getComputedStyle(newCard).backgroundColor);
  });

  it('keeps list rows and separators when switching from the grid view', () => {
    const { container } = mountHome();
    fireEvent.click(screen.getByTitle('List view'));

    const table = container.querySelector('.deck-table');
    const rows = [...table.querySelectorAll('.row')];
    expect(rows).toHaveLength(9);
    expect(getComputedStyle(rows[1]).gridTemplateColumns).toMatch(/^\d+px 110px 120px 140px 100px$/);
    expect(getComputedStyle(rows[1]).paddingTop).toBe('10px');
    expect(getComputedStyle(rows[1]).borderBottomWidth).toBe('1px');
    expect(rows[1].getBoundingClientRect().height).toBe(47);
    expect(rows[1].querySelector('.deck-row-open')).toBeTruthy();
  });

  it('ships the Home hover, reduced-motion, spacing and primary contrast utilities', () => {
    expect(uiCss.includes('translateY(-2px)')).toBe(true);
    expect(/\.hover\\:shadow-md:hover\s*\{[^}]*var\(--sc-shadow-2\)/s.test(uiCss)).toBe(true);
    expect(/@media \(prefers-reduced-motion: reduce\)[\s\S]*\.motion-reduce\\:hover\\:\\\[transform\\:none\\\]:hover\s*\{\s*transform: none/s.test(uiCss)).toBe(true);

    const { container } = mountHome('dark');
    const primary = container.querySelector('.new-card.primary');
    expect(primary.className).toContain('bg-foreground');
    expect(primary.className).toContain('text-background');
    expect(primary.querySelector('.preview').className).toContain('bg-black/20');
    expect(primary.querySelector('.meta').className).toContain('text-background/70');
  });

  it.each(['light', 'dark'])('keeps the primary preview and meta colours in the %s theme', theme => {
    const { container } = mountHome(theme);
    const root = container.querySelector('.stagecraft-editor');
    const card = container.querySelector('.new-card.primary');
    const preview = card.querySelector('.preview');
    const title = card.querySelector('.title');
    const meta = card.querySelector('.meta');
    const base = getComputedStyle(card).backgroundColor;
    const actualOverlay = getComputedStyle(preview).backgroundColor;
    const actualMeta = getComputedStyle(meta).color;

    const oldOverlay = document.createElement('div');
    oldOverlay.style.backgroundColor = 'oklch(0 0 0 / 0.2)';
    root.append(oldOverlay);
    const expectedMeta = document.createElement('span');
    expectedMeta.style.color = 'color-mix(in oklch, var(--bg) 70%, transparent)';
    root.append(expectedMeta);
    const expectedForeground = document.createElement('span');
    expectedForeground.style.color = 'var(--ink)';
    root.append(expectedForeground);
    const expectedBackground = document.createElement('span');
    expectedBackground.style.color = 'var(--bg)';
    root.append(expectedBackground);

    const raster = (background, foreground) => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      context.fillStyle = background;
      context.fillRect(0, 0, 1, 1);
      context.fillStyle = foreground;
      context.fillRect(0, 0, 1, 1);
      return [...context.getImageData(0, 0, 1, 1).data];
    };

    expect(raster(base, actualOverlay)).toEqual(raster(base, getComputedStyle(oldOverlay).backgroundColor));
    expect(raster(base, actualMeta)).toEqual(raster(base, getComputedStyle(expectedMeta).color));
    const colorPixel = color => raster('white', color);
    expect(colorPixel(getComputedStyle(card).backgroundColor)).toEqual(colorPixel(getComputedStyle(expectedForeground).color));
    expect(colorPixel(getComputedStyle(title).color)).toEqual(colorPixel(getComputedStyle(expectedBackground).color));

    const expectedMuted = document.createElement('span');
    expectedMuted.style.color = 'var(--ink-2)';
    root.append(expectedMuted);
    const homeSub = container.querySelector('.home-sub');
    const deckSub = container.querySelector('.deck-card .sub');
    expect(colorPixel(getComputedStyle(homeSub).color)).toEqual(colorPixel(getComputedStyle(expectedMuted).color));
    expect(colorPixel(getComputedStyle(deckSub).color)).toEqual(colorPixel(getComputedStyle(expectedMuted).color));
  });

  it('does not lift deck cards on hover', async () => {
    const { container } = mountHome();
    const deckCard = container.querySelector('.deck-card');
    await browserUserEvent.hover(deckCard);
    expect(getComputedStyle(deckCard).transform).toBe('none');
  });
});
