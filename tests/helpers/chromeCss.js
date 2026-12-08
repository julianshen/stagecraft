import { render } from '@testing-library/react';
import { createElement } from 'react';
import { expect } from 'vitest';
import { userEvent as browserUserEvent } from 'vitest/browser';
import { editorChromeCss } from './editorChromeCss.js';
import uiCss from '../../packages/react/src/styles/ui.css?raw';

export function injectChromeSheets() {
  const utilitySheet = document.createElement('style');
  utilitySheet.textContent = uiCss;
  const editorSheet = document.createElement('style');
  editorSheet.textContent = editorChromeCss;
  document.head.append(utilitySheet, editorSheet);
}

export const selector = rule => (rule.selectorText || '').replace(/\s+/g, ' ').replace(/\*::/g, '::').trim();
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

export function expectCompoundSelectRing(select) {
  expect(select.matches(':focus-visible')).toBe(true);
  expectWrapperRing(select.closest('.select-field'));
  expect(getComputedStyle(select)).toMatchObject({
    outlineStyle: 'none', outlineWidth: '0px', outlineOffset: '0px',
  });
}
