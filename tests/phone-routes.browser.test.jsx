// MOBILE M1b: every route of the playground at phone and tablet sizes, in a real browser. The page itself is set
// to each size, as a phone's is, since the presenter covers the window. Reachability is checked by hit-testing
// the point a finger presses, after the scrolling each route intends.
import React from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import App from '../apps/playground/src/App.jsx';
import { injectChromeSheets } from './helpers/chromeCss.js';
import { usePageSize } from './helpers/desktopPage.js';
import slidesCss from '../packages/react/src/styles/slides.css?raw';
import hostCss from '../apps/playground/src/host.css?raw';
import { boxOf, hitAtMiddle as pressable } from './helpers/hitTest.js';

// The playground's own sheet too: the phone shell's rules are there. Removed after this file, since it also
// sets the page's overflow.
let removeSheets;
beforeAll(() => { removeSheets = injectChromeSheets(slidesCss, hostCss); });
afterAll(() => removeSheets());
afterEach(() => { cleanup(); localStorage.removeItem('stagecraft.view'); vi.unstubAllGlobals(); });

function stubServer() {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    const path = String(url).split('?')[0];
    if (path === '/api/decks') return { ok: true, json: async () => [] };
    if (path === '/api/deck/state') return { ok: true, json: async () => ({ deck: null, rev: 0 }) };
    return { ok: true, json: async () => ({ rev: 1 }) };
  }));
}
async function openApp(view) {
  stubServer();
  localStorage.setItem('stagecraft.view', view);
  const utils = render(<div style={{ position: 'fixed', inset: 0 }}><App /></div>);
  const shell = () => utils.container.querySelector('.app.stagecraft-editor');
  await waitFor(() => expect(shell()?.getAttribute('data-sc-layout-size')).toBeTruthy());
  return { ...utils, shell, user: userEvent.setup() };
}
const onScreen = (box) => box.left >= -0.5 && box.top >= -0.5 && box.right <= window.innerWidth + 0.5 && box.bottom <= window.innerHeight + 0.5;
const disjoint = (a, b) => a.right <= b.left + 0.5 || b.right <= a.left + 0.5 || a.bottom <= b.top + 0.5 || b.bottom <= a.top + 0.5;
// A script can scroll a box whose overflow is hidden; a finger cannot. So every box that had to scroll to show
// `node` must be one a user can scroll.
function scrolledByHand(node) {
  for (let box = node.parentElement; box; box = box.parentElement) {
    const style = getComputedStyle(box);
    if (box.scrollLeft && !/auto|scroll/.test(style.overflowX)) return false;
    if (box.scrollTop && !/auto|scroll/.test(style.overflowY)) return false;
  }
  return true;
}
// Scrolled into view the way a finger would, then reachable: on screen and the press lands on it.
async function reach(node) {
  node.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  const label = node.getAttribute('aria-label') || node.textContent;
  await waitFor(() => expect(onScreen(boxOf(node)) && pressable(node), label).toBe(true));
  expect(scrolledByHand(node), `${label}: reached only by scrolling a box a finger cannot scroll`).toBe(true);
}
const name = (node) => node.getAttribute('aria-label') || node.title || node.textContent.trim();

const SIZES = [
  ['a small phone', 360, 640, true],
  ['a phone', 390, 844, true],
  ['a phone held sideways', 844, 390, true],
  ['a tablet', 768, 1024, false],
];

describe.each(SIZES)('on %s (%i × %i)', (_, width, height, phone) => {
  usePageSize(width, height);

  it('reaches every top bar control, each a finger-sized target on a phone', async () => {
    await openApp('editor');
    const bar = document.querySelector('.topbar');
    const controls = [...within(bar).getAllByRole('button')];
    expect(controls.map(name)).toEqual(expect.arrayContaining(['Files', 'Editor', 'Sorter', 'Settings']));
    for (const control of controls) {
      await reach(control);
      if (phone) {
        expect(boxOf(control).height, name(control)).toBeGreaterThanOrEqual(44);
        expect(boxOf(control).width, name(control)).toBeGreaterThanOrEqual(44);
      }
    }
  });

  it('lays out Home in the room it has: search and Settings reachable, the new-deck cards apart and readable', async () => {
    const { user } = await openApp('home');
    const search = await screen.findByRole('textbox', { name: 'Search decks and slides' });
    await reach(search);
    await reach(screen.getByRole('button', { name: 'Settings' }));
    const cards = ['Blank deck', 'Start with AI', 'From template', 'Import PowerPoint'].map((label) => screen.getByRole('button', { name: new RegExp(`^${label}`) }));
    for (const card of cards) {
      await reach(card);
      expect(boxOf(card).width, name(card)).toBeGreaterThanOrEqual(120);
    }
    for (let a = 0; a < cards.length; a += 1) for (let b = a + 1; b < cards.length; b += 1) expect(disjoint(boxOf(cards[a]), boxOf(cards[b]))).toBe(true);
    if (phone) {
      await user.click(search);
      expect(parseFloat(getComputedStyle(search).fontSize)).toBeGreaterThanOrEqual(16);
    }
  });

  it('opens the templates, with the first and last one reachable and the dialog inside the screen', async () => {
    const { user } = await openApp('home');
    await user.click(await screen.findByRole('button', { name: /^From template/ }));
    const dialog = await screen.findByRole('dialog');
    expect(onScreen(boxOf(dialog))).toBe(true);
    const picks = within(dialog).getAllByRole('button', { name: /^Use .* template$/ });
    for (const pick of [picks[0], picks.at(-1)]) {
      await reach(pick);
      if (phone) expect(boxOf(pick).width).toBeGreaterThanOrEqual(120);
    }
    await reach(within(dialog).getByRole('button', { name: 'Close dialog' }));
  });

  it('reaches every Settings section, and each reads inside the screen', async () => {
    const { user } = await openApp('settings');
    const nav = screen.getAllByRole('button').filter((node) => node.classList.contains('settings-nav-item'));
    expect(nav.map(name)).toEqual(['General', 'Appearance', 'AI & Co-pilot', 'Export defaults', 'Shortcuts']);
    for (const item of nav) {
      await reach(item);
      if (phone) expect(boxOf(item).height, name(item)).toBeGreaterThanOrEqual(44);
      await user.click(item);
      const title = document.querySelector('.settings main h1');
      expect(boxOf(title).right, name(item)).toBeLessThanOrEqual(width + 0.5);
      expect(boxOf(title).left, name(item)).toBeGreaterThanOrEqual(-0.5);
    }
  });

  it('keeps the AI providers apart and inside the screen', async () => {
    const { user } = await openApp('settings');
    await user.click(screen.getByRole('button', { name: 'AI & Co-pilot' }));
    const providers = [...document.querySelectorAll('.provider-grid > *')];
    expect(providers.length).toBeGreaterThanOrEqual(3);
    for (const card of providers) {
      expect(boxOf(card).left).toBeGreaterThanOrEqual(-0.5);
      expect(boxOf(card).right).toBeLessThanOrEqual(width + 0.5);
    }
    for (let a = 0; a < providers.length; a += 1) for (let b = a + 1; b < providers.length; b += 1) expect(disjoint(boxOf(providers[a]), boxOf(providers[b]))).toBe(true);
  });

  it.each(['Anthropic', 'Local', 'Custom'])('fits the %s connection fields: readable, inside the screen, 16 px on a phone', async (provider) => {
    const { user } = await openApp('settings');
    await user.click(screen.getByRole('button', { name: 'AI & Co-pilot' }));
    await user.click(within(document.querySelector('.provider-grid')).getByRole('button', { name: new RegExp(`^${provider}`) }));
    const main = document.querySelector('.settings main');
    const fields = [...main.querySelectorAll('.set-row input')];
    expect(fields.length).toBeGreaterThanOrEqual(1);
    for (const field of fields) {
      if (phone) expect(parseFloat(getComputedStyle(field).fontSize), field.placeholder).toBeGreaterThanOrEqual(16);
      expect(boxOf(field).right, field.placeholder).toBeLessThanOrEqual(boxOf(main).right + 0.5);
    }
    const test = within(main).getByRole('button', { name: /^Test/ });
    expect(boxOf(test).right).toBeLessThanOrEqual(boxOf(main).right + 0.5);
    expect(main.scrollWidth).toBeLessThanOrEqual(main.clientWidth + 1);
  });

  it('shows each Sorter card whole: its number and layout name inside the card', async () => {
    await openApp('sorter');
    const cards = await waitFor(() => { const all = [...document.querySelectorAll('.sorter-card')]; expect(all.length).toBeGreaterThan(4); return all; });
    for (const card of cards) {
      const [number, layout] = card.querySelectorAll('.foot > span');
      const range = document.createRange();
      range.selectNodeContents(layout);
      const text = range.getBoundingClientRect();
      expect(text.right, layout.textContent).toBeLessThanOrEqual(boxOf(card).right - 1);
      expect(boxOf(number).right, layout.textContent).toBeLessThan(text.left);
    }
  });

  it('gives a section being renamed in the Slides sheet a 16 px field on a phone', async () => {
    if (!phone) return;
    const { user } = await openApp('editor');
    await user.click(within(screen.getByRole('navigation', { name: 'Editor' })).getByRole('button', { name: 'Slides' }));
    const sheet = await screen.findByRole('dialog', { name: 'Slides' });
    await user.click(within(sheet).getAllByRole('button', { name: /^Rename: / })[0]);
    expect(parseFloat(getComputedStyle(within(sheet).getByRole('textbox')).fontSize)).toBeGreaterThanOrEqual(16);
  });

  it('reaches the first and last Sorter toolbar controls', async () => {
    await openApp('sorter');
    const toolbar = await waitFor(() => { const node = document.querySelector('.sorter .toolbar, .toolbar'); expect(node).not.toBeNull(); return node; });
    const buttons = within(toolbar).getAllByRole('button');
    await reach(buttons[0]);
    await reach(buttons.at(-1));
  });

  it('exports: the dialog inside the screen, its options readable, Export reachable', async () => {
    const { user } = await openApp('editor');
    const toolbar = document.querySelector('.toolbar');
    // A tablet's row has no room for Export: it is under More tools.
    const more = within(toolbar).queryByRole('button', { name: 'More tools' });
    if (!phone && more) { await reach(more); await user.click(more); }
    const open = phone ? screen.getByTitle('Export') : within(toolbar).getByRole('button', { name: 'Export' });
    await reach(open);
    await user.click(open);
    const dialog = await screen.findByRole('dialog');
    expect(onScreen(boxOf(dialog))).toBe(true);
    for (const label of ['RANGE', 'QUALITY', 'NOTES', 'COMMENTS']) {
      const node = within(dialog).getByText(label);
      node.scrollIntoView({ block: 'nearest' });
      expect(boxOf(node).right, label).toBeLessThanOrEqual(boxOf(dialog).right + 0.5);
    }
    if (phone) expect(parseFloat(getComputedStyle(within(dialog).getByRole('spinbutton', { name: 'Range from' })).fontSize)).toBeGreaterThanOrEqual(16);
    await reach(within(dialog).getByRole('button', { name: /^Export / }));
    await reach(within(dialog).getByRole('button', { name: 'Cancel' }));
  });
});

// Where a picture fitted inside its box ends up: its canvas is the whole box.
function containedBox(canvas) {
  const box = canvas.getBoundingClientRect(), [px, py] = getComputedStyle(canvas).objectPosition.split(' ').map((p) => parseFloat(p) / 100);
  const k = Math.min(box.width / canvas.width, box.height / canvas.height), width = canvas.width * k, height = canvas.height * k;
  const left = box.left + (box.width - width) * px, top = box.top + (box.height - height) * py;
  return { left, top, width, height, right: left + width, bottom: top + height };
}

describe.each([...SIZES, ['a tablet held sideways', 1024, 768, false]])('presenting on %s (%i × %i)', (_, width, height) => {
  usePageSize(width, height);

  it('shows the whole slide and ends from a finger-sized End button', async () => {
    const { user, shell } = await openApp('editor');
    if (width < 1024) {
      const present = screen.getAllByRole('button', { name: /^Present/ }).find((node) => node.getBoundingClientRect().width > 0);
      await reach(present);
      await user.click(present);
    } else {
      // At 1024 px the desktop toolbar is wider than the screen and clips Present (as before this change; recorded
      // in the contract): this case is about the presenter, so it is started from the keyboard.
      await waitFor(() => expect(shell().querySelector('.canvas-area')).not.toBeNull());
      await user.keyboard('{Control>}{Enter}{/Control}');
    }
    await waitFor(() => expect(document.querySelector('.presenter')).not.toBeNull());
    const slide = await waitFor(() => {
      const node = document.querySelector('.presenter-current canvas');
      expect(node).not.toBeNull();
      return node;
    });
    await waitFor(() => {
      const box = containedBox(slide);
      expect(onScreen(box)).toBe(true);
      expect(box.width / box.height).toBeCloseTo(16 / 9, 1);
      if (width < 1024) expect(Math.max(box.width / width, box.height / height)).toBeGreaterThan(0.8);
    });
    for (const label of [/^Prev/, /^Next/, /^End/]) {
      const control = screen.getByRole('button', { name: label });
      await reach(control);
      if (width < 1024) {
        expect(boxOf(control).height, String(label)).toBeGreaterThanOrEqual(44);
        expect(boxOf(control).width, String(label)).toBeGreaterThanOrEqual(44);
      }
    }
    await user.click(screen.getByRole('button', { name: /^End/ }));
    await waitFor(() => expect(document.querySelector('.presenter')).toBeNull());
    expect(shell().querySelector('.canvas-area')).not.toBeNull();
  });
});
