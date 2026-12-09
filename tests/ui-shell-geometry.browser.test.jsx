// The app shell's geometry, pinned (UI-SHADCN restack regression).
//
// A restack narrowed the Tailwind scan to packages/react/src and silently dropped every utility the
// playground shell uses: the top bar lost its height (52 → 35px), the logo lost its inset and the divider,
// and the saved dot lost its colour. No test noticed, because every UI test mounts the primitives, not the
// shell. This one measures the shell.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';

import { editorChromeCss } from './helpers/editorChromeCss.js';
import slidesCss from '../packages/react/src/styles/slides.css?raw';
import uiCss from '../packages/react/src/styles/ui.css?raw';
import TopBar from '../apps/playground/src/components/TopBar.jsx';
import { StagecraftEditor } from '../packages/react/src/StagecraftEditor.jsx';
import { SAMPLE_DECK } from '@stagecraft/core/data/deck.js';

beforeAll(() => {
  for (const text of [uiCss, editorChromeCss, slidesCss]) {
    const style = document.createElement('style');
    style.textContent = text;
    document.head.append(style);
  }
});
afterEach(cleanup);

const mount = () => {
  const utils = render(
    <div className="app stagecraft-editor" data-theme="light" data-density="default" style={{ display: 'flex', flexDirection: 'column', height: 240 }}>
      <TopBar view="editor" setView={() => {}} deckTitle="Meet Stagecraft" setModal={() => {}} onPresent={() => {}} syncStatus="saved" savedAt={Date.now()} />
    </div>,
  );
  return utils.container;
};

describe('app shell geometry', () => {
  it('sizes the top bar from the density token, with the logo inset and its divider', () => {
    const container = mount();
    const bar = container.querySelector('.topbar');
    expect(bar).toBeTruthy();
    const declared = parseFloat(getComputedStyle(bar).getPropertyValue('--topbar-h')) || 40;
    expect(Math.round(bar.getBoundingClientRect().height)).toBe(Math.round(declared));

    // The bar is not glued to the viewport edge: it carries a horizontal inset.
    expect(parseFloat(getComputedStyle(bar).paddingLeft)).toBeGreaterThan(0);

    // The logo block keeps its right border (the divider before the view tabs).
    const logo = container.querySelector('.logo');
    expect(logo).toBeTruthy();
    expect(parseFloat(getComputedStyle(logo).borderRightWidth)).toBeGreaterThan(0);

    // …and the mark is a real, coloured tile, not a zero-size box.
    const mark = container.querySelector('.logo-mark');
    const box = mark.getBoundingClientRect();
    expect(box.width).toBeGreaterThanOrEqual(16);
    expect(getComputedStyle(mark).backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
  });

  it('paints the saved dot', () => {
    const container = mount();
    const saved = container.querySelector('.saved');
    expect(saved, 'the saved state must render').toBeTruthy();
    expect(saved.textContent).toContain('Saved');
    const dot = saved.querySelector('span[aria-hidden="true"]');
    expect(dot, 'the saved dot must exist').toBeTruthy();
    // A real, sized, coloured dot — not a zero-width box waiting for a utility that never shipped.
    // Sized by `size-1.5` (calc(var(--spacing) * 1.5)); the harness's rem scale differs from production,
    // so assert it is a real box rather than a fixed pixel count.
    expect(dot.getBoundingClientRect().width).toBeGreaterThan(1);
    expect(getComputedStyle(dot).backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
  });
});

// (1) The toolbar's groups are separated by a real divider; the row is the only place the old `.toolbar
// .group::after` rule is remembered.
describe('toolbar group dividers', () => {
  it('draws one between groups and none before the right-hand group', () => {
    const { container } = render(
      <div className="app stagecraft-editor" data-theme="light" style={{ display: 'flex', flexDirection: 'column' }}>
        <StagecraftEditor defaultDeck={SAMPLE_DECK} style={{ height: '100%' }} />
      </div>,
    );
    const toolbar = container.querySelector('.toolbar');
    expect(toolbar).toBeTruthy();
    const dividers = [...toolbar.querySelectorAll('[data-group-divider]')];
    expect(dividers.length).toBeGreaterThanOrEqual(3);
    const groupCount = toolbar.querySelectorAll('.group').length;
    // One fewer divider than groups: the last group asks for none.
    expect(dividers.length).toBe(groupCount - 1);
    const box = dividers[0].getBoundingClientRect();
    expect(box.height).toBeGreaterThan(8);
    expect(box.width).toBeLessThanOrEqual(2);
  });
});

// (2) The select-style triggers put their icon and label on one line: each is a flex row with a gap. A stacked
// icon is what the verifier saw.
describe('select-style triggers', () => {
  it('centre each icon and label on the same line', async () => {
    const { container } = render(
      <div className="app stagecraft-editor" data-theme="light" style={{ display: 'flex', flexDirection: 'column' }}>
        <StagecraftEditor defaultDeck={SAMPLE_DECK} style={{ height: '100%' }} />
      </div>,
    );
    const triggers = [...container.querySelectorAll('.toolbar .select, .toolbar .shape-trigger')];
    expect(triggers.length).toBeGreaterThanOrEqual(2);
    for (const trigger of triggers) {
      // `inline-flex` or `flex` both lay the trigger out as a row; what matters is the row behaviour below.
      expect(getComputedStyle(trigger).display).toMatch(/^(inline-)?flex$/);
      expect(getComputedStyle(trigger).flexDirection).toBe('row');
      expect(getComputedStyle(trigger).alignItems).toBe('center');
      const label = trigger.querySelector('.tb-select-value') ?? trigger.querySelector('svg:last-of-type');
      const icon = trigger.querySelector('svg');
      if (!label || !icon) continue;
      const a = icon.getBoundingClientRect();
      const b = label.getBoundingClientRect();
      // Vertical centres within 1px — the verifier's measure.
      expect(Math.abs((a.top + a.height / 2) - (b.top + b.height / 2))).toBeLessThanOrEqual(1);
    }
  });
});
