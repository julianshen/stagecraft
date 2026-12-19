// MOBILE M1a: the editor shell on a phone and a tablet, in a real browser with the shipped stylesheets. Sizes
// are the editor's own box; reachability is checked by hit-testing the points a finger would press.
import React from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { StagecraftEditor } from '../packages/react/src/StagecraftEditor.jsx';
import { injectChromeSheets } from './helpers/chromeCss.js';
import { useDesktopPage } from './helpers/desktopPage.js';
import slidesCss from '../packages/react/src/styles/slides.css?raw';

beforeAll(() => injectChromeSheets(slidesCss));
useDesktopPage();
afterEach(cleanup);

const slide = (id) => ({ id, layout: 'text', title: `Slide ${id}`, body: 'Body' });
const ids = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
const deck = { theme: 'indigo', title: 'Deck', sections: [{ id: 'sec', name: 'Main', slides: ids }], slides: ids.map(slide) };

function open(width, height, props = {}) {
  const view = render(
    <div data-testid="host" style={{ position: 'fixed', left: 0, top: 0, width, height, overflow: 'hidden' }}>
      <StagecraftEditor defaultDeck={deck} onPresent={() => {}} onOpenExport={() => {}} style={{ height: '100%' }} {...props} />
    </div>
  );
  const root = view.container.querySelector('.stagecraft-editor');
  return { ...view, root, host: { left: 0, top: 0, right: width, bottom: height, width, height } };
}
const boxOf = (node) => node.getBoundingClientRect();
const inside = (box, host, slack = 0.5) => box.left >= host.left - slack && box.top >= host.top - slack && box.right <= host.right + slack && box.bottom <= host.bottom + slack;
// The element a press at the middle of `node` would reach is `node` itself or something inside it.
function pressable(node) {
  const box = boxOf(node);
  const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
  return Boolean(hit && (hit === node || node.contains(hit)));
}
const bar = () => screen.getByRole('navigation', { name: 'Editor' });

describe.each([
  ['a small phone', 360, 640],
  ['a phone', 390, 844],
])('on %s (%i × %i)', (_, width, height) => {
  it('stacks toolbar, slide, slide strip and bottom bar inside the box, each pressable', () => {
    const { root, host } = open(width, height);
    const toolbar = root.querySelector('.toolbar');
    const frame = root.querySelector('.slide-frame');
    const strip = root.querySelector('.leftpane');
    const order = [toolbar, frame, strip, bar()].map(boxOf);
    for (const box of order) expect(inside(box, host)).toBe(true);
    for (let i = 1; i < order.length; i += 1) expect(order[i].top).toBeGreaterThanOrEqual(order[i - 1].bottom - 0.5);
    expect(Math.abs(boxOf(bar()).bottom - host.bottom)).toBeLessThanOrEqual(0.5);
    expect(root.querySelector('.rightpane')).toBeNull();
  });

  it('fits the whole slide to the width, at 16:9', () => {
    const { root, host } = open(width, height);
    const frame = boxOf(root.querySelector('.slide-frame'));
    expect(frame.width / frame.height).toBeCloseTo(16 / 9, 1);
    expect(frame.width).toBeGreaterThan(host.width - 40);
    expect(frame.width).toBeLessThanOrEqual(host.width);
    const area = boxOf(root.querySelector('.canvas-inner'));
    expect(inside(frame, area)).toBe(true);
  });

  it('gives every bar and toolbar control a 44 px target that a press reaches', () => {
    const { root, host } = open(width, height);
    const controls = [...bar().querySelectorAll('button'), ...root.querySelectorAll('.toolbar button')];
    // Insert, Edit, Slides, Present; Undo, Redo, Delete, Export.
    expect(controls).toHaveLength(8);
    for (const control of controls) {
      const box = boxOf(control);
      expect(box.width, control.title || control.textContent).toBeGreaterThanOrEqual(44);
      expect(box.height, control.title || control.textContent).toBeGreaterThanOrEqual(44);
      expect(inside(box, host), control.title || control.textContent).toBe(true);
      // A disabled control (nothing to undo yet) takes no press; its place is still its own.
      if (!control.disabled) expect(pressable(control), control.title || control.textContent).toBe(true);
    }
    const boxes = controls.map(boxOf);
    for (let a = 0; a < boxes.length; a += 1) for (let b = a + 1; b < boxes.length; b += 1) {
      const apart = boxes[a].right <= boxes[b].left + 0.5 || boxes[b].right <= boxes[a].left + 0.5 || boxes[a].bottom <= boxes[b].top + 0.5 || boxes[b].bottom <= boxes[a].top + 0.5;
      expect(apart).toBe(true);
    }
  });

  it('shows slides in a strip that scrolls sideways, with the current one marked and the last one reachable', async () => {
    const { root, host } = open(width, height);
    const strip = root.querySelector('.leftpane .thumbs');
    const thumbs = [...strip.querySelectorAll('button.thumb[data-sid]')];
    expect(thumbs).toHaveLength(ids.length);
    expect(new Set(thumbs.map((thumb) => Math.round(boxOf(thumb).top))).size).toBe(1);
    expect(strip.scrollWidth).toBeGreaterThan(strip.clientWidth);
    expect(strip.scrollHeight).toBeLessThanOrEqual(strip.clientHeight + 1);
    const last = thumbs.at(-1);
    expect(inside(boxOf(last), host)).toBe(false);
    last.scrollIntoView({ inline: 'end', block: 'nearest' });
    await waitFor(() => expect(pressable(last)).toBe(true));
    await userEvent.setup().click(last);
    expect(last).toHaveAttribute('aria-current', 'true');
    expect(boxOf(last).width).toBeGreaterThanOrEqual(64);
  });

  it('opens the Insert sheet inside the box, every action reachable, and closes by its button', async () => {
    const user = userEvent.setup();
    const { host } = open(width, height);
    await user.click(within(bar()).getByRole('button', { name: 'Insert' }));
    const sheet = await screen.findByRole('dialog', { name: 'Insert' });
    await waitFor(() => expect(boxOf(sheet).height).toBeGreaterThan(100));
    expect(inside(boxOf(sheet), host)).toBe(true);
    expect(Math.abs(boxOf(sheet).bottom - host.bottom)).toBeLessThanOrEqual(0.5);
    expect(getComputedStyle(sheet).maxWidth).toBe('none');
    expect(Math.abs(boxOf(sheet).width - host.width)).toBeLessThanOrEqual(0.5);
    const actions = within(sheet).getAllByRole('button');
    for (const action of [actions[0], actions.at(-1)]) {
      action.scrollIntoView({ block: 'nearest' });
      const box = boxOf(action);
      expect(box.height, action.textContent || action.getAttribute('aria-label')).toBeGreaterThanOrEqual(44);
      expect(inside(box, host)).toBe(true);
      expect(pressable(action)).toBe(true);
    }
    const close = within(sheet).getByRole('button', { name: 'Close Insert' });
    expect(boxOf(close).width).toBeGreaterThanOrEqual(44);
    await user.click(close);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('docks Edit under the slide: the whole slide stays in view above it, and the bar below it', async () => {
    const user = userEvent.setup();
    const { root, host } = open(width, height);
    await user.click(within(bar()).getByRole('button', { name: 'Edit' }));
    const panel = boxOf(await screen.findByRole('region', { name: 'Edit' }));
    await waitFor(() => {
      const frame = boxOf(root.querySelector('.slide-frame'));
      expect(frame.width / frame.height).toBeCloseTo(16 / 9, 1);
      expect(inside(frame, boxOf(root.querySelector('.canvas-inner')))).toBe(true);
      expect(frame.bottom).toBeLessThanOrEqual(panel.top + 0.5);
      expect(frame.width).toBeGreaterThan(width * 0.6);
    });
    expect(panel.bottom).toBeLessThanOrEqual(boxOf(bar()).top + 0.5);
    expect(panel.height).toBeGreaterThan(height * 0.35);
    // The bar marks the entry whose panel is open.
    const colour = (name) => getComputedStyle(within(bar()).getByRole('button', { name })).color;
    expect(colour('Edit')).not.toBe(colour('Insert'));
    expect(inside(panel, host)).toBe(true);
  });

  it('gives the Edit panel tabs a 44 px target each, all reachable', async () => {
    const user = userEvent.setup();
    const { host } = open(width, height);
    await user.click(within(bar()).getByRole('button', { name: 'Edit' }));
    const tabs = within(await screen.findByRole('region', { name: 'Edit' })).getAllByRole('tab');
    expect(tabs).toHaveLength(5);
    for (const tab of tabs) {
      tab.scrollIntoView({ inline: 'nearest', block: 'nearest' });
      expect(boxOf(tab).height, tab.textContent).toBeGreaterThanOrEqual(44);
      expect(boxOf(tab).width, tab.textContent).toBeGreaterThanOrEqual(44);
      expect(inside(boxOf(tab), host), tab.textContent).toBe(true);
      expect(pressable(tab), tab.textContent).toBe(true);
    }
  });

  it('gives fields in the Edit panel a 16 px font, so the phone does not zoom the page on focus', async () => {
    const user = userEvent.setup();
    open(width, height);
    await user.click(within(bar()).getByRole('button', { name: 'Insert' }));
    await user.click(within(await screen.findByRole('dialog', { name: 'Insert' })).getByRole('button', { name: /^Insert \d × \d table$/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await user.click(within(bar()).getByRole('button', { name: 'Edit' }));
    const edit = await screen.findByRole('region', { name: 'Edit' });
    const field = await within(edit).findByRole('textbox', { name: 'Row 1, column 1' });
    expect(parseFloat(getComputedStyle(field).fontSize)).toBeGreaterThanOrEqual(16);
  });
});

describe('on a phone held sideways (844 × 390)', () => {
  it('gives the height to the slide: no strip, and the bar still at the bottom', () => {
    const { root, host } = open(844, 390);
    expect(boxOf(root.querySelector('.leftpane')).height).toBe(0);
    const frame = boxOf(root.querySelector('.slide-frame'));
    expect(frame.width / frame.height).toBeCloseTo(16 / 9, 1);
    expect(frame.height).toBeGreaterThan(200);
    expect(inside(frame, boxOf(root.querySelector('.canvas-inner')))).toBe(true);
    expect(Math.abs(boxOf(bar()).bottom - host.bottom)).toBeLessThanOrEqual(0.5);
    for (const control of bar().querySelectorAll('button')) expect(pressable(control)).toBe(true);
  });

  it('docks Edit at the side of the slide, which stays whole and in view', async () => {
    const user = userEvent.setup();
    const { root, host } = open(844, 390);
    await user.click(within(bar()).getByRole('button', { name: 'Edit' }));
    const panel = boxOf(await screen.findByRole('region', { name: 'Edit' }));
    await waitFor(() => {
      const frame = boxOf(root.querySelector('.slide-frame'));
      expect(frame.width / frame.height).toBeCloseTo(16 / 9, 1);
      expect(inside(frame, boxOf(root.querySelector('.canvas-inner')))).toBe(true);
      expect(frame.right).toBeLessThanOrEqual(panel.left + 0.5);
      expect(frame.height).toBeGreaterThan(150);
    });
    expect(panel.width).toBeGreaterThanOrEqual(300);
    expect(panel.bottom).toBeLessThanOrEqual(boxOf(bar()).top + 0.5);
    expect(inside(panel, host)).toBe(true);
  });

  it('reaches every slide through the Slides sheet, which scrolls inside the box', async () => {
    const user = userEvent.setup();
    const { host } = open(844, 390);
    await user.click(within(bar()).getByRole('button', { name: 'Slides' }));
    const sheet = await screen.findByRole('dialog', { name: 'Slides' });
    expect(inside(boxOf(sheet), host)).toBe(true);
    const last = within(sheet).getByRole('button', { name: `Slide ${ids.length}` });
    last.scrollIntoView({ block: 'nearest' });
    await waitFor(() => expect(pressable(last)).toBe(true));
    await user.click(last);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});

describe('turning the phone', () => {
  it('keeps the editor, the current slide and the canvas node across portrait, landscape and back', async () => {
    const view = open(390, 844);
    const canvas = view.root.querySelector('.canvas-area');
    await userEvent.setup().click(view.root.querySelector('button.thumb[data-sid="two"]'));
    const turn = async (width, height, short) => {
      view.rerender(
        <div data-testid="host" style={{ position: 'fixed', left: 0, top: 0, width, height, overflow: 'hidden' }}>
          <StagecraftEditor defaultDeck={deck} onPresent={() => {}} onOpenExport={() => {}} style={{ height: '100%' }} />
        </div>
      );
      await waitFor(() => expect(view.root.hasAttribute('data-sc-layout-short')).toBe(short));
    };
    await turn(844, 390, true);
    await turn(390, 844, false);
    expect(view.root.querySelector('.canvas-area')).toBe(canvas);
    expect(view.root.querySelector('button.thumb[data-sid="two"]')).toHaveAttribute('aria-current', 'true');
  });
});

describe('on a tablet (768 × 1024)', () => {
  it('keeps rail and canvas side by side inside the box, without an inspector column', () => {
    const { root, host } = open(768, 1024);
    const rail = boxOf(root.querySelector('.leftpane'));
    const area = boxOf(root.querySelector('.canvas-area'));
    expect(rail.right).toBeLessThanOrEqual(area.left + 0.5);
    expect(Math.abs(area.right - host.right)).toBeLessThanOrEqual(0.5);
    expect(root.querySelector('.rightpane')).toBeNull();
    expect(inside(boxOf(root.querySelector('.slide-frame')), area)).toBe(true);
  });

  it('lets the toolbar scroll to its last control instead of clipping it', async () => {
    const { root, host } = open(768, 1024);
    const toolbar = root.querySelector('.toolbar');
    expect(toolbar.scrollWidth).toBeGreaterThan(toolbar.clientWidth);
    const present = within(toolbar).getByRole('button', { name: 'Present' });
    expect(inside(boxOf(present), host)).toBe(false);
    present.scrollIntoView({ inline: 'end', block: 'nearest' });
    await waitFor(() => expect(pressable(present)).toBe(true));
    expect(inside(boxOf(present), host)).toBe(true);
    const select = within(toolbar).getByTitle(/^Select/);
    select.scrollIntoView({ inline: 'start', block: 'nearest' });
    await waitFor(() => expect(pressable(select)).toBe(true));
    expect(boxOf(select).width).toBeGreaterThanOrEqual(24);
  });

  it('opens the inspector as a drawer on the right, inside the box', async () => {
    const user = userEvent.setup();
    const { root, host } = open(768, 1024);
    await user.click(within(root.querySelector('.toolbar')).getByRole('button', { name: 'Properties' }));
    const drawer = await screen.findByRole('dialog', { name: 'Edit' });
    await waitFor(() => expect(boxOf(drawer).width).toBeGreaterThan(200));
    expect(inside(boxOf(drawer), host)).toBe(true);
    expect(Math.abs(boxOf(drawer).right - host.right)).toBeLessThanOrEqual(0.5);
  });
});

describe('on a desktop (1280 × 800)', () => {
  it('is laid out as before: three columns, status bar, no bottom bar', () => {
    const { root } = open(1280, 800);
    expect(screen.queryByRole('navigation', { name: 'Editor' })).toBeNull();
    const [rail, area, pane] = ['.leftpane', '.canvas-area', '.rightpane'].map((selector) => boxOf(root.querySelector(selector)));
    expect(rail.right).toBeLessThanOrEqual(area.left + 0.5);
    expect(area.right).toBeLessThanOrEqual(pane.left + 0.5);
    expect(boxOf(root.querySelector('.statusbar')).height).toBeGreaterThan(0);
  });
});
