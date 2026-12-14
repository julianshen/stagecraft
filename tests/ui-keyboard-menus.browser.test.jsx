import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { commands, page, userEvent as browserUserEvent } from 'vitest/browser';

import { injectChromeSheets, parkPointer } from './helpers/chromeCss.js';
import slidesCss from '../packages/react/src/styles/slides.css?raw';
import ComponentMenu from '../packages/react/src/components/editor/menus/ComponentMenu.jsx';
import ShapeMenu from '../packages/react/src/components/editor/menus/ShapeMenu.jsx';
import TextMenu from '../packages/react/src/components/editor/menus/TextMenu.jsx';
import LayoutMenu from '../packages/react/src/components/editor/menus/LayoutMenu.jsx';
import ThemeMenu from '../packages/react/src/components/editor/menus/ThemeMenu.jsx';
import ChartTypePicker from '../packages/react/src/components/editor/menus/ChartTypePicker.jsx';
import TableSizePicker from '../packages/react/src/components/editor/menus/TableSizePicker.jsx';

const frames = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));

beforeAll(() => injectChromeSheets(slidesCss));
afterEach(cleanup);

const menuCases = [
  {
    name: 'Components',
    render: onPick => <ComponentMenu onPick={onPick} />,
    first: 'Agenda',
    last: 'Risks',
    chosen: 'Text',
    role: 'menuitem',
  },
  {
    name: 'Shapes',
    render: onPick => <ShapeMenu tool="shape" setTool={vi.fn()} onPick={onPick} />,
    first: 'Rectangle',
    last: 'Arrow',
    chosen: 'Rounded',
    role: 'menuitemradio',
  },
  {
    name: 'Add text',
    render: onPick => <TextMenu onPick={onPick} />,
    first: 'Heading',
    last: 'Body',
    chosen: 'Subheading',
    role: 'menuitem',
  },
  {
    name: 'Change layout',
    render: onPick => <LayoutMenu current="blank" onPick={onPick} />,
    first: 'Cover layout',
    last: 'Blank layout',
    chosen: 'Agenda layout',
    initiallyFocused: 'Blank layout',
    role: 'menuitemradio',
  },
  {
    name: 'Deck theme',
    render: onPick => <ThemeMenu current="indigo" onPick={onPick} />,
    first: 'Indigo',
    last: 'Slate',
    chosen: 'Emerald',
    role: 'menuitemradio',
  },
  {
    name: 'Chart type',
    render: onPick => <ChartTypePicker onPick={onPick} />,
    first: 'Line',
    last: 'Donut',
    chosen: 'Bar',
    role: 'menuitem',
  },
];

describe.each(menuCases)('$name keyboard menu', ({ name, render: renderMenu, first, last, chosen, role, initiallyFocused = first }) => {
  it('opens with focus, supports menu navigation/activation, and returns focus to its trigger', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    const { container } = render(<div className="stagecraft-editor" data-theme="light">{renderMenu(onPick)}</div>);
    const trigger = container.querySelector('button[aria-haspopup="menu"]');

    await user.tab();
    expect(trigger).toHaveFocus();
    await user.keyboard('{Enter}');
    const menu = screen.getByRole('menu', { name });
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(trigger).toHaveAttribute('aria-controls', menu.id);
    expect(menu.id).not.toBe('');
    const openItem = screen.getByRole(role, { name: new RegExp(initiallyFocused) });
    await waitFor(() => expect(openItem).toHaveFocus());

    await user.keyboard('{End}');
    expect(screen.getByRole(role, { name: new RegExp(last) })).toHaveFocus();
    await user.keyboard('{Home}');
    expect(screen.getByRole(role, { name: new RegExp(first) })).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    const second = screen.getByRole(role, { name: new RegExp(chosen) });
    expect(second).toHaveFocus();
    await user.keyboard('{Enter}');

    expect(onPick).toHaveBeenCalledTimes(1);
    expect(trigger).toHaveFocus();
    expect(screen.queryByRole('menu', { name })).toBeNull();
  });

  it('closes on Escape and returns focus to the trigger', async () => {
    const user = userEvent.setup();
    const { container } = render(<div className="stagecraft-editor" data-theme="light">{renderMenu(vi.fn())}</div>);
    const trigger = container.querySelector('button[aria-haspopup="menu"]');

    await user.tab();
    expect(trigger).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('menu', { name })).toBeTruthy();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu', { name })).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it('activates the focused choice with Space', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    const { container } = render(<div className="stagecraft-editor" data-theme="light">{renderMenu(onPick)}</div>);
    const trigger = container.querySelector('button[aria-haspopup="menu"]');
    await user.tab();
    await user.keyboard('{Enter}');
    await screen.findByRole('menu', { name });
    await user.keyboard('{ArrowDown}');
    await user.keyboard(' ');
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(trigger).toHaveFocus();
  });
});

it.each(['scroll', 'resize'])('does not refocus the first menu item when %s repositions an open popover', async eventType => {
  const user = userEvent.setup();
  const { container } = render(<div className="stagecraft-editor" data-theme="light"><ComponentMenu onPick={vi.fn()} /></div>);
  const trigger = container.querySelector('button[aria-haspopup="menu"]');
  await user.tab();
  await user.keyboard('{Enter}');
  await screen.findByRole('menu', { name: 'Components' });
  const first = screen.getByRole('menuitem', { name: /Agenda/ });
  const second = screen.getByRole('menuitem', { name: /Text/ });
  await waitFor(() => expect(first).toHaveFocus());

  await user.keyboard('{ArrowDown}');
  expect(second).toHaveFocus();
  act(() => { window.dispatchEvent(new Event(eventType)); });
  await waitFor(() => expect(second).toHaveFocus());
  expect(trigger).toHaveAttribute('aria-expanded', 'true');
});

it('keeps the last component choice reachable in a short viewport', async () => {
  const user = userEvent.setup();
  const width = window.innerWidth;
  const height = window.innerHeight;
  await act(async () => { await page.viewport(width, 220); });
  try {
    const { container } = render(<div className="stagecraft-editor" data-theme="light"><ComponentMenu onPick={vi.fn()} /></div>);
    const trigger = container.querySelector('button[aria-haspopup="menu"]');
    await user.tab();
    await user.keyboard('{Enter}');
    const menu = await screen.findByRole('menu', { name: 'Components' });
    expect(menu.getBoundingClientRect().height).toBeLessThanOrEqual(window.innerHeight * 0.7 + 1);
    expect(menu.scrollHeight).toBeGreaterThan(menu.clientHeight);

    await user.keyboard('{End}');
    const last = screen.getByRole('menuitem', { name: /Risks/ });
    expect(last).toHaveFocus();
    expect(last.getBoundingClientRect().bottom).toBeLessThanOrEqual(menu.getBoundingClientRect().bottom + 1);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
  } finally {
    await act(async () => { await page.viewport(width, height); });
  }
});

describe('table size picker keyboard grid', () => {
  beforeEach(parkPointer);

  it('scrolls the grid to keep keyboard-focused cells visible in a short viewport', async () => {
    const user = userEvent.setup();
    const width = window.innerWidth;
    const height = window.innerHeight;
    await act(async () => { await page.viewport(width, 180); });
    try {
      const { container } = render(<div className="stagecraft-editor" data-theme="light"><TableSizePicker onPick={vi.fn()} /></div>);
      await user.tab();
      await user.keyboard('{Enter}');
      const grid = await screen.findByRole('grid', { name: 'Insert table size' });
      expect(grid.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight);
      expect(grid.scrollHeight).toBeGreaterThan(grid.clientHeight);

      for (let index = 0; index < 7; index += 1) await user.keyboard('{ArrowDown}');
      const bottomCell = screen.getByRole('gridcell', { name: '1 column by 8 rows' });
      expect(bottomCell).toHaveFocus();
      expect(bottomCell.getBoundingClientRect().top).toBeGreaterThanOrEqual(grid.getBoundingClientRect().top);
      expect(bottomCell.getBoundingClientRect().bottom).toBeLessThanOrEqual(grid.getBoundingClientRect().bottom);
      expect(container.querySelector('button[title="Add table"]')).toHaveAttribute('aria-expanded', 'true');
    } finally {
      cleanup();
      await act(async () => { await page.viewport(width, height); });
    }
  });

  it('extends a size with arrows, announces it, inserts on Enter, and restores trigger focus', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    const { container } = render(<div className="stagecraft-editor" data-theme="light"><TableSizePicker onPick={onPick} /></div>);
    const trigger = container.querySelector('button[title="Add table"]');
    await user.tab();
    expect(trigger).toHaveFocus();
    await user.keyboard('{Enter}');

    const grid = await screen.findByRole('grid', { name: 'Insert table size' });
    expect(trigger).toHaveAttribute('aria-controls', grid.id);
    expect(trigger).toHaveAttribute('aria-haspopup', 'grid');
    const firstCell = screen.getByRole('gridcell', { name: '1 column by 1 row' });
    await waitFor(() => expect(firstCell).toHaveFocus());
    expect(screen.getByRole('status')).toHaveTextContent('1 × 1 table');

    await user.keyboard('{ArrowRight}');
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('status')).toHaveTextContent('2 × 2 table');
    await user.keyboard('{Enter}');

    expect(onPick).toHaveBeenCalledExactlyOnceWith(2, 2);
    expect(screen.queryByRole('grid')).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it('closes with Escape without inserting and restores trigger focus', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    const { container } = render(<div className="stagecraft-editor" data-theme="light"><TableSizePicker onPick={onPick} /></div>);
    const trigger = container.querySelector('button[title="Add table"]');
    await user.tab();
    await user.keyboard('{Enter}');
    await screen.findByRole('grid', { name: 'Insert table size' });
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('grid')).toBeNull();
    expect(onPick).not.toHaveBeenCalled();
    expect(trigger).toHaveFocus();
  });

  it('keeps the keyboard size when the grid opens under a resting pointer, and follows the pointer once it moves', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    render(<div className="stagecraft-editor" data-theme="light"><TableSizePicker onPick={onPick} /></div>);
    await user.tab();
    await user.keyboard('{Enter}');
    const box = (await screen.findByRole('gridcell', { name: '4 columns by 3 rows' })).getBoundingClientRect();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('grid')).toBeNull());
    // Rest the pointer where that cell will be drawn, then reopen from the keyboard.
    await browserUserEvent.hover(document.documentElement, {
      position: { x: box.left + box.width / 2, y: box.top + box.height / 2 },
      force: true,
    });
    await user.keyboard('{Enter}');
    const first = await screen.findByRole('gridcell', { name: '1 column by 1 row' });
    await waitFor(() => expect(first).toHaveFocus());
    // Chromium replays a mouse move at the resting pointer after the layout change; give it a frame.
    await frames();
    expect(screen.getByRole('status')).toHaveTextContent('1 × 1 table');
    expect(screen.getByRole('gridcell', { name: '4 columns by 3 rows' })).toHaveAttribute('aria-selected', 'false');

    await browserUserEvent.hover(screen.getByRole('gridcell', { name: '2 columns by 2 rows' }));
    expect(screen.getByRole('status')).toHaveTextContent('2 × 2 table');
    await user.keyboard('{Enter}');
    expect(onPick).toHaveBeenCalledExactlyOnceWith(2, 2);
  });

  it('moves arrow keys on from the size the pointer picked, not from the cell focus was left on', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    render(<div className="stagecraft-editor" data-theme="light"><TableSizePicker onPick={onPick} /></div>);
    await user.tab();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.getByRole('gridcell', { name: '1 column by 1 row' })).toHaveFocus());
    await browserUserEvent.hover(screen.getByRole('gridcell', { name: '3 columns by 2 rows' }));
    expect(screen.getByRole('status')).toHaveTextContent('3 × 2 table');

    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('status')).toHaveTextContent('4 × 2 table');
    expect(screen.getByRole('gridcell', { name: '4 columns by 2 rows' })).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('status')).toHaveTextContent('4 × 3 table');
    await user.keyboard('{Enter}');
    expect(onPick).toHaveBeenCalledExactlyOnceWith(3, 4);
  });

  it('inserts the clicked size when the grid opened under the pointer and the click came without a move', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    render(<div className="stagecraft-editor" data-theme="light"><TableSizePicker onPick={onPick} /></div>);
    await user.tab();
    await user.keyboard('{Enter}');
    const box = (await screen.findByRole('gridcell', { name: '3 columns by 3 rows' })).getBoundingClientRect();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('grid')).toBeNull());
    const position = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    await browserUserEvent.hover(document.documentElement, { position, force: true });
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.getByRole('gridcell', { name: '1 column by 1 row' })).toHaveFocus());
    await browserUserEvent.click(screen.getByRole('gridcell', { name: '3 columns by 3 rows' }));
    expect(onPick).toHaveBeenCalledExactlyOnceWith(3, 3);
  });

  it('inserts the size a drag ends on', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    render(<div className="stagecraft-editor" data-theme="light"><TableSizePicker onPick={onPick} /></div>);
    await user.tab();
    await user.keyboard('{Enter}');
    const from = await screen.findByRole('gridcell', { name: '1 column by 1 row' });
    const to = screen.getByRole('gridcell', { name: '4 columns by 2 rows' });
    await browserUserEvent.dragAndDrop(from, to);
    expect(onPick).toHaveBeenCalledExactlyOnceWith(2, 4); // rows, then columns
  });

  it('inserts the last size a drag reached when it ends between cells', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    render(<div className="stagecraft-editor" data-theme="light"><TableSizePicker onPick={onPick} /></div>);
    await user.tab();
    await user.keyboard('{Enter}');
    const from = await screen.findByRole('gridcell', { name: '1 column by 1 row' });
    const to = screen.getByRole('gridcell', { name: '4 columns by 2 rows' });
    // Playwright's drag goes to its target in one move, so it can't pass over a cell on the way to a gap;
    // the press, the move over 4 × 2 and the release on the grid itself are sent directly.
    fireEvent.mouseDown(from, { button: 0 });
    fireEvent.pointerMove(to);
    expect(screen.getByRole('status')).toHaveTextContent('4 × 2 table');
    fireEvent.mouseUp(to.parentElement, { button: 0 });
    expect(onPick).toHaveBeenCalledExactlyOnceWith(2, 4);
  });

  it('follows the pointer onto the cell it last picked once the grid reopens', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    render(<div className="stagecraft-editor" data-theme="light"><TableSizePicker onPick={onPick} /></div>);
    await user.tab();
    await user.keyboard('{Enter}');
    await browserUserEvent.click(await screen.findByRole('gridcell', { name: '3 columns by 1 row' }));
    expect(onPick).toHaveBeenLastCalledWith(1, 3);
    await user.keyboard('{Enter}');
    const cell = await screen.findByRole('gridcell', { name: '3 columns by 1 row' });
    await waitFor(() => expect(screen.getByRole('gridcell', { name: '1 column by 1 row' })).toHaveFocus());
    const box = cell.getBoundingClientRect();
    await browserUserEvent.hover(cell, { position: { x: box.width / 2 + 3, y: box.height / 2 } });
    expect(screen.getByRole('status')).toHaveTextContent('3 × 1 table');
  });

  it('inserts nothing on a right-click or on a click between cells', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    render(<div className="stagecraft-editor" data-theme="light"><TableSizePicker onPick={onPick} /></div>);
    await user.tab();
    await user.keyboard('{Enter}');
    const first = await screen.findByRole('gridcell', { name: '1 column by 1 row' });
    await browserUserEvent.click(screen.getByRole('gridcell', { name: '3 columns by 2 rows' }), { button: 'right' });
    expect(onPick).not.toHaveBeenCalled();
    const grid = first.parentElement;
    const [a, b] = [first, screen.getByRole('gridcell', { name: '2 columns by 1 row' })].map(cell => cell.getBoundingClientRect());
    const gridBox = grid.getBoundingClientRect();
    await browserUserEvent.click(grid, { position: { x: (a.right + b.left) / 2 - gridBox.left, y: a.top + a.height / 2 - gridBox.top } });
    expect(onPick).not.toHaveBeenCalled();
    expect(screen.getByRole('grid', { name: 'Insert table size' })).toBeTruthy();
  });

  describe('with a finger', () => {
    const cellCenter = name => {
      const box = screen.getByRole('gridcell', { name }).getBoundingClientRect();
      return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    };

    async function openPicker(onPick, behind) {
      const user = userEvent.setup();
      render(
        <>
          <div className="stagecraft-editor" data-theme="light"><TableSizePicker onPick={onPick} /></div>
          {behind && <button type="button" aria-label="Under the picker" style={{ position: 'fixed', inset: 0 }} onClick={behind} />}
        </>,
      );
      await user.tab();
      await user.keyboard('{Enter}');
      await screen.findByRole('gridcell', { name: '1 column by 1 row' });
    }

    it('follows a drag across the grid and inserts the size it lifts on', async () => {
      const onPick = vi.fn();
      await openPicker(onPick);
      await commands.touchGesture(['1 column by 1 row', '2 columns by 1 row', '3 columns by 2 rows'].map(cellCenter));
      await waitFor(() => expect(onPick).toHaveBeenCalled());
      await frames();
      expect(onPick).toHaveBeenCalledExactlyOnceWith(2, 3);
    });

    it('keeps the size under the finger and inserts nothing when the touch is cancelled', async () => {
      const onPick = vi.fn();
      await openPicker(onPick);
      await commands.touchGesture(['1 column by 1 row', '2 columns by 1 row', '3 columns by 2 rows'].map(cellCenter), { end: 'cancel' });
      await frames();
      expect(screen.getByRole('status')).toHaveTextContent('3 × 2 table');
      expect(onPick).not.toHaveBeenCalled();
    });

    it('inserts the tapped size once, and its click does not land on what the closed grid uncovers', async () => {
      const onPick = vi.fn();
      const behind = vi.fn();
      await openPicker(onPick, behind);
      await commands.touchGesture([cellCenter('2 columns by 2 rows')]);
      await waitFor(() => expect(onPick).toHaveBeenCalled());
      await frames();
      expect(onPick).toHaveBeenCalledExactlyOnceWith(2, 2);
      expect(behind).not.toHaveBeenCalled();
    });

    it('inserts once for a tap that drifts across a cell border, without clicking what is under the grid', async () => {
      const onPick = vi.fn();
      const behind = vi.fn();
      await openPicker(onPick, behind);
      const left = screen.getByRole('gridcell', { name: '2 columns by 2 rows' }).getBoundingClientRect();
      const right = screen.getByRole('gridcell', { name: '3 columns by 2 rows' }).getBoundingClientRect();
      const y = left.top + left.height / 2;
      await commands.touchGesture([{ x: left.right - 1, y }, { x: right.left + 1, y }]);
      await waitFor(() => expect(onPick).toHaveBeenCalled());
      await frames();
      expect(onPick).toHaveBeenCalledExactlyOnceWith(2, 3);
      expect(behind).not.toHaveBeenCalled();
    });

    // Cells are 16 px with 4 px gaps, so a finger often lands between cells; it counts for the nearest one.
    const gapRightOf = name => {
      const box = screen.getByRole('gridcell', { name }).getBoundingClientRect();
      return { x: box.right + 1, y: box.top + box.height / 2 };
    };

    it('inserts the nearest size for a tap that lands between cells', async () => {
      const onPick = vi.fn();
      const behind = vi.fn();
      await openPicker(onPick, behind);
      await commands.touchGesture([gapRightOf('2 columns by 2 rows')]);
      await waitFor(() => expect(onPick).toHaveBeenCalled());
      await frames();
      expect(onPick).toHaveBeenCalledExactlyOnceWith(2, 2);
      expect(behind).not.toHaveBeenCalled();
    });

    it('follows a drag that starts between cells and inserts the nearest size to a lift between cells', async () => {
      const onPick = vi.fn();
      await openPicker(onPick);
      await commands.touchGesture([gapRightOf('1 column by 1 row'), cellCenter('2 columns by 2 rows'), gapRightOf('3 columns by 2 rows')]);
      await waitFor(() => expect(onPick).toHaveBeenCalled());
      await frames();
      expect(onPick).toHaveBeenCalledExactlyOnceWith(2, 3);
    });

    it('inserts nothing when the finger lifts off the grid, and the next tap still inserts', async () => {
      const onPick = vi.fn();
      await openPicker(onPick);
      const footer = screen.getByText(/Drag or click to size/).getBoundingClientRect();
      await commands.touchGesture([
        ...['1 column by 1 row', '3 columns by 2 rows', '5 columns by 4 rows'].map(cellCenter),
        { x: footer.left + footer.width / 2, y: footer.top + footer.height / 2 },
      ]);
      await frames();
      expect(onPick).not.toHaveBeenCalled();
      expect(screen.getByRole('status')).toHaveTextContent('5 × 4 table');
      await commands.touchGesture([cellCenter('2 columns by 2 rows')]);
      await waitFor(() => expect(onPick).toHaveBeenCalled());
      await frames();
      expect(onPick).toHaveBeenCalledExactlyOnceWith(2, 2);
    });

    it('leaves the page reporting a mouse that can hover', async () => {
      await openPicker(vi.fn());
      await commands.touchGesture([cellCenter('2 columns by 2 rows'), cellCenter('3 columns by 3 rows')]);
      expect(matchMedia('(hover: hover)').matches).toBe(true);
      expect(matchMedia('(pointer: fine)').matches).toBe(true);
    });
  });

  it('uses Home and End to focus the first and last table size cells', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    const { container } = render(<div className="stagecraft-editor" data-theme="light"><TableSizePicker onPick={onPick} /></div>);
    const trigger = container.querySelector('button[title="Add table"]');
    await user.tab();
    expect(trigger).toHaveFocus();
    await user.keyboard('{Enter}');

    const first = await screen.findByRole('gridcell', { name: '1 column by 1 row' });
    await waitFor(() => expect(first).toHaveFocus());
    await user.keyboard('{End}');
    const lastInRow = screen.getByRole('gridcell', { name: '8 columns by 1 row' });
    expect(lastInRow).toHaveFocus();
    expect(lastInRow).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('status')).toHaveTextContent('8 × 1 table');
    await user.keyboard('{Home}');
    expect(first).toHaveFocus();
    expect(first).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('status')).toHaveTextContent('1 × 1 table');
    await user.keyboard('{Enter}');
    expect(onPick).toHaveBeenCalledExactlyOnceWith(1, 1);
  });
});
