import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';

vi.mock('./konva/movability.js', async importOriginal => {
  const actual = await importOriginal();
  return { ...actual, movableObjectIds: vi.fn(actual.movableObjectIds) };
});

import { createDocument, documentPlugin, presentationPlugin, validateDocument } from '@stagecraft/core/document';
import { createEditor } from '@stagecraft/core/editor';
import { buildCanonicalScene } from '@stagecraft/renderer/canonical';
import Konva from 'konva/lib/Core.js';
import { EditorProvider } from './EditorProvider.jsx';
import { PresentationEditor } from './PresentationEditor.jsx';
import { movableObjectIds } from './konva/movability.js';
import { getStageForContainer, waitForKonvaCanvas } from '../test/browserTestUtils.js';
import './PresentationEditor.css';
import './styles/main.css';

const PX = 9525;
const makeRect = (id, xPt) => ({
  id,
  type: 'shape',
  shape: 'rect',
  fill: '#0ea5e9',
  geometry: { x: xPt * PX, y: 60 * PX, width: 120 * PX, height: 90 * PX, rotation: 0 },
  extensions: { stagecraftAuthored: true },
});

const objects = [makeRect('a', 60), makeRect('b', 260), makeRect('c', 460), makeRect('d', 660)];

afterEach(() => cleanup());

async function mountEditor(surfaceProps = {}) {
  const doc = createDocument({ slides: [{ id: 's1', extensions: { stagecraftAuthored: true }, objects }] });
  const editor = createEditor({ document: doc, validateDocument, plugins: [documentPlugin, presentationPlugin] });
  const view = render(
    <EditorProvider editor={editor}>
      <PresentationEditor surface="konva" showNotesPanel={false} style={{ width: 900, height: 620 }} {...surfaceProps} />
    </EditorProvider>,
  );
  await waitForKonvaCanvas(view.container, buildCanonicalScene(doc, 's1').scene);
  const stage = await waitFor(() => getStageForContainer(Konva, view.container), { timeout: 8000 });
  return { view, editor, stage };
}

describe('PresentationEditor movability', () => {
  it('computes the movable set once per slide and not again per render', async () => {
    movableObjectIds.mockClear();
    const { view, editor, stage } = await mountEditor();
    try {
      await waitFor(() => expect(movableObjectIds).toHaveBeenCalledTimes(1));
      const [[slide, enabled]] = movableObjectIds.mock.calls;
      expect(slide.id).toBe('s1');
      expect(enabled).toBe(true);
      expect([...movableObjectIds.mock.results[0].value].sort()).toEqual(['a', 'b', 'c', 'd']);

      // A selection change re-renders the surface; it must not rescan the slide per node.
      movableObjectIds.mockClear();
      act(() => screen.getByRole('button', { name: 'Select object b' }).click());
      await waitFor(() => expect(stage.findOne('Transformer').nodes()[0].name()).toBe('b'));
      expect(movableObjectIds).not.toHaveBeenCalled();

      // A prop change that does not touch the slide or the policy must not rescan either.
      act(() => {
        view.rerender(
          <EditorProvider editor={editor}>
            <PresentationEditor surface="konva" showNotesPanel={false} showSlideList style={{ width: 900, height: 620 }} />
          </EditorProvider>,
        );
      });
      await waitFor(() => expect(view.container.querySelector('.stagecraft-presentation-slides')).toBeTruthy());
      expect(movableObjectIds).not.toHaveBeenCalled();

      // A real document change does rescan, exactly once.
      act(() => {
        screen.getByRole('button', { name: 'Select object d' }).click();
      });
      movableObjectIds.mockClear();
      act(() => {
        stage.findOne('.d').fire('click', { evt: { button: 0 } });
      });
      const dNode = stage.findOne('.d');
      act(() => {
        dNode.fire('dragstart', { evt: { buttons: 1 }, target: dNode });
        dNode.position({ x: dNode.x() + 40, y: dNode.y() });
        dNode.fire('dragend', { evt: { buttons: 1 }, target: dNode });
      });
      await waitFor(() => expect(editor.getSnapshot().revision).toBeGreaterThan(0));
      await waitFor(() => expect(movableObjectIds).toHaveBeenCalledTimes(1));
    } finally {
      act(() => editor.dispose());
      view.unmount();
    }
  });
});
