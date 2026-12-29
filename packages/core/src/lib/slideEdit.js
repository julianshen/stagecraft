import { sanitizeSlidePatch, applySlidePatch } from './deckUtils.js';
import { assignElementIds, clampElement, isProtectedOverlay, mergeOverlay } from './elements.js';

// Prepare an AI slide patch for application. For a patch that sets `elements`
// (the free-form overlay), the order is **mint ids → validate → clamp**: ids are
// minted on the RAW elements first (the gate requires an id, and adding one can't
// launder a bad geometry value, so strict validation still runs on raw x/y/w/h),
// then the validated survivors are clamped to the slide (`bounds`, its size) like a manual create.
// `genId` is injected so ids are minted outside any reducer (StrictMode-safe) and
// tests stay deterministic. Returns `{ patch, applied }` — `patch` ready to merge,
// `applied` the field keys that survived the gate (so a caller can report what
// actually changed). Non-element patches pass through the normal gate unchanged.
export function prepareAIPatch(rawPatch, layout, genId, { bounds } = {}) {
  const seeded = Array.isArray(rawPatch?.elements)
    ? { ...rawPatch, elements: assignElementIds(rawPatch.elements, genId) }
    : rawPatch;
  const safe = sanitizeSlidePatch(seeded, layout);
  const patch = Array.isArray(safe.elements)
    ? { ...safe, elements: safe.elements.map((el) => clampElement(el, { bounds })) }
    : safe;
  // A non-empty elements array of only images and tables is no overlay edit — the model can't author either and
  // the merge drops them, so applying it would only wipe the existing text/shape/line overlay. Drop the field
  // (an empty array stays a genuine clear). Avoids both the data loss and a phantom "applied" report.
  if (Array.isArray(patch.elements) && patch.elements.length > 0
      && patch.elements.every(isProtectedOverlay)) {
    delete patch.elements;
  }
  return { patch, applied: Object.keys(patch) };
}

// Apply a prepared patch to slide `targetId` in `deck` (no-op if it's gone).
// When the patch sets `elements`, existing images and tables are preserved
// (`mergeOverlay`), so the AI overlay replaces only the text/shape/line layer.
// Returns a new deck.
export function applyPreparedPatch(deck, targetId, patch) {
  if (!(deck?.slides || []).some((s) => s.id === targetId)) return deck;
  const merged = Array.isArray(patch.elements)
    ? { ...patch, elements: mergeOverlay(deck.slides.find((s) => s.id === targetId)?.elements, patch.elements) }
    : patch;
  return applySlidePatch(deck, targetId, merged);
}

export { fieldPatch } from './fieldPatch.js';
