import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { createDocument } from '@stagecraft/core/document';
import { buildCanonicalScene } from '@stagecraft/renderer/canonical';
import Konva from 'konva/lib/Core.js';
import KonvaSurfaceShell from './KonvaSurfaceShell.jsx';
import { getStageForContainer, stageOriginMatchesPaper } from '../../test/browserTestUtils.js';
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

async function mount({ zoom = 100, showRulers, inlineEdit = null, width = 300, height = 220, theme = 'light', onRender = () => {} } = {}) {
  localStorage.removeItem('stagecraft.general');
  if (showRulers !== undefined) localStorage.setItem('stagecraft.general', JSON.stringify({ showRulers }));
  const scene = makeScene();
  const props = {
    scene, revision: 0, ownerKey: 'rulers', policyKey: 'rulers', selectionId: 'ruler-text', zoom,
    canMove: () => true, canRotate: () => true, onSelect: () => {}, onMove: () => true,
    inlineEdit,
  };
  function CountedShell(currentProps) {
    onRender();
    return <KonvaSurfaceShell {...currentProps} />;
  }
  const wrap = currentProps => <div className="stagecraft-editor" data-theme={theme} data-testid="host" style={{ position: 'relative', width, height }}><CountedShell {...props} {...currentProps} /></div>;
  const view = render(wrap({}));
  const viewport = view.container.querySelector('[data-konva-scroll-viewport]');
  await waitFor(() => expect(viewport).toBeTruthy());
  const stage = getStageForContainer(Konva, view.container);
  await waitFor(() => expect(stage?.getLayers().length).toBe(2));
  return { ...view, scene, stage, viewport, props, rerenderShell: overrides => view.rerender(wrap(overrides)) };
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
  it('reserves the fixed top and left gutters by default and removes them without shifting the canvas when disabled', async () => {
    const enabled = await mount();
    try {
      const frame = enabled.container.querySelector('[data-konva-viewport-frame]');
      const horizontal = enabled.container.querySelector('[data-konva-ruler="horizontal"]');
      const vertical = enabled.container.querySelector('[data-konva-ruler="vertical"]');
      const corner = enabled.container.querySelector('[data-konva-ruler="corner"]');
      expect(horizontal && vertical && corner).toBeTruthy();
      const viewportRect = enabled.viewport.getBoundingClientRect();
      expect(frame.getBoundingClientRect().left).toBe(viewportRect.left);
      expect(horizontal.getBoundingClientRect().top).toBe(viewportRect.top);
      expect(vertical.getBoundingClientRect().left).toBe(viewportRect.left);
      const stageViewport = enabled.container.querySelector('.stagecraft-konva-stage-viewport');
      expect(stageViewport.getBoundingClientRect().left).toBe(viewportRect.left + 32);
      expect(stageViewport.getBoundingClientRect().top).toBe(viewportRect.top + 32);
      const paperRect = enabled.container.querySelector('.stagecraft-konva-paper-rect').getBoundingClientRect();
      expect(paperRect.left).toBeGreaterThanOrEqual(viewportRect.left + 32);
      expect(paperRect.top).toBeGreaterThanOrEqual(viewportRect.top + 32);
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

  it('bounds the fixed ruler overlay to the scroll viewport client box', async () => {
    const view = await mount({ zoom: 400, width: 300, height: 220 });
    const viewport = view.viewport;
    const originalClientWidth = Object.getOwnPropertyDescriptor(viewport, 'clientWidth');
    const originalClientHeight = Object.getOwnPropertyDescriptor(viewport, 'clientHeight');
    try {
      const rulers = view.container.querySelector('[data-konva-rulers]');
      const horizontal = view.container.querySelector('[data-konva-ruler="horizontal"]');
      const vertical = view.container.querySelector('[data-konva-ruler="vertical"]');
      Object.defineProperty(viewport, 'clientWidth', { configurable: true, value: viewport.clientWidth - 17 });
      Object.defineProperty(viewport, 'clientHeight', { configurable: true, value: viewport.clientHeight - 13 });
      window.dispatchEvent(new Event('resize'));
      await waitFor(() => {
        expect(rulers.getBoundingClientRect().width).toBe(viewport.clientWidth);
        expect(rulers.getBoundingClientRect().height).toBe(viewport.clientHeight);
      });
      const rootRect = rulers.getBoundingClientRect();
      expect(horizontal.getBoundingClientRect().right).toBe(rootRect.right);
      expect(vertical.getBoundingClientRect().bottom).toBe(rootRect.bottom);
      expect(rootRect.width).toBeLessThan(view.container.querySelector('[data-konva-viewport-frame]').getBoundingClientRect().width);
    } finally {
      if (originalClientWidth) Object.defineProperty(viewport, 'clientWidth', originalClientWidth);
      else delete viewport.clientWidth;
      if (originalClientHeight) Object.defineProperty(viewport, 'clientHeight', originalClientHeight);
      else delete viewport.clientHeight;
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
    let listener;
    window.devicePixelRatio = 1;
    window.matchMedia = vi.fn(query => ({
      media: query,
      matches: true,
      addEventListener: (_type, callback) => { listener = callback; },
      removeEventListener: (_type, callback) => { if (listener === callback) listener = null; },
    }));
    const view = await mount();
    try {
      expect(window.matchMedia).toHaveBeenCalledWith('(resolution: 1dppx)');
      window.devicePixelRatio = 2;
      act(() => listener());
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

  it('snaps tick positions and the scrolled track transform to physical pixels at fractional zoom', async () => {
    const previousRatio = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 1.5 });
    const view = await mount({ zoom: 133 });
    try {
      const rulers = view.container.querySelector('[data-konva-rulers]');
      const track = view.container.querySelector('.stagecraft-konva-ruler-track-x');
      const tick = [...view.container.querySelectorAll('[data-ruler-x]')].find(element => (
        Number(element.dataset.rulerX) * 1.33 * 1.5 % 1 !== 0
      ));
      expect(tick).toBeTruthy();
      view.viewport.scrollLeft = 3;
      act(() => view.viewport.dispatchEvent(new Event('scroll')));
      await new Promise(resolve => requestAnimationFrame(() => resolve()));

      const ratio = 1.5;
      const tickInDevicePixels = (tick.getBoundingClientRect().left - rulers.getBoundingClientRect().left) * ratio;
      expect(Math.abs(tickInDevicePixels - Math.round(tickInDevicePixels))).toBeLessThan(0.02);
      const transform = new DOMMatrixReadOnly(getComputedStyle(track).transform);
      expect(Math.abs(transform.m41 * ratio - Math.round(transform.m41 * ratio))).toBeLessThan(0.02);
      expect(10 * 1.33 * ratio % 1).not.toBe(0);
    } finally {
      view.unmount();
      if (previousRatio) Object.defineProperty(window, 'devicePixelRatio', previousRatio);
      else delete window.devicePixelRatio;
    }
  });
});
