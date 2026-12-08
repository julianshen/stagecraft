import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { cleanup, screen } from '@testing-library/react';
import { SAMPLE_DECK } from '@stagecraft/core/data/deck.js';
import LayoutMenu from '../packages/react/src/components/editor/menus/LayoutMenu.jsx';
import ThemeMenu from '../packages/react/src/components/editor/menus/ThemeMenu.jsx';
import ShapeMenu from '../packages/react/src/components/editor/menus/ShapeMenu.jsx';
import ThumbsPane from '../packages/react/src/components/editor/ThumbsPane.jsx';
import DesignPanel from '../packages/react/src/components/editor/inspector/DesignPanel.jsx';
import { IconButton } from '../packages/react/src/components/ui/Primitives.jsx';
import SoonTag from '../packages/react/src/components/ui/SoonTag.jsx';
import SettingsView from '../apps/playground/src/components/views/SettingsView.jsx';
import mainCss from '../packages/react/src/styles/main.css?raw';
import {
  expectAccentRing,
  injectChromeSheets,
  legacyReset,
  renderChrome,
  stripRules,
  tokenColor,
} from './helpers/chromeCss.js';

let legacySheet;
beforeAll(() => { legacySheet = injectChromeSheets(); });
beforeEach(() => { stripRules(legacySheet.sheet, legacyReset, 4); });
afterEach(() => {
  cleanup();
  legacySheet.replaceChildren(mainCss);
});

describe('C6a chrome', () => {
  it.each([['compact', '28px'], ['default', '32px'], ['cozy', '36px']])('keeps pane-header height and pane-section padding at %s density', (density, height) => {
    const { container } = renderChrome(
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
    const { container } = renderChrome(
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
    const user = userEvent.setup();
    const { container } = renderChrome(
      <div style={{ width: 900 }}>
        <div className="topbar">
          <LayoutMenu current="cover" onPick={vi.fn()} />
          <ThemeMenu current="indigo" onPick={vi.fn()} />
          <ShapeMenu tool="select" setTool={vi.fn()} onPick={vi.fn()} />
          <IconButton name="plus" title="Live icon" />
          <IconButton name="plus" title="Disabled icon" disabled />
          <IconButton name="outline" title="Outline view" soon />
          <SoonTag />
        </div>
        <div style={{ display: 'flex' }}>
          <div style={{ width: 210, height: 400, display: 'flex' }}>
            <ThumbsPane
              flat={SAMPLE_DECK.slides.slice(0, 2).map(s => ({ ...s, sectionName: 'Main' }))}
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

    // Toolbar triggers: control-reset + cursor/padding/height + focus-ring-inset + tb-select-value + .select .chev
    const layoutTrigger = container.querySelector('button.select');
    const layoutStyle = getComputedStyle(layoutTrigger);
    expect(layoutStyle.appearance).toBe('none');
    expect(layoutStyle.backgroundColor).toBe('rgba(0, 0, 0, 0)');
    expect(layoutStyle.cursor).toBe('pointer');
    expect(layoutStyle.padding).toBe('0px 6px');
    expect(layoutStyle.height).toBe('26px');

    await user.tab();
    expect(document.activeElement).toBe(layoutTrigger);
    await expect.poll(() => layoutStyle.outlineColor).toBe(tokenColor(layoutTrigger, '--accent'));
    expectAccentRing(layoutTrigger, '-2px');
    await user.tab();
    const themeTrigger = document.activeElement;
    expect(themeTrigger.classList.contains('select')).toBe(true);
    const themeStyle = getComputedStyle(themeTrigger);
    expect(themeStyle.appearance).toBe('none');
    expect(themeStyle.backgroundColor).toBe('rgba(0, 0, 0, 0)');
    expect(themeStyle.borderTopWidth).toBe('1px');
    expect(themeStyle.borderTopColor).toBe('rgba(0, 0, 0, 0)');
    expect(themeStyle.cursor).toBe('pointer');
    expect(themeStyle.padding).toBe('0px 6px');
    expect(themeStyle.height).toBe('26px');
    expect(themeStyle.outlineStyle).toBe('solid');
    expect(themeStyle.outlineWidth).toBe('2px');
    expect(themeStyle.outlineOffset).toBe('-2px');
    expect(getComputedStyle(themeTrigger.querySelector('.tb-select-value')).fontWeight).toBe('550');
    expect(getComputedStyle(themeTrigger.querySelector('.chev')).color).toBe(tokenColor(themeTrigger, '--ink-3'));

    // Shape trigger (outset 2px focus-ring + cursor/padding via iconbtn + width via shape-trigger)
    await user.tab();
    const shapeTrigger = document.activeElement;
    expect(shapeTrigger.classList.contains('shape-trigger')).toBe(true);
    const shapeStyle = getComputedStyle(shapeTrigger);
    expect(shapeStyle.width).toBe('30px');
    expect(shapeStyle.cursor).toBe('pointer');
    expect(shapeStyle.padding).toBe('0px');
    expectAccentRing(shapeTrigger);

    // SoonTag & IconButton soon vs live IconButton hover
    const disabledBtn = screen.getByRole('button', { name: 'Disabled icon' });
    expect(getComputedStyle(disabledBtn).pointerEvents).toBe('none');
    const liveBtn = screen.getByRole('button', { name: 'Live icon' });
    expect(getComputedStyle(liveBtn).backgroundColor).toBe('rgba(0, 0, 0, 0)');
    expect(getComputedStyle(liveBtn).padding).toBe('0px');
    expect(getComputedStyle(liveBtn).cursor).toBe('pointer');
    await user.hover(liveBtn);
    expect(liveBtn.matches(':hover')).toBe(true);
    await expect.poll(() => getComputedStyle(liveBtn).backgroundColor).toBe(tokenColor(liveBtn, '--sc-accent'));
    const soonBtn = screen.getAllByRole('button', { name: /Outline view/ })[0];
    expect(soonBtn.classList.contains('is-soon')).toBe(true);
    expect(getComputedStyle(soonBtn).opacity).toBe('0.55');
    expect(getComputedStyle(soonBtn).cursor).toBe('default');
    await user.hover(soonBtn);
    expect(soonBtn.matches(':hover')).toBe(true);
    await expect.poll(() => getComputedStyle(soonBtn).backgroundColor).toBe('rgba(0, 0, 0, 0)');
    const soonTag = container.querySelector('.soon-tag');
    expect(getComputedStyle(soonTag).textTransform).toBe('uppercase');

    // Thumbs: resting reset from control-reset (bg transparent, border 0) + active/comments + thumb focus-visible
    const restingThumb = container.querySelector('.thumb:not(.active)');
    const restingThumbStyle = getComputedStyle(restingThumb);
    expect(restingThumbStyle.backgroundColor).toBe('rgba(0, 0, 0, 0)');
    expect(restingThumbStyle.borderTopWidth).toBe('0px');
    const activeThumb = container.querySelector('.thumb.active');
    expect(getComputedStyle(activeThumb).backgroundColor).toBe(tokenColor(activeThumb, '--accent-wash'));
    expect(getComputedStyle(activeThumb.querySelector('.thumb-num')).color).toBe(tokenColor(activeThumb, '--accent'));
    const badge = container.querySelector('.thumb-comments');
    expect(badge?.textContent).toBe('1');
    const badgeStyle = getComputedStyle(badge);
    expect(badgeStyle.position).toBe('absolute');
    expect(badgeStyle.top).toBe('2px');
    expect(badgeStyle.right).toBe('2px');
    expect(badgeStyle.color).toBe(tokenColor(badge, '--warn'));
    expect(badgeStyle.backgroundColor).toBe(tokenColor(badge, '--bg'));
    expect(badgeStyle.borderTopWidth).toBe('1px');
    expect(badgeStyle.borderTopColor).toBe(tokenColor(badge, '--line'));
    const focusables = [...container.querySelectorAll('button:not([disabled])')].filter(b => b.tabIndex >= 0);
    focusables[focusables.indexOf(activeThumb) - 1].focus();
    await user.tab();
    expect(document.activeElement).toBe(activeThumb);
    expectAccentRing(activeThumb);

    // ThumbsPane V1: section disclosure toggle, New section button, and section rename input
    const thumbsEl = container.querySelector('.thumbs');
    const thumbsFont = getComputedStyle(thumbsEl).fontFamily;
    const secToggle = container.querySelector('button[data-section-id="s1"]');
    const secToggleStyle = getComputedStyle(secToggle);
    expect(secToggleStyle.backgroundColor).toBe('rgba(0, 0, 0, 0)');
    expect(secToggleStyle.borderTopWidth).toBe('0px');
    expect(secToggleStyle.fontFamily).toBe(thumbsFont);
    expect(secToggleStyle.padding).toBe('0px 4px');
    expect(secToggleStyle.cursor).toBe('pointer');
    focusables[focusables.indexOf(secToggle) - 1].focus();
    await user.tab();
    expect(document.activeElement).toBe(secToggle);
    expect(secToggleStyle.outlineStyle).toBe('solid');
    expect(secToggleStyle.outlineWidth).toBe('2px');
    expect(secToggleStyle.outlineOffset).toBe('-2px');
    expect(secToggleStyle.outlineColor).toBe(tokenColor(secToggle, '--accent'));

    const newSecBtn = screen.getByRole('button', { name: 'New section' });
    const newSecStyle = getComputedStyle(newSecBtn);
    expect(newSecStyle.backgroundColor).toBe('rgba(0, 0, 0, 0)');
    expect(newSecStyle.borderTopWidth).toBe('0px');
    expect(newSecStyle.fontFamily).toBe(thumbsFont);
    expect(newSecStyle.padding).toBe('8px 6px');
    expect(newSecStyle.cursor).toBe('pointer');
    focusables[focusables.indexOf(newSecBtn) - 1].focus();
    await user.tab();
    expect(document.activeElement).toBe(newSecBtn);
    expect(newSecStyle.outlineStyle).toBe('solid');
    expect(newSecStyle.outlineWidth).toBe('2px');
    expect(newSecStyle.outlineOffset).toBe('-2px');
    expect(newSecStyle.outlineColor).toBe(tokenColor(newSecBtn, '--accent'));

    await user.click(screen.getByRole('button', { name: 'Rename: Main' }));
    const renameInput = container.querySelector('input.deck-rename');
    const renameStyle = getComputedStyle(renameInput);
    expect(renameStyle.appearance).toBe('none');
    expect(renameStyle.backgroundColor).toBe(tokenColor(renameInput, '--bg'));
    expect(renameStyle.borderTopWidth).toBe('1px');
    expect(renameStyle.borderTopColor).toBe(tokenColor(renameInput, '--accent'));
    expect(renameStyle.fontFamily).toBe(thumbsFont);
    expect(renameStyle.fontSize).toBe('10px');
    expect(renameStyle.padding).toBe('2px 4px');
    expect(renameStyle.cursor).toBe('text');
    expect(document.activeElement).toBe(renameInput);
    expectAccentRing(renameInput);
    await user.keyboard('{Escape}');

    // LayoutGrid inside DesignPanel (inset -2px focus-ring-inset)
    const layoutGrid = container.querySelector('.layout-grid');
    expect(getComputedStyle(layoutGrid).gridTemplateColumns.split(' ')).toHaveLength(3);
    expect(getComputedStyle(layoutGrid).gap).toBe('5px');
    const activeOpt = container.querySelector('.layout-opt.on');
    expect(getComputedStyle(activeOpt).color).toBe(tokenColor(activeOpt, '--accent'));
    const firstOpt = container.querySelector('.rightpane .layout-opt');
    const optStyle = getComputedStyle(firstOpt);
    expect(optStyle.fontFamily).toBe(getComputedStyle(layoutGrid).fontFamily);
    expect(optStyle.cursor).toBe('pointer');
    expect(optStyle.padding).toBe('11px 4px 8px');
    expect(parseFloat(optStyle.height)).toBeGreaterThan(40);
    newSecBtn.focus();
    await user.tab();
    expect(document.activeElement).toBe(firstOpt);
    expect(getComputedStyle(firstOpt).outlineStyle).toBe('solid');
    expect(getComputedStyle(firstOpt).outlineWidth).toBe('2px');
    expect(getComputedStyle(firstOpt).outlineOffset).toBe('-2px');

    // DesignPanel Select .chev stays --ink-4 (not overridden by .select .chev)
    const designChev = container.querySelector('.tokens-row .chev');
    expect(getComputedStyle(designChev).color).toBe(tokenColor(designChev, '--ink-4'));

    // D1: .lib-chip keeps :where(.control-reset), beats it for border/bg via @utility lib-chip, and gains 2px focus-ring
    const libRail = container.querySelector('.lib-rail');
    expect(getComputedStyle(libRail).gridTemplateColumns.split(' ')).toHaveLength(4);
    const chip = container.querySelector('.lib-chip');
    expect(getComputedStyle(chip).padding).toBe('0px');
    expect(getComputedStyle(chip).appearance).toBe('none');
    expect(getComputedStyle(chip).cursor).toBe('pointer');
    expect(getComputedStyle(chip).borderTopWidth).toBe('1px');
    expect(getComputedStyle(chip).backgroundColor).toBe(tokenColor(chip, '--bg'));
    const selectEl = container.querySelector('.tokens-row select');
    selectEl.focus();
    await user.tab();
    expect(document.activeElement).toBe(chip);
    expectAccentRing(chip);
  });

  it('keeps SettingsView .chev tint and key-reveal focus ring without base rules', async () => {
    const user = userEvent.setup();
    const { container } = renderChrome(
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
    const routingSelect = container.querySelector('.select.routing-select');
    expect(getComputedStyle(routingSelect).cursor).toBe('auto');
    expect(getComputedStyle(routingSelect.querySelector('.chev')).cursor).toBe('auto');
    const keyReveal = container.querySelector('button.iconbtn[style*="20px"]');
    const keyStyle = getComputedStyle(keyReveal);
    expect(keyStyle.appearance).toBe('none');
    expect(keyStyle.backgroundColor).toBe('rgba(0, 0, 0, 0)');
    expect(keyStyle.cursor).toBe('pointer');
    expect(keyStyle.padding).toBe('0px');
    expect(keyStyle.height).toBe('20px');
    const keyInput = keyReveal.parentElement.querySelector('input');
    keyInput.focus();
    await user.tab();
    expect(document.activeElement).toBe(keyReveal);
    expectAccentRing(keyReveal);
    await user.click(screen.getByRole('button', { name: /General/i }));
    const disabledLangSelect = container.querySelector('.select.is-soon');
    expect(getComputedStyle(disabledLangSelect).cursor).toBe('auto');
    expect(getComputedStyle(disabledLangSelect.querySelector('.chev')).cursor).toBe('auto');
  });
});
