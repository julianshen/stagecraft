// Settings chrome layout & token verification (FU-UI-CHROME-RESTYLE C2).
import { beforeAll, describe, expect, it } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import mainCss from '../packages/react/src/styles/main.css?raw';
import uiCss from '../packages/react/src/styles/ui.css?raw';
import SettingsView from '../apps/playground/src/components/views/SettingsView.jsx';

beforeAll(() => {
  for (const text of [mainCss, uiCss]) {
    const style = document.createElement('style');
    style.textContent = text;
    document.head.append(style);
  }
});

const styleOf = element => getComputedStyle(element);

function probeColor(container, expr) {
  const probe = document.createElement('span');
  probe.style.backgroundColor = expr;
  container.querySelector('.stagecraft-editor').append(probe);
  const value = styleOf(probe).backgroundColor;
  probe.remove();
  return value;
}

describe('SettingsView ported chrome', () => {
  it('lays out the 2-column shell, 3-column provider grid, 2-column param grid, and 32px routing select', () => {
    const { container, unmount } = render(
      <div className="stagecraft-editor" data-theme="light" style={{ width: 1200, height: 800 }}>
        <SettingsView tw={{ theme: 'light', accent: 'indigo', density: 'default', layout: 'default' }} setTw={() => {}} />
      </div>,
    );
    try {
      const settings = container.querySelector('.settings');
      expect(styleOf(settings).display).toBe('grid');
      expect(styleOf(settings).gridTemplateColumns.split(' ')).toHaveLength(2);
      expect(Number.parseFloat(styleOf(settings).gridTemplateColumns.split(' ')[0])).toBe(232);

      const nav = container.querySelector('.settings-nav');
      expect(styleOf(nav).borderRightWidth).toBe('1px');
      expect(styleOf(nav).backgroundColor).toBe(probeColor(container, 'var(--bg-2)'));

      const activeNav = container.querySelector('.settings-nav-item.active');
      expect(styleOf(activeNav).backgroundColor).toBe(probeColor(container, 'var(--accent-wash)'));
      expect(styleOf(activeNav).fontWeight).toBe('500');

      const providerGrid = container.querySelector('.provider-grid');
      expect(styleOf(providerGrid).gridTemplateColumns.split(' ')).toHaveLength(3);

      const activeCard = container.querySelector('.provider-card.active');
      expect(styleOf(activeCard).borderTopColor).toBe(probeColor(container, 'var(--accent)'));
      expect(styleOf(activeCard).backgroundColor).toBe(probeColor(container, 'var(--accent-wash)'));

      const paramGrid = container.querySelector('.param-grid');
      expect(styleOf(paramGrid).gridTemplateColumns.split(' ')).toHaveLength(2);

      const range = container.querySelector('input.range');
      expect(styleOf(range).height).toBe('4px');

      const routingSelect = container.querySelector('.routing-select');
      expect(styleOf(routingSelect).height).toBe('32px');
    } finally {
      unmount();
    }
  });

  it('renders dashed dividers only between rows, animates switches, and lays out 2-column shortcuts', () => {
    const { container, unmount } = render(
      <div className="stagecraft-editor" data-theme="light" style={{ width: 1200, height: 800 }}>
        <SettingsView tw={{ theme: 'light', accent: 'indigo', density: 'default', layout: 'default' }} setTw={() => {}} />
      </div>,
    );
    try {
      const toggleRows = container.querySelectorAll('.toggle-row');
      expect(toggleRows.length).toBeGreaterThanOrEqual(2);
      expect(styleOf(toggleRows[0]).borderTopWidth).toBe('0px');
      expect(styleOf(toggleRows[1]).borderTopWidth).toBe('1px');
      expect(styleOf(toggleRows[1]).borderTopStyle).toBe('dashed');

      const onSwitch = container.querySelector('.switch.on');
      const offSwitch = container.querySelector('.switch:not(.on)');
      expect(styleOf(onSwitch).width).toBe('36px');
      expect(styleOf(onSwitch).height).toBe('21px');
      expect(styleOf(onSwitch.querySelector('.knob')).left).toBe('17px');
      expect(styleOf(offSwitch.querySelector('.knob')).left).toBe('2px');

      const shortcutsBtn = Array.from(container.querySelectorAll('.settings-nav-item')).find(el => el.textContent.includes('Shortcuts'));
      fireEvent.click(shortcutsBtn);
      const shortcutGrid = container.querySelector('.shortcut-grid');
      expect(styleOf(shortcutGrid).gridTemplateColumns.split(' ')).toHaveLength(2);
      const shortcutRow = container.querySelector('.shortcut-row');
      expect(styleOf(shortcutRow).borderBottomStyle).toBe('dashed');
      expect(styleOf(shortcutRow).borderBottomWidth).toBe('1px');
    } finally {
      unmount();
    }
  });

  it('styles the range slider thumb and rings keyboard-focused Settings selects', async () => {
    const user = userEvent.setup();
    const { container, unmount } = render(
      <div className="stagecraft-editor" data-theme="light" style={{ width: 1200, height: 800 }}>
        <SettingsView tw={{ theme: 'light', accent: 'indigo', density: 'default', layout: 'default' }} setTw={() => {}} />
      </div>,
    );
    try {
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
      expect(thumbStyles.some(s => s.borderWidth === '2px')).toBe(true);

      const routingSelect = container.querySelector('.routing-select select');
      const maxTokensRange = container.querySelectorAll('input.range')[2];
      // Focus the preceding control and Tab onto the first routing select so :focus-visible engages.
      maxTokensRange.focus();
      await user.tab(); // Streaming On
      await user.tab(); // Streaming Off
      await user.tab(); // Generate slides <select>
      expect(document.activeElement).toBe(routingSelect);
      const routingStyle = styleOf(routingSelect);
      expect(routingStyle.outlineStyle).toBe('solid');
      expect(routingStyle.outlineWidth).toBe('2px');
      expect(routingStyle.outlineColor).toBe(probeColor(container, 'var(--accent)'));
      expect(routingStyle.outlineOffset).toBe('2px');

      const exportBtn = Array.from(container.querySelectorAll('.settings-nav-item')).find(el => el.textContent.includes('Export defaults'));
      fireEvent.click(exportBtn);
      const formatSelect = container.querySelector('select[aria-label="Default format"]');
      exportBtn.focus();
      await user.tab(); // Shortcuts nav item
      await user.tab(); // Default format <select>
      expect(document.activeElement).toBe(formatSelect);
      const formatStyle = styleOf(formatSelect);
      expect(formatStyle.outlineStyle).toBe('solid');
      expect(formatStyle.outlineWidth).toBe('2px');
      expect(formatStyle.outlineColor).toBe(probeColor(container, 'var(--accent)'));
      expect(formatStyle.outlineOffset).toBe('2px');
    } finally {
      unmount();
    }
  });
});
