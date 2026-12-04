// Inspector surfaces in a real browser (UI-SHADCN PR-4).
//
// The headline case is the dark-mode chip bug: the Design panel's H1 token chip hard-coded
// `color: 'white'` over `var(--ink)`, which is near-white in the dark theme — white on white. A jsdom
// test cannot see it (no cascade, no var() resolution), so this is a Chromium test on computed styles.
import { beforeAll, describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';

import mainCss from '../packages/react/src/styles/main.css?raw';
import slidesCss from '../packages/react/src/styles/slides.css?raw';
import uiCss from '../packages/react/src/styles/ui.css?raw';
import DesignPanel from '../packages/react/src/components/editor/inspector/DesignPanel.jsx';
import InspectorBody from '../packages/react/src/components/editor/inspector/InspectorBody.jsx';

beforeAll(() => {
  for (const text of [uiCss, mainCss, slidesCss]) {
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

describe('inspector layout geometry (review V1/V2)', () => {
  const LABELS = { design: 'Design', props: 'Properties', data: 'Data', notes: 'Notes', anim: 'Animate' };

  const inspector = () => {
    const { container } = render(
      <div className="stagecraft-editor" data-theme="light" style={{ width: 288 }}>
        <aside className="rightpane" style={{ width: 288 }}>
          <InspectorBody
            labels={LABELS}
            tab="design"
            setTab={() => {}}
            selection={null}
            setSelection={() => {}}
            count={0}
            slide={null}
            deck={{ theme: 'indigo' }}
          />
        </aside>
      </div>,
    );
    return container;
  };

  it('fits all five tabs inside the default 288px inspector width', () => {
    const container = inspector();
    const strip = container.querySelector('.inspector-tabs');
    const stripBox = strip.getBoundingClientRect();
    expect(strip.scrollWidth, 'the strip must not overflow').toBeLessThanOrEqual(Math.ceil(stripBox.width));
    for (const tab of strip.querySelectorAll('button')) {
      const box = tab.getBoundingClientRect();
      expect(box.right, `${tab.textContent} is clipped`).toBeLessThanOrEqual(stripBox.right + 0.5);
      expect(box.width).toBeGreaterThan(20);
    }
  });

  it('gives every panel the same content inset as the tab strip', () => {
    const container = inspector();
    const pane = container.querySelector('.rightpane').getBoundingClientRect();
    const tabBox = container.querySelector('.inspector-tabs button').getBoundingClientRect();
    const tabInset = tabBox.left - pane.left;
    // The body owns the inset (one rule, so a panel cannot end up flush against the edge).
    const body = container.querySelector('.inspector-body');
    const bodyStyle = getComputedStyle(body);
    expect(parseFloat(bodyStyle.paddingLeft)).toBeGreaterThanOrEqual(10);
    expect(parseFloat(bodyStyle.paddingLeft)).toBeLessThanOrEqual(16);
    expect(bodyStyle.paddingLeft).toBe(bodyStyle.paddingRight);
    expect(Math.abs(parseFloat(bodyStyle.paddingLeft) - tabInset)).toBeLessThanOrEqual(8);
    // Sections do not add their own horizontal padding on top of it.
    for (const section of body.querySelectorAll('.pane-section')) {
      expect(getComputedStyle(section).paddingLeft).toBe('0px');
    }
  });
});
