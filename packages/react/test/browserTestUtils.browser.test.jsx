import { afterEach, describe, expect, it } from 'vitest';
import Konva from 'konva/lib/Core.js';
import { Rect } from 'konva/lib/shapes/Rect.js';
import { waitForHit } from './browserTestUtils.js';

let stage;

function mountStage() {
  const container = document.createElement('div');
  document.body.append(container);
  stage = new Konva.Stage({ container, width: 200, height: 200 });
  const layer = new Konva.Layer();
  stage.add(layer);
  return layer;
}

afterEach(() => {
  const container = stage?.container();
  stage?.destroy();
  container?.remove();
  stage = undefined;
});

describe('waitForHit', () => {
  it('waits for the frame that draws the hit graph, then resolves with the pressed point', async () => {
    const layer = mountStage();
    const node = new Rect({ name: 'target', x: 40, y: 50, width: 60, height: 40, fill: 'red' });
    layer.add(node);
    layer.batchDraw();
    expect(stage.getIntersection(node.getAbsolutePosition())).toBeNull();

    await expect(waitForHit(stage, node)).resolves.toEqual({ x: 40, y: 50 });
    expect(stage.getIntersection({ x: 40, y: 50 })).toBe(node);
  });

  it('waits out a frame that a busy machine draws more than a second late', async () => {
    const layer = mountStage();
    const node = new Rect({ name: 'target', x: 40, y: 50, width: 60, height: 40, fill: 'red' });
    setTimeout(() => layer.add(node), 1300); // which draws it

    await expect(waitForHit(stage, node)).resolves.toEqual({ x: 40, y: 50 });
  });

  it('presses an explicit point and re-reads a node getter on every poll', async () => {
    const layer = mountStage();
    const node = new Rect({ name: 'target', x: 40, y: 50, width: 60, height: 40, fill: 'red' });
    const replaced = new Rect({ name: 'replaced', x: 150, y: 150, width: 20, height: 20, fill: 'blue' });
    layer.add(node, replaced);
    layer.draw();
    let reads = 0;
    const current = () => { reads += 1; return reads < 3 ? replaced : node; };

    await expect(waitForHit(stage, current, { point: () => ({ x: 70, y: 70 }) })).resolves.toEqual({ x: 70, y: 70 });
    expect(reads).toBeGreaterThanOrEqual(3);
  });

  it('rejects naming a node getter that finds nothing', async () => {
    mountStage();

    await expect(waitForHit(stage, () => stage.findOne('.missing'), { timeout: 100 })).rejects.toThrow('node to hit not found');
  });

  it('rejects naming the shape that the press would reach instead', async () => {
    const layer = mountStage();
    const under = new Rect({ name: 'under', x: 40, y: 50, width: 60, height: 40, fill: 'red' });
    const cover = new Rect({ name: 'cover', x: 20, y: 20, width: 120, height: 120, fill: 'blue' });
    layer.add(under, cover);
    layer.draw();

    await expect(waitForHit(stage, under, { timeout: 100 })).rejects.toThrow('hit Rect:cover at 40,50, expected Rect:under');
  });
});
