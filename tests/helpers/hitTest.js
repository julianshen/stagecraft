// Where a box is drawn and what a press there reaches, for the layout tests.
export const boxOf = (node) => node.getBoundingClientRect();

// `box` lies within `outer`, to half a pixel by default.
export const inside = (box, outer, slack = 0.5) => box.left >= outer.left - slack && box.top >= outer.top - slack
  && box.right <= outer.right + slack && box.bottom <= outer.bottom + slack;

// A press at the middle of `node` reaches `node` itself or something inside it.
export function hitAtMiddle(node) {
  const box = boxOf(node);
  const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
  return Boolean(hit && (hit === node || node.contains(hit)));
}
