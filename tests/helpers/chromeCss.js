import { render } from '@testing-library/react';
import { createElement } from 'react';
import { beforeEach, describe, expect } from 'vitest';
import { userEvent as browserUserEvent } from 'vitest/browser';
import mainCss from '../../packages/react/src/styles/main.css?raw';
import uiCss from '../../packages/react/src/styles/ui.css?raw';

export function injectChromeSheets() {
  const utilitySheet = document.createElement('style');
  utilitySheet.textContent = uiCss;
  const legacySheet = document.createElement('style');
  legacySheet.textContent = mainCss;
  document.head.append(utilitySheet, legacySheet);
  return legacySheet;
}

export const selector = rule => (rule.selectorText || '').replace(/\s+/g, ' ').replace(/\*::/g, '::').trim();
const deletionSelectors = [
  '.stagecraft-editor button',
  '.stagecraft-editor input, .stagecraft-editor textarea',
  '.stagecraft-editor input:focus:not(:focus-visible), .stagecraft-editor textarea:focus:not(:focus-visible)',
  '.stagecraft-editor :is(.inspector-tabs button, .sorter-card, .btn, .iconbtn, input, textarea, select):focus-visible',
  '.stagecraft-editor .input-group :is(input, textarea):focus-visible',
];

// C6c-2 A runs the same expectations with and without the exact deletion set.
export function withLegacyModes(getSheet, defineCases) {
  describe.each([false, true])('legacy deletion simulated: %s', stripped => {
    if (stripped) beforeEach(() => {
      const element = getSheet();
      const sheet = element.sheet;
      const original = element.textContent;
      const matches = [...sheet.cssRules].map(selector);
      for (const deleted of deletionSelectors) {
        expect(matches.filter(value => value === deleted), deleted).toHaveLength(1);
      }
      const restore = () => element.replaceChildren(original);
      try {
        for (let index = matches.length - 1; index >= 0; index -= 1) {
          if (deletionSelectors.includes(matches[index])) sheet.deleteRule(index);
        }
        expect([...sheet.cssRules].map(selector).filter(value => deletionSelectors.includes(value))).toEqual([]);
        return restore;
      } catch (error) {
        restore();
        throw error;
      }
    });
    defineCases(stripped);
  });
}

export function renderChrome(child, { theme = 'light', density = 'default', hostTheme, style } = {}) {
  return render(createElement('div', { 'data-theme': hostTheme },
    createElement('div', {
      className: 'stagecraft-editor',
      'data-theme': theme,
      'data-density': density,
      style,
    }, child),
  ));
}

export function tokenColor(element, name) {
  const probe = document.createElement('span');
  probe.style.color = `var(${name})`;
  const root = element.closest('.stagecraft-editor, .stagecraft-presentation');
  root.append(probe);
  const color = getComputedStyle(probe).color;
  probe.remove();
  return color;
}

export function expectAccentRing(element, offset = '2px') {
  expect(element.matches(':focus-visible')).toBe(true);
  const style = getComputedStyle(element);
  expect(style.outlineStyle).toBe('solid');
  expect(style.outlineWidth).toBe('2px');
  expect(style.outlineOffset).toBe(offset);
  expect(style.outlineColor).toBe(tokenColor(element, '--accent'));
}

// Chromium replays a mouse move at the pointer's last position after a layout change, so a pointer
// left by an earlier test can hover whatever opens beneath it.
export async function parkPointer() {
  await browserUserEvent.hover(document.documentElement, {
    position: { x: window.innerWidth - 2, y: window.innerHeight - 2 },
    force: true,
  });
}

export function nativeControlStyles(control, properties) {
  if (!properties.length) return {};
  const baseline = document.createElement(control.localName);
  if (control instanceof HTMLInputElement) baseline.type = control.type;
  if (control.matches(':disabled')) baseline.disabled = true;
  baseline.style.position = 'absolute';
  baseline.style.visibility = 'hidden';
  document.body.append(baseline);
  try {
    const style = getComputedStyle(baseline);
    return Object.fromEntries(properties.map(property => [property, style[property]]));
  } finally {
    baseline.remove();
  }
}

export function expectWrapperRing(wrapper) {
  expect(getComputedStyle(wrapper)).toMatchObject({
    outlineStyle: 'solid', outlineWidth: '2px', outlineOffset: '1px',
    outlineColor: tokenColor(wrapper, '--accent'),
  });
}

export function expectCompoundSelectRing(select, stripped) {
  expect(select.matches(':focus-visible')).toBe(true);
  expectWrapperRing(select.closest('.select-field'));
  if (stripped) {
    expect(getComputedStyle(select)).toMatchObject({
      outlineStyle: 'none', outlineWidth: '0px', outlineOffset: '0px',
    });
  } else {
    expectAccentRing(select);
  }
}
