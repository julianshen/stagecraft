import { jsonEqual } from '@stagecraft/core/lib/jsonEqual.js';
import { normalizeParagraphs, retypeText, toPlain } from '@stagecraft/core/lib/richText.js';

/**
 * `retype(paragraphs, inputEvent)`: the paragraphs after an edit in a field that holds their words (retypeText), with
 * what the browser's own undo and redo bring back formatted as it was. The browser knows the words alone, so the
 * formatting is remembered by them, for as long as nobody else changes the paragraphs.
 */
export function createRetyper() {
  const before = new Map();
  let last = null;
  return (paragraphs, { target, nativeEvent }) => {
    if (!jsonEqual(paragraphs, last)) before.clear();
    before.set(toPlain(paragraphs), paragraphs);
    const undone = /^history/.test(nativeEvent.inputType) && before.get(target.value);
    last = undone || normalizeParagraphs(retypeText(paragraphs, target.value, target.selectionEnd));
    return last;
  };
}
