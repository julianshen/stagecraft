import { beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AiDeckModal } from '../apps/playground/src/components/modals/AiDeckModal.jsx';
import SettingsView from '../apps/playground/src/components/views/SettingsView.jsx';
import { Input } from '../packages/react/src/ui/input.jsx';
import { injectChromeSheets, renderChrome, tokenColor } from './helpers/chromeCss.js';

beforeAll(() => injectChromeSheets());

const THEMES = ['light', 'dark'];
const borderOf = element => getComputedStyle(element).borderTopColor;

describe.each(THEMES)('input boundaries read the input-border token (%s)', theme => {
  it('draws every input-like control with --sc-input and leaves hairlines on --sc-border', () => {
    const { container } = renderChrome(
      <>
        <div className="input-group" data-probe="input-group"><span className="ico">X</span><input aria-label="x" /><span className="unit">px</span></div>
        <div className="seg" data-probe="seg"><button type="button" className="seg-btn">A</button></div>
        <input className="cell-input" data-probe="cell-input" aria-label="cell" />
        <textarea className="inspector-textarea" data-probe="inspector-textarea" aria-label="notes" />
        <Input data-probe="Input" aria-label="shadcn" />
        <div className="border border-border" data-probe="hairline" />
      </>,
      { theme },
    );
    const input = tokenColor(container.querySelector('.stagecraft-editor'), '--sc-input');
    const hairline = tokenColor(container.querySelector('.stagecraft-editor'), '--sc-border');
    expect(input).not.toBe(hairline);
    for (const name of ['input-group', 'seg', 'cell-input', 'inspector-textarea', 'Input']) {
      expect([name, borderOf(container.querySelector(`[data-probe="${name}"]`))]).toEqual([name, input]);
    }
    expect(borderOf(container.querySelector('[data-probe="hairline"]'))).toBe(hairline);
  });

  it('shows the input-group prefix and unit in the readable tertiary tone (--ink-2)', () => {
    const { container } = renderChrome(
      <div className="input-group"><span className="ico">X</span><input aria-label="x" /><span className="unit">px</span></div>,
      { theme },
    );
    const ink2 = tokenColor(container.querySelector('.stagecraft-editor'), '--ink-2');
    expect(getComputedStyle(container.querySelector('.ico')).color).toBe(ink2);
    expect(getComputedStyle(container.querySelector('.unit')).color).toBe(ink2);
  });
});

describe.each(THEMES)('product inputs outside the shared utilities (%s)', theme => {
  it('gives the Start with AI topic field the input-border token', () => {
    renderChrome(<AiDeckModal onClose={vi.fn()} onCreate={vi.fn()} />, { theme });
    const field = screen.getByRole('textbox', { name: 'Deck topic' });
    expect(borderOf(field)).toBe(tokenColor(field, '--sc-input'));
  });

  it('gives the Settings model-routing selects the input-border token', () => {
    const { container } = renderChrome(
      <SettingsView tw={{ theme, accent: 'indigo', density: 'default' }} setTw={vi.fn()} />,
      { theme },
    );
    const selects = container.querySelectorAll('.routing-select');
    expect(selects.length).toBeGreaterThan(0);
    for (const select of selects) expect(borderOf(select)).toBe(tokenColor(select, '--sc-input'));
  });
});
