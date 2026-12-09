import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { createDocument } from '@stagecraft/core/document';
import { createEditor } from '@stagecraft/core/editor';
import { EditorProvider } from '../packages/react/src/EditorProvider.jsx';
import { PresentationEditor } from '../packages/react/src/PresentationEditor.jsx';
import '../packages/react/src/styles/index.css';

afterEach(cleanup);

describe('package styles.css entry (index.css)', () => {
  it('styles a mounted PresentationEditor from index.css alone across ui, presentation-scope, and presentation-slides', () => {
    const doc = createDocument({
      id: 'entry-test',
      slides: [{
        id: 's1',
        extensions: { stagecraftAuthored: true },
        background: { type: 'solid', color: '#ffffff' },
        objects: [],
      }],
    });
    const editor = createEditor({ document: doc });
    const { container } = render(
      <EditorProvider editor={editor}>
        <PresentationEditor />
      </EditorProvider>,
    );

    // 1. ui.css utility classes on the Add slide Button (PresentationEditor.jsx)
    const addSlideBtn = screen.getByRole('button', { name: 'Add slide' });
    const btnStyle = getComputedStyle(addSlideBtn);
    expect(btnStyle.borderRadius).toBe('6px');
    expect(btnStyle.fontWeight).toBe('500');
    expect(btnStyle.height).toBe('26px');

    // 2. presentation-scope.css layout rule on .stagecraft-presentation-workspace
    const workspace = container.querySelector('.stagecraft-presentation-workspace');
    expect(workspace).toBeTruthy();
    const wsStyle = getComputedStyle(workspace);
    expect(wsStyle.display).toBe('flex');
    expect(wsStyle.minHeight).toBe('580px');

    // 3. presentation-slides.css paper & SVG touch-action rules on default surface
    const paper = container.querySelector('.stagecraft-presentation-paper');
    const svg = paper?.querySelector('svg');
    expect(paper && svg).toBeTruthy();
    expect(getComputedStyle(paper).boxShadow).not.toBe('none');
    expect(getComputedStyle(svg).touchAction).toBe('none');

    editor.dispose();
  });

  it('provides .stagecraft-editor tokens/root layout from main.css and descendant box-sizing from editor-base.css', () => {
    const { container } = render(
      <div className="stagecraft-editor">
        <div data-testid="descendant" />
      </div>,
    );
    const root = container.querySelector('.stagecraft-editor');
    const descendant = container.querySelector('[data-testid="descendant"]');
    expect(getComputedStyle(root).getPropertyValue('--bg').trim()).toBe('oklch(0.985 0.004 85)');
    expect(getComputedStyle(root).display).toBe('flex');
    expect(getComputedStyle(descendant).boxSizing).toBe('border-box');
  });
});
