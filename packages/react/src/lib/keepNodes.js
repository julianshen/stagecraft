import { jsonEqual } from '@stagecraft/core/lib/jsonEqual.js';

/**
 * A scene built again, with the nodes of the one before that are the same (the painter keeps a node's laid-out text by
 * the node), and the scene before itself if nothing that is painted changed.
 */
export function keepNodes(was, now) {
  if (!was || was === now) return now;
  const before = new Map(was.nodes.map((node) => [node.id, node]));
  const nodes = now.nodes.map((node) => (jsonEqual(before.get(node.id), node) ? before.get(node.id) : node));
  const same = nodes.length === was.nodes.length && nodes.every((node, i) => node === was.nodes[i])
    && was.w === now.w && was.h === now.h && was.background === now.background;
  return same ? was : { ...now, nodes };
}
