// A stray `/* … */` inside JSX is *text*, not a comment: it renders into the UI.
//
// One shipped that way — the palette opened with a code comment printed across its top. A class-text assertion
// would not have caught it, so this checks what the surfaces actually say.
import { beforeAll, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';

import uiCss from '../packages/react/src/styles/ui.css?raw';
import { editorChromeCss } from './helpers/editorChromeCss.js';
import slidesCss from '../packages/react/src/styles/slides.css?raw';
import { CommandPalette } from '../packages/react/src/components/ui/CommandPalette.jsx';
import { AiDeckModal } from '../apps/playground/src/components/modals/AiDeckModal.jsx';
import ExportModal from '../apps/playground/src/components/modals/ExportModal.jsx';
import TemplatePicker from '../apps/playground/src/components/modals/TemplatePicker.jsx';
import { SAMPLE_DECK } from '@stagecraft/core/data/deck.js';

beforeAll(() => {
  for (const text of [uiCss, editorChromeCss, slidesCss]) {
    const style = document.createElement('style');
    style.textContent = text;
    document.head.append(style);
  }
});

const LEAK = /\/\*|\*\/|^\s*\/\//;

describe('no code comments leak into the UI', () => {
  it('the palette', () => {
    render(
      <div className="stagecraft-editor" data-theme="light">
        <CommandPalette getCommands={() => [{ id: 'a', label: 'Add slide', run: () => {} }]} onClose={() => {}} />
      </div>,
    );
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).not.toMatch(LEAK);
  });

  it.each([
    ['export', () => <ExportModal deck={SAMPLE_DECK} onClose={() => {}} />],
    ['templates', () => <TemplatePicker onClose={() => {}} onPick={() => {}} />],
    ['AI deck', () => <AiDeckModal onClose={() => {}} onCreate={() => {}} />],
  ])('%s dialog', (_name, make) => {
    render(<div className="stagecraft-editor" data-theme="light">{make()}</div>);
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).not.toMatch(LEAK);
  });
});
