// The cascade contract of the UI layer (UI-SHADCN PR-1).
//
// Two things must be true for a prebuilt stylesheet to work next to the legacy one:
//   1. its utilities must WIN over main.css inside the editor — Tailwind emits them in `@layer`, and a
//      layered rule loses to any unlayered rule regardless of specificity, so the scope pass flattens
//      the layers; and
//   2. a bare `border-b` must paint, which needs the scoped stand-in for preflight's `border-style`
//      (and `border-width: 0`, or every element would draw its default 3px border).
//
// This test loads the two sheets the cascade question is about (ui.css first, main.css second — the same
// relative order `styles/index.css` imports them in; the slide/presenter sheet is not part of the question) and
// asserts *computed styles*, not that selectors exist.
import { fireEvent, render } from '@testing-library/react';
import { beforeAll, describe, expect, it } from 'vitest';
import { nativeControlStyles, renderChrome, tokenColor } from './helpers/chromeCss.js';

import { createEditor } from '@stagecraft/core/editor';
import { createDocument, documentPlugin, presentationPlugin } from '@stagecraft/core/document';
import { EditorProvider } from '../packages/react/src/EditorProvider.jsx';
import { PresentationEditor } from '../packages/react/src/PresentationEditor.jsx';
import presentationScopeCss from '../packages/react/src/styles/presentation-scope.css?raw';
import { editorChromeCss } from './helpers/editorChromeCss.js';
import slidesCss from '../packages/react/src/styles/slides.css?raw';
import uiCss from '../packages/react/src/styles/ui.css?raw';

function appendSheet(css) {
  const style = document.createElement('style');
  style.textContent = css;
  document.head.append(style);
  return style;
}

let utilitySheet;
beforeAll(() => {
  // Same order as packages/react/src/styles/index.css.
  utilitySheet = appendSheet(uiCss).sheet;
  appendSheet(editorChromeCss);
  appendSheet(slidesCss);
  appendSheet(presentationScopeCss);
});

const styleOf = element => getComputedStyle(element);

const canvas = () => {
  const { container } = renderChrome(
    <>
      <button data-testid="bare-button" className="bg-primary text-primary-foreground">Present</button>
      <button data-testid="bordered" className="border border-border">Tab</button>
      <button data-testid="underlined" className="border-b border-primary">Underlined</button>
      <div data-testid="plain">plain</div>
    </>,
  );
  return container;
};

describe('Scoped UI cascade', () => {
  it('paints a background utility over a later unlayered button reset', () => {
    const later = appendSheet('.stagecraft-editor button { background: none; color: inherit; }');
    try {
      const button = canvas().querySelector('[data-testid="bare-button"]');
      expect(styleOf(button).backgroundColor).toBe('oklch(0.62 0.17 265)');
      expect(styleOf(button).color).toBe('oklch(0.96 0.02 265)');
    } finally {
      later.remove();
    }
  });

  it('paints a border utility (the scoped preflight stand-in supplies the style)', () => {
    const tab = canvas().querySelector('[data-testid="bordered"]');
    // `border` is a real utility in the shipped file (the outline button variant uses it); the test
    // does not introduce test-only classes into production CSS.
    expect(styleOf(tab).borderTopWidth).toBe('1px');
    expect(styleOf(tab).borderTopStyle).toBe('solid');
    expect(styleOf(tab).borderTopColor).toBe('oklch(0.9 0.006 85)');
  });

  it('paints a single-edge border utility too (no preflight needed)', () => {
    const tab = canvas().querySelector('[data-testid="underlined"]');
    expect(styleOf(tab).borderBottomWidth).toBe('1px');
    expect(styleOf(tab).borderBottomStyle).toBe('solid');
    expect(styleOf(tab).borderBottomColor).toBe('oklch(0.62 0.17 265)');
  });

  it('does not paint a border on an element that asked for none', () => {
    const plain = canvas().querySelector('[data-testid="plain"]');
    expect(styleOf(plain).borderTopWidth).toBe('0px');
  });

  it('ships no @layer at all, so nothing of ours is beaten by an unlayered rule', () => {
    expect(uiCss).not.toMatch(/@layer\b/);
  });

  it.each(['before', 'after'])('lets ordinary utilities win with the control reset emitted %s', order => {
    const rules = [...utilitySheet.cssRules];
    const originals = rules.flatMap((rule, index) => rule.selectorText?.includes('.control-reset')
      ? [{ index, cssText: rule.cssText }] : []);
    expect(originals).toHaveLength(1);
    const [{ index, cssText }] = originals;
    let removed = false;
    let movedIndex;
    try {
      utilitySheet.deleteRule(index);
      removed = true;
      movedIndex = utilitySheet.insertRule(cssText, order === 'before' ? 0 : utilitySheet.cssRules.length);
      const { container } = render(
        <>
          <section className="stagecraft-presentation">
            <Controls />
          </section>
          <section className="stagecraft-editor">
            <Controls />
          </section>
        </>,
      );
      for (const control of container.querySelectorAll('[data-reset-cascade]')) {
        const computed = styleOf(control);
        expect(computed.backgroundColor).toBe(tokenColor(control, '--sc-primary'));
        expect(computed.fontSize).toBe('12.5px');
        expect(computed.borderTopWidth).toBe('1px');
        expect(computed.padding).toBe('4px 8px');
      }
      const { container: isolated } = render(
        <>
          {['stagecraft-editor', 'stagecraft-presentation'].map(scope => (
            <section key={scope} className={scope}>
              {['button', 'input', 'textarea', 'select'].map(Tag => (
                <Tag key={Tag} className="control-reset" aria-label={`${scope}-${Tag}`} />
              ))}
            </section>
          ))}
          <section className="stagecraft-editor">
            {['button', 'input', 'textarea', 'select'].map(Tag => (
              <Tag key={Tag} className="editor-button-reset" aria-label={`editor-button-reset-${Tag}`} />
            ))}
          </section>
        </>,
      );
      const button = styleOf(isolated.querySelector('.stagecraft-presentation button.control-reset'));
      expect(button.padding).toBe('0px');
      expect(button.cursor).toBe('pointer');
      expect(button.appearance).toBe('auto');
      for (const control of isolated.querySelectorAll('.control-reset, .editor-button-reset')) {
        expect(styleOf(control).borderTopStyle).toBe('none');
      }
    } finally {
      if (movedIndex !== undefined) utilitySheet.deleteRule(movedIndex);
      if (removed) utilitySheet.insertRule(cssText, index);
    }
  });

  it('preserves a higher-specificity author rule in both roots', () => {
    // This selector outranks the low-specificity reset.
    // Emit it first so an accidentally unwrapped .control-reset wins and fails the test.
    const author = document.createElement('style');
    author.textContent = 'section .embedding-host :is(button, input, textarea, select) { background-color: rgb(12, 34, 56); border-width: 2px; border-style: solid; }';
    utilitySheet.ownerNode.before(author);
    try {
      const { container } = render(
        <>
          {['stagecraft-editor', 'stagecraft-presentation'].map(scope => (
            <section key={scope} className={scope}>
              <div className="embedding-host">
                {['button', 'input', 'textarea', 'select'].map(Tag => (
                  <Tag key={Tag} className="control-reset" aria-label={Tag} />
                ))}
              </div>
            </section>
          ))}
        </>,
      );
      const controls = container.querySelectorAll('.embedding-host .control-reset');
      expect(controls).toHaveLength(8);
      for (const control of controls) {
        expect(styleOf(control)).toMatchObject({
          backgroundColor: 'rgb(12, 34, 56)', borderTopWidth: '2px', borderTopStyle: 'solid',
        });
      }
    } finally {
      author.remove();
    }
  });
});

it('keeps the real presentation notes and attribute textareas on their own scoped control style', () => {
  const document = createDocument({
    slides: [{ id: 's', objects: [{
      id: 'text', type: 'text',
      geometry: { x: 100, y: 100, width: 3000000, height: 2000000 },
      text: { paragraphs: [{ id: 'p', runs: [{ id: 'r', text: 'Example', editable: true, style: {} }] }] },
      extensions: { stagecraftAuthored: true },
    }] }],
  });
  const editor = createEditor({ document, plugins: [documentPlugin, presentationPlugin] });
  const view = render(<EditorProvider editor={editor}><PresentationEditor /></EditorProvider>);
  try {
    fireEvent.click(view.getByLabelText('Select object text'));
    for (const label of ['Speaker notes', 'Text run 1']) {
      const field = view.getByRole('textbox', { name: label });
      expect(field.closest('.stagecraft-editor')).toBeNull();
      expect(field.matches('.control-reset, .editor-button-reset')).toBe(false);
      expect(styleOf(field), label).toMatchObject({
        ...nativeControlStyles(field, ['appearance']),
        boxSizing: 'border-box', padding: '6px 8px',
        borderTopWidth: '1px', borderTopStyle: 'solid', fontSize: '12.5px',
      });
    }
  } finally {
    view.unmount();
    editor.dispose();
  }
});

function Controls() {
  const variants = ['button', 'input', 'select', 'textarea'];
  const utilities = 'bg-primary border text-[12.5px] px-2 py-1';
  return variants.map(Tag => (
    <div key={Tag}>
      <Tag aria-label={Tag} data-reset-cascade="" className={`control-reset ${utilities}`} />
    </div>
  ));
}
