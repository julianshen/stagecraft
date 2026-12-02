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
import mainCss from '../packages/react/src/styles/main.css?raw';
import { Button } from '../packages/react/src/ui/button.jsx';
import { Input } from '../packages/react/src/ui/input.jsx';
import { Toggle } from '../packages/react/src/ui/toggle.jsx';
import { menuRowClass } from '../packages/react/src/ui/menu-parts.jsx';

beforeAll(() => {
  for (const text of [uiCss, mainCss]) {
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
      <div className="input-group">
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
