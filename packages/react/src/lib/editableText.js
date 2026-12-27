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
