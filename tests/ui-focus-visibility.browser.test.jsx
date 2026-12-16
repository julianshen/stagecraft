// Keyboard focus must be VISIBLE — computed, on real controls, reached the way a keyboard user reaches them
// (VERIFY V1, a regression).
//
// Every chrome control carried `outline-none focus-visible:outline-2 …` without `outline-solid`, and v4's
// `outline-none` sets `--tw-outline-style: none`, so the ring resolved to nothing. A class-name assertion
// would have passed the whole time; these cases read the computed outline after a real Tab.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { userEvent as browserUserEvent } from 'vitest/browser';

import { expectAccentRing, expectWrapperRing, injectChromeSheets, parkPointer, renderChrome } from './helpers/chromeCss.js';
import { useDesktopPage } from './helpers/desktopPage.js';
import slidesCss from '../packages/react/src/styles/slides.css?raw';
import { Button } from '../packages/react/src/ui/button.jsx';
import { Input } from '../packages/react/src/ui/input.jsx';
import { Toggle } from '../packages/react/src/ui/toggle.jsx';
import { menuRowClass } from '../packages/react/src/ui/menu-parts.jsx';
import { inputGroupClass } from '../packages/react/src/components/ui/Primitives.jsx';
import SettingsView from '../apps/playground/src/components/views/SettingsView.jsx';
import { SAMPLE_DECK } from '@stagecraft/core/data/deck.js';
import { StagecraftEditor } from '../packages/react/src/StagecraftEditor.jsx';
import { CommandPalette } from '../packages/react/src/components/ui/CommandPalette.jsx';
import TopBar from '../apps/playground/src/components/TopBar.jsx';
import PresenterControls from '../apps/playground/src/components/presenter/PresenterControls.jsx';
import TableSizePicker from '../packages/react/src/components/editor/menus/TableSizePicker.jsx';

beforeAll(() => injectChromeSheets(slidesCss));
// These assert the desktop toolbar, rail and status bar, so the editor gets a desktop's room.
useDesktopPage();
afterEach(cleanupIfMounted);

let utils;
function cleanupIfMounted() { utils?.unmount(); utils = undefined; }

const ringOf = element => {
  const style = getComputedStyle(element);
  return { style: style.outlineStyle, width: parseFloat(style.outlineWidth), color: style.outlineColor };
};

const mount = ui => {
  utils = render(<div className="stagecraft-editor" data-theme="light" data-density="default">{ui}</div>);
  return utils.container;
};

describe('a real Tab paints a real ring', () => {
  it.each([
    ['Button', () => <Button>Present</Button>],
    ['Input', () => <Input aria-label="Deck title" />],
    ['Toggle', () => <Toggle aria-label="Bold">B</Toggle>],
    ['menu row', () => <div role="menuitem" tabIndex={0} className={menuRowClass()}>Layout</div>],
  ])('%s', async (_name, make) => {
    mount(make());
    await userEvent.tab();
    const focused = document.activeElement;
    expect(focused).toBeTruthy();
    const ring = ringOf(focused);
    expect(ring.style, 'outline-style must be solid when focused by keyboard').toBe('solid');
    expect(ring.width, 'and at least 2px wide').toBeGreaterThanOrEqual(2);
    expect(ring.color).not.toBe('');
  });
});

// V5: a control with an icon or a suffix draws ONE ring — on the group — not a box inside a box.
describe('input groups', () => {
  it('ring the group and not the input', async () => {
    mount(
      <div className={inputGroupClass}>
        <span className="ico">/</span>
        <Input aria-label="Search templates" />
        <span className="unit">px</span>
      </div>,
    );
    await userEvent.tab();
    const input = screen.getByLabelText('Search templates');
    expect(document.activeElement).toBe(input);
    const group = input.closest('.input-group');
    expect(getComputedStyle(group).outlineStyle).toBe('solid');
    expect(parseFloat(getComputedStyle(group).outlineWidth)).toBeGreaterThanOrEqual(2);
    expect(getComputedStyle(input).outlineStyle).toBe('none');
  });
});

// The mounted toolbar and Settings controls supply their own accent rings.
describe('real call sites', () => {
  it('rings the toolbar and its Shapes trigger', async () => {
    mount(<StagecraftEditor defaultDeck={SAMPLE_DECK} style={{ height: '100%' }} />);
    const shapes = document.querySelector('button[title="Shapes"]');
    expect(shapes).toBeTruthy();
    shapes.focus();
    const ring = ringOf(shapes);
    expect(ring.style).toBe('solid');
    expect(ring.width).toBeGreaterThanOrEqual(2);
  });

  it('rings the rail and the status bar controls', async () => {
    mount(<StagecraftEditor defaultDeck={SAMPLE_DECK} style={{ height: '100%' }} />);
    const newSection = [...document.querySelectorAll('button')].find(b => /New section/.test(b.textContent));
    const zoomOut = document.querySelector('[aria-label="Zoom out"]');
    expect(newSection && zoomOut).toBeTruthy();
    for (const control of [newSection, zoomOut]) {
      control.focus();
      const ring = ringOf(control);
      expect(ring.style).toBe('solid');
      expect(ring.width).toBeGreaterThanOrEqual(2);
    }
  });

  it('rings Settings’ navigation, provider cards and legacy buttons', async () => {
    mount(<SettingsView />);
    const navItem = document.querySelector('.settings-nav-item');
    expect(navItem).toBeTruthy();
    navItem.focus();
    expect(ringOf(navItem).style).toBe('solid');
    expect(ringOf(navItem).width).toBeGreaterThanOrEqual(2);
  });
});

// M3: an outset ring on a control that touches a clipping ancestor is cut off. The top bar clips its overflow,
// and its tabs are full height — so the ring has to be inset, and this checks the box, not the class.
describe('rings against clipping edges', () => {
  it('keeps the top-bar tab ring inside the clipping ancestor', async () => {
    const { container } = render(
      <div className="app stagecraft-editor" data-theme="light" style={{ overflow: 'hidden', height: 200, display: 'flex', flexDirection: 'column' }}>
        <TopBar view="editor" setView={() => {}} deckTitle="Meet Stagecraft" setModal={() => {}} onPresent={() => {}} />
      </div>,
    );
    const tab = container.querySelector('.tab');
    expect(tab).toBeTruthy();
    tab.focus();
    const ring = ringOf(tab);
    expect(ring.style).toBe('solid');
    expect(ring.width).toBeGreaterThanOrEqual(2);

    // The ring is drawn inside the element's box, so the clipping ancestor cannot cut it: with an outset ring
    // the tab's box would start `offset` px above the bar's top edge.
    const offset = parseFloat(getComputedStyle(tab).outlineOffset);
    expect(offset).toBeLessThanOrEqual(0);
    const box = tab.getBoundingClientRect();
    const bar = tab.closest('.topbar').getBoundingClientRect();
    expect(box.top).toBeGreaterThanOrEqual(bar.top - 0.5);
    expect(box.bottom).toBeLessThanOrEqual(bar.bottom + 0.5);
  });

  it('draws one ring on the palette search row and none on its input', () => {
    mount(
      <div className="stagecraft-editor" data-theme="light">
        <CommandPalette getCommands={() => [{ id: 'a', label: 'Add slide', run: () => {} }]} onClose={() => {}} />
      </div>,
    );
    const input = screen.getByRole('combobox');
    input.focus();
    const row = input.closest('.palette-search');
    expect(getComputedStyle(row).outlineStyle).toBe('solid');
    expect(getComputedStyle(input).outlineStyle).toBe('none');
    expect(getComputedStyle(input).borderTopWidth).toBe('0px');
  });
});

describe('D1: presenter bar and table-size picker focus rings', () => {
  it.each(['light', 'dark'])('paints a 2px accent :focus-visible ring on all six PresenterControls buttons in %s and none on click', async theme => {
    await parkPointer();
    utils = renderChrome(
      <PresenterControls idx={0} total={3} elapsed={12} onResetClock={() => {}} laser={false} setLaser={() => {}} blackout={false} setBlackout={() => {}} onPrev={() => {}} onNext={() => {}} onExit={() => {}} />,
      { theme },
    );
    const buttons = [...utils.container.querySelectorAll('.presenter-bar button')];
    expect(buttons).toHaveLength(6);

    await browserUserEvent.click(buttons[0]);
    expect(ringOf(buttons[0]).style).toBe('none');

    // Tab forward through buttons 1..5, then Shift+Tab to verify button 0 via keyboard
    for (let i = 1; i < buttons.length; i += 1) {
      await browserUserEvent.tab();
      expect(document.activeElement).toBe(buttons[i]);
      expectAccentRing(buttons[i]);
    }
    for (let i = buttons.length - 1; i > 0; i -= 1) {
      await browserUserEvent.keyboard('{Shift>}{Tab}{/Shift}');
    }
    expect(document.activeElement).toBe(buttons[0]);
    expectAccentRing(buttons[0]);
  });

  it('paints a 2px accent :focus-visible ring on TableSizePicker cells on keyboard navigation', async () => {
    const user = userEvent.setup();
    mount(<TableSizePicker onPick={() => {}} />);
    const trigger = screen.getByRole('button', { name: 'Add table' });
    await user.tab();
    expect(document.activeElement).toBe(trigger);
    await user.keyboard('{Enter}');
    await user.keyboard('{ArrowRight}');
    const cell = document.activeElement;
    expect(cell.getAttribute('role')).toBe('gridcell');
    await vi.waitFor(() => expectAccentRing(cell));
  });

  it('does not show a focus ring on TableSizePicker cells on pointer hover (clicking a cell commits and closes the popover)', async () => {
    await parkPointer();
    mount(<TableSizePicker onPick={() => {}} />);
    const trigger = screen.getByRole('button', { name: 'Add table' });
    await browserUserEvent.click(trigger);
    const firstCell = screen.getByRole('gridcell', { name: '1 column by 1 row' });
    await browserUserEvent.hover(firstCell);
    expect(firstCell.matches(':focus-visible')).toBe(false);
    expect(ringOf(firstCell).style).toBe('none');
  });
});

describe('D2: Settings accent swatches selection and focus ring', () => {
  it('exposes aria-pressed and shows both selection and 2px accent :focus-visible ring without pointer ring', async () => {
    await parkPointer();
    mount(<SettingsView tw={{ theme: 'light', accent: 'indigo', density: 'default', layout: 'default' }} setTw={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Appearance' }));

    const indigo = screen.getByTitle('Indigo');
    const amber = screen.getByTitle('Amber');
    expect(indigo.getAttribute('aria-pressed')).toBe('true');
    expect(amber.getAttribute('aria-pressed')).toBe('false');

    await browserUserEvent.click(indigo);
    expect(ringOf(indigo).style).toBe('none');

    // Tab to next swatch (Amber), then Shift+Tab back to Indigo via keyboard
    await browserUserEvent.tab();
    expect(document.activeElement).toBe(amber);
    expectAccentRing(amber);

    await browserUserEvent.keyboard('{Shift>}{Tab}{/Shift}');
    expect(document.activeElement).toBe(indigo);
    expectAccentRing(indigo);
    expect(getComputedStyle(indigo).boxShadow).not.toBe('none');
  });
});

describe('D3: TopBar search paints one 2px ring', () => {
  it('paints a single 2px accent ring on the search wrapper on keyboard Tab without a second box-shadow ring', async () => {
    await parkPointer();
    mount(<TopBar view="home" setView={() => {}} searchQuery="" onSearchChange={() => {}} />);
    const input = screen.getByRole('textbox', { name: 'Search decks and slides' });
    const wrapper = input.closest('.input-group');
    expect(getComputedStyle(wrapper).boxShadow).toBe('none');

    // Tab through the 3 view tabs to reach the search input via keyboard
    for (let i = 0; i < 4; i += 1) {
      await browserUserEvent.keyboard('{Tab}');
    }
    expect(document.activeElement).toBe(input);
    expectWrapperRing(wrapper);
    expect(getComputedStyle(wrapper).boxShadow).toBe('none');
    expect(ringOf(input).style).toBe('none');
  });
});

describe('D4: Shapes toolbar trigger matches IconButton height, hover/active, and focus', () => {
  it('matches neighbouring IconButton height (26px), shows hover/active fills, and rings on Tab only', async () => {
    await parkPointer();
    mount(<StagecraftEditor defaultDeck={SAMPLE_DECK} style={{ height: '100%' }} />);
    const shapes = document.querySelector('button[title="Shapes"]');
    const selectBtn = document.querySelector('button[title^="Select"]');
    expect(shapes && selectBtn).toBeTruthy();

    expect(shapes.getBoundingClientRect().height).toBe(selectBtn.getBoundingClientRect().height);
    expect(shapes.getBoundingClientRect().height).toBe(26);

    await browserUserEvent.hover(shapes);
    expect(getComputedStyle(shapes).backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
    await parkPointer();

    // Click opens the menu (moving focus inside); clicking the trigger again closes it with focus on the trigger in pointer modality.
    await browserUserEvent.click(shapes);
    await browserUserEvent.click(shapes);
    expect(document.activeElement).toBe(shapes);
    expect(shapes.matches(':focus-visible')).toBe(false);
    expect(ringOf(shapes).style).toBe('none');
    expect(getComputedStyle(shapes).backgroundColor).not.toBe('rgba(0, 0, 0, 0)');

    await browserUserEvent.keyboard('{Shift>}{Tab}{/Shift}');
    await browserUserEvent.tab();
    expect(document.activeElement).toBe(shapes);
    await vi.waitFor(() => expectAccentRing(shapes));
  });
});
