// Inspector surfaces in a real browser (UI-SHADCN PR-4).
//
// The headline case is the dark-mode chip bug: the Design panel's H1 token chip hard-coded
// `color: 'white'` over `var(--ink)`, which is near-white in the dark theme — white on white. A jsdom
// test cannot see it (no cascade, no var() resolution), so this is a Chromium test on computed styles.
import { beforeAll, describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';

import mainCss from '../packages/react/src/styles/main.css?raw';
import uiCss from '../packages/react/src/styles/ui.css?raw';
import DesignPanel from '../packages/react/src/components/editor/inspector/DesignPanel.jsx';

beforeAll(() => {
  for (const text of [uiCss, mainCss]) {
    const style = document.createElement('style');
    style.textContent = text;
    document.head.append(style);
  }
});

const panel = (theme) => {
  const { container } = render(
    <div className="stagecraft-editor" data-theme={theme}>
      <aside className="rightpane">
        <DesignPanel deck={{ theme: 'indigo' }} onChangeTheme={() => {}} onAddComponent={() => {}} onChangeHeadingScale={() => {}} />
      </aside>
    </div>,
  );
  return container;
};

const chip = container => [...container.querySelectorAll('.tokens-row .swatch-s')].find(node => node.textContent === 'Aa');
const tokens = (a, b) => a.trim() === b.trim();

describe.each(['light', 'dark'])('inspector tokens in the %s theme', theme => {
  it('paints the H1 chip on its own surface, not white-on-white', () => {
    const container = panel(theme);
    const node = chip(container);
    expect(node).toBeTruthy();
    const style = getComputedStyle(node);
    expect(style.color, 'chip text must differ from its background').not.toBe(style.backgroundColor);
    // The chip is an inverted token pair: background = ink, text = background.
    const root = getComputedStyle(container.querySelector('.stagecraft-editor'));
    expect(tokens(style.backgroundColor, root.getPropertyValue('--ink'))).toBe(true);
    expect(tokens(style.color, root.getPropertyValue('--bg'))).toBe(true);
  });

  it('uses the token layer for the swatches and the selected theme', () => {
    const container = panel(theme);
    const swatches = [...container.querySelectorAll('.swatch')];
    expect(swatches.length).toBeGreaterThan(3);
    const selected = swatches.find(node => node.className.includes('active'));
    expect(selected).toBeTruthy();
    // Selection is a ring, not a colour swap: the swatch keeps its theme colour.
    const style = getComputedStyle(selected);
    expect(style.outlineStyle).toBe('solid');
    expect(parseFloat(style.outlineWidth)).toBeGreaterThanOrEqual(1);
  });
});
