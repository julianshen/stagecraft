// Token resolution in a real browser (UI-SHADCN §7.5).
//
// The mapping is only real if a utility that asks for `bg-background` paints the *same* colour as the
// Stagecraft token it aliases, in both themes, at every density. Computed styles, not string matching.
import { beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { editorChromeCss } from './helpers/editorChromeCss.js';
import uiCss from '../packages/react/src/styles/ui.css?raw';
import slidesCss from '../packages/react/src/styles/slides.css?raw';
import presentationScopeCss from '../packages/react/src/styles/presentation-scope.css?raw';
import presentationSlidesCss from '../packages/react/src/styles/presentation-slides.css?raw';
import sourceWorkspaceCss from '../apps/playground/src/components/views/SourceWorkspace.css?raw';
import hostCss from '../apps/playground/src/host.css?raw';
import { createEditor } from '@stagecraft/core/editor';
import { createDocument, documentPlugin, presentationPlugin, validateDocument } from '@stagecraft/core/document';
import { accentTokens } from '../packages/react/src/lib/accentTokens.js';
import { EditorProvider } from '../packages/react/src/EditorProvider.jsx';
import { PresentationEditor } from '../packages/react/src/PresentationEditor.jsx';
import { Button } from '../packages/react/src/ui/button.jsx';
import SourceWorkspace from '../apps/playground/src/components/views/SourceWorkspace.jsx';

beforeAll(() => {
  for (const text of [hostCss, uiCss, editorChromeCss, slidesCss, presentationScopeCss, presentationSlidesCss, sourceWorkspaceCss]) {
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

  it('keeps slide paper white and table borders light inside .stagecraft-presentation[data-theme="dark"] (C1, K3, K9)', () => {
    const { container } = render(
      <div className="stagecraft-presentation bg-background text-foreground" data-theme="dark">
        <div className="stagecraft-presentation-paper" data-testid="paper">
          <table className="stagecraft-presentation-table"><tbody><tr><td data-testid="cell">A</td></tr></tbody></table>
        </div>
      </div>,
    );
    const root = styleOf(container.querySelector('.stagecraft-presentation'));
    const paper = styleOf(container.querySelector('[data-testid="paper"]'));
    const cell = styleOf(container.querySelector('[data-testid="cell"]'));
    expect(root.getPropertyValue('--sc-background').trim()).toBe('oklch(0.17 0.01 260)');
    expect(paper.backgroundColor).toBe('rgb(255, 255, 255)');
    expect(cell.borderTopColor).toBe('rgb(214, 220, 231)');
  });

  it('keeps color-scheme: light when dark is only on an ancestor without data-theme on root (K5)', () => {
    const { container } = render(
      <div data-theme="dark">
        <div className="stagecraft-presentation" data-testid="pres" />
      </div>,
    );
    expect(styleOf(container.querySelector('[data-testid="pres"]')).colorScheme).toBe('light');
  });

  it('preserves visible border/background on unconverted buttons and styles raw attribute inputs (K1, K2)', () => {
    const { container } = render(
      <div className="stagecraft-presentation">
        <div className="stagecraft-presentation-canvas">
          <button type="button" data-testid="canvas-btn">Use a white background</button>
        </div>
        <aside className="stagecraft-presentation-attributes">
          <input type="text" data-testid="raw-input" defaultValue="Arial" />
          <button type="button" data-testid="raw-reset">Reset</button>
        </aside>
      </div>,
    );
    const canvasBtn = styleOf(container.querySelector('[data-testid="canvas-btn"]'));
    const rawReset = styleOf(container.querySelector('[data-testid="raw-reset"]'));
    const rawInput = styleOf(container.querySelector('[data-testid="raw-input"]'));
    expect(canvasBtn.borderTopWidth).not.toBe('0px');
    expect(rawReset.borderTopWidth).not.toBe('0px');
    expect(rawInput.height).toBe('26px');
    expect(rawInput.borderTopWidth).toBe('1px');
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

  it('propagates persisted stagecraft.tw theme, density, and accent into the loaded PresentationEditor without a toggle', async () => {
    localStorage.setItem('stagecraft.tw', JSON.stringify({ theme: 'dark', accent: 'emerald', density: 'compact' }));
    const { container, unmount } = render(<SourceWorkspace />);
    try {
      expect(screen.queryByRole('button', { name: /theme|dark|light/i })).toBeNull();
      expect(screen.queryByRole('switch', { name: /theme|dark|light/i })).toBeNull();

      fireEvent.click(screen.getByRole('button', { name: 'New PPTX' }));
      const nested = await waitFor(() => {
        const el = container.querySelector('section.stagecraft-presentation[aria-label="Presentation editor"]');
        if (!el) throw new Error('PresentationEditor not mounted');
        return el;
      });
      const root = container.querySelector('.stagecraft-source-workspace');
      expect(root).toHaveAttribute('data-theme', 'dark');
      expect(root).toHaveAttribute('data-density', 'compact');
      expect(nested).toHaveAttribute('data-theme', 'dark');
      expect(nested).toHaveAttribute('data-density', 'compact');

      const emerald = accentTokens('emerald', 'dark');
      expect(styleOf(nested).getPropertyValue('--accent').trim()).toBe(emerald['--accent']);
      const exportBtn = screen.getByRole('button', { name: 'Export' });
      const probe = document.createElement('span');
      probe.style.backgroundColor = emerald['--accent-2'];
      document.body.append(probe);
      try {
        expect(styleOf(exportBtn).backgroundColor).toBe(styleOf(probe).backgroundColor);
      } finally {
        probe.remove();
      }
    } finally {
      unmount();
      localStorage.removeItem('stagecraft.tw');
    }
  });

  it('keeps active ribbon tab underline, outline Button border, and zero border on primary Button under presentation-scope.css', () => {
    const ed = createEditor({ document: createDocument(), validateDocument, plugins: [documentPlugin, presentationPlugin] });
    try {
      const { container } = render(
        <EditorProvider editor={ed}>
          <PresentationEditor />
          <div className="stagecraft-presentation">
            <Button variant="default" data-testid="primary-btn">Export</Button>
          </div>
        </EditorProvider>,
      );
      const activeTab = container.querySelector('[role="tab"][aria-selected="true"]');
      const inactiveTab = container.querySelector('[role="tab"][aria-selected="false"]');
      expect(Number.parseFloat(styleOf(activeTab).borderBottomWidth)).toBeGreaterThanOrEqual(2);
      expect(styleOf(activeTab).color).not.toBe(styleOf(inactiveTab).color);

      const addSlideBtn = screen.getByRole('button', { name: 'Add slide' });
      expect(styleOf(addSlideBtn).borderTopWidth).toBe('1px');

      const primaryBtn = container.querySelector('[data-testid="primary-btn"]');
      expect(styleOf(primaryBtn).borderTopWidth).toBe('0px');
    } finally {
      ed.dispose();
    }
  });

  it('fills the viewport without whole-page scroll at 1280x800 and keeps the inspector reachable at 414x896', async () => {
    const prevWidth = window.innerWidth;
    const prevHeight = window.innerHeight;
    await page.viewport(1280, 800);
    const { container, unmount } = render(<SourceWorkspace />);
    try {
      fireEvent.click(screen.getByRole('button', { name: 'New PPTX' }));
      await waitFor(() => {
        expect(container.querySelector('section.stagecraft-presentation[aria-label="Presentation editor"]')).toBeTruthy();
      });
      fireEvent.click(screen.getByRole('tab', { name: 'Insert' }));
      fireEvent.click(screen.getByRole('button', { name: 'Text box' }));
      await waitFor(() => {
        expect(screen.getByText('Object properties')).toBeInTheDocument();
      });
      expect(document.documentElement.scrollHeight).toBe(window.innerHeight);

      await page.viewport(414, 896);
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const workspace = container.querySelector('.stagecraft-source-workspace');
      const inspector = container.querySelector('.stagecraft-presentation-attributes');
      expect(workspace).toBeTruthy();
      expect(inspector).toBeTruthy();
      expect(workspace.scrollHeight).toBeGreaterThan(workspace.clientHeight);
      workspace.scrollTop = 1e6;
      expect(workspace.scrollTop).toBeGreaterThan(0);
      const rect = inspector.getBoundingClientRect();
      expect(rect.height).toBeGreaterThan(0);
      expect(rect.bottom).toBeLessThanOrEqual(window.innerHeight + 1);
    } finally {
      unmount();
      await page.viewport(prevWidth, prevHeight);
    }
  });

  it('keeps the empty-state card hugging its content instead of stretching to fill the viewport', async () => {
    const prevWidth = window.innerWidth;
    const prevHeight = window.innerHeight;
    await page.viewport(1280, 800);
    const { container, unmount } = render(<SourceWorkspace />);
    try {
      const card = container.querySelector('section.source-empty');
      expect(card).toBeTruthy();
      expect(card.getBoundingClientRect().height).toBeLessThan(300);
    } finally {
      unmount();
      await page.viewport(prevWidth, prevHeight);
    }
  });

  it('gives dark Konva fallback text and controls >= 4.5:1 contrast under .stagecraft-presentation[data-theme="dark"]', () => {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext('2d');
    const parseRgb = value => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = value;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
      return [r / 255, g / 255, b / 255];
    };
    const luminance = ([r, g, b]) => {
      const lin = c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
      return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    };
    const contrast = (a, b) => {
      const la = luminance(parseRgb(a));
      const lb = luminance(parseRgb(b));
      return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
    };

    const { container, unmount } = render(
      <div className="stagecraft-presentation" data-theme="dark" style={{ backgroundColor: 'var(--sc-background)' }}>
        <div className="stagecraft-presentation-canvas" style={{ backgroundColor: 'var(--sc-background)' }}>
          <div className="stagecraft-konva-surface">
            <div className="stagecraft-konva-controls">
              <button type="button" className="stagecraft-konva-escape">Switch to standard view</button>
            </div>
          </div>
          <div className="stagecraft-konva-fallback-bar">
            <p>Fallback notice</p>
            <button type="button">Switch</button>
          </div>
        </div>
      </div>,
    );
    try {
      const canvasBg = styleOf(container.querySelector('.stagecraft-presentation-canvas')).backgroundColor;
      const fallbackText = container.querySelector('.stagecraft-konva-fallback-bar p');
      const controlBtn = container.querySelector('.stagecraft-konva-controls button');
      const fallbackBtn = container.querySelector('.stagecraft-konva-fallback-bar button');

      expect(contrast(styleOf(fallbackText).color, canvasBg)).toBeGreaterThanOrEqual(4.5);
      expect(styleOf(controlBtn).backgroundColor).not.toBe('rgb(255, 255, 255)');
      expect(styleOf(fallbackBtn).backgroundColor).not.toBe('rgb(255, 255, 255)');
      expect(contrast(styleOf(controlBtn).color, styleOf(controlBtn).backgroundColor)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(styleOf(fallbackBtn).color, styleOf(fallbackBtn).backgroundColor)).toBeGreaterThanOrEqual(4.5);
    } finally {
      unmount();
    }
  });

  it('keeps speaker-notes and attribute textareas at normal font-weight (400) instead of inheriting label weight', async () => {
    const { container, unmount } = render(<SourceWorkspace />);
    try {
      fireEvent.click(screen.getByRole('button', { name: 'New PPTX' }));
      await waitFor(() => {
        expect(container.querySelector('.stagecraft-presentation-notes textarea')).toBeTruthy();
      });
      fireEvent.click(screen.getByRole('tab', { name: 'Insert' }));
      fireEvent.click(screen.getByRole('button', { name: 'Table' }));
      await waitFor(() => {
        expect(container.querySelector('.stagecraft-presentation-attributes textarea')).toBeTruthy();
      });
      const notesTextarea = container.querySelector('.stagecraft-presentation-notes textarea');
      const attrTextarea = container.querySelector('.stagecraft-presentation-attributes textarea');
      const directFormatFieldset = container.querySelector('.stagecraft-presentation-attributes fieldset.stagecraft-canonical-format');
      expect(directFormatFieldset).toBeTruthy();
      expect(Number.parseFloat(styleOf(directFormatFieldset).marginTop)).toBeGreaterThanOrEqual(8);
      expect([styleOf(notesTextarea).fontWeight, styleOf(attrTextarea).fontWeight]).toEqual(['400', '400']);
    } finally {
      unmount();
    }
  });
});
