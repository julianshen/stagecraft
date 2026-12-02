// Token resolution in a real browser (UI-SHADCN §7.5).
//
// The mapping is only real if a utility that asks for `bg-background` paints the *same* colour as the
// Stagecraft token it aliases, in both themes, at every density. Computed styles, not string matching.
import { beforeAll, describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';

import mainCss from '../packages/react/src/styles/main.css?raw';
import uiCss from '../packages/react/src/styles/ui.css?raw';
import presentationScopeCss from '../packages/react/src/styles/presentation-scope.css?raw';
import presentationSlidesCss from '../packages/react/src/styles/presentation-slides.css?raw';
import { createEditor } from '@stagecraft/core/editor';
import { createDocument, documentPlugin, presentationPlugin, validateDocument } from '@stagecraft/core/document';
import { EditorProvider } from '../packages/react/src/EditorProvider.jsx';
import { PresentationEditor } from '../packages/react/src/PresentationEditor.jsx';

beforeAll(() => {
  for (const text of [mainCss, uiCss, presentationScopeCss, presentationSlidesCss]) {
    const style = document.createElement('style');
    style.textContent = text;
    document.head.append(style);
  }
});

const styleOf = element => getComputedStyle(element);

function editor(theme, density = 'default') {
  const { container } = render(
    <div className="stagecraft-editor" data-theme={theme} data-density={density}>
      <div data-testid="token-bg" style={{ color: 'var(--bg)', backgroundColor: 'var(--bg)' }}>bg</div>
      <div data-testid="token-ink" style={{ color: 'var(--ink)' }}>ink</div>
      <div data-testid="utility" className="bg-background text-foreground">utility</div>
      <div data-testid="primary" className="bg-primary text-primary-foreground">primary</div>
      <div data-testid="muted" className="bg-muted text-muted-foreground">muted</div>
      <div data-testid="popover" className="bg-popover text-popover-foreground border-border">popover</div>
      <div data-testid="ring" style={{ color: 'var(--sc-ring)' }}>ring</div>
      <div data-testid="control" className="h-[var(--sc-control-h)]">control</div>
    </div>,
  );
  return container;
}

describe.each(['light', 'dark'])('token mapping in the %s theme', theme => {
  it('paints every aliased surface with the Stagecraft token', () => {
    const container = editor(theme);
    const tokenBg = styleOf(container.querySelector('[data-testid="token-bg"]'));
    const tokenInk = styleOf(container.querySelector('[data-testid="token-ink"]'));
    const utility = styleOf(container.querySelector('[data-testid="utility"]'));
    expect(utility.backgroundColor).toBe(tokenBg.backgroundColor);
    expect(utility.color).toBe(tokenInk.color);

    const root = styleOf(container.querySelector('.stagecraft-editor'));
    // The primary surface must resolve to the accent, not merely to itself (the assertion this replaced
    // compared one element with itself and could never fail).
    const probe = document.createElement('span');
    probe.style.backgroundColor = root.getPropertyValue('--accent').trim();
    document.body.append(probe);
    expect(styleOf(container.querySelector('[data-testid="primary"]')).backgroundColor)
      .toBe(getComputedStyle(probe).backgroundColor);
    probe.remove();
    // The aliases resolve to the same computed values as the tokens they point at.
    expect(root.getPropertyValue('--sc-background').trim()).toBe(root.getPropertyValue('--bg').trim());
    expect(root.getPropertyValue('--sc-foreground').trim()).toBe(root.getPropertyValue('--ink').trim());
    expect(root.getPropertyValue('--sc-muted').trim()).toBe(root.getPropertyValue('--bg-2').trim());
    expect(root.getPropertyValue('--sc-popover').trim()).toBe(root.getPropertyValue('--panel').trim());
    expect(root.getPropertyValue('--sc-primary').trim()).toBe(root.getPropertyValue('--accent').trim());
    expect(root.getPropertyValue('--sc-ring').trim()).toBe(root.getPropertyValue('--accent').trim());
  });

  it('keeps the dense control height and its density variants', () => {
    for (const [density, height] of [['default', '26px'], ['compact', '22px'], ['cozy', '30px']]) {
      const container = editor(theme, density);
      expect(styleOf(container.querySelector('[data-testid="control"]')).height, density).toBe(height);
    }
  });
});

describe('theme switching', () => {
  it('changes the aliased surface when data-theme flips, with no rule of its own', () => {
    const light = editor('light').querySelector('[data-testid="utility"]');
    const lightColour = styleOf(light).backgroundColor;
    const dark = editor('dark').querySelector('[data-testid="utility"]');
    expect(styleOf(dark).backgroundColor).not.toBe(lightColour);
  });

  it('keeps slide paper white inside .stagecraft-presentation[data-theme="dark"] (C1)', () => {
    const { container } = render(
      <div className="stagecraft-presentation bg-background text-foreground" data-theme="dark">
        <div className="stagecraft-presentation-paper" data-testid="paper">slide</div>
      </div>,
    );
    const root = styleOf(container.querySelector('.stagecraft-presentation'));
    const paper = styleOf(container.querySelector('[data-testid="paper"]'));
    expect(root.backgroundColor).not.toBe('rgb(255, 255, 255)');
    expect(paper.backgroundColor).toBe('rgb(255, 255, 255)');
  });

  it('sets color-scheme: dark on .stagecraft-presentation[data-theme="dark"] (P2)', () => {
    const { container } = render(
      <div className="stagecraft-presentation" data-theme="dark" />,
    );
    expect(styleOf(container.querySelector('.stagecraft-presentation')).colorScheme).toBe('dark');
  });

  it('lays out slide-list action buttons without overlapping boxes (P1)', () => {
    const ed = createEditor({ document: createDocument(), validateDocument, plugins: [documentPlugin, presentationPlugin] });
    try {
      const { container } = render(
        <EditorProvider editor={ed}>
          <PresentationEditor />
        </EditorProvider>,
      );
      const buttons = [...container.querySelectorAll('.stagecraft-presentation-slide-actions button')];
      expect(buttons.length).toBe(4);
      const rects = buttons.map(b => b.getBoundingClientRect());
      for (let i = 0; i < rects.length; i += 1) {
        for (let j = i + 1; j < rects.length; j += 1) {
          const a = rects[i], b = rects[j];
          const intersects = !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);
          expect(intersects, `button ${i} and ${j} must not overlap`).toBe(false);
        }
      }
    } finally {
      ed.dispose();
    }
  });
});
