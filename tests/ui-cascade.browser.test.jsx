// The cascade contract of the UI layer (UI-SHADCN PR-1).
//
// Two things must be true for a prebuilt stylesheet to work next to the legacy one:
//   1. its utilities must WIN over main.css inside the editor — Tailwind emits them in `@layer`, and a
//      layered rule loses to any unlayered rule regardless of specificity, so the scope pass flattens
//      the layers; and
//   2. a bare `border-b` must paint, which needs the scoped stand-in for preflight's `border-style`
//      (and `border-width: 0`, or every element would draw its default 3px border).
//
// This test loads the two sheets the cascade question is about (ui.css first, main.css second — the same
// relative order `styles/index.css` imports them in; the slide/presenter sheet is not part of the question) and
// asserts *computed styles*, not that selectors exist.
import { beforeAll, describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';

import mainCss from '../packages/react/src/styles/main.css?raw';
import slidesCss from '../packages/react/src/styles/slides.css?raw';
import uiCss from '../packages/react/src/styles/ui.css?raw';

let utilitySheet;
beforeAll(() => {
  // Same order as packages/react/src/styles/index.css.
  for (const text of [uiCss, mainCss, slidesCss]) {
    const style = document.createElement('style');
    style.textContent = text;
    document.head.append(style);
    if (text === uiCss) utilitySheet = style.sheet;
  }
});

const styleOf = element => getComputedStyle(element);

const canvas = () => {
  const { container } = render(
    <div className="stagecraft-editor" data-theme="light">
      <button data-testid="bare-button" className="bg-primary text-primary-foreground">Present</button>
      <button data-testid="bordered" className="border border-border">Tab</button>
      <button data-testid="underlined" className="border-b border-primary">Underlined</button>
      <div data-testid="plain">plain</div>
    </div>,
  );
  return container;
};

describe('the UI layer wins over the legacy stylesheet inside the editor', () => {
  it('paints a background utility over main.css\'s button reset', () => {
    const button = canvas().querySelector('[data-testid="bare-button"]');
    // main.css has `.stagecraft-editor button { background: none; color: inherit }` — unlayered. If the
    // Tailwind utilities stayed layered, this computed value would be `rgba(0, 0, 0, 0)`.
    expect(styleOf(button).backgroundColor).toBe('oklch(0.62 0.17 265)');
    expect(styleOf(button).color).toBe('oklch(0.96 0.02 265)');
  });

  it('paints a border utility (the scoped preflight stand-in supplies the style)', () => {
    const tab = canvas().querySelector('[data-testid="bordered"]');
    // `border` is a real utility in the shipped file (the outline button variant uses it); the test
    // does not introduce test-only classes into production CSS.
    expect(styleOf(tab).borderTopWidth).toBe('1px');
    expect(styleOf(tab).borderTopStyle).toBe('solid');
    expect(styleOf(tab).borderTopColor).toBe('oklch(0.9 0.006 85)');
  });

  it('paints a single-edge border utility too (no preflight needed)', () => {
    const tab = canvas().querySelector('[data-testid="underlined"]');
    expect(styleOf(tab).borderBottomWidth).toBe('1px');
    expect(styleOf(tab).borderBottomStyle).toBe('solid');
    expect(styleOf(tab).borderBottomColor).toBe('oklch(0.62 0.17 265)');
  });

  it('does not paint a border on an element that asked for none', () => {
    const plain = canvas().querySelector('[data-testid="plain"]');
    expect(styleOf(plain).borderTopWidth).toBe('0px');
  });

  it('ships no @layer at all, so nothing of ours is beaten by an unlayered rule', () => {
    expect(uiCss).not.toMatch(/@layer\b/);
  });
});

it.each(['before', 'after'])('lets an ordinary utility win when the control reset is emitted %s it', order => {
  const rules = [...utilitySheet.cssRules];
  const originalIndex = rules.findIndex(rule => rule.selectorText?.includes('.control-reset'));
  expect(originalIndex).toBeGreaterThanOrEqual(0);
  const reset = rules[originalIndex].cssText;
  utilitySheet.deleteRule(originalIndex);
  const movedIndex = order === 'before' ? 0 : utilitySheet.cssRules.length;
  utilitySheet.insertRule(reset, movedIndex);
  try {
    const { getByRole } = render(
      <div className="stagecraft-editor" data-theme="light">
        <button className="control-reset bg-primary border">With reset</button>
        <button className="bg-primary border">Without reset</button>
      </div>,
    );
    const button = styleOf(getByRole('button', { name: 'With reset' }));
    const baseline = styleOf(getByRole('button', { name: 'Without reset' }));
    expect(button.backgroundColor).toBe(baseline.backgroundColor);
    expect(button.borderTopWidth).toBe('1px');
    expect(button.appearance).toBe('none');
  } finally {
    utilitySheet.deleteRule(movedIndex);
    utilitySheet.insertRule(reset, originalIndex);
  }
});
