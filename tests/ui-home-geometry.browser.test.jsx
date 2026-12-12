import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { page, userEvent as browserUserEvent } from 'vitest/browser';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

import HomeView from '../apps/playground/src/components/views/HomeView.jsx';
import TemplatePicker from '../apps/playground/src/components/modals/TemplatePicker.jsx';
import uiCss from '../packages/react/src/styles/ui.css?raw';
import { injectChromeSheets } from './helpers/chromeCss.js';

beforeAll(() => injectChromeSheets());

afterEach(cleanup);

const decks = Array.from({ length: 8 }, (_, index) => ({
  id: `deck-${index}`,
  name: `Deck ${index}`,
  slides: index + 1,
  updatedAt: 1_700_000_000_000 - index * 86_400_000,
  theme: 'ocean',
  active: index === 0,
}));

function mountHome(theme = 'light', props = {}) {
  return render(
    <div className="stagecraft-editor" data-theme={theme} data-density="default" style={{ width: 1440, height: 1000 }}>
      <HomeView
        decks={decks}
        onOpenDeck={() => {}}
        onNewDeck={() => {}}
        onOpenTemplates={() => {}}
        {...props}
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

    expect(getComputedStyle(home).gridTemplateColumns).toBe('220px 1220px');
    expect(heading.getBoundingClientRect().top - main.getBoundingClientRect().top).toBe(28);
    expect(intro.getBoundingClientRect().top - heading.getBoundingClientRect().bottom).toBe(2);
    expect(actions.getBoundingClientRect().top - intro.getBoundingClientRect().bottom).toBe(24);
    expect(getComputedStyle(actions).gridTemplateColumns.trim().split(/\s+/)).toHaveLength(4);
    expect(getComputedStyle(actions).columnGap).toBe('10px');
    expect(newCard.className).toContain('aspect-[4/3]');
    expect(getComputedStyle(newCard).borderRadius).toBe('10px');
    expect(getComputedStyle(card).borderRadius).toBe('10px');
    expect(getComputedStyle(newCard).aspectRatio).toBe('4 / 3');
    expect(getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/)).toHaveLength(4);
    expect(getComputedStyle(grid).columnGap).toBe('14px');

    const cardRect = card.getBoundingClientRect();
    const openRect = open.getBoundingClientRect();
    expect(openRect.x).toBe(cardRect.x + 1);
    expect(openRect.y).toBe(cardRect.y + 1);
    expect(openRect.width).toBe(cardRect.width - 2);
    expect(openRect.height).toBe(cardRect.height - 2);
    await browserUserEvent.keyboard('{Tab}');
    open.focus();
    expect(open.matches(':focus-visible')).toBe(true);
    expect(getComputedStyle(open).outlineStyle).toBe('solid');
    expect(getComputedStyle(open).outlineWidth).toBe('2px');
    expect(getComputedStyle(open).outlineOffset).toBe('-2px');
    expect(screen.getByRole('button', { name: 'Blank deck, 16:9 · 1920×1080' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open Deck 0' })).toBeTruthy();

    await browserUserEvent.hover(newCard);
    await waitFor(() => expect(getComputedStyle(newCard).transform).toBe('matrix(1, 0, 0, 1, 0, -2)'));
    expect(getComputedStyle(newCard).boxShadow).toContain('0px 8px 24px');
    expect(getComputedStyle(newCard).transitionDuration.split(', ')).toEqual(['0.12s']);
    expect(getComputedStyle(newCard).transitionTimingFunction).toBe('ease');
    expect(getComputedStyle(newCard).borderTopColor).toBe(getComputedStyle(newCard).backgroundColor);
  });

  it.each(['grid', 'list'])('shows the accent ring on a deck menu item focused by keyboard in %s view', async view => {
    const { container } = mountHome();
    if (view === 'list') fireEvent.click(screen.getByTitle('List view'));
    const trigger = screen.getByRole('button', { name: 'Actions: Deck 0' });
    trigger.focus();
    await browserUserEvent.keyboard('{Enter}{Tab}');
    const rename = screen.getByRole('button', { name: 'Rename' });
    expect(document.activeElement).toBe(rename);
    expect(rename.matches(':focus-visible')).toBe(true);

    const accent = document.createElement('div');
    accent.style.color = 'var(--accent)';
    container.querySelector('.stagecraft-editor').append(accent);
    const style = getComputedStyle(rename);
    expect(style.outlineStyle).toBe('solid');
    expect(style.outlineWidth).toBe('2px');
    expect(style.outlineOffset).toBe('2px');
    expect(style.outlineColor).toBe(getComputedStyle(accent).color);
    accent.remove();
  });

  it('keeps a pointer click on the grid rename input from opening the deck', async () => {
    const onOpenDeck = vi.fn();
    const onRenameDeck = vi.fn();
    mountHome('light', { onOpenDeck, onRenameDeck });
    await page.getByRole('button', { name: 'Actions: Deck 0' }).click();
    await page.getByRole('button', { name: 'Rename', exact: true }).click();
    const input = screen.getByRole('textbox');
    // The input opens with the caret after the name. An End key there has nothing to move, so Chromium scrolls
    // the page instead, and a click measured during that animated scroll lands below the input (B16).
    expect(input.selectionStart).toBe(input.value.length);
    await browserUserEvent.keyboard(' draft');
    // Force sends a real click at the input's center even if CSS retargets the hit.
    await page.getByRole('textbox').click({ force: true });
    expect(onOpenDeck).not.toHaveBeenCalled();
    expect(onRenameDeck).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe('Deck 0 draft');
  });

  it('ends a grid rename without opening the deck when the card is pressed', async () => {
    const onOpenDeck = vi.fn();
    const onRenameDeck = vi.fn();
    mountHome('light', { onOpenDeck, onRenameDeck });
    await page.getByRole('button', { name: 'Actions: Deck 0' }).click();
    await page.getByRole('button', { name: 'Rename', exact: true }).click();
    const card = screen.getByRole('textbox').closest('.deck-card');
    // Nothing on the card opens the deck during a rename, so it must not look clickable.
    expect(getComputedStyle(card).cursor).toBe('default');
    const input = screen.getByRole('textbox');
    expect(input.selectionStart).toBe(input.value.length);
    await browserUserEvent.keyboard(' draft');
    // The cover is outside the input; the browser blurs the input on mousedown, then clicks the card.
    await page.elementLocator(card).click({ position: { x: 24, y: 24 } });
    expect(onRenameDeck).toHaveBeenCalledExactlyOnceWith('deck-0', 'Deck 0 draft');
    expect(onOpenDeck).not.toHaveBeenCalled();
    expect(screen.queryByRole('textbox')).toBeNull();
    await page.elementLocator(card).click({ position: { x: 24, y: 24 } });
    expect(onOpenDeck).toHaveBeenCalledExactlyOnceWith('deck-0');
  });

  it('uses the destructive text token for the grid Delete action', async () => {
    const { container } = mountHome();
    await page.getByRole('button', { name: 'Actions: Deck 0' }).click();
    const probe = document.createElement('span');
    probe.style.color = 'var(--sc-destructive-text)';
    container.querySelector('.stagecraft-editor').append(probe);
    expect(getComputedStyle(screen.getByRole('button', { name: 'Delete', exact: true })).color)
      .toBe(getComputedStyle(probe).color);
    probe.remove();
  });

  it('preserves the Template picker card geometry and inset focus ring', async () => {
    render(<div className="stagecraft-editor" data-theme="light"><TemplatePicker onClose={() => {}}/></div>);
    const card = screen.getByRole('button', { name: 'Use Atlas template' });
    const [cover, details] = card.children;
    const style = getComputedStyle(card);
    expect(style.borderTopWidth).toBe('1px');
    expect(style.borderTopStyle).toBe('solid');
    expect(style.borderRadius).toBe('10px');
    expect(style.padding).toBe('0px');
    expect(getComputedStyle(cover).aspectRatio).toBe('16 / 9');
    expect(getComputedStyle(details).padding).toBe('10px 12px');
    expect(getComputedStyle(details.firstElementChild).display).toBe('flex');
    expect(getComputedStyle(details.lastElementChild).fontFamily).toContain('monospace');

    await browserUserEvent.keyboard('{Tab}');
    card.focus();
    expect(card.matches(':focus-visible')).toBe(true);
    expect(style.outlineStyle).toBe('solid');
    expect(style.outlineWidth).toBe('2px');
    expect(style.outlineOffset).toBe('-2px');
  });

  it('keeps list rows and separators when switching from the grid view', () => {
    const { container } = mountHome();
    fireEvent.click(screen.getByTitle('List view'));

    const table = container.querySelector('.deck-table');
    const rows = [...table.querySelectorAll('.row')];
    expect(rows).toHaveLength(9);
    expect(getComputedStyle(table).borderRadius).toBe('10px');
    expect(getComputedStyle(rows[0]).borderTopLeftRadius).toBe('10px');
    expect(getComputedStyle(rows[0]).borderTopRightRadius).toBe('10px');
    expect(getComputedStyle(rows[1]).gridTemplateColumns).toMatch(/^\d+px 110px 120px 140px 100px$/);
    expect(getComputedStyle(rows[1]).paddingTop).toBe('10px');
    expect(getComputedStyle(rows[1]).borderBottomWidth).toBe('1px');
    expect(rows[1].getBoundingClientRect().height).toBe(47);
    expect(rows[1].querySelector('.deck-row-open')).toBeTruthy();
  });

  it('ships the Home hover and reduced-motion rules', () => {
    expect(uiCss).toMatch(/@media \(hover: hover\)\s*\{\s*\.stagecraft-editor \.hover-lift:hover\s*\{\s*transform: translateY\(-2px\)/);
    expect(uiCss).toMatch(/@media \(hover: hover\) and \(prefers-reduced-motion: reduce\)\s*\{\s*\.stagecraft-editor \.hover-lift:hover\s*\{\s*transform: none/);

    expect(/\.hover\\:shadow-md:hover\s*\{[^}]*var\(--sc-shadow-2\)/s.test(uiCss)).toBe(true);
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

    const frame = preview.querySelector('svg').parentElement;
    const expectedFrame = document.createElement('span');
    expectedFrame.style.color = 'color-mix(in srgb, var(--bg) 30%, transparent)';
    root.append(expectedFrame);
    expect(getComputedStyle(frame).borderTopStyle).toBe('dashed');
    expect(raster(base, getComputedStyle(frame).borderTopColor))
      .toEqual(raster(base, getComputedStyle(expectedFrame).color));
    expectedFrame.remove();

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
