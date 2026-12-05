import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { SAMPLE_DECK } from '@stagecraft/core/data/deck.js';
import TweaksPanel, { TWEAK_DEFAULTS } from '../apps/playground/src/components/TweaksPanel.jsx';
import TemplatePicker from '../apps/playground/src/components/modals/TemplatePicker.jsx';
import ExportModal from '../apps/playground/src/components/modals/ExportModal.jsx';
import { AiDeckModal } from '../apps/playground/src/components/modals/AiDeckModal.jsx';
import Toaster from '../packages/react/src/components/ui/Toaster.jsx';
import mainCss from '../packages/react/src/styles/main.css?raw';
import uiCss from '../packages/react/src/styles/ui.css?raw';

const draftOutline = vi.hoisted(() => vi.fn());
vi.mock('../apps/playground/src/lib/aiDeck.js', () => ({ draftOutline, buildDeck: vi.fn() }));

let legacySheet;
beforeAll(() => {
  for (const css of [uiCss, mainCss]) {
    const style = document.createElement('style');
    style.textContent = css;
    document.head.append(style);
    legacySheet = style;
  }
});
afterEach(() => {
  cleanup();
  legacySheet.textContent = mainCss;
  draftOutline.mockReset();
});

function mount(child, { density = 'default', theme = 'light' } = {}) {
  return render(<div className="stagecraft-editor" data-theme={theme} data-density={density}>{child}</div>);
}

function token(element, name) {
  const probe = document.createElement('span');
  probe.style.color = `var(${name})`;
  element.closest('.stagecraft-editor').append(probe);
  const color = getComputedStyle(probe).color;
  probe.remove();
  return color;
}

function expectRing(element) {
  expect(element.matches(':focus-visible')).toBe(true);
  const style = getComputedStyle(element);
  expect(style.outlineStyle).toBe('solid');
  expect(style.outlineWidth).toBe('2px');
  expect(style.outlineOffset).toBe('2px');
  expect(style.outlineColor).toBe(token(element, '--accent'));
}

describe('C5 chrome', () => {
  it.each([['compact', '22px'], ['default', '26px'], ['cozy', '30px']])('keeps template category height at %s density', (density, height) => {
    mount(<TemplatePicker onClose={() => {}}/>, { density });
    expect(getComputedStyle(screen.getByRole('button', { name: 'All', exact: true })).height).toBe(height);
  });

  it('keeps the template category ring without the legacy chip focus entry', async () => {
    legacySheet.textContent = mainCss.replace(/^  \.chip,\n/m, '');
    mount(<TemplatePicker onClose={() => {}}/>);
    await userEvent.keyboard('{Tab}');
    const chip = screen.getByRole('button', { name: 'All', exact: true });
    chip.focus();
    expectRing(chip);
    const editor = chip.closest('.stagecraft-editor');
    const grid = editor.querySelector('.tmpl-grid');
    expect(getComputedStyle(grid).gridTemplateColumns.split(' ')).toHaveLength(3);
    expect(getComputedStyle(grid).columnGap).toBe('14px');
  });

  it('preserves export options and separates disabled hover from enabled hover', async () => {
    mount(<ExportModal deck={SAMPLE_DECK} onClose={() => {}}/>);
    const selected = screen.getByRole('radio', { name: /PowerPoint/ });
    const disabled = screen.getByRole('radio', { name: /Keynote/ });
    const pdf = screen.getByRole('radio', { name: /^PDF/ });
    const subtitle = screen.getByText('Editable, preserves type & shapes');
    expect(getComputedStyle(subtitle).color).toBe(token(subtitle, '--ink-2'));
    expect(getComputedStyle(selected).gridTemplateColumns.split(' ')[0]).toBe('40px');
    await userEvent.hover(disabled);
    expect(getComputedStyle(disabled).cursor).toBe('default');
    expect(getComputedStyle(disabled).borderColor).toBe(token(disabled, '--line'));
    await userEvent.hover(pdf);
    const hoverBorder = token(pdf, '--line-2');
    await waitFor(() => expect(getComputedStyle(pdf).borderColor).toBe(hoverBorder));
    await userEvent.keyboard('{Tab}');
    selected.focus();
    expectRing(selected);
  });

  it('preserves Tweaks placement and dividers when edit mode opens', async () => {
    mount(<TweaksPanel state={TWEAK_DEFAULTS} setState={() => {}}/>);
    window.postMessage({ type: '__activate_edit_mode' }, '*');
    const heading = await screen.findByRole('heading', { name: 'Tweaks' });
    const style = getComputedStyle(heading.parentElement);
    expect(style.position).toBe('fixed');
    expect(style.width).toBe('260px');
    expect(style.bottom).toBe('16px');
    expect(getComputedStyle(heading).color).toBe(token(heading, '--ink-2'));
    expect(getComputedStyle(screen.getByText('Theme', { exact: true }).parentElement).borderBottomStyle).toBe('dashed');
    expect(getComputedStyle(screen.getByText('Density', { exact: true }).parentElement).borderBottomWidth).toBe('0px');
  });

  it('keeps the AI prompt focus without the legacy textarea entry and aligns the drafted outline', async () => {
    legacySheet.textContent = mainCss.replace(/^  textarea,\n/m, '');
    draftOutline.mockResolvedValue({ title: 'Roadmap', slides: [{ layout: 'cover', title: 'Opening', brief: 'Overview' }] });
    mount(<AiDeckModal onClose={() => {}} onCreate={() => {}}/>);
    const topic = screen.getByRole('textbox', { name: 'Deck topic' });
    expect(getComputedStyle(topic).fontSize).toBe('13px');
    await userEvent.keyboard('{Tab}');
    topic.focus();
    expectRing(topic);
    await page.getByRole('textbox', { name: 'Deck topic' }).fill('Roadmap');
    await page.getByRole('button', { name: 'Draft outline' }).click();
    const title = await screen.findByRole('heading', { name: 'Roadmap' });
    expect(getComputedStyle(title).fontSize).toBe('15px');
    const list = screen.getByRole('list');
    expect(getComputedStyle(list).paddingLeft).toBe('20px');
    const brief = screen.getByText('Overview');
    expect(getComputedStyle(brief).color).toBe(token(brief, '--ink-2'));
  });

  it.each(['light', 'dark'])('keeps runtime toast tone hooks and stripes, and focuses dismiss in %s', async theme => {
    const tones = [['error', '--danger'], ['success', '--success'], ['warn', '--warn'], ['info', '--accent'], ['custom', '--accent'], [undefined, '--accent']];
    const onDismiss = vi.fn();
    mount(<Toaster toasts={tones.map(([tone], id) => ({ id, tone, message: `Toast ${id}` }))} onDismiss={onDismiss}/>, { theme });
    const stack = screen.getByRole('status');
    expect(stack.getAttribute('aria-live')).toBe('polite');
    expect(getComputedStyle(stack).pointerEvents).toBe('none');
    expect(getComputedStyle(stack).bottom).toBe('20px');
    for (const [id, [tone, name]] of tones.entries()) {
      const row = screen.getByText(`Toast ${id}`).parentElement;
      expect(row.classList.contains(`toast-${tone || 'info'}`)).toBe(true);
      expect(getComputedStyle(row).borderLeftColor).toBe(token(row, name));
      expect(getComputedStyle(row).borderLeftWidth).toBe('3px');
      expect(getComputedStyle(row).pointerEvents).toBe('auto');
    }
    const dismiss = screen.getAllByRole('button', { name: 'Dismiss' })[0];
    expect(getComputedStyle(dismiss).color).toBe(token(dismiss, '--ink-2'));
    await userEvent.keyboard('{Tab}');
    dismiss.focus();
    expectRing(dismiss);
    await userEvent.keyboard('{Enter}');
    expect(onDismiss).toHaveBeenCalledWith(0);
  });
});
