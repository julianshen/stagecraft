import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, act } from '@testing-library/react';
import { createDocument } from '@stagecraft/core/document';
import { buildCanonicalScene } from '@stagecraft/renderer/canonical';
import Konva from 'konva/lib/Core.js';
import KonvaSurfaceShell from './KonvaSurfaceShell.jsx';
import { getStageForContainer } from '../../test/browserTestUtils.js';
import '../PresentationEditor.css';

const PX = 9525;

function makeRect(id, xPt, yPt, wPt, hPt, extra = {}) {
  return {
    id,
    type: 'shape',
    shape: 'rect',
    fill: '#0ea5e9',
    geometry: { x: xPt * PX, y: yPt * PX, width: wPt * PX, height: hPt * PX, rotation: 0 },
    extensions: { stagecraftAuthored: true },
    ...extra,
  };
}

function makeText(id, xPt, yPt, text = 'Text') {
  return {
    id,
    type: 'text',
    geometry: { x: xPt * PX, y: yPt * PX, width: 160 * PX, height: 80 * PX, rotation: 0 },
    extensions: { stagecraftAuthored: true },
    text: { paragraphs: [{ id: `${id}-p`, runs: [{ id: `${id}-r`, text, editable: true, style: { typeface: 'Arial', sz: '1800', color: '#111827' }, extensions: { stagecraftAuthored: true } }] }] },
  };
}

function sceneWith(objects) {
  const doc = createDocument({ slides: [{ id: 's1', extensions: { stagecraftAuthored: true }, objects }] });
  return buildCanonicalScene(doc, 's1').scene;
}

const hostStyle = document.createElement('style');
hostStyle.textContent = '.stagecraft-presentation-workspace { height: 700px !important; } .stagecraft-presentation-canvas { height: 700px !important; }';
document.head.append(hostStyle);
afterEach(() => cleanup());

async function mountShell({
  scene = sceneWith([makeRect('a', 60, 60, 100, 80), makeRect('b', 260, 60, 100, 80), makeText('c', 460, 60)]),
  selectionId = null,
  readOnly = false,
  canMove = () => true,
  isGestureActiveRef,
  onMove = () => true,
  onError = () => {},
} = {}) {
  const ownerKey = {};
  const policyKey = {};
  const props = {
    scene, revision: 0, ownerKey, policyKey, selectionId, zoom: 100,
    readOnly, canMove, canRotate: () => true, isGestureActiveRef, onSelect: () => {}, onMove, onError,
  };
  const result = render(
    <div style={{ width: 900, height: 620, position: 'relative' }}>
      <KonvaSurfaceShell {...props} />
    </div>,
  );
  const stage = await waitFor(() => {
    const found = Konva.stages.find(candidate => result.container.contains(candidate.content));
    if (!found || found.getLayers().length < 2) throw new Error('stage not ready');
    return found;
  }, { timeout: 8000 });
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  return { ...result, props, stage };
}

const nextFrame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));

function spyDraws(stage, stacks = []) {
  const layers = stage.getLayers();
  const counts = { scene: 0, overlay: 0 };
  const original = Konva.Layer.prototype.drawScene;
  const spy = vi.spyOn(Konva.Layer.prototype, 'drawScene').mockImplementation(function patched(...args) {
    const index = layers.indexOf(this);
    if (index === 0) {
      counts.scene += 1;
      if (stacks.length < 3) stacks.push(new Error('scene-draw').stack);
    } else if (index === 1) counts.overlay += 1;
    return original.apply(this, args);
  });
  return { counts, restore: () => spy.mockRestore() };
}

describe('Konva selection re-render cost', () => {
  it('repaints only the overlay layer when the selection changes', async () => {
    const view = await mountShell({ selectionId: 'a' });
    try {
      const spy = spyDraws(view.stage);
      try {
        act(() => {
          view.rerender(
            <div style={{ width: 900, height: 620, position: 'relative' }}>
              <KonvaSurfaceShell {...view.props} selectionId="b" />
            </div>,
          );
        });
        await nextFrame();
        expect(spy.counts.scene).toBe(0);
        // A selection change must repaint the overlay: `>= 1` is the point of the test, and a bare
        // `<= 1` would also pass if nothing drew at all.
        expect(spy.counts.overlay).toBeGreaterThanOrEqual(1);
        // And the overlay must be showing the NEW selection, not the previous one.
        expect(view.stage.findOne('Transformer').nodes()[0].name()).toBe('b');
      } finally {
        spy.restore();
      }
    } finally {
      view.unmount();
    }
  });

  it('repaints the scene layer when the scene changes at the same revision', async () => {
    const view = await mountShell({ selectionId: 'a' });
    try {
      const edited = sceneWith([makeRect('a', 60, 60, 100, 80), makeRect('b', 260, 60, 100, 80), makeText('c', 460, 60, 'Edited text')]);
      const spy = spyDraws(view.stage);
      try {
        act(() => {
          view.rerender(
            <div style={{ width: 900, height: 620, position: 'relative' }}>
              <KonvaSurfaceShell {...view.props} scene={edited} revision={0} />
            </div>,
          );
        });
        await nextFrame();
        expect(spy.counts.scene).toBeGreaterThanOrEqual(1);
      } finally {
        spy.restore();
      }
    } finally {
      view.unmount();
    }
  });

  it('commits a drag at the new revision after a revision-only change', async () => {
    const moves = [];
    const view = await mountShell({ selectionId: 'a', onMove: payload => { moves.push(payload); return true; } });
    try {
      // Same scene object, new revision: the memoized layer must still re-render so the drag guards
      // capture the current revision instead of the one from its last render.
      act(() => {
        view.rerender(
          <div style={{ width: 900, height: 620, position: 'relative' }}>
            <KonvaSurfaceShell {...view.props} revision={7} />
          </div>,
        );
      });
      await nextFrame();
      const aNode = view.stage.findOne('.a');
      act(() => {
        aNode.fire('dragstart', { evt: { buttons: 1 }, target: aNode });
        aNode.position({ x: aNode.x() + 40, y: aNode.y() });
        aNode.fire('dragend', { evt: { buttons: 1 }, target: aNode });
      });
      expect(moves).toHaveLength(1);
      expect(moves[0].objectId).toBe('a');
      expect(moves[0].expectedRevision).toBe(7);
    } finally {
      view.unmount();
    }
  });

  it('creates no gesture when the pressed node is not movable', async () => {
    const gestureActive = { current: false };
    const moves = [];
    const view = await mountShell({
      selectionId: 'a',
      canMove: () => false,
      isGestureActiveRef: gestureActive,
      onMove: payload => { moves.push(payload); return true; },
    });
    try {
      const aNode = view.stage.findOne('.a');
      act(() => {
        aNode.fire('dragstart', { evt: { buttons: 1 }, target: aNode });
      });
      // Checked between dragstart and dragend: a missing dragstart guard would only show here,
      // because dragend rejects the gesture anyway and would hide it.
      expect(gestureActive.current).toBe(false);
      act(() => {
        aNode.position({ x: aNode.x() + 40, y: aNode.y() });
        aNode.fire('dragend', { evt: { buttons: 1 }, target: aNode });
      });
      expect(gestureActive.current).toBe(false);
      expect(moves).toHaveLength(0);
    } finally {
      view.unmount();
    }
  });

  it('repaints the scene layer when movability changes', async () => {
    const view = await mountShell({ selectionId: 'a' });
    try {
      const spy = spyDraws(view.stage);
      try {
        act(() => {
          view.rerender(
            <div style={{ width: 900, height: 620, position: 'relative' }}>
              <KonvaSurfaceShell {...view.props} readOnly />
            </div>,
          );
        });
        await nextFrame();
        expect(spy.counts.scene).toBeGreaterThanOrEqual(1);
      } finally {
        spy.restore();
      }
    } finally {
      view.unmount();
    }
  });

  it('drags the newly selected node after a selection change, and rejects a drag on the previous one', async () => {
    const moves = [];
    const errors = [];
    const onMove = payload => { moves.push(payload); return true; };
    const onError = reason => errors.push(String(reason?.message ?? reason));
    const view = await mountShell({ selectionId: 'a', onMove, onError });
    try {
      // Select B without changing the scene: the scene subtree must not re-render.
      act(() => {
        view.rerender(
          <div style={{ width: 900, height: 620, position: 'relative' }}>
            <KonvaSurfaceShell {...view.props} selectionId="b" />
          </div>,
        );
      });
      await nextFrame();

      const stage = view.stage;
      const bNode = stage.findOne('.b');
      const aNode = stage.findOne('.a');
      const bStart = bNode.getAbsolutePosition();
      const aStart = aNode.getAbsolutePosition();

      // A real drag on the newly selected node must commit.
      act(() => {
        bNode.fire('dragstart', { evt: { buttons: 1 }, target: bNode });
        bNode.position({ x: bNode.x() + 40, y: bNode.y() });
        bNode.fire('dragend', { evt: { buttons: 1 }, target: bNode });
      });
      expect(moves).toHaveLength(1);
      expect(moves[0].objectId).toBe('b');
      expect(Math.round(moves[0].geometry.x)).toBeGreaterThan(260 * PX);

      // A drag on the previously selected node must be refused and restored.
      act(() => {
        aNode.fire('dragstart', { evt: { buttons: 1 }, target: aNode });
        aNode.position({ x: aNode.x() + 40, y: aNode.y() });
        aNode.fire('dragend', { evt: { buttons: 1 }, target: aNode });
      });
      expect(moves).toHaveLength(1);
      expect(aNode.getAbsolutePosition().x).toBeCloseTo(aStart.x, 3);
      expect(aNode.getAbsolutePosition().y).toBeCloseTo(aStart.y, 3);
      // The committed drag moved B; A must be back where it started.
      expect(bNode.getAbsolutePosition().x).toBeGreaterThan(bStart.x);
      expect(errors.length).toBeGreaterThanOrEqual(1);
    } finally {
      view.unmount();
    }
  });
});

describe('Konva selection re-render cost through PresentationEditor', () => {
  it('repaints only the overlay layer when the editor selection changes', async () => {
    const { createEditor } = await import('@stagecraft/core/editor');
    const { documentPlugin, presentationPlugin, validateDocument } = await import('@stagecraft/core/document');
    const { EditorProvider } = await import('../EditorProvider.jsx');
    const { PresentationEditor } = await import('../PresentationEditor.jsx');
    const doc = createDocument({ slides: [{ id: 's1', extensions: { stagecraftAuthored: true }, objects: [makeRect('a', 60, 60, 100, 80), makeRect('b', 260, 60, 100, 80), makeText('c', 460, 60)] }] });
    const editor = createEditor({ document: doc, validateDocument, plugins: [documentPlugin, presentationPlugin] });
    const view = render(
      <EditorProvider editor={editor}>
        <PresentationEditor surface="konva" showNotesPanel={false} style={{ width: 900, height: 620 }} />
      </EditorProvider>,
    );
    try {
      const stage = await waitFor(() => {
        const found = Konva.stages.find(candidate => view.container.contains(candidate.content));
        if (!found || found.getLayers().length < 2) throw new Error('stage not ready');
        return found;
      }, { timeout: 8000 });
      await nextFrame();
      const spy = spyDraws(stage);
      try {
        act(() => {
          screen.getByRole('button', { name: 'Select object b' }).click();
        });
        await nextFrame();
        expect(spy.counts.scene).toBe(0);
        expect(spy.counts.overlay).toBeGreaterThanOrEqual(1);
        expect(stage.findOne('Transformer').nodes()[0].name()).toBe('b');
      } finally {
        spy.restore();
      }
    } finally {
      act(() => editor.dispose());
      view.unmount();
    }
  });
});
