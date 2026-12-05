import { expect } from 'vitest';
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

export function tokenColor(element, name) {
  const probe = document.createElement('span');
  probe.style.color = `var(${name})`;
  const root = element.closest('.stagecraft-editor, .stagecraft-presentation');
  root.append(probe);
  const color = getComputedStyle(probe).color;
  probe.remove();
  return color;
}

export function expectAccentRing(element) {
  expect(element.matches(':focus-visible')).toBe(true);
  const style = getComputedStyle(element);
  expect(style.outlineStyle).toBe('solid');
  expect(style.outlineWidth).toBe('2px');
  expect(style.outlineOffset).toBe('2px');
  expect(style.outlineColor).toBe(tokenColor(element, '--accent'));
}
