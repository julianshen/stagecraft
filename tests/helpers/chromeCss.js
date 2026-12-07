import { render } from '@testing-library/react';
import { createElement } from 'react';
import { expect } from 'vitest';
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
const baseRules = new Set([
  '.stagecraft-editor button',
  '.stagecraft-editor input, .stagecraft-editor textarea',
  '.stagecraft-editor *, .stagecraft-editor ::before, .stagecraft-editor ::after',
]);
export function legacyReset(rule) {
  const normalized = selector(rule);
  return baseRules.has(normalized) ||
    (normalized.startsWith('.stagecraft-editor :is(') && normalized.endsWith('):focus-visible'));
}

export function stripRules(sheet, matches, count) {
  let removed = 0;
  for (let i = sheet.cssRules.length - 1; i >= 0; i -= 1) {
    if (!matches(sheet.cssRules[i])) continue;
    sheet.deleteRule(i);
    removed += 1;
  }
  expect(removed).toBe(count);
  expect([...sheet.cssRules].filter(matches)).toEqual([]);
}

export async function withoutLegacyReset(styleElement, fn) {
  const original = styleElement.textContent;
  try {
    stripRules(styleElement.sheet, legacyReset, 4);
    return await fn();
  } finally {
    styleElement.replaceChildren(original);
  }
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
