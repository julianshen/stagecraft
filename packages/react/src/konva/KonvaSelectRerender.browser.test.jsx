import { Suspense, startTransition } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, act } from '@testing-library/react';
import { createDocument } from '@stagecraft/core/document';
import { buildCanonicalScene } from '@stagecraft/renderer/canonical';
import Konva from 'konva/lib/Core.js';
import KonvaSurfaceShell from './KonvaSurfaceShell.jsx';
import { getStageForContainer, waitForKonvaCanvas } from '../../test/browserTestUtils.js';
import { EMU_PER_PX } from './transformGeometry.js';
import '../PresentationEditor.css';

// The shell lays its canvas out from its container's height, so the test host has to carry one.
const hostStyle = document.createElement('style');
hostStyle.textContent = '.stagecraft-presentation-workspace { height: 700px !important; } .stagecraft-presentation-canvas { height: 700px !important; }';
beforeEach(() => document.head.append(hostStyle));
afterEach(() => {
  cleanup();
  hostStyle.remove();
});

const HOST_SIZE = { width: 900, height: 620, position: 'relative' };

function makeRect(id, xPt, yPt, wPt, hPt, extra = {}) {
  return {
    id,
    type: 'shape',
    shape: 'rect',
    fill: '#0ea5e9',
    geometry: { x: xPt * EMU_PER_PX, y: yPt * EMU_PER_PX, width: wPt * EMU_PER_PX, height: hPt * EMU_PER_PX, rotation: 0 },
    extensions: { stagecraftAuthored: true },
    ...extra,
  };
}

function makeText(id, xPt, yPt, text = 'Text') {
  return {
    id,
    type: 'text',
    geometry: {
      x: xPt * EMU_PER_PX, y: yPt * EMU_PER_PX, width: 160 * EMU_PER_PX, height: 80 * EMU_PER_PX, rotation: 0,
    },
    extensions: { stagecraftAuthored: true },
    text: { paragraphs: [{ id: `${id}-p`, runs: [{ id: `${id}-r`, text, editable: true, style: { typeface: 'Arial', sz: '1800', color: '#111827' }, extensions: { stagecraftAuthored: true } }] }] },
  };
}

function sceneWith(objects) {
  const doc = createDocument({ slides: [{ id: 's1', extensions: { stagecraftAuthored: true }, objects }] });
  return buildCanonicalScene(doc, 's1').scene;
}

const nextFrame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));

async function waitForStage(container, scene) {
  // waitForKonvaCanvas also waits for the viewport-sized stage, so a pending resize redraw cannot
  // land inside a later spy window.
  await waitForKonvaCanvas(container, scene);
  const stage = await waitFor(() => getStageForContainer(Konva, container), { timeout: 8000 });
  await nextFrame();
  return stage;
}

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
    <div style={HOST_SIZE}>
      <KonvaSurfaceShell {...props} />
    </div>,
  );
  const stage = await waitForStage(result.container, scene);
  return { ...result, props, stage };
}

/** Re-render the mounted shell with one or more props replaced. */
const rerenderShell = (view, overrides = {}) => act(() => {
  view.rerender(
    <div style={HOST_SIZE}>
      <KonvaSurfaceShell {...view.props} {...overrides} />
    </div>,
  );
});

function spyDraws(stage) {
  const layers = stage.getLayers();
  // A capture draws the same layer into an offscreen canvas (Node.toCanvas passes it as the first
  // argument), so the target canvas — not a stack trace — says whether a draw reached the screen.
  const counts = { scene: 0, overlay: 0, sceneCapture: 0, overlayCapture: 0 };
  const original = Konva.Layer.prototype.drawScene;
  const spy = vi.spyOn(Konva.Layer.prototype, 'drawScene').mockImplementation(function patched(...args) {
    const index = layers.indexOf(this);
    if (index === 0 || index === 1) {
      const key = index === 0 ? 'scene' : 'overlay';
      const target = args[0];
      if (target && target !== this.getCanvas()) counts[`${key}Capture`] += 1;
      else counts[key] += 1;
    }
    return original.apply(this, args);
  });
  return { counts, restore: () => spy.mockRestore() };
}

/** Press a node through real events at a point that hit-tests to it; release stays optional. */
function pressOnNode(stage, node, pointerId = 91, { release = true } = {}) {
  const box = node.getClientRect();
  let point = null;
  for (const fx of [0.5, 0.35, 0.65, 0.2, 0.8]) {
    for (const fy of [0.5, 0.35, 0.65, 0.2, 0.8]) {
      const candidate = { x: box.x + box.width * fx, y: box.y + box.height * fy };
      if (stage.getIntersection(candidate) === node) { point = candidate; break; }
    }
    if (point) break;
  }
  if (!point) throw new Error(`No hit-tested point on ${node.name()}`);
  // Konva turns a client point into its hit-test space as (client - contentRect) / cssScale, where
  // cssScale is the content element's CSS size over the stage's own width — not the stage scale.
  // It also binds its DOM listeners on the inner content element, not on the container it was given.
  const content = stage.content.getBoundingClientRect();
  const cssScaleX = content.width / stage.width();
  const cssScaleY = content.height / stage.height();
  const clientX = content.left + point.x * cssScaleX;
  const clientY = content.top + point.y * cssScaleY;
  const base = { bubbles: true, cancelable: true, clientX, clientY, pointerId, pointerType: 'mouse', isPrimary: true };
  act(() => {
    stage.content.dispatchEvent(new PointerEvent('pointerdown', { ...base, button: 0, buttons: 1 }));
    stage.content.dispatchEvent(new MouseEvent('mousedown', { ...base, button: 0, buttons: 1, detail: 1 }));
    if (!release) return;
    stage.content.dispatchEvent(new PointerEvent('pointerup', { ...base, button: 0, buttons: 0 }));
    stage.content.dispatchEvent(new MouseEvent('mouseup', { ...base, button: 0, buttons: 0, detail: 1 }));
  });
  return point;
}

describe('Konva selection re-render cost', () => {
  it('repaints only the overlay layer when the selection changes', async () => {
    const view = await mountShell({ selectionId: 'a' });
    try {
      const spy = spyDraws(view.stage);
      try {
        rerenderShell(view, { selectionId: 'b' });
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

  it('keeps handlers on committed props when a render is discarded', async () => {
    // React runs a component body and can then throw the render away (a transition that suspends).
    // The latest-props ref must survive that: a drag on the committed selection must still commit,
    // and the selection from the discarded render must never reach a handler.
    let release;
    const gate = { promise: new Promise(resolve => { release = resolve; }), done: false };
    function Suspender() {
      if (!gate.done) throw gate.promise;
      return null;
    }
    const moves = [];
    const objects = [makeRect('a', 60, 60, 100, 80), makeRect('b', 260, 60, 100, 80)];
    const scene = sceneWith(objects);
    const baseProps = { scene, revision: 0, ownerKey: {}, policyKey: {}, zoom: 100, readOnly: false, canMove: () => true, canRotate: () => true, onSelect: () => {}, onError: () => {} };
    const Harness = ({ selectionId, suspending }) => (
      <div style={HOST_SIZE}>
        <Suspense fallback={null}>
          <KonvaSurfaceShell {...baseProps} selectionId={selectionId} onMove={payload => { moves.push(payload); return true; }} />
          {suspending ? <Suspender /> : null}
        </Suspense>
      </div>
    );
    const view = render(<Harness selectionId="a" suspending={false} />);
    try {
      const stage = await waitForStage(view.container, scene);
      act(() => {
        startTransition(() => view.rerender(<Harness selectionId="b" suspending />));
      });
      // Nothing from that render committed: 'a' is still selected and must still be draggable.
      const aNode = stage.findOne('.a');
      act(() => {
        aNode.fire('dragstart', { evt: { buttons: 1 }, target: aNode });
        aNode.position({ x: aNode.x() + 40, y: aNode.y() });
        aNode.fire('dragend', { evt: { buttons: 1 }, target: aNode });
      });
      expect(moves).toHaveLength(1);
      expect(moves[0].objectId).toBe('a');
    } finally {
      gate.done = true;
      release();
      await nextFrame().catch(() => {});
      view.unmount();
    }
  });

  it('repaints the scene layer when the scene changes at the same revision', async () => {
    const view = await mountShell({ selectionId: 'a' });
    try {
      const edited = sceneWith([makeRect('a', 60, 60, 100, 80), makeRect('b', 260, 60, 100, 80), makeText('c', 460, 60, 'Edited text')]);
      const spy = spyDraws(view.stage);
      try {
        rerenderShell(view, { scene: edited, revision: 0 });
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
      rerenderShell(view, { revision: 7 });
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
        rerenderShell(view, { readOnly: true });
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
      rerenderShell(view, { selectionId: 'b' });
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
      expect(Math.round(moves[0].geometry.x)).toBeGreaterThan(260 * EMU_PER_PX);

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
    const objects = [makeRect('a', 60, 60, 100, 80), makeRect('b', 260, 60, 100, 80), makeText('c', 460, 60)];
    const doc = createDocument({ slides: [{ id: 's1', extensions: { stagecraftAuthored: true }, objects }] });
    const editor = createEditor({ document: doc, validateDocument, plugins: [documentPlugin, presentationPlugin] });
    const view = render(
      <EditorProvider editor={editor}>
        <PresentationEditor surface="konva" showNotesPanel={false} style={{ width: 900, height: 620 }} />
      </EditorProvider>,
    );
    try {
      const stage = await waitForStage(view.container, sceneWith(objects));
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

describe('Konva selection repaint through a canvas press', () => {
  // The request's path: a press on the canvas goes through handleStagePointerDown and its
  // clearStaticCache() branch, not through the object list or a selection prop.
  async function mountEditorAt(objects) {
    const { createEditor } = await import('@stagecraft/core/editor');
    const { documentPlugin, presentationPlugin, validateDocument } = await import('@stagecraft/core/document');
    const { EditorProvider } = await import('../EditorProvider.jsx');
    const { PresentationEditor } = await import('../PresentationEditor.jsx');
    const doc = createDocument({ slides: [{ id: 's1', extensions: { stagecraftAuthored: true }, objects }] });
    const editor = createEditor({ document: doc, validateDocument, plugins: [documentPlugin, presentationPlugin] });
    const view = render(
      <EditorProvider editor={editor}>
        <PresentationEditor surface="konva" showNotesPanel={false} style={{ width: 900, height: 620 }} />
      </EditorProvider>,
    );
    const stage = await waitForStage(view.container, sceneWith(objects));
    return { view, editor, stage, dispose: () => { act(() => editor.dispose()); view.unmount(); } };
  }

  it('selects an unselected node from a canvas press without repainting the scene layer', async () => {
    const objects = [makeRect('a', 60, 60, 100, 80), makeRect('b', 560, 60, 100, 80), makeText('c', 1060, 60)];
    const session = await mountEditorAt(objects);
    try {
      const bNode = session.stage.findOne('.b');
      const spy = spyDraws(session.stage);
      try {
        const point = pressOnNode(session.stage, bNode);
        // The press really landed on b, not on a neighbour.
        expect(session.stage.getIntersection(point)).toBe(bNode);
        await nextFrame();
        expect(session.stage.findOne('Transformer').nodes()[0].name()).toBe('b');
        expect(spy.counts.overlay).toBeGreaterThanOrEqual(1);
        // Nothing about the selection may repaint the 256-object scene layer on screen.
        expect(spy.counts.scene).toBe(0);
        expect(spy.counts.sceneCapture).toBe(0);
      } finally {
        spy.restore();
      }
    } finally {
      session.dispose();
    }
  });

  it('retires a live snapshot with one scene repaint when a canvas press moves the selection', async () => {
    const objects = [makeRect('a', 60, 60, 100, 80), makeRect('b', 560, 60, 100, 80), makeText('c', 1060, 60)];
    const session = await mountEditorAt(objects);
    try {
      const aNode = session.stage.findOne('.a');
      const bNode = session.stage.findOne('.b');
      pressOnNode(session.stage, aNode, 92);
      await nextFrame();
      expect(session.stage.findOne('Transformer').nodes()[0].name()).toBe('a');
      // Pressing the selected node is the prewarm path, and it snapshots the scene into cache
      // slices — but only while the pointer is down: a click without a drag discards them again, so
      // the press has to stay held for the snapshot to be live when the next press arrives.
      pressOnNode(session.stage, aNode, 93, { release: false });
      await nextFrame();
      expect(session.stage.find('.__konva-static-cache').length).toBeGreaterThan(0);

      // While the snapshot is live the real shapes are hidden and the cache images do not listen,
      // so the rest of the scene is not hit-testable: a second pointer's press arrives as a targeted
      // event rather than a hit-tested one. That is the multi-pointer case the guard protects.
      const bBox = bNode.getClientRect();
      expect(session.stage.getIntersection({ x: bBox.x + bBox.width / 2, y: bBox.y + bBox.height / 2 })).not.toBe(bNode);

      const spy = spyDraws(session.stage);
      try {
        act(() => {
          session.stage.fire('pointerdown', { evt: { button: 0, buttons: 1, isPrimary: true, pointerId: 94 }, target: bNode });
          bNode.fire('mousedown', { evt: { button: 0, buttons: 1, isPrimary: true, pointerId: 94 } });
        });
        await nextFrame();
        expect(session.stage.findOne('Transformer').nodes()[0].name()).toBe('b');
        // Retiring a live snapshot must restore the shapes it hid, so exactly one on-screen scene
        // repaint is correct here — and it is the only one: the selection itself adds nothing.
        expect(session.stage.find('.__konva-static-cache')).toHaveLength(0);
        expect(spy.counts.scene).toBe(1);
        expect(spy.counts.sceneCapture).toBe(0);
        expect(spy.counts.overlay).toBeGreaterThanOrEqual(1);
      } finally {
        spy.restore();
      }
    } finally {
      session.dispose();
    }
  });
});
