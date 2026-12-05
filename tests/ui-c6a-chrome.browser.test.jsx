import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { cleanup, render, screen } from '@testing-library/react';
import { SAMPLE_DECK } from '@stagecraft/core/data/deck.js';
import { LayoutGrid } from '../packages/react/src/components/editor/menus/LayoutGrid.jsx';
import LayoutMenu from '../packages/react/src/components/editor/menus/LayoutMenu.jsx';
import ThemeMenu from '../packages/react/src/components/editor/menus/ThemeMenu.jsx';
import ShapeMenu from '../packages/react/src/components/editor/menus/ShapeMenu.jsx';
import ThumbsPane from '../packages/react/src/components/editor/ThumbsPane.jsx';
import DesignPanel from '../packages/react/src/components/editor/inspector/DesignPanel.jsx';
import { IconButton, Select } from '../packages/react/src/components/ui/Primitives.jsx';
import SoonTag from '../packages/react/src/components/ui/SoonTag.jsx';
import SettingsView from '../apps/playground/src/components/views/SettingsView.jsx';
import mainCss from '../packages/react/src/styles/main.css?raw';
import { expectAccentRing, injectChromeSheets, tokenColor } from './helpers/chromeCss.js';

let legacySheet;
beforeAll(() => { legacySheet = injectChromeSheets(); });
afterEach(() => {
  cleanup();
  legacySheet.textContent = '';
  legacySheet.textContent = mainCss;
});

const normSel = s => s.replace(/\s+/g, ' ').replace(/\*::/g, '::').trim();
const isLegacyControlRule = (sel) => {
  const n = normSel(sel || '');
  return (
    n === '.stagecraft-editor button' ||
    n === '.stagecraft-editor input, .stagecraft-editor textarea' ||
    n === '.stagecraft-editor *, .stagecraft-editor ::before, .stagecraft-editor ::after' ||
    (n.startsWith('.stagecraft-editor :is(') && n.endsWith('):focus-visible'))
  );
};

function stripLegacyBaseViaCssom() {
  const sheet = legacySheet.sheet;
  let deleted = 0;
  for (let i = sheet.cssRules.length - 1; i >= 0; i -= 1) {
    if (isLegacyControlRule(sheet.cssRules[i].selectorText)) {
      sheet.deleteRule(i);
      deleted += 1;
    }
  }
  expect(deleted).toBe(4);
  expect([...sheet.cssRules].filter(r => isLegacyControlRule(r.selectorText))).toEqual([]);
}

function mount(child, { density = 'default', theme = 'light' } = {}) {
  return render(
    <div className="stagecraft-editor" data-theme={theme} data-density={density}>
      {child}
    </div>,
  );
}

describe('C6a chrome', () => {
  it.each([['compact', '28px'], ['default', '32px'], ['cozy', '36px']])('keeps pane-header height and pane-section padding at %s density', (density, height) => {
    stripLegacyBaseViaCssom();
    const { container } = mount(
      <aside className="leftpane" style={{ width: 220 }}>
        <div className="pane-header"><span>Slides · 1</span></div>
        <div className="pane-section"><h4>Section</h4></div>
      </aside>,
      { density },
    );
    const header = container.querySelector('.pane-header');
    const section = container.querySelector('.pane-section');
    expect(getComputedStyle(header).height).toBe(height);
    expect(getComputedStyle(section).paddingBlock).toBe('10px');
    expect(getComputedStyle(section).paddingInline).toBe('0px');
  });

  it('computes body grid-template-columns across default, layout-floating, and layout-left', () => {
    stripLegacyBaseViaCssom();
    const { container } = mount(
      <div style={{ width: 1000, height: 600, display: 'flex', flexDirection: 'column', '--left-w': '200px', '--right-w': '280px' }}>
        <div className="body" data-testid="default">
          <aside className="leftpane" /><main /><aside className="rightpane" />
        </div>
        <div className="body layout-floating" data-testid="floating">
          <main />
        </div>
        <div className="body layout-left" data-testid="left">
          <aside className="leftpane" /><main />
        </div>
      </div>,
    );
    expect(getComputedStyle(screen.getByTestId('default')).gridTemplateColumns).toBe('200px 520px 280px');
    expect(getComputedStyle(screen.getByTestId('floating')).gridTemplateColumns).toBe('1000px');
    expect(getComputedStyle(screen.getByTestId('left')).gridTemplateColumns).toBe('200px 800px');
    expect(getComputedStyle(container.querySelector('.leftpane')).borderRightWidth).toBe('1px');
    expect(getComputedStyle(container.querySelector('.rightpane')).borderLeftWidth).toBe('1px');
  });

  it('keeps toolbar menu, thumbs, lib-chip (D1), and soon styles + keyboard focus rings after stripping base rules', async () => {
    stripLegacyBaseViaCssom();
    const user = userEvent.setup();
    const { container } = mount(
      <div style={{ width: 900 }}>
        <div className="topbar">
          <LayoutMenu current="cover" onPick={vi.fn()} />
          <ThemeMenu current="indigo" onPick={vi.fn()} />
          <ShapeMenu tool="select" setTool={vi.fn()} onPick={vi.fn()} />
          <IconButton name="outline" title="Outline view" soon />
          <SoonTag />
        </div>
        <div style={{ display: 'flex' }}>
          <div style={{ width: 210, height: 400, display: 'flex' }}>
            <ThumbsPane
              flat={SAMPLE_DECK.slides.slice(0, 2).map((s, i) => ({ ...s, sectionName: 'Main' }))}
              sections={[{ id: 's1', name: 'Main', slides: SAMPLE_DECK.slides.slice(0, 2).map(s => s.id) }]}
              curId={SAMPLE_DECK.slides[0].id}
              onPick={vi.fn()}
              renderSlide={() => <div />}
              comments={[{ slide: SAMPLE_DECK.slides[0].id, text: 'hi' }]}
            />
          </div>
          <aside className="rightpane" style={{ width: 288 }}>
            <div className="inspector-body" style={{ paddingInline: 12 }}>
              <DesignPanel
                deck={{ theme: 'indigo' }}
                current="cover"
                onChangeLayout={vi.fn()}
                onChangeTheme={vi.fn()}
                onAddComponent={vi.fn()}
              />
            </div>
          </aside>
        </div>
      </div>,
    );

    // Toolbar triggers: control-reset + focus-ring-inset + tb-select-value + .select .chev
    const layoutTrigger = container.querySelector('button.select');
    layoutTrigger.focus();
    await user.tab();
    const themeTrigger = document.activeElement;
    expect(themeTrigger.classList.contains('select')).toBe(true);
    expect(getComputedStyle(themeTrigger).appearance).toBe('none');
    expect(getComputedStyle(themeTrigger).backgroundColor).toBe('rgba(0, 0, 0, 0)');
    expect(getComputedStyle(themeTrigger).borderTopWidth).toBe('1px');
    expect(getComputedStyle(themeTrigger).borderTopColor).toBe('rgba(0, 0, 0, 0)');
    expect(getComputedStyle(themeTrigger).outlineStyle).toBe('solid');
    expect(getComputedStyle(themeTrigger).outlineWidth).toBe('2px');
    expect(getComputedStyle(themeTrigger).outlineOffset).toBe('-2px');
    expect(getComputedStyle(themeTrigger.querySelector('.tb-select-value')).fontWeight).toBe('550');
    expect(getComputedStyle(themeTrigger.querySelector('.chev')).color).toBe(tokenColor(themeTrigger, '--ink-3'));

    // Shape trigger (outset 2px focus-ring matching pinned base)
    await user.tab();
    const shapeTrigger = document.activeElement;
    expect(shapeTrigger.classList.contains('shape-trigger')).toBe(true);
    expect(getComputedStyle(shapeTrigger).width).toBe('30px');
    expectAccentRing(shapeTrigger);

    // SoonTag & IconButton soon
    const soonBtn = screen.getAllByRole('button', { name: /Outline view/ })[0];
    expect(soonBtn.classList.contains('is-soon')).toBe(true);
    expect(getComputedStyle(soonBtn).opacity).toBe('0.55');
    expect(getComputedStyle(soonBtn).cursor).toBe('default');
    const soonBgBefore = getComputedStyle(soonBtn).backgroundColor;
    await user.hover(soonBtn);
    expect(getComputedStyle(soonBtn).backgroundColor).toBe(soonBgBefore);
    const soonTag = container.querySelector('.soon-tag');
    expect(getComputedStyle(soonTag).textTransform).toBe('uppercase');

    // Thumbs + comments badge + thumb focus-visible (tab from the section toggle directly before the first thumb)
    const activeThumb = container.querySelector('.thumb.active');
    expect(getComputedStyle(activeThumb).backgroundColor).toBe(tokenColor(activeThumb, '--accent-wash'));
    expect(getComputedStyle(activeThumb.querySelector('.thumb-num')).color).toBe(tokenColor(activeThumb, '--accent'));
    expect(container.querySelector('.thumb-comments')?.textContent).toBe('1');
    const focusables = [...container.querySelectorAll('button:not([disabled])')].filter(b => b.tabIndex >= 0);
    focusables[focusables.indexOf(activeThumb) - 1].focus();
    await user.tab();
    expect(document.activeElement).toBe(activeThumb);
    expectAccentRing(activeThumb);

    // LayoutGrid inside DesignPanel (inset -2px focus-ring-inset)
    const layoutGrid = container.querySelector('.layout-grid');
    expect(getComputedStyle(layoutGrid).gridTemplateColumns.split(' ')).toHaveLength(3);
    expect(getComputedStyle(layoutGrid).gap).toBe('5px');
    const activeOpt = container.querySelector('.layout-opt.on');
    expect(getComputedStyle(activeOpt).color).toBe(tokenColor(activeOpt, '--accent'));
    const tabButtons = container.querySelectorAll('.rightpane .pane-section button');
    const firstOpt = container.querySelector('.rightpane .layout-opt');
    firstOpt.focus();
    expect(getComputedStyle(firstOpt).outlineStyle).toBe('solid');
    expect(getComputedStyle(firstOpt).outlineWidth).toBe('2px');
    expect(getComputedStyle(firstOpt).outlineOffset).toBe('-2px');
    expect(tabButtons.length).toBeGreaterThan(0);

    // DesignPanel Select .chev stays --ink-4 (not overridden by .select .chev)
    const designChev = container.querySelector('.tokens-row .chev');
    expect(getComputedStyle(designChev).color).toBe(tokenColor(designChev, '--ink-4'));

    // D1: .lib-chip keeps reset + gains 2px focus-ring
    const libRail = container.querySelector('.lib-rail');
    expect(getComputedStyle(libRail).gridTemplateColumns.split(' ')).toHaveLength(4);
    const chip = container.querySelector('.lib-chip');
    expect(getComputedStyle(chip).paddingTop).toBe('0px');
    expect(getComputedStyle(chip).appearance).toBe('none');
    expect(getComputedStyle(chip).cursor).toBe('pointer');
    const selectEl = container.querySelector('.tokens-row select');
    selectEl.focus();
    await user.tab();
    expect(document.activeElement).toBe(chip);
    expectAccentRing(chip);
  });

  it('keeps SettingsView .chev tint and key-reveal focus ring without base rules', async () => {
    stripLegacyBaseViaCssom();
    const user = userEvent.setup();
    const { container } = mount(
      <SettingsView
        settings={{ provider: 'anthropic', apiKey: 'sk-test', model: 'claude-sonnet-4-20250514' }}
        onSave={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    const chevs = container.querySelectorAll('.select .chev');
    expect(chevs.length).toBeGreaterThan(0);
    for (const chev of chevs) {
      expect(getComputedStyle(chev).color).toBe(tokenColor(chev, '--ink-3'));
    }
    const keyReveal = container.querySelector('button.iconbtn[style*="20px"]');
    const keyInput = keyReveal.parentElement.querySelector('input');
    keyInput.focus();
    await user.tab();
    expect(document.activeElement).toBe(keyReveal);
    expectAccentRing(keyReveal);
  });
});
