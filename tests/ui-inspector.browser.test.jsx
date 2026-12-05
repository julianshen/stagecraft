// Inspector surfaces in a real browser (UI-SHADCN PR-4).
//
// The headline case is the dark-mode chip bug: the Design panel's H1 token chip hard-coded
// `color: 'white'` over `var(--ink)`, which is near-white in the dark theme — white on white. A jsdom
// test cannot see it (no cascade, no var() resolution), so this is a Chromium test on computed styles.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import mainCss from '../packages/react/src/styles/main.css?raw';
import slidesCss from '../packages/react/src/styles/slides.css?raw';
import { expectAccentRing, injectChromeSheets, tokenColor } from './helpers/chromeCss.js';
import DesignPanel from '../packages/react/src/components/editor/inspector/DesignPanel.jsx';
import InspectorBody from '../packages/react/src/components/editor/inspector/InspectorBody.jsx';
import PropsPanel from '../packages/react/src/components/editor/inspector/PropsPanel.jsx';
import NumberCell from '../packages/react/src/components/editor/inspector/NumberCell.jsx';
import RoadmapLanesEditor from '../packages/react/src/components/editor/inspector/RoadmapLanesEditor.jsx';
import FormatToolbar from '../packages/react/src/components/editor/FormatToolbar.jsx';
import TopBar from '../apps/playground/src/components/TopBar.jsx';
import SettingsView from '../apps/playground/src/components/views/SettingsView.jsx';
import TweaksPanel, { TWEAK_DEFAULTS } from '../apps/playground/src/components/TweaksPanel.jsx';

let legacySheet;
beforeAll(() => {
  legacySheet = injectChromeSheets();
  const slidesStyle = document.createElement('style');
  slidesStyle.textContent = slidesCss;
  document.head.append(slidesStyle);
});

afterEach(() => {
  cleanup();
  legacySheet.textContent = mainCss;
});

const panel = (theme) => {
  const { container } = render(
    <div className="stagecraft-editor" data-theme={theme}>
      <aside className="rightpane">
        <DesignPanel deck={{ theme: 'indigo' }} onChangeTheme={() => {}} onAddComponent={() => {}} onChangeHeadingScale={() => {}} />
      </aside>
    </div>,
  );
  return container;
};

const chip = container => [...container.querySelectorAll('.tokens-row .swatch-s')].find(node => node.textContent === 'Aa');
const tokens = (a, b) => a.trim() === b.trim();

describe.each(['light', 'dark'])('inspector tokens in the %s theme', theme => {
  it('paints the H1 chip on its own surface, not white-on-white', () => {
    const container = panel(theme);
    const node = chip(container);
    expect(node).toBeTruthy();
    const style = getComputedStyle(node);
    expect(style.color, 'chip text must differ from its background').not.toBe(style.backgroundColor);
    // The chip is an inverted token pair: background = ink, text = background.
    const root = getComputedStyle(container.querySelector('.stagecraft-editor'));
    expect(tokens(style.backgroundColor, root.getPropertyValue('--ink'))).toBe(true);
    expect(tokens(style.color, root.getPropertyValue('--bg'))).toBe(true);
  });

  it('uses the token layer for the swatches and the selected theme', () => {
    const container = panel(theme);
    const swatches = [...container.querySelectorAll('.swatch')];
    expect(swatches.length).toBeGreaterThan(3);
    const selected = swatches.find(node => node.className.includes('active'));
    expect(selected).toBeTruthy();
    // Selection is a ring, not a colour swap: the swatch keeps its theme colour.
    const style = getComputedStyle(selected);
    expect(style.outlineStyle).toBe('solid');
    expect(parseFloat(style.outlineWidth)).toBeGreaterThanOrEqual(1);
  });
});

describe('inspector layout geometry (review V1/V2)', () => {
  const LABELS = { design: 'Design', props: 'Properties', data: 'Data', notes: 'Notes', anim: 'Animate' };

  const inspector = () => {
    const { container } = render(
      <div className="stagecraft-editor" data-theme="light" style={{ width: 288 }}>
        <aside className="rightpane" style={{ width: 288 }}>
          <InspectorBody
            labels={LABELS}
            tab="design"
            setTab={() => {}}
            selection={null}
            setSelection={() => {}}
            count={0}
            slide={null}
            deck={{ theme: 'indigo' }}
          />
        </aside>
      </div>,
    );
    return container;
  };

  it('fits all five tabs inside the default 288px inspector width', () => {
    const container = inspector();
    const strip = container.querySelector('.inspector-tabs');
    const stripBox = strip.getBoundingClientRect();
    expect(strip.scrollWidth, 'the strip must not overflow').toBeLessThanOrEqual(Math.ceil(stripBox.width));
    for (const tab of strip.querySelectorAll('button')) {
      const box = tab.getBoundingClientRect();
      expect(box.right, `${tab.textContent} is clipped`).toBeLessThanOrEqual(stripBox.right + 0.5);
      expect(box.width).toBeGreaterThan(20);
    }
  });

  it('gives every panel the same content inset as the tab strip', () => {
    const container = inspector();
    const pane = container.querySelector('.rightpane').getBoundingClientRect();
    const tabBox = container.querySelector('.inspector-tabs button').getBoundingClientRect();
    const tabInset = tabBox.left - pane.left;
    // The body owns the inset (one rule, so a panel cannot end up flush against the edge).
    const body = container.querySelector('.inspector-body');
    const bodyStyle = getComputedStyle(body);
    expect(bodyStyle.paddingLeft).toBe('12px');
    expect(bodyStyle.paddingRight).toBe('12px');
    expect(Math.abs(parseFloat(bodyStyle.paddingLeft) - tabInset)).toBeLessThanOrEqual(8);
    // Sections do not add their own horizontal padding on top of it.
    for (const section of body.querySelectorAll('.pane-section')) {
      expect(getComputedStyle(section).paddingLeft).toBe('0px');
    }
  });

  it('scales InputGroup, Seg, and cell-input heights across density tokens and draws inspector focus rings', async () => {
    const user = userEvent.setup();
    const mountProps = (density = 'default') => render(
      <div className="stagecraft-editor" data-theme="light" data-density={density} style={{ width: 288 }}>
        <aside className="rightpane" style={{ width: 288 }}>
          <PropsPanel
            selected={{ id: 't1', type: 'text', x: 10, y: 20, w: 100, h: 40, content: 'Hello', fontSize: 16 }}
            setSelected={() => {}}
            count={1}
          />
          <NumberCell value={42} onCommit={() => {}} title="Metric" />
        </aside>
      </div>,
    ).container;
    const expected = [
      ['compact', 22, 20],
      ['default', 26, 24],
      ['cozy', 30, 26],
    ];
    for (const [density, ctrlH, ctrlHSm] of expected) {
      const container = mountProps(density);
      expect(parseFloat(getComputedStyle(container.querySelector('.input-group')).height)).toBe(ctrlH);
      expect(parseFloat(getComputedStyle(container.querySelector('.seg')).height)).toBe(ctrlH);
      expect(parseFloat(getComputedStyle(container.querySelector('.cell-input')).height)).toBe(ctrlHSm);
      cleanup();
    }

    const container = mountProps('default');
    const accentColor = tokenColor(container.querySelector('.stagecraft-editor'), '--accent');

    const fieldRow = container.querySelector('.field-row');
    expect(getComputedStyle(fieldRow).gridTemplateColumns.split(' ')[0]).toBe('60px');
    const doubleInput = container.querySelector('.double-input');
    expect(getComputedStyle(doubleInput).gridTemplateColumns.split(' ')).toHaveLength(2);

    const select = container.querySelector('.select-field-control');
    expect(getComputedStyle(select).appearance).toBe('none');
    expect(getComputedStyle(container.querySelector('.select-field .chev')).pointerEvents).toBe('none');

    const activeSeg = container.querySelector('.seg button.active');
    expect(getComputedStyle(activeSeg).boxShadow).not.toBe('none');

    const textarea = container.querySelector('.inspector-textarea');
    await user.click(textarea);
    expect(getComputedStyle(textarea).borderTopColor).toBe(accentColor);
    expect(getComputedStyle(textarea).boxShadow).toContain('0px 0px 0px 2px');

    const cell = container.querySelector('.cell-input');
    await user.click(cell);
    expect(getComputedStyle(cell).paddingTop).toBe('0px');
    expect(getComputedStyle(cell).borderTopColor).toBe(accentColor);
    expect(getComputedStyle(cell).boxShadow).toContain('0px 0px 0px 2px');
  });

  it('renders FormatToolbar .seg with flex, 1px border/padding, active shadow, and structural button width', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <div className="stagecraft-editor" data-theme="light">
        <div data-fmt-key="title" contentEditable suppressContentEditableWarning style={{ fontSize: 24 }}>
          Editable heading
        </div>
        <FormatToolbar currentSlide={{ fmt: { title: { bold: true } } }} onFormat={() => {}} />
      </div>,
    );
    await user.click(container.querySelector('[data-fmt-key="title"]'));

    const toolbar = container.querySelector('.format-toolbar');
    expect(toolbar).toBeTruthy();
    const seg = toolbar.querySelector('.seg');
    expect(seg).toBeTruthy();
    const segStyle = getComputedStyle(seg);
    expect(segStyle.display).toBe('flex');
    expect(segStyle.borderTopWidth).toBe('1px');
    expect(segStyle.paddingTop).toBe('1px');
    const segBtnWidth = parseFloat(getComputedStyle(toolbar).getPropertyValue('--ctrl-h-sm'));
    expect(seg.querySelector('button').getBoundingClientRect().width).toBe(segBtnWidth);
    expect(getComputedStyle(seg.querySelector('button.active')).boxShadow).not.toBe('none');
    expect(toolbar.getBoundingClientRect().width).toBeGreaterThanOrEqual(200);
  });

  it('keeps RoadmapLanesEditor select font-family matching UA select default (K8)', () => {
    const { container } = render(
      <div className="stagecraft-editor" data-theme="light">
        <select aria-label="UA baseline" />
        <RoadmapLanesEditor
          slide={{ layout: 'roadmap', lanes: [{ name: 'Core', items: [{ lbl: 'Alpha', state: 'done', when: 'Q1' }] }] }}
          onApply={() => {}}
        />
      </div>,
    );
    const uaSelect = container.querySelector('select[aria-label="UA baseline"]');
    const stateSelect = container.querySelector('select[title="State"]');
    expect(getComputedStyle(stateSelect).fontFamily).toBe(getComputedStyle(uaSelect).fontFamily);
    expect(getComputedStyle(stateSelect).appearance).toBe(getComputedStyle(uaSelect).appearance);
  });

  it('paints focused TopBar Files search with panel fill, accent border, and 2px accent outline', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <div className="stagecraft-editor" data-theme="light">
        <TopBar
          view="home"
          setView={() => {}}
          searchQuery=""
          onSearchChange={() => {}}
          theme="light"
          onToggleTheme={() => {}}
        />
      </div>,
    );
    const root = container.querySelector('.stagecraft-editor');
    const rootStyle = getComputedStyle(root);

    const group = container.querySelector('.topbar-title .input-group');
    const input = group.querySelector('input');
    await user.click(input);

    const style = getComputedStyle(group);
    expect(style.backgroundColor).toBe(tokenColor(group, '--panel'));
    expect(style.borderTopColor).toBe(tokenColor(group, '--accent'));
    expect(style.outlineStyle).toBe('solid');
    expect(style.outlineWidth).toBe('2px');
    expect(style.outlineColor).toBe(tokenColor(group, '--accent'));
    expect(rootStyle.getPropertyValue('--panel').trim()).not.toBe('');
  });

  it('keeps inner input reset, appearance, :focus wash, and single >=2px focus ring on all C4 controls without legacy resets or focus list (K9)', async () => {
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

    const user = userEvent.setup();
    const { container } = render(
      <div className="stagecraft-editor" data-theme="light" style={{ width: 288 }}>
        <input aria-label="UA text baseline" />
        <input type="number" aria-label="UA number baseline" />
        <aside className="rightpane" style={{ width: 288 }}>
          <PropsPanel
            selected={{ id: 't1', type: 'text', x: 10, y: 20, w: 100, h: 40, content: 'Hello', fontSize: 16 }}
            setSelected={() => {}}
            count={1}
          />
          <NumberCell value={42} onCommit={() => {}} title="Metric" />
        </aside>
        <div data-fmt-key="title" contentEditable suppressContentEditableWarning style={{ fontSize: 24 }}>
          Editable heading
        </div>
        <FormatToolbar currentSlide={{ fmt: { title: { bold: true } } }} onFormat={() => {}} />
      </div>,
    );

    await user.click(container.querySelector('[data-fmt-key="title"]'));
    const fmtBtn = container.querySelector('.format-toolbar .seg button');
    expect(fmtBtn).toBeTruthy();

    const rawInput = container.querySelector('.input-group input');
    const rawGroup = rawInput.closest('.input-group');
    const cell = container.querySelector('.cell-input');
    const textarea = container.querySelector('.inspector-textarea');
    const select = container.querySelector('.select-field-control');
    const selectGroup = select.closest('.select-field');
    const segBtn = container.querySelector('.rightpane .seg button');

    await user.keyboard('{Tab}');

    const uaText = container.querySelector('input[aria-label="UA text baseline"]');
    const uaNumber = container.querySelector('input[aria-label="UA number baseline"]');

    // 1. InputGroup raw input: transparent/border-0, UA appearance + single >=2px ring on .input-group
    rawInput.focus();
    const rawInputStyle = getComputedStyle(rawInput);
    expect(rawInputStyle.borderTopWidth).toBe('0px');
    expect(rawInputStyle.backgroundColor).toBe('rgba(0, 0, 0, 0)');
    expect(rawInputStyle.outlineStyle).toBe('none');
    expect(rawInputStyle.appearance).toBe(getComputedStyle(uaText).appearance);
    const rawGroupStyle = getComputedStyle(rawGroup);
    expect(rawGroupStyle.outlineStyle).toBe('solid');
    expect(parseFloat(rawGroupStyle.outlineWidth)).toBeGreaterThanOrEqual(2);
    expect(rawGroupStyle.outlineColor).toBe(tokenColor(rawGroup, '--accent'));

    // 2. Data cell: single >=2px outset accent ring + border + wash + UA appearance
    cell.focus();
    expectAccentRing(cell);
    expect(getComputedStyle(cell).borderTopColor).toBe(tokenColor(cell, '--accent'));
    expect(getComputedStyle(cell).boxShadow).toBe(`${tokenColor(cell, '--sc-accent-wash')} 0px 0px 0px 2px`);
    expect(getComputedStyle(cell).appearance).toBe(getComputedStyle(uaNumber).appearance);

    // 3. Inspector textarea: single >=2px outset accent ring + border + wash
    textarea.focus();
    expectAccentRing(textarea);
    expect(getComputedStyle(textarea).borderTopColor).toBe(tokenColor(textarea, '--accent'));
    expect(getComputedStyle(textarea).boxShadow).toBe(`${tokenColor(textarea, '--sc-accent-wash')} 0px 0px 0px 2px`);

    // 4. Select: single >=2px ring on .select-field, none on inner <select>
    select.focus();
    expect(getComputedStyle(select).outlineStyle).toBe('none');
    const selectGroupStyle = getComputedStyle(selectGroup);
    expect(selectGroupStyle.outlineStyle).toBe('solid');
    expect(parseFloat(selectGroupStyle.outlineWidth)).toBeGreaterThanOrEqual(2);
    expect(selectGroupStyle.outlineColor).toBe(tokenColor(selectGroup, '--accent'));

    // 5. Seg button (inactive): reset + single >=2px outset accent ring
    const inactiveSegBtn = container.querySelector('.rightpane .seg button:not(.active)');
    inactiveSegBtn.focus();
    const segBtnStyle = getComputedStyle(inactiveSegBtn);
    expect(segBtnStyle.borderTopWidth).toBe('0px');
    expect(segBtnStyle.backgroundColor).toBe('rgba(0, 0, 0, 0)');
    expect(segBtnStyle.fontFamily).toBe(getComputedStyle(inactiveSegBtn.parentElement).fontFamily);
    expect(segBtnStyle.fontSize).toBe('12px');
    expectAccentRing(inactiveSegBtn);

    // 6. FormatToolbar button (inactive): reset + single >=2px outset accent ring
    const inactiveFmtBtn = container.querySelector('.format-toolbar .seg button:not(.active)');
    inactiveFmtBtn.focus();
    const fmtBtnStyle = getComputedStyle(inactiveFmtBtn);
    expect(fmtBtnStyle.borderTopWidth).toBe('0px');
    expect(fmtBtnStyle.backgroundColor).toBe('rgba(0, 0, 0, 0)');
    expect(fmtBtnStyle.fontFamily).toBe(getComputedStyle(inactiveFmtBtn.parentElement).fontFamily);
    expect(fmtBtnStyle.fontSize).toBe('12px');
    expectAccentRing(inactiveFmtBtn);
  });

  it('keeps Seg label fallback titles in Settings while omitting them on Tweaks Density (P3)', async () => {
    const user = userEvent.setup();
    const settingsRender = render(
      <div className="stagecraft-editor" data-theme="light">
        <SettingsView
          settings={{ provider: 'anthropic', model: 'claude-sonnet-4-6' }}
          onSaveSettings={() => {}}
          tw={TWEAK_DEFAULTS}
          setTw={() => {}}
          onClose={() => {}}
        />
      </div>,
    );
    await user.click(settingsRender.getByRole('button', { name: 'General' }));
    const talkTarget = settingsRender.getByLabelText('Talk target (minutes)');
    const uaNum = document.createElement('input');
    uaNum.type = 'number';
    settingsRender.container.querySelector('.stagecraft-editor').append(uaNum);
    expect(getComputedStyle(talkTarget).appearance).toBe(getComputedStyle(uaNum).appearance);
    uaNum.remove();
    await user.click(settingsRender.getByRole('button', { name: 'Appearance' }));
    const settingsCompact = settingsRender.getByRole('button', { name: 'Compact' });
    expect(settingsCompact.getAttribute('title')).toBe('Compact');
    cleanup();

    const tweaksRender = render(
      <div className="stagecraft-editor" data-theme="light">
        <TweaksPanel state={TWEAK_DEFAULTS} setState={() => {}} />
      </div>,
    );
    window.postMessage({ type: '__activate_edit_mode' }, '*');
    const xsBtn = await tweaksRender.findByRole('button', { name: 'XS' });
    expect(xsBtn.hasAttribute('title')).toBe(false);
    expect(tweaksRender.getByRole('button', { name: '3-col' }).getAttribute('title')).toBe('Thumbs + inspector');
  });
});
