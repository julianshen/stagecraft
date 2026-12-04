// The slide/presenter sheet must actually load (UI-SHADCN PR-8).
//
// PR-8 moved the slide-content and presenter rules out of `main.css` into `slides.css`. A file boundary is
// invisible to every other test in the suite — nothing renders a slide *with* the stylesheet's expectations —
// so this pins that the moved rules arrive, in the shipped order, and that they still win where they did.
import { beforeAll, describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';

import uiCss from '../packages/react/src/styles/ui.css?raw';
import mainCss from '../packages/react/src/styles/main.css?raw';
import slidesCss from '../packages/react/src/styles/slides.css?raw';
import indexCss from '../packages/react/src/styles/index.css?raw';

beforeAll(() => {
  // The order `index.css` imports them in.
  for (const text of [uiCss, mainCss, slidesCss]) {
    const style = document.createElement('style');
    style.textContent = text;
    document.head.append(style);
  }
});

describe('slides.css', () => {
  it('is imported by the shipped entry point, after main.css', () => {
    // The behaviour cases below inject the file themselves; this is the wiring that makes it reach a consumer.
    // Dropping the import is the mutant, and it is what this line exists to catch.
    const order = [...indexCss.matchAll(/@import '\.\/([\w-]+)\.css';/g)].map(m => m[1]);
    expect(order).toContain('slides');
    expect(order.indexOf('slides')).toBe(order.indexOf('main') + 1);
  });

  it('styles slide content', () => {
    const { container } = render(
      <div className="stagecraft-editor" data-theme="light">
        <div data-testid="slide" className="slide dark">x</div>
      </div>,
    );
    const slide = container.querySelector('[data-testid="slide"]');
    // Values straight from the moved block: 1920×1080 paper and the dark scheme.
    expect(getComputedStyle(slide).width).toBe('1920px');
    expect(getComputedStyle(slide).height).toBe('1080px');
    expect(getComputedStyle(slide).backgroundColor).toBe('rgb(12, 14, 18)');
    expect(getComputedStyle(slide).color).toBe('rgb(240, 242, 245)');
  });

  it('styles the presenter overlay', () => {
    const { container } = render(
      <div className="stagecraft-editor" data-theme="light">
        <div data-testid="presenter" className="presenter">x</div>
      </div>,
    );
    const presenter = container.querySelector('[data-testid="presenter"]');
    expect(getComputedStyle(presenter).position).toBe('fixed');
  });
});
