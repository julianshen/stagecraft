// Keyboard focus must stay visible (PR-1 code review, CR1-1).
//
// Tailwind v4's `outline-none` sets `--tw-outline-style: none`, which wins over a later
// `focus-visible:outline-2` — so a focused control painted no ring at all, and the stylesheet looked like it
// asked for one. These cases focus the real primitives and read the computed outline back, under both roots.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';

import { editorChromeCss } from './helpers/editorChromeCss.js';
import slidesCss from '../packages/react/src/styles/slides.css?raw';
import uiCss from '../packages/react/src/styles/ui.css?raw';
import { Button } from '../packages/react/src/ui/button.jsx';
import { Input } from '../packages/react/src/ui/input.jsx';
import { Toggle } from '../packages/react/src/ui/toggle.jsx';

beforeAll(() => {
  for (const text of [uiCss, editorChromeCss, slidesCss]) {
    const style = document.createElement('style');
    style.textContent = text;
    document.head.append(style);
  }
});
afterEach(cleanup);

const focusRing = element => {
  act(() => element.focus());
  const style = getComputedStyle(element);
  return { style: style.outlineStyle, width: style.outlineWidth, color: style.outlineColor };
};

const ROOTS = [
  ['editor', 'stagecraft-editor'],
  ['presentation', 'stagecraft-presentation'],
];

describe.each(ROOTS)('focus ring inside a %s root', (_name, rootClass) => {
  const mount = ui => {
    const { container } = render(<div className={rootClass} data-theme="light" data-density="default">{ui}</div>);
    return container.querySelector('button, input');
  };

  it('paints a visible 2px ring on a Button', () => {
    const ring = focusRing(mount(<Button>Present</Button>));
    expect(ring.style).not.toBe('none');
    expect(ring.width).toBe('2px');
  });

  it('paints a visible 2px ring on an Input', () => {
    const ring = focusRing(mount(<Input aria-label="Deck title" />));
    expect(ring.style).not.toBe('none');
    expect(ring.width).toBe('2px');
  });

  it('paints a visible 2px ring on a Toggle', () => {
    const ring = focusRing(mount(<Toggle aria-label="Bold">B</Toggle>));
    expect(ring.style).not.toBe('none');
    expect(ring.width).toBe('2px');
  });
});

// CR1-5: the UI layer's `--sc-*` aliases resolve to base tokens that only `.stagecraft-editor` declared, so a
// standalone `.stagecraft-presentation` (the source workspace) painted transparent, and it reset
// `--sc-control-h` to the default inside a compact editor because it had no `--ctrl-h`.
describe('a standalone presentation root resolves the token layer', () => {
  const mountBare = (density = 'default') => {
    const { container } = render(
      <div className="stagecraft-presentation" data-theme="light" data-density={density}>
        <Input aria-label="Bare input" />
        <Button>Present</Button>
      </div>,
    );
    return container.querySelector('.stagecraft-presentation');
  };

  it('resolves the aliases instead of falling back to nothing', () => {
    const root = mountBare();
    const style = getComputedStyle(root);
    // Only the UI layer's own names resolve here. The legacy palette (`--bg`, `--ink`, …) stays undefined on
    // this root on purpose: its own layer reads those with its own fallbacks, and defining them would
    // repaint the source workspace (PR-7 owns that design).
    for (const token of ['--sc-background', '--sc-foreground', '--sc-primary', '--sc-border']) {
      expect(style.getPropertyValue(token).trim(), token).not.toBe('');
    }
    expect(style.getPropertyValue('--bg').trim()).toBe('');
    // The utility actually paints: a background colour, not `rgba(0, 0, 0, 0)`.
    const input = root.querySelector('input');
    expect(getComputedStyle(input).backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
  });

  it('takes its control height from the shell token, and falls back to the default without one', () => {
    // `--sc-control-h` reads the shell's own `--ctrl-h` (one source of density). A bare presentation root has
    // no legacy density tokens by design (CR1-5 narrowed), so it gets the default — and inside an editor,
    // whose density sets `--ctrl-h`, it follows.
    const bare = getComputedStyle(mountBare()).getPropertyValue('--sc-control-h').trim();
    expect(bare).toBe('26px');
    cleanup();
    const inShell = render(
      <div className="stagecraft-presentation" data-theme="light" style={{ '--ctrl-h': '22px' }}>
        <Input aria-label="Dense input" />
      </div>,
    ).container.querySelector('.stagecraft-presentation');
    expect(getComputedStyle(inShell).getPropertyValue('--sc-control-h').trim()).toBe('22px');
  });
});
