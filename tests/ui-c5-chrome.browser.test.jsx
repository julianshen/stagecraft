import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { SAMPLE_DECK } from '@stagecraft/core/data/deck.js';
import TweaksPanel, { TWEAK_DEFAULTS } from '../apps/playground/src/components/TweaksPanel.jsx';
import TemplatePicker from '../apps/playground/src/components/modals/TemplatePicker.jsx';
import ExportModal from '../apps/playground/src/components/modals/ExportModal.jsx';
import { AiDeckModal } from '../apps/playground/src/components/modals/AiDeckModal.jsx';
import Toaster from '../packages/react/src/components/ui/Toaster.jsx';
import mainCss from '../packages/react/src/styles/main.css?raw';
import { expectAccentRing, injectChromeSheets, tokenColor, withoutLegacyReset } from './helpers/chromeCss.js';

const draftOutline = vi.hoisted(() => vi.fn());
vi.mock('../apps/playground/src/lib/aiDeck.js', () => ({ draftOutline, buildDeck: vi.fn() }));

let legacySheet;
beforeAll(() => { legacySheet = injectChromeSheets(); });
afterEach(() => {
  cleanup();
  legacySheet.textContent = mainCss;
  draftOutline.mockReset();
});

function stripLegacyControlStyles() {
  legacySheet.textContent = mainCss
    .replace(/^  textarea,\n/gm, '')
    .replace(/^\.stagecraft-editor button \{[^}]*\}\n/m, '')
    .replace(/^\.stagecraft-editor input,\n\.stagecraft-editor textarea \{[^}]*\}\n/m, '')
    .replace(/^\.stagecraft-editor \*,\n\.stagecraft-editor \*::before,\n\.stagecraft-editor \*::after \{[^}]*\}\n/m, '');
}

function expectControlStyle(element, fontSize) {
  const style = getComputedStyle(element);
  expect(style.boxSizing).toBe('border-box');
  expect(style.fontSize).toBe(fontSize);
  expect(style.fontFamily).toBe(getComputedStyle(element.parentElement).fontFamily);
  return style;
}

function mount(child, { density = 'default', theme = 'light' } = {}) {
  return render(<div className="stagecraft-editor" data-theme={theme} data-density={density}>{child}</div>);
}

describe('C5 chrome', () => {
  it.each([['compact', '22px'], ['default', '26px'], ['cozy', '30px']])('keeps template category height at %s density', (density, height) => {
    mount(<TemplatePicker onClose={() => {}}/>, { density });
    expect(getComputedStyle(screen.getByRole('button', { name: 'All', exact: true })).height).toBe(height);
  });

  it('keeps the template category ring without the legacy chip focus entry', async () => {
    const focusRule = [...legacySheet.sheet.cssRules].find(rule =>
      rule.selectorText?.startsWith('.stagecraft-editor :is(') &&
      rule.selectorText.endsWith('):focus-visible'),
    );
    expect(focusRule?.selectorText).toBeDefined();
    expect(focusRule.selectorText).not.toMatch(/[(,]\s*\.chip\s*[,)]/);
    stripLegacyControlStyles();
    mount(<TemplatePicker onClose={() => {}}/>);
    await userEvent.keyboard('{Tab}');
    const chip = screen.getByRole('button', { name: 'All', exact: true });
    chip.focus();
    expectAccentRing(chip);
    const chipStyle = expectControlStyle(chip, '12px');
    expect(chipStyle.padding).toBe('0px 12px');
    expect(chip.getBoundingClientRect().height).toBe(26);
    const editor = chip.closest('.stagecraft-editor');
    const grid = editor.querySelector('.tmpl-grid');
    expect(getComputedStyle(grid).gridTemplateColumns.split(' ')).toHaveLength(3);
    expect(getComputedStyle(grid).columnGap).toBe('14px');

    const basic = screen.getByRole('button', { name: 'Basic', exact: true });
    await act(async () => { await userEvent.click(basic); });
    expect(getComputedStyle(basic).backgroundColor).toBe(tokenColor(basic, '--ink'));
    expect(getComputedStyle(basic).color).toBe(tokenColor(basic, '--bg'));
  });

  it('preserves export options and separates disabled hover from enabled hover', async () => {
    stripLegacyControlStyles();
    mount(<ExportModal deck={SAMPLE_DECK} onClose={() => {}}/>);
    const selected = screen.getByRole('radio', { name: /PowerPoint/ });
    const disabled = screen.getByRole('radio', { name: /Keynote/ });
    const pdf = screen.getByRole('radio', { name: /^PDF/ });
    const subtitle = screen.getByText('Editable, preserves type & shapes');
    expect(getComputedStyle(subtitle).color).toBe(tokenColor(subtitle, '--ink-2'));
    const optionsLabel = screen.getByText('Options', { exact: true });
    expect(getComputedStyle(optionsLabel).color).toBe(tokenColor(optionsLabel, '--ink-2'));
    expect(getComputedStyle(selected).gridTemplateColumns.split(' ')[0]).toBe('40px');
    await userEvent.hover(disabled);
    expect(getComputedStyle(disabled).cursor).toBe('default');
    expect(getComputedStyle(disabled).borderColor).toBe(tokenColor(disabled, '--line'));
    await userEvent.hover(pdf);
    const hoverBorder = tokenColor(pdf, '--line-2');
    await waitFor(() => expect(getComputedStyle(pdf).borderColor).toBe(hoverBorder));
    await userEvent.keyboard('{Tab}');
    selected.focus();
    expectAccentRing(selected);
    const exportStyle = expectControlStyle(selected, '13px');
    expect(exportStyle.padding).toBe('14px');
    expect(exportStyle.transitionProperty).toBe('border-color');
    expect(exportStyle.transitionDuration).toBe('0.12s');
    expect(exportStyle.transitionTimingFunction).toBe('ease');
    expect(exportStyle.borderTopWidth).toBe('1px');
    expect(selected.firstElementChild.getBoundingClientRect().width).toBe(40);
    // The percentage radius preserves the radio's antialiasing at fractional zoom.
    expect(getComputedStyle(selected.lastElementChild).borderRadius).toBe('50%');
    expect(getComputedStyle(selected.lastElementChild, '::after').borderRadius).toBe('50%');
  });

  it('keeps the native export range controls and their outset keyboard rings without the legacy rules', async () => {
    await withoutLegacyReset(legacySheet, async () => {
      mount(<ExportModal deck={SAMPLE_DECK} onClose={() => {}}/>);
      await userEvent.keyboard('{Tab}');
      for (const name of ['Range from', 'Range to']) {
        const range = screen.getByRole('spinbutton', { name });
        range.focus();
        const style = expectControlStyle(range, '12px');
        expect(style.appearance).toBe('auto');
        expect(style.paddingInline).toBe('8px');
        await expect.poll(() => style.outlineColor).toBe(tokenColor(range, '--accent'));
        expectAccentRing(range);
      }
    });
  });

  it('preserves Tweaks placement and dividers when edit mode opens', async () => {
    mount(<TweaksPanel state={TWEAK_DEFAULTS} setState={() => {}}/>);
    window.postMessage({ type: '__activate_edit_mode' }, '*');
    const heading = await screen.findByRole('heading', { name: 'Tweaks' });
    const style = getComputedStyle(heading.parentElement);
    expect(style.position).toBe('fixed');
    expect(style.width).toBe('260px');
    expect(style.bottom).toBe('16px');
    expect(getComputedStyle(heading).color).toBe(tokenColor(heading, '--ink-2'));
    expect(getComputedStyle(screen.getByText('Theme', { exact: true }).parentElement).borderBottomStyle).toBe('dashed');
    expect(getComputedStyle(screen.getByText('Density', { exact: true }).parentElement).borderBottomWidth).toBe('0px');
  });

  it('keeps the AI prompt focus without the legacy textarea entry and aligns the drafted outline', async () => {
    stripLegacyControlStyles();
    draftOutline.mockResolvedValue({ title: 'Roadmap', slides: [{ layout: 'cover', title: 'Opening', brief: 'Overview' }] });
    mount(<AiDeckModal onClose={() => {}} onCreate={() => {}}/>);
    const topic = screen.getByRole('textbox', { name: 'Deck topic' });
    const body = topic.parentElement;
    body.style.fontSize = '17px';
    const promptStyle = expectControlStyle(topic, '13px');
    expect(promptStyle.padding).toBe('10px 12px');
    expect(promptStyle.borderTopWidth).toBe('1px');
    const bodyStyle = getComputedStyle(body);
    expect(topic.getBoundingClientRect().width).toBeCloseTo(
      body.getBoundingClientRect().width - parseFloat(bodyStyle.paddingLeft) - parseFloat(bodyStyle.paddingRight),
    );
    await userEvent.keyboard('{Tab}');
    topic.focus();
    expectAccentRing(topic);
    await page.getByRole('textbox', { name: 'Deck topic' }).fill('Roadmap');
    await page.getByRole('button', { name: 'Draft outline' }).click();
    const title = await screen.findByRole('heading', { name: 'Roadmap' });
    expect(getComputedStyle(title).fontSize).toBe('15px');
    const list = screen.getByRole('list');
    expect(getComputedStyle(list).paddingLeft).toBe('20px');
    const brief = screen.getByText('Overview');
    expect(getComputedStyle(brief).color).toBe(tokenColor(brief, '--ink-2'));
  });

  it('paints the AI draft error with the danger text token', async () => {
    draftOutline.mockRejectedValue(new Error('Outline failed'));
    mount(<AiDeckModal onClose={() => {}} onCreate={() => {}}/>);
    await page.getByRole('textbox', { name: 'Deck topic' }).fill('Roadmap');
    await page.getByRole('button', { name: 'Draft outline' }).click();
    const alert = await screen.findByRole('alert');
    expect(getComputedStyle(alert).color).toBe(tokenColor(alert, '--sc-destructive-text'));
    alert.closest('.stagecraft-editor').style.setProperty('--danger-text', 'rgb(173, 31, 45)');
    expect(getComputedStyle(alert).color).toBe(tokenColor(alert, '--danger-text'));
  });

  it.each(['light', 'dark'])('keeps runtime toast tone hooks and stripes, and focuses dismiss in %s', async theme => {
    const tones = [['error', '--danger'], ['success', '--success'], ['warn', '--warn'], ['info', '--accent'], ['custom', '--accent'], ['constructor', '--accent'], [undefined, '--accent']];
    stripLegacyControlStyles();
    const onDismiss = vi.fn();
    mount(<Toaster toasts={tones.map(([tone], id) => ({ id, tone, message: `Toast ${id}` }))} onDismiss={onDismiss}/>, { theme });
    const stack = screen.getByRole('status');
    expect(stack.getAttribute('aria-live')).toBe('polite');
    expect(getComputedStyle(stack).pointerEvents).toBe('none');
    expect(getComputedStyle(stack).bottom).toBe('20px');
    for (const [id, [tone, name]] of tones.entries()) {
      const row = screen.getByText(`Toast ${id}`).parentElement;
      expect(row.classList.contains(`toast-${tone || 'info'}`)).toBe(true);
      expect(getComputedStyle(row).borderLeftColor).toBe(tokenColor(row, name));
      expect(getComputedStyle(row).borderLeftWidth).toBe('3px');
      expect(getComputedStyle(row).pointerEvents).toBe('auto');
    }
    const dismiss = screen.getAllByRole('button', { name: 'Dismiss' })[0];
    expect(getComputedStyle(dismiss).color).toBe(tokenColor(dismiss, '--ink-2'));
    await userEvent.keyboard('{Tab}');
    dismiss.focus();
    expectAccentRing(dismiss);
    const dismissStyle = expectControlStyle(dismiss, '13px');
    expect(dismissStyle.padding).toBe('0px');
    expect(dismiss.getBoundingClientRect().width).toBe(20);
    expect(dismiss.getBoundingClientRect().height).toBe(20);
    await userEvent.keyboard('{Enter}');
    expect(onDismiss).toHaveBeenCalledWith(0);
  });
});
