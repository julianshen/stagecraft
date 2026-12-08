// The shipped stylesheet entry must actually load the slide/presenter rules (UI-SHADCN PR-8).
//
// PR-8 moved slide content and presenter mode out of `main.css` into `slides.css`, and the only thing that makes
// that split real is `index.css` importing it. This imports the shipped entry itself — not the sheets by name —
// so one assertion proves the wiring *and* that the moved rules still win where they did. Dropping the import
// from `index.css` is the mutant, and it turns these cases red.
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';

import '../packages/react/src/styles/index.css';

const styleOf = element => getComputedStyle(element);

describe('the shipped stylesheet entry', () => {
  it('loads editor border-box sizing from the shipped entry', () => {
    const { getByTestId } = render(
      <div className="stagecraft-editor">
        <div data-testid="padded-child" style={{ padding: 12 }} />
      </div>,
    );
    const child = getByTestId('padded-child');
    expect(styleOf(child).padding).toBe('12px');
    expect(styleOf(child).boxSizing).toBe('border-box');
  });

  it('runs the retained editor spinner with a rotation keyframe', () => {
    const { getByTestId } = render(
      <div className="stagecraft-editor">
        <div data-testid="spinner" style={{ animation: 'stagecraft-spin 1s linear infinite' }} />
      </div>,
    );
    const [animation] = getByTestId('spinner').getAnimations();
    expect(animation?.animationName).toBe('stagecraft-spin');
    expect(animation.playState).toBe('running');
    expect(animation.effect.getKeyframes()).toContainEqual(expect.objectContaining({
      transform: 'rotate(360deg)',
    }));
  });

  it('loads the slide content rules', () => {
    const { container } = render(
      <div className="stagecraft-editor" data-theme="light">
        <div data-testid="slide" className="slide dark">x</div>
      </div>,
    );
    const slide = container.querySelector('[data-testid="slide"]');
    // 1920×1080 paper and the dark scheme, both from the moved block.
    expect(styleOf(slide).width).toBe('1920px');
    expect(styleOf(slide).height).toBe('1080px');
    expect(styleOf(slide).backgroundColor).toBe('rgb(12, 14, 18)');
    expect(styleOf(slide).color).toBe('rgb(240, 242, 245)');
  });

  it('loads the presenter overlay rules', () => {
    const { container } = render(
      <div className="stagecraft-editor" data-theme="light">
        <div data-testid="presenter" className="presenter">x</div>
      </div>,
    );
    expect(styleOf(container.querySelector('[data-testid="presenter"]')).position).toBe('fixed');
  });
});
