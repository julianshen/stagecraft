// Is the event target a form control that consumes keystrokes, so canvas
// hotkeys (Delete / nudge / ⌘D…) should stand down? Broad on purpose: a <select>
// or range/number <input> needs its arrow keys, a checkbox needs Space, etc.
export function isTextEntryTarget(el) {
  if (!el) return false;
  return el.tagName === 'INPUT'
    || el.tagName === 'TEXTAREA'
    || el.tagName === 'SELECT'
    || el.isContentEditable === true;
}

// <input> types with no text to edit — these have no native text undo, so a
// global ⌘Z should still reach the app rather than being swallowed.
const NON_TEXT_INPUT = /^(button|checkbox|color|file|hidden|image|radio|range|reset|submit)$/i;

// Narrower than isTextEntryTarget: does the target have its OWN native text
// undo/redo we should defer to (so global ⌘Z / ⌘⇧Z stands down)? True for
// textareas, contentEditable, and text-like inputs — but NOT dropdowns,
// checkboxes, or sliders, where ⌘Z has no native meaning and deck undo should win.
// The same targets keep the browser's own right-click menu.
export function isTextEditingTarget(el) {
  if (!el) return false;
  if (el.tagName === 'TEXTAREA' || el.isContentEditable === true) return true;
  if (el.tagName === 'INPUT') return !NON_TEXT_INPUT.test(el.type || 'text');
  return false;
}

// Does an input method have this React keydown (Enter confirms a candidate, Escape drops it)? Safari ends a
// composition before the keydown that confirms it, and that keydown is not marked composing; its keyCode, 229, says so.
export function inputMethodHas(event) {
  return event.nativeEvent.isComposing || event.keyCode === 229;
}

// A gesture follows the pointer that began it: another pointer's moves and releases are not its own (a second
// finger, a mouse while a finger is down). Another pointer pressed anywhere while it runs (on the slide, its
// toolbar, the Fit button) ends it uncommitted, before that press does anything else: `interrupt`.
export function followPointer(pointerId, { move, up, cancel, interrupt }) {
  const own = (handler) => (ev) => { if (ev.pointerId === pointerId) handler(ev); };
  const listeners = [['pointermove', own(move)], ['pointerup', own(up)], ['pointercancel', own(cancel)]];
  const other = (ev) => { if (ev.pointerId !== pointerId) interrupt(ev); };
  listeners.forEach(([type, handler]) => window.addEventListener(type, handler));
  window.addEventListener('pointerdown', other, true);
  return () => {
    listeners.forEach(([type, handler]) => window.removeEventListener(type, handler));
    window.removeEventListener('pointerdown', other, true);
  };
}
