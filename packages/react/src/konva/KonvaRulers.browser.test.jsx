import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { createEditor } from '@stagecraft/core/editor';
import { createDocument, documentPlugin, presentationPlugin, validateDocument } from '@stagecraft/core/document';
import { buildCanonicalScene } from '@stagecraft/renderer/canonical';
import { EditorProvider } from '../EditorProvider.jsx';
import { PresentationEditor } from '../PresentationEditor.jsx';
import { expectedStageLayout, mountKonvaShell, stageOriginMatchesPaper } from '../../test/browserTestUtils.js';
import { RULER_GUTTER_PX } from './rulerGeometry.js';
import '../PresentationEditor.css';
import '../styles/main.css';

const PX = 9525;

function makeScene() {
  const doc = createDocument({ slides: [{
    id: 'ruler-slide',
    extensions: { stagecraftAuthored: true },
    objects: [{
      id: 'ruler-text',
      type: 'text',
      geometry: { x: 400 * PX, y: 200 * PX, width: 160 * PX, height: 80 * PX, rotation: 0 },
      extensions: { stagecraftAuthored: true },
      text: { paragraphs: [{
        id: 'paragraph',
        runs: [{ id: 'run', text: 'Ruler alignment', editable: true, style: { typeface: 'Arial', sz: '1800' }, extensions: { stagecraftAuthored: true } }],
      }] },
    }],
  }] });
  return buildCanonicalScene(doc, 'ruler-slide').scene;
}

async function mount({ zoom = 100, showRulers = true, inlineEdit = null, width = 300, height = 220, theme = 'light', onRender = () => {}, scene = makeScene() } = {}) {
  return mountKonvaShell({ scene, zoom, showRulers, inlineEdit, width, height, theme, onRender, selectionId: 'ruler-text' });
}

function expectRulerAligned(view, axis, coordinate, node) {
  const tick = view.container.querySelector(`[data-ruler-${axis}="${coordinate}"]`);
  expect(tick).toBeTruthy();
  const canvas = view.stage.container();
  const canvasRect = canvas.getBoundingClientRect();
  const tickRect = tick.getBoundingClientRect();
  const nodeRect = node.getClientRect();
  if (axis === 'x') expect(Math.abs(tickRect.left - (canvasRect.left + nodeRect.x))).toBeLessThanOrEqual(1);
  else expect(Math.abs(tickRect.top - (canvasRect.top + nodeRect.y))).toBeLessThanOrEqual(1);
}

afterEach(() => {
  cleanup();
  localStorage.removeItem('stagecraft.general');
});

describe('Konva canvas rulers', () => {
  it('reserves fixed gutters when enabled and removes them when disabled', async () => {
    const enabled = await mount({ showRulers: true });
    try {
      const horizontal = enabled.container.querySelector('[data-konva-ruler="horizontal"]');
      const vertical = enabled.container.querySelector('[data-konva-ruler="vertical"]');
      const corner = enabled.container.querySelector('[data-konva-ruler="corner"]');
      expect(horizontal && vertical && corner).toBeTruthy();
      expect(horizontal).toHaveAttribute('aria-hidden', 'true');
      expect(vertical).toHaveAttribute('aria-hidden', 'true');
      expect(corner).toHaveAttribute('aria-hidden', 'true');
      const viewportRect = enabled.viewport.getBoundingClientRect();
      expect(horizontal.getBoundingClientRect().top).toBe(viewportRect.top);
      expect(vertical.getBoundingClientRect().left).toBe(viewportRect.left);
      const stageViewport = enabled.container.querySelector('.stagecraft-konva-stage-viewport');
      const layout = expectedStageLayout(enabled.container, enabled.scene, 100, enabled.showRulers);
      expect(stageViewport.getBoundingClientRect().left).toBe(viewportRect.left + layout.contentLeft);
      expect(stageViewport.getBoundingClientRect().top).toBe(viewportRect.top + layout.contentTop);
      const paperRect = enabled.container.querySelector('.stagecraft-konva-paper-rect').getBoundingClientRect();
      expect(paperRect.left).toBeGreaterThanOrEqual(viewportRect.left + RULER_GUTTER_PX);
      expect(paperRect.top).toBeGreaterThanOrEqual(viewportRect.top + RULER_GUTTER_PX);
    } finally {
      enabled.unmount();
    }

    const disabled = await mount({ showRulers: false });
    try {
      expect(disabled.container.querySelector('[data-konva-ruler]')).toBeNull();
      const stageViewport = disabled.container.querySelector('.stagecraft-konva-stage-viewport');
      const viewportRect = disabled.viewport.getBoundingClientRect();
      expect(stageViewport.getBoundingClientRect().left).toBe(viewportRect.left);
      expect(stageViewport.getBoundingClientRect().top).toBe(viewportRect.top);
      const paperRect = disabled.container.querySelector('.stagecraft-konva-paper-rect').getBoundingClientRect();
      expect(paperRect.left).toBe(viewportRect.left);
      expect(paperRect.top).toBe(viewportRect.top);
      expect(stageOriginMatchesPaper(disabled.stage, disabled.container)).toBe(true);
    } finally {
      disabled.unmount();
    }

    localStorage.setItem('stagecraft.general', JSON.stringify({ showRulers: true }));
    const doc = createDocument({
      id: 'presentation-show-rulers',
      slides: [{ id: 'slide', extensions: { stagecraftAuthored: true }, background: { type: 'solid', color: '#ffffff' }, objects: [] }],
    });
    const editor = createEditor({ document: doc, validateDocument, plugins: [documentPlugin, presentationPlugin] });
    const consumer = render(<EditorProvider editor={editor}><PresentationEditor surface="konva" showRulers={false} showToolbar={false} showSlideList={false} showAttributePanel={false} showNotesPanel={false} /></EditorProvider>);
    try {
      await waitFor(() => expect(consumer.container.querySelector('[data-konva-scroll-viewport]')).toBeTruthy());
      expect(consumer.container.querySelector('[data-konva-ruler]')).toBeNull();
      consumer.rerender(<EditorProvider editor={editor}><PresentationEditor surface="konva" showRulers={undefined} showToolbar={false} showSlideList={false} showAttributePanel={false} showNotesPanel={false} /></EditorProvider>);
      await waitFor(() => expect(consumer.container.querySelector('[data-konva-ruler="horizontal"]')).toBeTruthy());
    } finally {
      act(() => editor.dispose());
      consumer.unmount();
    }

    const storedEditor = createEditor({ document: doc, validateDocument, plugins: [documentPlugin, presentationPlugin] });
    localStorage.setItem('stagecraft.general', JSON.stringify({ showRulers: false }));
    const storedConsumer = render(<EditorProvider editor={storedEditor}><PresentationEditor surface="konva" showToolbar={false} showSlideList={false} showAttributePanel={false} showNotesPanel={false} /></EditorProvider>);
    try {
      await waitFor(() => expect(storedConsumer.container.querySelector('[data-konva-scroll-viewport]')).toBeTruthy());
      expect(storedConsumer.container.querySelector('[data-konva-ruler]')).toBeNull();
    } finally {
      act(() => storedEditor.dispose());
      storedConsumer.unmount();
    }
  });

  it.each([50, 100, 200, 400])('aligns slide-coordinate ticks with canvas points at zoom %s before and after scroll and zoom', async zoom => {
    let renders = 0;
    const view = await mount({ zoom, onRender: () => { renders += 1; } });
    try {
      const node = view.stage.findOne('.ruler-text');
      await waitFor(() => expect(node).toBeTruthy());
      expectRulerAligned(view, 'x', view.scene.nodes[0].frame.x, node);
      expectRulerAligned(view, 'y', view.scene.nodes[0].frame.y, node);
      const majorLabels = [...view.container.querySelectorAll('.stagecraft-konva-ruler-track-x .is-major .stagecraft-konva-ruler-label')];
      expect(majorLabels.every(label => getComputedStyle(label).fontSize === '9px')).toBe(true);
      for (let index = 1; index < majorLabels.length; index++) {
        expect(majorLabels[index].getBoundingClientRect().left - majorLabels[index - 1].getBoundingClientRect().right).toBeGreaterThanOrEqual(0);
      }

      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const beforeScrollRenders = renders;
      view.viewport.scrollLeft = Math.min(100, view.viewport.scrollWidth - view.viewport.clientWidth);
      view.viewport.scrollTop = Math.min(70, view.viewport.scrollHeight - view.viewport.clientHeight);
      act(() => view.viewport.dispatchEvent(new Event('scroll')));
      await waitFor(() => expect(stageOriginMatchesPaper(view.stage, view.container)).toBe(true));
      expect(renders).toBe(beforeScrollRenders);
      expectRulerAligned(view, 'x', view.scene.nodes[0].frame.x, node);
      expectRulerAligned(view, 'y', view.scene.nodes[0].frame.y, node);
      const viewportRect = view.viewport.getBoundingClientRect();
      expect(view.container.querySelector('[data-konva-ruler="horizontal"]').getBoundingClientRect().top).toBe(viewportRect.top);
      expect(view.container.querySelector('[data-konva-ruler="vertical"]').getBoundingClientRect().left).toBe(viewportRect.left);

      const nextZoom = zoom === 400 ? 200 : zoom * 2;
      view.rerenderShell({ zoom: nextZoom });
      await waitFor(() => expect(view.stage.scaleX()).toBeCloseTo(960 * nextZoom / 100 / view.scene.width));
      expectRulerAligned(view, 'x', view.scene.nodes[0].frame.x, node);
      expectRulerAligned(view, 'y', view.scene.nodes[0].frame.y, node);
    } finally {
      view.unmount();
    }
  });

  it.each([25, 50])('keeps rulers aligned to a fitted, centred slide at %s%% zoom', async zoom => {
    const view = await mount({ zoom, width: 700, height: 500 });
    try {
      const layout = expectedStageLayout(view.container, view.scene, zoom, true);
      expect(layout.paperLeft).toBeGreaterThan(layout.contentLeft);
      const node = view.stage.findOne('.ruler-text');
      expectRulerAligned(view, 'x', view.scene.nodes[0].frame.x, node);
      expectRulerAligned(view, 'y', view.scene.nodes[0].frame.y, node);
    } finally {
      view.unmount();
    }
  });

  it.each([50, 100, 200])('keeps four-digit vertical labels clear of tick lines at zoom %s in light and dark themes', async zoom => {
    const scene = { ...makeScene(), width: 1920, height: 1080 };
    for (const theme of ['light', 'dark']) {
      const view = await mount({ zoom, width: 700, height: 600, theme, scene });
      try {
        const labels = [...view.container.querySelectorAll('.stagecraft-konva-ruler-track-y .is-major .stagecraft-konva-ruler-label')]
          .filter(label => label.textContent.length === 4);
        expect(labels.length).toBeGreaterThan(0);
        const ticks = [...view.container.querySelectorAll('.stagecraft-konva-ruler-track-y .stagecraft-konva-ruler-tick')];
        for (const label of labels) {
          const labelRect = label.getBoundingClientRect();
          for (const tick of ticks) {
            const tickRect = tick.getBoundingClientRect();
            const lineWidth = parseFloat(getComputedStyle(tick, '::before').width);
            const lineHeight = 1 / window.devicePixelRatio;
            const lineRect = { left: tickRect.right - lineWidth, right: tickRect.right, top: tickRect.top, bottom: tickRect.top + lineHeight };
            const intersects = labelRect.left < lineRect.right && labelRect.right > lineRect.left
              && labelRect.top < lineRect.bottom && labelRect.bottom > lineRect.top;
            expect(intersects, `${theme} ${zoom}% label ${label.textContent} overlaps tick ${tick.dataset.rulerY}`).toBe(false);
          }
        }
      } finally {
        view.unmount();
      }
    }
  });

  it('keeps every rotated vertical label fully inside the rail at DPR 2', async () => {
    const descriptor = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 2 });
    const scene = { ...makeScene(), width: 1920, height: 1080 };
    const view = await mount({ zoom: 200, width: 700, height: 2400, scene });
    try {
      const rail = view.container.querySelector('[data-konva-ruler="vertical"]');
      const railRect = rail.getBoundingClientRect();
      const labels = [...view.container.querySelectorAll('.stagecraft-konva-ruler-track-y .stagecraft-konva-ruler-label')];
      expect(labels.length).toBeGreaterThan(0);
      for (const label of labels) {
        const rect = label.getBoundingClientRect();
        expect(rect.left, `label ${label.textContent} left`).toBeGreaterThanOrEqual(railRect.left);
        expect(rect.right, `label ${label.textContent} right`).toBeLessThanOrEqual(railRect.right);
        expect(rect.top, `label ${label.textContent} top`).toBeGreaterThanOrEqual(railRect.top);
        expect(rect.bottom, `label ${label.textContent} bottom`).toBeLessThanOrEqual(railRect.bottom);
      }
    } finally {
      view.unmount();
      if (descriptor) Object.defineProperty(window, 'devicePixelRatio', descriptor);
      else delete window.devicePixelRatio;
    }
  });

  it.each([100, 400])('keeps inline text and the selected Transformer aligned to rulers while scrolled at %s%%', async zoom => {
    const inlineEdit = { objectId: 'ruler-text', runId: 'run', draft: 'Editing ruler text' };
    const view = await mount({ zoom, inlineEdit });
    try {
      view.viewport.scrollLeft = Math.min(420, view.viewport.scrollWidth - view.viewport.clientWidth);
      view.viewport.scrollTop = Math.min(260, view.viewport.scrollHeight - view.viewport.clientHeight);
      const scrollLeft = view.viewport.scrollLeft;
      const scrollTop = view.viewport.scrollTop;
      act(() => view.viewport.dispatchEvent(new Event('scroll')));
      const node = view.stage.findOne('.ruler-text');
      await waitFor(() => expect(stageOriginMatchesPaper(view.stage, view.container)).toBe(true));
      const editor = view.container.querySelector('.stagecraft-konva-inline-frame');
      const editorRect = editor.getBoundingClientRect();
      const canvasRect = view.stage.container().getBoundingClientRect();
      const nodeRect = node.getClientRect();
      expect(Math.abs(editorRect.left - (canvasRect.left + nodeRect.x))).toBeLessThanOrEqual(1);
      expect(Math.abs(editorRect.top - (canvasRect.top + nodeRect.y))).toBeLessThanOrEqual(1);
      expect(view.stage.findOne('Transformer').nodes()).toHaveLength(0);

      view.rerenderShell({ inlineEdit: null });
      await waitFor(() => {
        const transformer = view.stage.findOne('Transformer');
        expect(transformer).toBeTruthy();
        expect(transformer.nodes()).toEqual([node]);
      });
      expectRulerAligned(view, 'x', view.scene.nodes[0].frame.x, node);
      expectRulerAligned(view, 'y', view.scene.nodes[0].frame.y, node);
    } finally {
      view.unmount();
    }
  });

  it('keeps clicks on a sticky ruler rail from reaching an inline editor underneath', async () => {
    const view = await mount({ zoom: 100, inlineEdit: { objectId: 'ruler-text', runId: 'run', draft: 'Editing ruler text' } });
    try {
      const horizontal = view.container.querySelector('[data-konva-ruler="horizontal"]');
      const initialRailRect = horizontal.getBoundingClientRect();
      const initialEditorRect = view.container.querySelector('.stagecraft-konva-inline-frame').getBoundingClientRect();
      const initialViewportRect = view.viewport.getBoundingClientRect();
      view.viewport.scrollTop = Math.max(0, view.viewport.scrollTop + initialEditorRect.top - initialRailRect.top - 4);
      view.viewport.scrollLeft = Math.max(0, view.viewport.scrollLeft + initialEditorRect.left + initialEditorRect.width / 2 - (initialViewportRect.left + initialViewportRect.width / 2));
      act(() => view.viewport.dispatchEvent(new Event('scroll')));
      const editor = view.container.querySelector('.stagecraft-konva-inline-frame');
      expect(editor).toBeTruthy();
      const railRect = horizontal.getBoundingClientRect();
      const viewportRect = view.viewport.getBoundingClientRect();
      const hitY = railRect.top + railRect.height / 2;
      const editorRect = editor.getBoundingClientRect();
      const overlapLeft = Math.max(railRect.left, editorRect.left, viewportRect.left);
      const overlapRight = Math.min(railRect.right, editorRect.right, viewportRect.right);
      expect(overlapRight).toBeGreaterThan(overlapLeft);
      const hitX = (overlapLeft + overlapRight) / 2;
      expect(hitX).toBeGreaterThanOrEqual(editorRect.left);
      expect(hitX).toBeLessThan(editorRect.right);
      expect(hitY).toBeGreaterThanOrEqual(editorRect.top);
      expect(hitY).toBeLessThan(editorRect.bottom);
      const target = document.elementFromPoint(hitX, hitY);
      expect(target?.closest('[data-konva-ruler="horizontal"]')).toBe(horizontal);
      expect(target).not.toBe(editor);
    } finally {
      view.unmount();
    }
  });

  it.each([1, 2])('uses a one-device-pixel tick at DPR %i', async dpr => {
    const descriptor = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: dpr });
    const view = await mount();
    try {
      const tick = view.container.querySelector('[data-ruler-x="100"]');
      const lineTransform = new DOMMatrixReadOnly(getComputedStyle(tick, '::before').transform);
      expect(lineTransform.a * dpr).toBeCloseTo(1, 5);
      const horizontalMinor = [...view.container.querySelectorAll('[data-ruler-x]')].find(element => !element.classList.contains('is-major'));
      expect(parseFloat(getComputedStyle(tick, '::before').height)).toBeGreaterThan(
        parseFloat(getComputedStyle(horizontalMinor, '::before').height),
      );
      const verticalTicks = [...view.container.querySelectorAll('[data-ruler-y]')];
      const verticalMajor = verticalTicks.find(element => element.classList.contains('is-major'));
      const verticalMinor = verticalTicks.find(element => !element.classList.contains('is-major'));
      expect(parseFloat(getComputedStyle(verticalMajor, '::before').width)).toBeGreaterThan(
        parseFloat(getComputedStyle(verticalMinor, '::before').width),
      );
    } finally {
      view.unmount();
      if (descriptor) Object.defineProperty(window, 'devicePixelRatio', descriptor);
      else delete window.devicePixelRatio;
    }
  });

  it('asks the browser for a dark colour scheme at the theme root, so every scroller and control follows', async () => {
    const light = await mount();
    try {
      expect(getComputedStyle(light.container.querySelector('.stagecraft-editor')).colorScheme).toBe('light');
      expect(getComputedStyle(light.viewport).colorScheme).toBe('light');
    } finally {
      light.unmount();
    }

    const dark = await mount({ theme: 'dark' });
    try {
      expect(getComputedStyle(dark.container.querySelector('.stagecraft-editor')).colorScheme).toBe('dark');
      // Inherited, so the canvas scroller and any native control inside the editor follow without a
      // rule of their own. The select stands in for the editor's own inputs and pickers.
      expect(getComputedStyle(dark.viewport).colorScheme).toBe('dark');
      const nativeControl = document.createElement('select');
      dark.container.querySelector('.stagecraft-editor').append(nativeControl);
      try {
        expect(getComputedStyle(nativeControl).colorScheme).toBe('dark');
      } finally {
        nativeControl.remove();
      }
    } finally {
      dark.unmount();
    }
  });

  it('uses the editor theme surface and line tokens in dark mode', async () => {
    const light = await mount();
    const lightBackground = getComputedStyle(light.container.querySelector('[data-konva-ruler="horizontal"]')).backgroundColor;
    const lightCanvasBackground = getComputedStyle(light.viewport).backgroundColor;
    const lightBorder = getComputedStyle(light.container.querySelector('[data-konva-ruler="horizontal"]'), '::after').backgroundColor;
    expect(lightBackground).not.toBe(lightCanvasBackground);
    light.unmount();

    const dark = await mount({ theme: 'dark' });
    try {
      const darkRuler = getComputedStyle(dark.container.querySelector('[data-konva-rulers]'));
      const darkBackground = getComputedStyle(dark.container.querySelector('[data-konva-ruler="horizontal"]')).backgroundColor;
      const darkCanvasBackground = getComputedStyle(dark.viewport).backgroundColor;
      const darkBorder = getComputedStyle(dark.container.querySelector('[data-konva-ruler="horizontal"]'), '::after').backgroundColor;
      expect(darkBackground).not.toBe(lightBackground);
      expect(darkBackground).not.toBe(darkCanvasBackground);
      expect(darkBorder).not.toBe(lightBorder);
      const expectedDarkInk = getComputedStyle(dark.container.querySelector('.stagecraft-editor')).getPropertyValue('--ink-2').trim();
      expect(darkRuler.color).toBe(expectedDarkInk);
      expect(getComputedStyle(dark.container.querySelector('.stagecraft-konva-ruler-label')).color).toBe(expectedDarkInk);
    } finally {
      dark.unmount();
    }
  });

  it('keeps sticky ruler rails pinned to and clipped by the scroll viewport', async () => {
    const view = await mount({ zoom: 400, width: 300, height: 220 });
    const viewport = view.viewport;
    try {
      const horizontal = view.container.querySelector('[data-konva-ruler="horizontal"]');
      const vertical = view.container.querySelector('[data-konva-ruler="vertical"]');
      viewport.scrollLeft = viewport.scrollWidth - viewport.clientWidth;
      viewport.scrollTop = viewport.scrollHeight - viewport.clientHeight;
      act(() => viewport.dispatchEvent(new Event('scroll')));
      await waitFor(() => {
        const rect = viewport.getBoundingClientRect();
        expect(horizontal.getBoundingClientRect().top).toBe(rect.top);
        expect(vertical.getBoundingClientRect().left).toBe(rect.left);
      });
      const rect = viewport.getBoundingClientRect();
      expect(document.elementFromPoint(rect.right - 2, rect.top + 10)?.closest('[data-konva-scroll-viewport]')).toBe(viewport);
      expect(document.elementFromPoint(rect.left + 10, rect.bottom - 2)?.closest('[data-konva-scroll-viewport]')).toBe(viewport);
      expect(document.elementFromPoint(rect.right + 2, rect.top + 10)?.closest('[data-konva-scroll-viewport]')).toBeNull();
    } finally {
      view.unmount();
    }
  });

  it('anchors ruler ticks on the canvas-side edge of each rail', async () => {
    const view = await mount();
    try {
      const horizontalTick = view.container.querySelector('[data-ruler-x="100"]');
      const verticalTick = view.container.querySelector('[data-ruler-y="100"]');
      expect(getComputedStyle(horizontalTick, '::before').bottom).toBe('0px');
      expect(getComputedStyle(verticalTick, '::before').right).toBe('0px');
    } finally {
      view.unmount();
    }
  });

  it('updates tick pixel snapping when the display DPR changes', async () => {
    const previousRatio = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
    const previousMatchMedia = window.matchMedia;
    // More than one component subscribes through the shared hook now, so the fake has to keep
    // every listener and fire them all: the old single-listener fake only reached the last one.
    const listeners = new Set();
    window.devicePixelRatio = 1;
    window.matchMedia = vi.fn(query => ({
      media: query,
      matches: true,
      addEventListener: (_type, callback) => { listeners.add(callback); },
      removeEventListener: (_type, callback) => { listeners.delete(callback); },
    }));
    const view = await mount();
    try {
      expect(window.matchMedia).toHaveBeenCalledWith('(resolution: 1dppx)');
      window.devicePixelRatio = 2;
      act(() => { for (const listener of [...listeners]) listener(); });
      await waitFor(() => {
        expect(view.container.querySelector('[data-konva-rulers]').style.getPropertyValue('--konva-ruler-pixel-scale')).toBe('0.5');
        expect(window.matchMedia).toHaveBeenLastCalledWith('(resolution: 2dppx)');
      });
    } finally {
      view.unmount();
      window.matchMedia = previousMatchMedia;
      if (previousRatio) Object.defineProperty(window, 'devicePixelRatio', previousRatio);
      else delete window.devicePixelRatio;
    }
  });

  it.each([1, 1.5, 2])('keeps tick offsets on the slide-relative device grid at DPR %s', async ratio => {
    const descriptor = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: ratio });
    const view = await mount({ zoom: 133, showRulers: true });
    try {
      const canvasRect = view.stage.container().getBoundingClientRect();
      const ticks = [...view.container.querySelectorAll('[data-ruler-x]')];
      for (const tick of ticks) {
        const offset = (tick.getBoundingClientRect().left - canvasRect.left) * ratio;
        expect(Math.abs(offset - Math.round(offset))).toBeLessThan(0.02);
        const line = new DOMMatrixReadOnly(getComputedStyle(tick, '::before').transform);
        expect(line.a * ratio).toBeCloseTo(1, 5);
      }
    } finally {
      view.unmount();
      if (descriptor) Object.defineProperty(window, 'devicePixelRatio', descriptor);
      else delete window.devicePixelRatio;
    }
  });

  it('snaps tick positions to the device grid when the centred paper origin is fractional', async () => {
    const previousRatio = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 1.5 });
    const view = await mount({ zoom: 25, width: 1401, height: 1001 });
    try {
      const layout = expectedStageLayout(view.container, view.scene, 25, true);
      const origin = layout.paperLeft - layout.contentLeft;
      // The whole point of the case: the paper is centred, so its origin is not on the device grid.
      expect((origin * 1.5) % 1).not.toBe(0);
      const rail = view.container.querySelector('[data-konva-ruler="horizontal"]');
      const railRect = rail.getBoundingClientRect();
      const ticks = [...view.container.querySelectorAll('[data-ruler-x]')];
      expect(ticks.length).toBeGreaterThan(2);
      for (const tick of ticks) {
        const offset = (tick.getBoundingClientRect().left - railRect.left) * 1.5;
        expect(Math.abs(offset - Math.round(offset)), `tick ${tick.dataset.rulerX}`).toBeLessThan(0.02);
      }
    } finally {
      view.unmount();
      if (previousRatio) Object.defineProperty(window, 'devicePixelRatio', previousRatio);
      else delete window.devicePixelRatio;
    }
  });

  it('keeps a constant vertical label-to-tick gap regardless of the digit count', async () => {
    const scene = { ...makeScene(), width: 1920, height: 1080 };
    const view = await mount({ zoom: 100, width: 700, height: 600, scene });
    try {
      const labels = [...view.container.querySelectorAll('.stagecraft-konva-ruler-track-y .is-major .stagecraft-konva-ruler-label')];
      expect(new Set(labels.map(label => label.textContent.length)).size).toBeGreaterThan(1);
      const gaps = labels.map(label => {
        const tick = label.closest('.stagecraft-konva-ruler-tick');
        const tickRect = tick.getBoundingClientRect();
        const lineWidth = parseFloat(getComputedStyle(tick, '::before').width);
        return +(tickRect.right - lineWidth - label.getBoundingClientRect().right).toFixed(3);
      });
      expect(new Set(gaps.map(gap => Math.round(gap * 100))).size, JSON.stringify(gaps)).toBe(1);
      expect(Math.min(...gaps)).toBeGreaterThan(0);
    } finally {
      view.unmount();
    }
  });

  it('keeps every tick on the absolute device grid at fractional zoom and centred origin', async () => {
    const previousRatio = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 1.5 });
    const view = await mount({ zoom: 133, width: 1401, height: 1001 });
    try {
      const ratio = 1.5;
      const layout = expectedStageLayout(view.container, view.scene, 133, true);
      // The paper is centred, so its origin is not on the device grid: snapping the offset alone
      // would leave every tick off-grid by the origin's remainder.
      expect(layout.paperLeft % (1 / ratio)).not.toBe(0);
      const track = view.container.querySelector('.stagecraft-konva-ruler-track-x');
      const trackRect = track.getBoundingClientRect();
      const ticks = [...view.container.querySelectorAll('[data-ruler-x]')];
      expect(ticks.length).toBeGreaterThan(2);
      for (const element of ticks) {
        const position = (element.getBoundingClientRect().left - trackRect.left) * ratio;
        expect(Math.abs(position - Math.round(position)), `tick ${element.dataset.rulerX}`).toBeLessThan(0.02);
        const lineTransform = new DOMMatrixReadOnly(getComputedStyle(element, '::before').transform);
        expect(lineTransform.a * ratio).toBeCloseTo(1, 5);
      }
      // Against the painted slide origin (the paper rect, positioned from the same value the ticks
      // use) every snapped tick can only be half a device pixel off, because one rounding is applied
      // to the whole position. Rounding the origin and the offset separately stacks two roundings.
      const paperRect = view.container.querySelector('.stagecraft-konva-paper-rect').getBoundingClientRect();
      for (const element of ticks) {
        const measuredOffset = element.getBoundingClientRect().left - paperRect.left;
        const continuousOffset = Number(element.dataset.rulerX) * layout.scale;
        expect(
          Math.abs((measuredOffset - continuousOffset) * ratio),
          `tick ${element.dataset.rulerX} residual`,
        ).toBeLessThanOrEqual(0.5 + 0.01);
      }
    } finally {
      view.unmount();
      if (previousRatio) Object.defineProperty(window, 'devicePixelRatio', previousRatio);
      else delete window.devicePixelRatio;
    }
  });});
