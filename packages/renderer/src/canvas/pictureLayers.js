// The layers of a scene some of whose pictures the page itself draws, because they move and a canvas shows a still.
import { turnedBounds } from '@stagecraft/core/lib/elements.js';

const most = (values) => values.reduce((a, b) => Math.max(a, b), 0); // of any number of them, unlike a spread

// How far a paragraph may run past the sides of a box `w` wide, in which it is wrapped: a letter's overhang, or one that
// does not fit beside the indent and the bullet. Spaces at a line's end push the words of one not set to the left out.
function overrun({ runs, align, left, label, gap }, w) {
  if (align !== 'left' && /\s(\s|$)/.test(runs.map((r) => r.text).join(''))) return Infinity;
  const size = most(runs.map((r) => r.fontSize));
  return Math.max(size / 4, left + (label ? label.length * size + gap : 0) + size - w);
}

// Where a node may paint (paint.js), { l, t, r, b } in slide px: no less than it does, since what is missed is drawn under a picture it is over.
function reachOf(node, { w: slideW, h: slideH }) {
  const { shadow, rot } = node;
  const text = node.kind === 'text', path = node.kind === 'path';
  // Text is not cut to its box: how far it runs, up or down or, on one line, to the sides, is not known here.
  if (text && (rot || node.wrap === false)) return { l: 0, t: 0, r: slideW, b: slideH };
  // A stroke's points are shares of its box, which they may be outside of; they turn with it.
  const beyond = path ? most(node.points.map(([x, y]) => Math.max(-x, x - 1, -y, y - 1))) : 0;
  const [dx, dy] = [beyond * node.w, beyond * node.h];
  const by = (text ? most(node.paragraphs.map((p) => overrun(p, node.w))) : path ? node.width : node.line?.width ?? 0)
    + (shadow ? 2 * shadow.blur + Math.hypot(shadow.x, shadow.y) : 0);
  const { l, t, r, b } = turnedBounds({ x: node.x - dx, y: node.y - dy, w: node.w + 2 * dx, h: node.h + 2 * dy, rot });
  return { l: l - by, r: r + by, t: text ? -Infinity : t - by, b: text ? Infinity : b + by };
}
const meet = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;

/**
 * A scene as layers from the back, each { scene, pictures }: a scene to paint, and over it the picture nodes that `plays(node)`
 * takes out of it. All but the first are painted on nothing (their `background` is null). A layer is a canvas as large as the
 * slide, so there are no more than what overlaps asks for: a node goes to the lowest one that keeps it over all it is over.
 */
export function pictureLayers(scene, plays) {
  const layers = [], placed = [];
  const layerAt = (i) => (layers[i] ??= { scene: { ...scene, background: i ? null : scene.background, nodes: [] }, pictures: [] });
  layerAt(0);
  for (const node of scene.nodes) {
    const picture = plays(node), reach = reachOf(node, scene);
    const under = placed.filter((below) => meet(reach, below.reach));
    const at = most(under.map((below) => (below.picture && !picture ? below.at + 1 : below.at)));
    placed.push({ picture, reach, at });
    const layer = layerAt(at);
    (picture ? layer.pictures : layer.scene.nodes).push(node);
  }
  return layers;
}
