import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { isTableData, tableMetrics, tableRowCount } from '@stagecraft/core/lib/tableData.js';
import { getTableCell, setTableCell } from '@stagecraft/core/lib/tableElement.js';
import { fieldParagraphs, retypeText, toPlain, withParagraphs } from '@stagecraft/core/lib/richText.js';
import { fieldSlide, hasField, openField as fieldDraft, retypeRuns } from '@stagecraft/core/lib/slideFmt.js';
import { jsonEqual } from '@stagecraft/core/lib/jsonEqual.js';
import { envMetrics } from '@stagecraft/renderer/canvas/paint.js';
import { sharedPaintEnv } from '@stagecraft/renderer/canvas/assets.js';
import { RIGHT_TO_LEFT } from '../lib/words.js';
import { inputMethodHas } from '../lib/domEvents.js';
import { createRetyper } from '../lib/retyper.js';
import { useTouchTyping } from './useTouchTyping.js';

/**
 * Typing in a table's cell, a text box or a template's own text on the slide being edited, for both surfaces: which field is open, how it
 * opens, moves on and closes, and what it writes back. It draws nothing (components/editor/SlideField.jsx does).
 *
 * `toSlide`, `baseElements` and `single` are useSlideGestures'. `onChangeElement(element, options)` writes an
 * element; `onKeyboardDone()` takes the focus when typing ends from the keyboard; `editRef` is given the function
 * that types in the selected element, or with none in the slide's first text. A text box is typed in as it is drawn
 * (SlideTextEditor), but for text from right to left, which its caret map does not follow, and by touch: those have a plain field.
 *
 * A template's text is typed here only on a surface that draws it (the stage), which gives `fieldsRef`, the fields of the
 * layout as it drew them (core compileLayout), and `onTypeField(slideId, edit)`, which writes one (typedFieldPatch's edit).
 * `typeInHtml(key, options)` types in a template's text in the HTML slide: the field with that key, or the first (typeInText).
 *
 * Returns `beginTyping(el, point)`; `typeInField(field, point)`, the same for a template's field, false if it is not to be
 * typed in here; `typedField`, the field being typed in, or null: its `key`, and the `slide` with what is typed in it; `edited`, the element being typed in, or null; `hiddenId`, the element whose own
 * text gives way to the field over it, so it is not shown twice, or null; `field`, what SlideField needs besides the
 * element and its scale; and, for presses on the slide outside the field, `onPressOver(event)`, before anything else
 * takes them, and `onDoublePress(event, elementAt, typeInSlideText)`, which types in the element `elementAt(event)`
 * or, where there is none to type in, calls `typeInSlideText(event)`.
 */
export function useSlideTyping({ slide, baseElements, single, toSlide, frameRef, onChangeElement, onKeyboardDone, editRef, fieldsRef, onTypeField, typeInHtml }) {
  const touch = useTouchTyping();
  // Typing on the slide (see beginTyping): the open field's draft, or null.
  // A cell's: { kind: 'cell', slideId, id, initial, row, column, rows, columns }. A text box's: { kind: 'text', slideId, id,
  // initial, paragraphs, drawn, opened, point? }, with the paragraphs it opened with, whether it is typed as it is drawn, a
  // number of its own, and where it was pressed. One that goes on in the plain field has `goesOn`, what was typed so far:
  // { paragraphs, formatted, from, to }. A template field's: { kind: 'field', slideId, id: its key, opened, point?, drawn: true },
  // and what core openField gives; what is typed in it is state too, as the layout it is in moves with it.
  const [fieldEdit, setFieldEdit] = useState(null);
  const [fieldTyped, setFieldTyped] = useState(null); // that, its paragraph now
  const fieldRef = useRef(null);
  const areaRef = useRef(null); // what a field is part of, if it is more than the element that takes the keys
  const barRef = useRef(null); // and its format bar
  // Latest elements for a draft's commit and a double press, which can come after the deck changed.
  const baseElementsRef = useRef(baseElements);
  baseElementsRef.current = baseElements;
  // The element the open field types in, while it is on this slide and still of its kind.
  const here = fieldEdit?.slideId === slide.id;
  const inTemplate = fieldEdit?.kind === 'field';
  const edited = here && !inTemplate
    ? baseElements.find((x) => x.id === fieldEdit.id && (fieldEdit.kind === 'text' ? x.type === 'text' : x.type === 'table' && isTableData(x)))
    : null;
  const typedField = useMemo(
    () => (here && inTemplate && hasField(slide, fieldEdit) ? { key: fieldEdit.id, slide: fieldSlide(slide, fieldEdit, fieldTyped) } : null),
    [here, inTemplate, slide, fieldEdit, fieldTyped],
  );
  // Typing on the slide: in a table's cell (TABLE-EL T2) or a text box. A field opens over the cell or the box
  // with its text, focused in the same event as the press that opens it, which is what lets a phone show its
  // keyboard. A draft belongs to its slide and element and remembers the text it started from: it is written
  // back only if it was typed in, only to that element on that slide, and (for a cell) only while the table has
  // the shape it had, so a slide or a table that changed underneath is never written over. The typing itself
  // lives in the field, so a keystroke redraws the field alone, not the slide.
  const slideIdRef = useRef(slide.id);
  slideIdRef.current = slide.id;
  // An input method composing (Chinese, Japanese, …): a commit waits for the composition to end, with its text.
  const composing = useRef(false);
  const closeWhenComposed = useRef(null);
  // Set while a field is given up (Escape): giving focus back to the editor blurs the field, and that blur must
  // not write the draft it is giving up.
  const discarding = useRef(false);
  // The field's text as it was set when it opened: a field may store text differently (an <input> drops line
  // breaks), and a draft nobody typed in is never written back.
  const untouched = useRef(null);
  // The paragraphs being typed in a text box: its field holds their words alone.
  const typed = useRef(null);
  const [retype] = useState(createRetyper);
  const formatted = useRef(false); // whether they were formatted, not only typed
  const opened = useRef(0);
  const cellOf = (el, clientX, clientY) => {
    if (!frameRef.current) return null;
    const at = toSlide(clientX, clientY);
    const { rowH, colW } = tableMetrics(el);
    const clampTo = (n, max) => Math.min(max - 1, Math.max(0, Math.floor(n)));
    return {
      row: clampTo((at.y - el.y) / rowH, tableRowCount(el)),
      column: clampTo((at.x - el.x) / colW, el.columns.length),
    };
  };
  const cellDraft = (el, row, column) => ({
    kind: 'cell', slideId: slide.id, id: el.id, row, column, rows: tableRowCount(el), columns: el.columns.length, initial: getTableCell(el, row, column),
  });
  // What a draft edits: the same key is the same field.
  const keyOf = (edit) => (edit ? `${edit.kind}:${edit.slideId}:${edit.id}:${edit.row ?? ''}:${edit.column ?? ''}` : '');
  const fieldKey = keyOf(fieldEdit);
  // A field that opens or moves on (another cell) starts from its draft's text.
  useLayoutEffect(() => {
    if (!fieldEdit || !fieldRef.current) return;
    fieldRef.current.value = fieldEdit.initial;
    untouched.current = fieldRef.current.value;
    const { goesOn } = fieldEdit;
    typed.current = goesOn ? goesOn.paragraphs : fieldEdit.paragraphs;
    formatted.current = goesOn?.formatted ?? false;
    if (!goesOn) return;
    fieldRef.current.focus({ preventScroll: true });
    fieldRef.current.setSelectionRange(goesOn.from, goesOn.to);
  }, [fieldEdit]);
  const openField = (draft) => {
    flushSync(() => { setFieldEdit(draft); setFieldTyped(draft.paragraphs); });
    fieldRef.current?.focus({ preventScroll: true });
    if (!draft.drawn) fieldRef.current?.select();
  };
  // Typing starts in a table (in the cell under `point`, or its first cell) or a text box. False for an element
  // that cannot be typed in on the slide.
  function beginTyping(el, point) {
    if (!onChangeElement) return false;
    if (el?.type === 'table') {
      if (!isTableData(el)) return true;
      const cell = point ? cellOf(el, point.clientX, point.clientY) : { row: 0, column: 0 };
      if (cell) openField(cellDraft(el, cell.row, cell.column));
      return true;
    }
    if (el?.type !== 'text') return false;
    const paragraphs = fieldParagraphs(el), initial = toPlain(paragraphs);
    openField({
      kind: 'text', slideId: slide.id, id: el.id, initial, paragraphs, point, opened: opened.current += 1,
      drawn: drawsText(initial),
    });
    return true;
  }
  const drawsText = (text) => !touch && !RIGHT_TO_LEFT.test(text) && envMetrics(sharedPaintEnv) != null;
  function typeInField(target, point) {
    if (!target || !onTypeField) return false;
    const draft = fieldDraft(slide, target);
    if (!drawsText(draft.initial)) return false;
    openField({ kind: 'field', slideId: slide.id, id: target.key, point, opened: opened.current += 1, drawn: true, ...draft });
    return true;
  }
  // Enter or F2 on the selected table or text box (the editor's `edit.text` command) opens it from the keyboard.
  const editSelected = () => { if (single) beginTyping(single); else if (!typeInField(fieldsRef?.current[0])) typeInHtml?.(undefined, { onDone: onKeyboardDone }); };
  useEffect(() => {
    if (!editRef) return undefined;
    editRef.current = editSelected;
    return () => { editRef.current = null; };
  });
  // Writes a draft's text to the element it was opened on, if that element is still on the slide it was opened
  // on and the text was typed in.
  const commit = (edit, text) => {
    if (edit?.kind === 'field') {
      if (edit.slideId !== slideIdRef.current || typeof text !== 'string') return;
      onTypeField(edit.slideId, { ...edit, typed: [{ runs: retypeRuns(typed.current[0].runs, text) }], formatted: formatted.current });
      return;
    }
    const el = edit && edit.slideId === slideIdRef.current ? baseElementsRef.current.find((x) => x.id === edit.id) : null;
    if (!el || typeof text !== 'string') return;
    if (edit.kind === 'text') {
      const next = retypeText(typed.current, text);
      if (jsonEqual(next, edit.paragraphs)) return;
      // Formatting that changed meanwhile stays, and takes the words that were typed, unless they were formatted too.
      const now = fieldParagraphs(el);
      const written = formatted.current || jsonEqual(now, edit.paragraphs) ? next : retypeText(now, text);
      onChangeElement?.(withParagraphs(el, written), { isolated: true });
      return;
    }
    if (text === edit.initial || text === untouched.current) return;
    if (!isTableData(el) || tableRowCount(el) !== edit.rows || el.columns.length !== edit.columns) return; // rows or columns moved: its cell is not where it was
    const next = setTableCell(el, edit.row, edit.column, text);
    if (next !== el) onChangeElement?.(next, { isolated: true });
  };
  // Closing writes the draft back; while an input method is composing, it waits for its final text.
  const close = () => {
    if (discarding.current) return;
    if (composing.current) { closeWhenComposed.current = fieldEdit; return; }
    commit(fieldEdit, fieldRef.current?.value);
    setFieldEdit(null);
  };
  // What is typed in a text box: as the field has it after an edit, or as the field is given it (`setTyped`, an undo or
  // formatting). Its words are written only if they are others: that would end a composition.
  const setParagraphs = (paragraphs) => {
    typed.current = paragraphs;
    if (inTemplate) setFieldTyped(paragraphs);
  };
  const typeText = (e) => {
    const { target } = e;
    // A template's field is one paragraph.
    if (inTemplate && target.value.includes('\n')) {
      const { selectionStart, selectionEnd } = target;
      target.value = target.value.replaceAll('\n', ' ');
      target.setSelectionRange(selectionStart, selectionEnd);
    }
    setParagraphs(retype(typed.current, e));
    return typed.current;
  };
  const setTyped = (paragraphs, isFormatted) => {
    setParagraphs(paragraphs);
    formatted.current = isFormatted;
    const text = toPlain(paragraphs);
    if (fieldRef.current.value !== text) fieldRef.current.value = text;
  };
  // Goes on in the plain field, where the one it is typed in as it is drawn cannot.
  const typePlainly = () => {
    const { value, selectionStart: from, selectionEnd: to } = fieldRef.current;
    if (inTemplate) {
      // The HTML field knows nothing of what was formatted meanwhile: that is written first, and the words alone go on as a draft.
      if (formatted.current) commit(fieldEdit, value);
      setFieldEdit(null);
      const selection = { anchor: from, focus: to };
      // (Once React is done with the change that brought us here.)
      queueMicrotask(() => typeInHtml(fieldEdit.id, { selection, ...(!formatted.current && { words: value }), onDone: onKeyboardDone }));
      return;
    }
    setFieldEdit({ ...fieldEdit, initial: value, drawn: false, goesOn: { paragraphs: typed.current, formatted: formatted.current, from, to } });
  };
  const compositionProps = {
    onCompositionStart: () => { composing.current = true; },
    onCompositionEnd: (e) => {
      composing.current = false;
      const pending = closeWhenComposed.current;
      closeWhenComposed.current = null;
      // Only the field that was composing when its close was asked for is written, with its final text.
      if (!pending || keyOf(pending) !== fieldKey) return;
      commit(fieldEdit, e.currentTarget.value);
      setFieldEdit(null);
    },
  };
  // A press inside the field is the field's own (the caret, a selection): it neither starts a canvas gesture
  // nor reaches the slide text underneath.
  const keepPressInField = {
    onPointerDown: (e) => e.stopPropagation(),
    onDoubleClick: (e) => e.stopPropagation(),
  };
  // Leaving the field from the keyboard (Escape, or past the last cell) gives focus back to the editor, so its
  // shortcuts and Enter work again.
  const doneFromKeyboard = () => {
    discarding.current = true;
    try { onKeyboardDone?.(); } finally { discarding.current = false; }
  };
  const stopTyping = () => { setFieldEdit(null); doneFromKeyboard(); };
  // Enter goes down a row, Tab across (wrapping to the next row), Shift+Tab back; past the end, typing stops.
  const stepCell = (by) => {
    const el = edited;
    commit(fieldEdit, fieldRef.current?.value);
    if (!el) { stopTyping(); return; }
    const columns = el.columns.length;
    const at = fieldEdit.row * columns + fieldEdit.column + (by === 'down' ? columns : by === 'next' ? 1 : -1);
    if (at < 0 || at >= tableRowCount(el) * columns) { stopTyping(); return; }
    // The next cell reads its own text from the table as it was before this commit; that cell is not the one
    // just written, so its text is current.
    setFieldEdit(cellDraft(el, Math.floor(at / columns), at % columns));
    requestAnimationFrame(() => fieldRef.current?.select());
  };
  // Tab goes to the layout's next field, Shift+Tab to the one before; past the last or the first, typing stops.
  const stepField = (by) => {
    commit(fieldEdit, fieldRef.current?.value);
    const fields = fieldsRef.current, at = fields.findIndex((f) => f.key === fieldEdit.id);
    const next = at < 0 ? undefined : fields[at + by];
    if (typeInField(next)) return;
    setFieldEdit(null);
    if (next) typeInHtml(next.key, { onDone: onKeyboardDone }); else doneFromKeyboard();
  };
  function onFieldKeyDown(e) {
    if (inputMethodHas(e)) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      stopTyping();
    } else if (inTemplate && e.key === 'Enter') { e.preventDefault(); commit(fieldEdit, fieldRef.current?.value); stopTyping(); }
    else if (inTemplate && e.key === 'Tab') { e.preventDefault(); stepField(e.shiftKey ? -1 : 1); }
    else if (fieldEdit.kind === 'cell' && e.key === 'Enter') { e.preventDefault(); stepCell('down'); }
    else if (fieldEdit.kind === 'cell' && e.key === 'Tab') { e.preventDefault(); stepCell(e.shiftKey ? 'previous' : 'next'); }
  }
  // The field's format bar, a part of it that lies elsewhere on the page (its portal): the focus leaving the bar for
  // neither closes the field, but not to the picker or another window, and what is pressed on it is not a press on the slide.
  const stopPropagation = (e) => e.stopPropagation();
  const barProps = {
    barRef, onBlur: (e) => { if (e.relatedTarget) onBlur(e); },
    onPointerDown: stopPropagation, onClick: stopPropagation, onDoubleClick: stopPropagation, onContextMenu: stopPropagation,
  };
  // A press anywhere outside the open field closes it (keeping the typing). Safari on an iPhone leaves the focus
  // in a field when the press lands on something that cannot take focus (the canvas around the slide, a label),
  // so its blur cannot be relied on. Presses on the slide itself are the overlay's (it also holds a press while
  // an input method composes).
  const inField = (target) => [areaRef.current ?? fieldRef.current, barRef.current].some((part) => part?.contains(target));
  const closeOutside = useRef(null);
  // The focus going to the field's own bar leaves it open. Safari focuses no button or colour input that is pressed, and
  // only tells that the field lost it.
  const pressingBar = useRef(false);
  const onBlur = (e) => { if (!inField(e.relatedTarget) && !pressingBar.current) close(); };
  closeOutside.current = (target) => {
    const field = fieldRef.current;
    if (!field || inField(target) || frameRef.current?.contains(target)) return;
    close();
  };
  const fieldOpen = Boolean(fieldEdit);
  useEffect(() => {
    if (!fieldOpen) return undefined;
    const listening = new AbortController(), options = { capture: true, signal: listening.signal };
    document.addEventListener('pointerdown', (e) => { pressingBar.current = Boolean(barRef.current?.contains(e.target)); closeOutside.current?.(e.target); }, options);
    for (const type of ['pointerup', 'pointercancel']) document.addEventListener(type, () => { pressingBar.current = false; }, options);
    return () => { pressingBar.current = false; listening.abort(); };
  }, [fieldOpen]);
  // A field that closes or changes (another cell, another box) takes its composition with it: one abandoned
  // without its end (its element removed meanwhile) must not hold back the next field's closing.
  useEffect(() => {
    composing.current = false;
    closeWhenComposed.current = null;
  }, [fieldKey]);
  // Another slide, or the element gone: the field goes, keeping nothing it cannot place.
  useEffect(() => { if (fieldEdit && !edited && !typedField) setFieldEdit(null); }, [fieldEdit, edited, typedField]);
  // A press elsewhere on the slide closes the field. While an input method composes, it only asks the field to close
  // when the composition ends: it opens nothing and selects nothing, so the final text cannot land in another cell.
  function onPressOver(e) {
    if (!fieldEdit || inField(e.target)) return;
    if (composing.current) {
      e.preventDefault();
      e.stopPropagation();
    }
    close();
  }
  // While an input method composes, a double press is held like a press: it opens nothing else, so the final text cannot
  // land in another cell, box or slide text.
  function onDoublePress(e, elementAt, typeInSlideText) {
    if (composing.current && fieldEdit) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (!beginTyping(elementAt(e), e)) typeInSlideText(e);
  }
  return {
    edited, hiddenId: edited?.type === 'text' ? edited.id : null, beginTyping, typeInField, typedField, onPressOver, onDoublePress,
    field: {
      draft: fieldEdit, setTyped, formatted, typePlainly, areaRef, barProps, toSlide, touch,
      props: { ref: fieldRef, onKeyDown: onFieldKeyDown, onBlur, ...((inTemplate || fieldEdit?.kind === 'text') && { onChange: typeText }), ...compositionProps, ...keepPressInField },
    },
  };
}
