// Typing in a slide's own text (the EditableText fields of the HTML slide) where it was pressed.

// A caret Range at a viewport point, across browsers: Chrome/Safari expose
// caretRangeFromPoint; Firefox exposes caretPositionFromPoint instead.
function caretRangeAt(x, y) {
  if (document.caretRangeFromPoint) return document.caretRangeFromPoint(x, y);
  const pos = document.caretPositionFromPoint?.(x, y);
  if (pos) {
    const r = document.createRange();
    r.setStart(pos.offsetNode, pos.offset);
    r.collapse(true);
    return r;
  }
  return null;
}

/**
 * Focuses the text field at a viewport point, with the caret where it was pressed. Returns the field, or null where
 * there is none. What lies over the slide must let the pointer through while this looks.
 */
export function typeInTextAt(clientX, clientY) {
  const hit = document.elementFromPoint?.(clientX, clientY);
  const range = caretRangeAt(clientX, clientY);
  // Our inline fields always render contenteditable="true" (EditableText sets
  // `contentEditable`), so match that exactly — precise and testable, vs
  // isContentEditable which jsdom doesn't compute.
  const field = hit?.closest?.('[contenteditable="true"]');
  if (!field) return null;
  field.focus();
  const sel = document.getSelection?.();
  if (!sel) return field;
  sel.removeAllRanges();
  if (range && field.contains(range.startContainer)) {
    sel.addRange(range); // caret where the user clicked
  } else {
    // Click landed off the text node (padding/edge) — caret at the field's end.
    const end = document.createRange();
    end.selectNodeContents(field);
    end.collapse(false);
    sel.addRange(end);
  }
  return field;
}

/** The selection in a field, as offsets in its text { anchor, focus }, or null where it is elsewhere. */
export function selectionIn(field) {
  const selection = document.getSelection?.();
  if (!selection?.anchorNode || !field.contains(selection.anchorNode) || !field.contains(selection.focusNode)) return null;
  const offsetOf = (node, offset) => {
    const range = document.createRange();
    range.setStart(field, 0);
    range.setEnd(node, offset);
    return range.toString().length;
  };
  return { anchor: offsetOf(selection.anchorNode, selection.anchorOffset), focus: offsetOf(selection.focusNode, selection.focusOffset) };
}

/** Puts it back, in whatever nodes hold the text now. */
export function selectIn(field, { anchor, focus }) {
  const placeOf = (offset) => {
    const texts = document.createTreeWalker(field, NodeFilter.SHOW_TEXT);
    let left = offset, last = null;
    while (texts.nextNode()) {
      last = texts.currentNode;
      if (left <= last.length) return [last, left];
      left -= last.length;
    }
    return last ? [last, last.length] : [field, 0];
  };
  document.getSelection().setBaseAndExtent(...placeOf(anchor), ...placeOf(focus));
}

/** Focuses the first text field of a slide in `root`, all of it selected. `onDone` is called when Enter or Escape has ended the typing. */
export function typeInFirstText(root, onDone) {
  const field = root.querySelector('[contenteditable="true"]');
  if (!field) return null;
  field.focus({ preventScroll: true });
  let last = null;
  field.addEventListener('keydown', (e) => { last = e.key; });
  // (Once the blur is over, and only if nothing else took the focus.)
  field.addEventListener('blur', () => queueMicrotask(() => {
    if ((last === 'Enter' || last === 'Escape') && document.activeElement === document.body) onDone?.();
  }), { once: true });
  selectIn(field, { anchor: 0, focus: field.textContent.length });
  return field;
}

/** Puts the caret of a textarea at a point it was pressed at, or after its words where the browser does not tell which place that is. */
export function caretAt(field, { clientX, clientY }) {
  const place = document.caretPositionFromPoint?.(clientX, clientY);
  const offset = place?.offsetNode === field ? place.offset : field.value.length;
  field.setSelectionRange(offset, offset);
}
