const GEOMETRY_TYPES = ['text', 'shape', 'table', 'image', 'chart'];

/** True when the author owns the object: its content came from the source file's authored layer. */
export const authored = object => object?.extensions?.stagecraftAuthored === true;

/** True when the object's geometry may be edited: a typed object with geometry the author owns. */
export function geometryEligible(object) {
  return !!object
    && GEOMETRY_TYPES.includes(object.type)
    && !!object.geometry
    && (authored(object) || object.extensions?.editableGeometry === true);
}

/**
 * Object ids the canvas may move, computed once per slide/policy change.
 *
 * The canvas asks per node and per render, and resolving each id through the slide is O(n) each
 * time, so the per-node predicate was O(n^2) on every selection re-render. Walking the slide once
 * turns that into a set membership test.
 */
export function movableObjectIds(slide, enabled = true) {
  const ids = new Set();
  if (!enabled) return ids;
  const walk = nodes => {
    for (const object of nodes ?? []) {
      if (geometryEligible(object)) ids.add(object.id);
      walk(object.children);
    }
  };
  walk(slide?.objects);
  return ids;
}
