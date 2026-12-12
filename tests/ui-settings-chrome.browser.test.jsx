// Settings chrome layout & token verification (FU-UI-CHROME-RESTYLE C2).
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { expectAccentRing, injectChromeSheets, tokenColor } from './helpers/chromeCss.js';
import SettingsView from '../apps/playground/src/components/views/SettingsView.jsx';

beforeAll(() => injectChromeSheets());

afterEach(cleanup);

function renderSettings(density = 'default') {
  return render(
    <div className="stagecraft-editor" data-theme="light" data-density={density} style={{ width: 1200, height: 800 }}>
      <SettingsView tw={{ theme: 'light', accent: 'indigo', density, layout: 'default' }} setTw={() => {}} />
    </div>,
  );
}

function expectSelectRing(element) {
  expect(element.classList.contains('focus-ring')).toBe(true);
  expect(getComputedStyle(element).appearance).toBe('none');
  expectAccentRing(element);
}

describe('SettingsView ported chrome', () => {
  it('lays out the 2-column shell, 3-column provider grid, 2-column param grid, and 32px routing select', () => {
    const { container } = renderSettings();
    const settings = container.querySelector('.settings');
    expect(getComputedStyle(settings).display).toBe('grid');
    expect(getComputedStyle(settings).gridTemplateColumns.split(' ')).toHaveLength(2);
    expect(Number.parseFloat(getComputedStyle(settings).gridTemplateColumns.split(' ')[0])).toBe(232);

    const nav = container.querySelector('.settings-nav');
    expect(getComputedStyle(nav).borderRightWidth).toBe('1px');
    expect(getComputedStyle(nav).backgroundColor).toBe(tokenColor(nav, '--bg-2'));

    const activeNav = container.querySelector('.settings-nav-item.active');
    expect(getComputedStyle(activeNav).backgroundColor).toBe(tokenColor(activeNav, '--accent-wash'));
    expect(getComputedStyle(activeNav).fontWeight).toBe('500');

    const providerGrid = container.querySelector('.provider-grid');
    expect(getComputedStyle(providerGrid).gridTemplateColumns.split(' ')).toHaveLength(3);

    const activeCard = container.querySelector('.provider-card.active');
    expect(getComputedStyle(activeCard).borderTopColor).toBe(tokenColor(activeCard, '--accent'));
    expect(getComputedStyle(activeCard).backgroundColor).toBe(tokenColor(activeCard, '--accent-wash'));

    const paramGrid = container.querySelector('.param-grid');
    expect(getComputedStyle(paramGrid).gridTemplateColumns.split(' ')).toHaveLength(2);

    const range = container.querySelector('input.range');
    expect(getComputedStyle(range).height).toBe('4px');

    const routingSelect = container.querySelector('.routing-select');
    expect(getComputedStyle(routingSelect).height).toBe('32px');

    for (const [density, expectedHeight] of [['compact', '28px'], ['cozy', '36px']]) {
      const { container: denseContainer } = renderSettings(density);
      expect(getComputedStyle(denseContainer.querySelector('.routing-select')).height).toBe(expectedHeight);
    }
  });

  it('renders dashed dividers only between rows, animates switches, and lays out 2-column shortcuts', () => {
    const { container } = renderSettings();
    const toggleRows = container.querySelectorAll('.toggle-row');
    expect(toggleRows.length).toBeGreaterThanOrEqual(2);
    expect(getComputedStyle(toggleRows[0]).borderTopWidth).toBe('0px');
    expect(getComputedStyle(toggleRows[1]).borderTopWidth).toBe('1px');
    expect(getComputedStyle(toggleRows[1]).borderTopStyle).toBe('dashed');

    const onSwitch = container.querySelector('.switch.on');
    const offSwitch = container.querySelector('.switch:not(.on)');
    expect(getComputedStyle(onSwitch).width).toBe('36px');
    expect(getComputedStyle(onSwitch).height).toBe('21px');
    expect(getComputedStyle(onSwitch.querySelector('.knob')).left).toBe('17px');
    expect(getComputedStyle(offSwitch.querySelector('.knob')).left).toBe('2px');

    const shortcutsBtn = Array.from(container.querySelectorAll('.settings-nav-item')).find(el => el.textContent.includes('Shortcuts'));
    fireEvent.click(shortcutsBtn);
    const shortcutGrid = container.querySelector('.shortcut-grid');
    expect(getComputedStyle(shortcutGrid).gridTemplateColumns.split(' ')).toHaveLength(2);
    const shortcutRow = container.querySelector('.shortcut-row');
    expect(getComputedStyle(shortcutRow).borderBottomStyle).toBe('dashed');
    expect(getComputedStyle(shortcutRow).borderBottomWidth).toBe('1px');
  });

  it('keeps a toggle row\'s padding and full width as a switch button, and rings it on keyboard focus', async () => {
    const user = userEvent.setup();
    const { container } = renderSettings();
    const row = container.querySelector('.toggle-row');
    const style = getComputedStyle(row);
    expect(row.getAttribute('role')).toBe('switch');
    expect(style.paddingTop).toBe('11px');
    expect(style.paddingBottom).toBe('11px');
    expect(row.getBoundingClientRect().width).toBe(row.parentElement.getBoundingClientRect().width);
    expect(style.textAlign).toBe('left');
    expect(style.cursor).toBe('pointer');
    await user.keyboard('{Tab}');
    row.focus();
    expectAccentRing(row);
    // An unavailable switch does nothing on click, so it must not look clickable.
    fireEvent.click(container.querySelector('.settings-nav-item'));
    const unavailable = [...container.querySelectorAll('.toggle-row')].find(r => r.getAttribute('aria-disabled') === 'true');
    expect(getComputedStyle(unavailable).cursor).toBe('default');
  });

  it('styles the range slider thumb and rings keyboard-focused Settings selects', async () => {
    const user = userEvent.setup();
    const { container } = renderSettings();
    const range = container.querySelector('input.range');
    // Chromium returns the host input's computed style for UA shadow pseudo-elements like
    // ::-webkit-slider-thumb, so verify the matching CSSOM rules in the loaded stylesheets.
    const thumbStyles = [];
    for (const sheet of document.styleSheets) {
      for (const rule of sheet.cssRules) {
        if (!rule.selectorText || !rule.selectorText.includes('::-webkit-slider-thumb')) continue;
        const hostSelector = rule.selectorText.replace(/::-webkit-slider-thumb/g, '');
        if (range.matches(hostSelector)) thumbStyles.push(rule.style);
      }
    }
    expect(thumbStyles.some(s => s.width === '15px')).toBe(true);
    expect(thumbStyles.some(s => s.height === '15px')).toBe(true);
    expect(thumbStyles.some(s => s.backgroundColor === 'var(--sc-primary)')).toBe(true);
    expect(thumbStyles.some(s => s.border === '2px solid var(--sc-card)')).toBe(true);

    const routingSelect = container.querySelector('.routing-select select');
    const maxTokensRange = container.querySelectorAll('input.range')[2];
    // Focus the preceding control and Tab onto the first routing select so :focus-visible engages.
    maxTokensRange.focus();
    await user.tab(); // Streaming On
    await user.tab(); // Streaming Off
    await user.tab(); // Generate slides <select>
    expect(document.activeElement).toBe(routingSelect);
    expectSelectRing(routingSelect);

    const exportBtn = Array.from(container.querySelectorAll('.settings-nav-item')).find(el => el.textContent.includes('Export defaults'));
    fireEvent.click(exportBtn);
    const formatSelect = container.querySelector('select[aria-label="Default format"]');
    exportBtn.focus();
    await user.tab(); // Shortcuts nav item
    await user.tab(); // Default format <select>
    expect(document.activeElement).toBe(formatSelect);
    expectSelectRing(formatSelect);
  });
});
