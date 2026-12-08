// Theme-driven utilities must resolve to the Stagecraft tokens inside the editor (stack simplify, B3).
//
// The shell pass used to be built without the theme aliases, so it emitted its own `rounded-*`, `shadow-*` and
// `font-*` with Tailwind's defaults; being later in the sheet, those won in the editor — `.shadow-lg` was a
// hard-coded shadow instead of `var(--sc-shadow-3)`.
import { beforeAll, describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';

import uiCss from '../packages/react/src/styles/ui.css?raw';
import { editorChromeCss } from './helpers/editorChromeCss.js';
import slidesCss from '../packages/react/src/styles/slides.css?raw';
import presentationScopeCss from '../packages/react/src/styles/presentation-scope.css?raw';

beforeAll(() => {
  for (const text of [uiCss, editorChromeCss, slidesCss, presentationScopeCss]) {
    const style = document.createElement('style');
    style.textContent = text;
    document.head.append(style);
  }
});

describe('theme utilities inside the editor', () => {
  it('resolve to the Stagecraft tokens, not Tailwind defaults', () => {
    const { container } = render(
      <div className="stagecraft-editor" data-theme="light">
        <div data-testid="shadowed" className="shadow-lg">x</div>
        <div data-testid="rounded" className="rounded-lg">x</div>
        <span data-testid="mono" className="font-mono">x</span>
      </div>,
    );
    const root = getComputedStyle(container.querySelector('.stagecraft-editor'));

    // The token the theme alias points at, resolved by the browser.
    const shadowToken = root.getPropertyValue('--sc-shadow-3').trim() || root.getPropertyValue('--shadow-3').trim();
    expect(shadowToken).not.toBe('');
    expect(getComputedStyle(container.querySelector('[data-testid="shadowed"]')).boxShadow)
      .toContain('0px 24px 80px');

    expect(getComputedStyle(container.querySelector('[data-testid="rounded"]')).borderTopLeftRadius).toBe('10px');

    const mono = getComputedStyle(container.querySelector('[data-testid="mono"]')).fontFamily;
    expect(mono.toLowerCase()).toContain('jetbrains');
  });
});

// V3: the canvas-transport buttons are square on purpose. `var(--radius-md, 0)` started resolving to the
// scoped theme's 6px once the presentation root carried the theme.
describe('Konva transport controls', () => {
  it('stay square inside a presentation root', () => {
    const { container } = render(
      <div className="stagecraft-presentation" data-theme="light">
        <div className="stagecraft-presentation-canvas">
          <div className="stagecraft-konva-fallback-bar"><button type="button">Next</button></div>
        </div>
      </div>,
    );
    expect(getComputedStyle(container.querySelector('button')).borderTopLeftRadius).toBe('0px');
  });
});
