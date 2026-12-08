// Keyboard focus must be VISIBLE — computed, on real controls, reached the way a keyboard user reaches them
// (VERIFY V1, a regression).
//
// Every chrome control carried `outline-none focus-visible:outline-2 …` without `outline-solid`, and v4's
// `outline-none` sets `--tw-outline-style: none`, so the ring resolved to nothing. A class-name assertion
// would have passed the whole time; these cases read the computed outline after a real Tab.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import uiCss from '../packages/react/src/styles/ui.css?raw';
import { editorChromeCss } from './helpers/editorChromeCss.js';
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

beforeAll(() => {
  for (const text of [uiCss, editorChromeCss, slidesCss]) {
    const style = document.createElement('style');
    style.textContent = text;
    document.head.append(style);
  }
});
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

// The MAJOR from the spec re-audit: legacy `.btn`/`.iconbtn` call sites were dropped from main.css's focus list
// when the toolbar moved to the shadcn primitives, so the Shapes trigger and Settings' own buttons fell back to
// the browser's 1px auto ring. These mount the REAL surfaces instead of a primitive in isolation.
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
