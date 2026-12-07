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
import { render } from '@testing-library/react';
import { beforeAll, describe, expect, it } from 'vitest';
import { renderChrome, selector } from './helpers/chromeCss.js';

import mainCss from '../packages/react/src/styles/main.css?raw';
import slidesCss from '../packages/react/src/styles/slides.css?raw';
import uiCss from '../packages/react/src/styles/ui.css?raw';

function appendSheet(css) {
  const style = document.createElement('style');
  style.textContent = css;
  document.head.append(style);
  return style.sheet;
}

let utilitySheet;
beforeAll(() => {
  // Same order as packages/react/src/styles/index.css.
  utilitySheet = appendSheet(uiCss);
  appendSheet(mainCss);
  appendSheet(slidesCss);
});

const styleOf = element => getComputedStyle(element);

const canvas = () => {
  const { container } = renderChrome(
    <>
      <button data-testid="bare-button" className="bg-primary text-primary-foreground">Present</button>
      <button data-testid="bordered" className="border border-border">Tab</button>
      <button data-testid="underlined" className="border-b border-primary">Underlined</button>
      <div data-testid="plain">plain</div>
    </>,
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

  it.each(['before', 'after'])('lets ordinary utilities win with the control reset emitted %s', order => {
    const rules = [...utilitySheet.cssRules];
    const originals = rules.flatMap((rule, index) => selector(rule).includes('.control-reset')
      ? [{ index, cssText: rule.cssText }] : []);
    expect(originals.length).toBeGreaterThanOrEqual(1);
    const removed = [];
    const inserted = [];
    try {
      for (const rule of [...originals].reverse()) {
        utilitySheet.deleteRule(rule.index);
        removed.unshift(rule);
      }
      for (const rule of originals) {
        const index = order === 'before' ? inserted.length : utilitySheet.cssRules.length;
        utilitySheet.insertRule(rule.cssText, index);
        inserted.unshift(index);
      }
      const { container } = render(
        <>
          <section className="stagecraft-presentation">
            <Controls />
          </section>
          <section className="stagecraft-editor">
            <Controls />
          </section>
        </>,
      );
      for (const control of container.querySelectorAll('[data-reset-cascade]')) {
        const computed = styleOf(control);
        const baseline = styleOf(control.nextElementSibling);
        expect(computed.backgroundColor).toBe(baseline.backgroundColor);
        expect(computed.fontSize).toBe('12px');
        expect(computed.borderTopWidth).toBe('1px');
        expect(computed.padding).toBe('4px 8px');
        expect(computed.appearance).toBe('auto');
      }
      const { container: isolated } = render(
        <div className="stagecraft-presentation"><button className="control-reset">Default</button></div>,
      );
      const button = styleOf(isolated.querySelector('button'));
      expect(button.padding).toBe('0px');
      expect(button.cursor).toBe('pointer');
      expect(button.appearance).toBe('none');
    } finally {
      for (const index of inserted) utilitySheet.deleteRule(index);
      for (const { index, cssText } of removed) utilitySheet.insertRule(cssText, index);
    }
  });
});

function Controls() {
  const variants = ['button', 'input', 'select', 'textarea'];
  const utilities = 'bg-primary border text-[12px] px-2 py-1 [appearance:auto]';
  return variants.map(Tag => (
    <div key={Tag}>
      <Tag aria-label={Tag} data-reset-cascade="" className={`control-reset ${utilities}`} />
      <Tag aria-label={`Baseline ${Tag}`} className={utilities} />
    </div>
  ));
}
