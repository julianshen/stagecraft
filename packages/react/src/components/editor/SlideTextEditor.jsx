// Typing in a text box, a table's cell or a template's own text, as it is drawn (docs/CANVAS-EDITOR.md §7, K6). The canvas painter draws the box, formatting and
// all, and the caret and the selection go where its layout has the words (renderer canvas/caretMap.js). The keys go to a
// textarea at the caret that nobody sees: it holds the plain words, so an input method, the clipboard, spelling and a
// screen reader find what they expect, and what the browser does to those words is done to the formatted ones
// (useSlideTyping). It knows nothing of where the lines wrap: the keys that go by lines are answered here.
//
// A place in the text is an offset in its plain words, `early` at the end of a wrapped line (see caretMap).
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { positionAt, rangeStyle, styleRange, toPlain, withParagraphs } from '@stagecraft/core/lib/richText.js';
import { jsonEqual } from '@stagecraft/core/lib/jsonEqual.js';
import { centerOf, orientation, rotateVec } from '@stagecraft/core/lib/elements.js';
import { elementNode } from '@stagecraft/renderer/canvas/scene.js';
import { paintNode } from '@stagecraft/renderer/canvas/paint.js';
import { caretMap } from '@stagecraft/renderer/canvas/caretMap.js';
import { sharedPaintEnv } from '@stagecraft/renderer/canvas/assets.js';
import { useSceneAssets } from '../../hooks/useSceneAssets.js';
import { followPointer, inputMethodHas } from '../../lib/domEvents.js';
import { useCanvasPixelRatio } from '../../lib/useDevicePixelRatio.js';
import { IS_MAC, commandById, dispatchKey, matchesCombo } from '../../lib/commands.js';
import { themeInk } from '../../lib/themeInk.js';
import { RIGHT_TO_LEFT, characterAfter, characterBefore, lineAround, wordAt } from '../../lib/words.js';
import { ScopedPortal } from '../../ui/portal.jsx';
import FormatBar from './FormatBar.jsx';
import { TOGGLES } from './StyleToggles.jsx';
import { SELECTION, SWEPT_TEXT, rotStyle } from './slideChrome.js';

const CARET_PX = 1.5;
const ROOM = 8; // screen px kept between the caret and the edge of the area
const OUTLINE = { outline: `2px solid ${SELECTION}`, borderRadius: 2 };
const MENU_PX = 20; // the textarea's sides under a right press
const BLINK = [{ opacity: 1 }, { opacity: 1, offset: 0.5 }, { opacity: 0, offset: 0.5 }, { opacity: 0 }];
const MAX_PIXELS = 16_000_000; // what a phone or a tablet gives one canvas
const OVERHANG = 24; // slide px drawn round the lines, for letters that reach out of them

const rangeIn = (paragraphs, { from, to }) => ({ start: positionAt(paragraphs, from), end: positionAt(paragraphs, to) });
const headOf = ({ from, to, back }) => (back ? from : to);
const anchorOf = ({ from, to, back }) => (back ? to : from);
const presses = (e, id) => commandById(id).keys.some((combo) => matchesCombo(e, combo));

// A caret that blinks from the start wherever it is moved to.
function Caret({ caret, scale }) {
  const ref = useRef(null);
  useEffect(() => {
    const blink = ref.current.animate?.(BLINK, { duration: 1060, iterations: Infinity });
    return () => blink?.cancel();
  }, [caret.x, caret.y]);
  return (
    <div ref={ref} className="slide-text-caret"
      style={{ position: 'absolute', left: caret.x * scale, top: caret.y * scale, width: CARET_PX, height: caret.height * scale, background: caret.color, pointerEvents: 'none' }} />
  );
}

// The undo steps of one typing: the words up to a space, or a run of deletions, are a step, and so is a whole composition.
function useTypedHistory() {
  const past = useRef([]), future = useRef([]), last = useRef(null);
  return {
    /** `before` and `after` an edit: { paragraphs, from, to, length }. */
    record(before, after, composing) {
      const left = before.length - (before.to - before.from); // without what was selected
      const kind = composing ? 'composed' : after.length > left ? 'typed' : 'deleted';
      const goesOn = last.current?.kind === kind && (composing || (last.current.at === before.to && before.from === before.to
        && (kind !== 'typed' || (after.length === before.length + 1 && !after.startsWord))));
      if (!goesOn) past.current.push(before);
      future.current = [];
      last.current = { kind, at: after.to };
    },
    /** Formatting is a step, and the colours a picker passes are one. */
    recordFormat(kind, before) {
      if (kind !== 'color' || last.current?.kind !== kind) past.current.push(before);
      future.current = [];
      last.current = { kind };
    },
    /** The next edit is a step of its own. */
    pause() { last.current = null; },
    /** What to go back to, or forward, leaving `now`; undefined if there is nothing. */
    step(back, now) {
      const [from, to] = back ? [past, future] : [future, past];
      const next = from.current.pop();
      if (next) to.current.push(now);
      last.current = null;
      return next;
    },
  };
}

// Scrolls an area as little as shows a box on the screen in it, with a little room.
function scrollInto(area, box) {
  const seen = area.getBoundingClientRect();
  const past = (from, to, start, end) => Math.min(0, from - start - ROOM) || Math.max(0, to - end + ROOM);
  area.scrollBy(past(box.left, box.right, seen.left, seen.left + area.clientWidth), past(box.top, box.bottom, seen.top, seen.top + area.clientHeight));
}

/**
 * `field` is useSlideTyping's. The editor lies over the box, unturned within it, at `scale` screen px per slide px, in
 * `frame`, the slide's element in the area that scrolls. `themed` is SlideField's. For a template's field, `edited` is the
 * element that draws it, with what is typed in it so far. A `cell` is typed in on one line, which goes over the cells
 * beside it when it is longer.
 */
export default function SlideTextEditor({ edited, field: { draft, cell, setTyped, formatted, typePlainly, areaRef, toSlide, props, barProps }, scale, frame, themed }) {
  const env = sharedPaintEnv;
  const { rot } = orientation(edited);
  const inTemplate = draft.kind === 'field';
  const inputRef = props.ref;
  const [paragraphs, setParagraphs] = useState(draft.paragraphs);
  const text = toPlain(paragraphs);
  // The textarea's selection, `back` when it was made backwards; `x` is what going up and down by lines keeps to, and `style` formatting
  // chosen at a caret, for what is typed next: like them it goes when the caret does. And what an input method is composing in it.
  const [selection, setSelection] = useState({ from: 0, to: 0, back: false, early: false });
  const [composed, setComposed] = useState(null); // { from, length }
  const { from, to, early } = selection;
  // The box in the colour the slide shows it in.
  const ink = themed && !edited.color ? themeInk(frame) : undefined;
  const shown = useMemo(() => (ink ? { ...edited, color: ink } : edited), [edited, ink]);
  const node = useMemo(
    () => elementNode({ ...(inTemplate ? shown : withParagraphs(shown, paragraphs)), x: 0, y: 0, rot: 0, flipH: false, flipV: false }),
    [shown, inTemplate ? null : paragraphs],
  );
  const scene = useMemo(() => ({ nodes: [node] }), [node]);
  const assetsRev = useSceneAssets(scene, env, scale);
  const map = useMemo(() => caretMap(node, env, text.length), [node, env, assetsRev, text.length]);
  const history = useTypedHistory();
  const byKeys = useRef(false); // whether the caret was moved from the keyboard, so that it has to be in sight

  function select(anchor, head, atEnd = false, x) {
    const next = { from: Math.min(anchor, head), to: Math.max(anchor, head), back: head < anchor, early: atEnd, x };
    inputRef.current.setSelectionRange(next.from, next.to, next.back ? 'backward' : 'forward');
    setSelection(next);
  }
  // The selection as the textarea has it now: what the browser just did to it has not come to us yet.
  const current = () => {
    const { selectionStart, selectionEnd, selectionDirection } = inputRef.current;
    if (selectionStart === from && selectionEnd === to) return selection;
    return { from: selectionStart, to: selectionEnd, back: selectionDirection === 'backward', early: false };
  };
  const moveTo = ({ at, early: atEnd }, extend, x) => {
    history.pause();
    const now = current();
    select(extend ? anchorOf(now) : at, at, atEnd, x);
  };

  // A press, as a point in the box's own px, and the place in the text there.
  const pointOf = ({ clientX, clientY }) => {
    const point = toSlide(clientX, clientY), [cx, cy] = centerOf(edited);
    const [dx, dy] = rotateVec(point.x - cx, point.y - cy, (-rot * Math.PI) / 180);
    return [dx + edited.w / 2, dy + edited.h / 2];
  };
  const placeOf = (e) => map.placeAt(...pointOf(e));

  // It opens with the caret where it was pressed; from the keyboard, with all of its text selected.
  useLayoutEffect(() => {
    if (!draft.point) { select(0, draft.initial.length); return; }
    const place = placeOf(draft.point);
    select(place.at, place.at, place.early);
  }, []);

  // The caret map does not follow text from right to left, which can be typed in a box that had none.
  useLayoutEffect(() => { if (!composed && RIGHT_TO_LEFT.test(text)) typePlainly(); }, [text, composed]);

  // The selection the browser made: with the arrows, a screen reader, or Select all.
  function follow() {
    if (document.activeElement !== inputRef.current || inputRef.current.value !== text) return;
    const now = current();
    if (now === selection) return;
    if (!composed) history.pause();
    byKeys.current = true;
    setSelection(now);
  }
  // What an undo step goes back to.
  const snapshot = (sel) => ({ paragraphs, formatted: formatted.current, from: sel.from, to: sel.to, style: sel.style });
  function undo(goesBack) {
    if (composed) return;
    const now = snapshot(current());
    let next;
    // A step that would show nothing is passed over: formatting chosen at a caret that has moved since.
    do next = history.step(goesBack, now); while (next && next.paragraphs === paragraphs && jsonEqual(next.style, now.style));
    if (!next) return;
    setTyped(next.paragraphs, next.formatted);
    setParagraphs(next.paragraphs);
    byKeys.current = true;
    select(next.from, next.to);
    if (next.style) setSelection((sel) => ({ ...sel, style: next.style }));
  }
  const styleOf = (sel) => ({ ...rangeStyle(shown, paragraphs, rangeIn(paragraphs, sel)), ...sel.style });
  // `change` is styleRange's; `name` is what it changes.
  function format(name, change) {
    if (composed || draft.plain) return;
    const now = current();
    history.recordFormat(name, snapshot(now));
    if (now.from === now.to) {
      setSelection({ ...now, style: { ...now.style, ...change(styleOf(now)) } });
      return;
    }
    const next = styleRange(shown, paragraphs, rangeIn(paragraphs, now), change);
    setTyped(next, true);
    setParagraphs(next);
  }
  function toggle(name) {
    const on = !styleOf(current())[name];
    format(name, () => ({ [name]: on }));
  }
  const doneWithBar = () => { history.pause(); inputRef.current.focus({ preventScroll: true }); };
  const editing = useRef(selection); // the selection that the edit about to come is made on
  function onBeforeInput(e) {
    editing.current = current();
    // A Mac's ⌘⌫ deletes to the start of the line, which the textarea takes to be the paragraph's.
    if (e.inputType === 'deleteSoftLineBackward' || e.inputType === 'deleteSoftLineForward') {
      const now = current();
      if (now.from !== now.to) return;
      e.preventDefault();
      const { start, end } = map.lineAt(now.from, now.early), back = e.inputType === 'deleteSoftLineBackward';
      // At the line's own end already, it is the character past it that goes.
      const [a, b] = back ? [start < now.from ? start : now.from - characterBefore(text, now.from).length, now.from]
        : [now.from, end > now.from ? end : now.from + characterAfter(text, now.from).length];
      if (a === b) return;
      inputRef.current.setRangeText('', a, b, 'end');
      inputRef.current.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: e.inputType }));
      return;
    }
    // The browser's own undo (its menu, a shaken phone) would put words back without their formatting.
    if (e.inputType !== 'historyUndo' && e.inputType !== 'historyRedo') return;
    e.preventDefault();
    undo(e.inputType === 'historyUndo');
  }
  // React has neither event as the browser sends it.
  const native = useRef(null);
  useLayoutEffect(() => { native.current = { follow, onBeforeInput }; });
  useEffect(() => {
    const listening = new AbortController(), { signal } = listening;
    document.addEventListener('selectionchange', () => native.current.follow(), { signal });
    inputRef.current.addEventListener('beforeinput', (e) => native.current.onBeforeInput(e), { signal });
    return () => listening.abort();
  }, []);

  function onChange(e) {
    const before = { ...snapshot(editing.current), length: text.length };
    let next = props.onChange(e);
    const { value, selectionStart, selectionEnd } = e.target;
    const { style: chosen } = editing.current;
    if (chosen && selectionEnd > before.from) {
      next = styleRange(shown, next, rangeIn(next, { from: before.from, to: selectionEnd }), () => chosen);
      setTyped(next, true);
    }
    // It stays for what is typed next while there was nothing to format: a new line, or a deletion after the caret.
    const style = selectionEnd >= before.from && /^\n*$/.test(value.slice(before.from, selectionEnd)) ? chosen : undefined;
    if (next !== paragraphs) {
      const startsWord = /^\s\S$/.test(value.slice(Math.max(0, selectionEnd - 2), selectionEnd));
      history.record(before, { to: selectionEnd, length: value.length, startsWord }, Boolean(composed));
    }
    setParagraphs(next);
    byKeys.current = true;
    setSelection({ from: selectionStart, to: selectionEnd, back: false, early: false, style });
  }

  function onKeyDown(e) {
    if (inputMethodHas(e)) return;
    const mod = e.ctrlKey || e.metaKey, key = e.key.toLowerCase(), undoes = presses(e, 'edit.undo');
    if (undoes || presses(e, 'edit.redo')) {
      e.preventDefault();
      undo(undoes);
      return;
    }
    if (dispatchKey(e, { scope: 'text', act: Object.fromEntries(TOGGLES.map((name) => [name, () => toggle(name)])) })) return;
    if (/^(Arrow|Home|End|Page)/.test(e.key)) setSelection((s) => (s.style ? { ...s, style: undefined } : s)); // the browser tells only where a caret is after several keys
    const now = current(), head = headOf(now), line = map.lineAt(head, now.early);
    // ⌘← and ⌘→ are a Mac's Home and End.
    const toEnd = e.metaKey ? key === 'arrowright' : !mod && key === 'end';
    const toStart = e.metaKey ? key === 'arrowleft' : !mod && key === 'home';
    let place = null, x;
    if (toStart) place = { at: line.start, early: false };
    else if (toEnd) place = { at: line.end, early: line.wraps };
    else if (!mod && !e.altKey && (key === 'arrowup' || key === 'arrowdown')) {
      x = now.x ?? map.caretAt(head, now.early).x;
      place = map.placeBy(head, now.early, key === 'arrowup' ? -1 : 1, x);
    }
    if (!place) { props.onKeyDown(e); return; }
    e.preventDefault();
    byKeys.current = true;
    moveTo(place, e.shiftKey, x);
  }

  // A press puts the caret, and a sweep selects from there; Shift goes on from where the selection began. While an
  // input method composes, the caret is its own.
  // The browser's own menu (Cut, Copy, Paste, spelling) is for the element under the pointer, so for as long as it takes
  // to open, that is the textarea.
  const [menuAt, setMenuAt] = useState(null);
  const menuFor = useRef(null); // the selection it is for
  function offerMenu(e) {
    const { at } = placeOf(e), now = current();
    const inside = at >= now.from && at <= now.to && now.from !== now.to;
    if (!inside) moveTo(placeOf(e));
    menuFor.current = inside ? [now.from, now.to] : [at, at];
    const [x, y] = pointOf(e);
    flushSync(() => setMenuAt({ x, y }));
  }
  function onContextMenu() {
    if (!menuAt) return; // from the keyboard, at the caret
    inputRef.current.setSelectionRange(...menuFor.current); // a browser may have selected the word it takes to be there
    setTimeout(() => setMenuAt(null));
  }
  const stopSweep = useRef(null);
  useEffect(() => () => stopSweep.current?.(), []);
  function onPointerDown(e) {
    e.stopPropagation();
    if (composed) return;
    inputRef.current.focus({ preventScroll: true }); // the bar's picker can have it
    if (e.button === 2 || (IS_MAC && e.button === 0 && e.ctrlKey)) { offerMenu(e); return; }
    if (e.button !== 0) return;
    const pressed = placeOf(e), start = e.shiftKey ? anchorOf(current()) : pressed.at;
    moveTo(pressed, e.shiftKey);
    let last = pressed;
    const move = (ev) => {
      const place = placeOf(ev);
      if (place.at === last.at && place.early === last.early) return;
      last = place;
      select(start, place.at, place.early);
    };
    const stop = () => stopSweep.current?.();
    stop();
    stopSweep.current = followPointer(e.pointerId, { move, up: stop, cancel: stop, interrupt: stop });
  }
  function onDoubleClick(e) {
    e.stopPropagation();
    if (!composed) select(...wordAt(text, map.characterAt(...pointOf(e))));
  }
  function onClick(e) {
    if (e.detail !== 3 || composed) return;
    select(...lineAround(text, placeOf(e).at));
  }

  // What is drawn on: the box with the lines that go past it.
  const { extent } = map, pad = cell?.padX ?? 0;
  const area = { left: Math.min(0, extent.left) - pad, top: Math.min(0, extent.top), right: Math.max(node.w, extent.right) + pad, bottom: Math.max(node.h, extent.bottom) };
  const margin = OVERHANG + (node.shadow ? node.shadow.blur + Math.max(Math.abs(node.shadow.x), Math.abs(node.shadow.y)) : 0);
  const drawn = { x: area.left - margin, y: area.top - margin, w: area.right - area.left + 2 * margin, h: area.bottom - area.top + 2 * margin };
  const dpr = useCanvasPixelRatio();
  const density = Math.min(dpr, Math.sqrt(MAX_PIXELS / (drawn.w * drawn.h)) / scale) * scale; // canvas px per slide px
  const canvasRef = useRef(null);
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    canvas.width = Math.ceil(drawn.w * density); // which also clears it
    canvas.height = Math.ceil(drawn.h * density);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(density, 0, 0, density, -drawn.x * density, -drawn.y * density);
    paintNode(ctx, node, env);
  }, [node, env, assetsRev, density, drawn.x, drawn.y, drawn.w, drawn.h]);
  useEffect(() => {
    const canvas = canvasRef.current;
    return () => { canvas.width = canvas.height = 0; };
  }, []);

  const caret = map.caretAt(headOf(selection), early);
  useLayoutEffect(() => {
    if (byKeys.current && frame) scrollInto(frame.parentElement, inputRef.current.getBoundingClientRect());
    byKeys.current = false;
  });
  const place = (rect) => ({ position: 'absolute', left: rect.x * scale, top: rect.y * scale, width: rect.width * scale, height: rect.height * scale, pointerEvents: 'none' });
  return (
    <>
      <div ref={areaRef} className="slide-text-editor"
        onPointerDown={onPointerDown} onDoubleClick={onDoubleClick} onClick={onClick} onContextMenu={onContextMenu} onMouseDown={(e) => e.preventDefault()} // the focus stays in the textarea
        style={{
          position: 'absolute', zIndex: 3, left: edited.x * scale, top: edited.y * scale, width: edited.w * scale, height: edited.h * scale,
          ...rotStyle(rot), ...(!cell && OUTLINE), cursor: 'text', touchAction: 'none',
        }}>
        <div className={cell ? 'slide-text-cell' : undefined}
          style={{ ...place({ x: area.left, y: area.top, width: area.right - area.left, height: area.bottom - area.top }), pointerEvents: 'auto', ...(cell && { ...OUTLINE, background: cell.fill }) }} />
        <canvas ref={canvasRef} aria-hidden="true"
          style={{ ...place({ x: drawn.x, y: drawn.y, width: Math.ceil(drawn.w * density) / density, height: Math.ceil(drawn.h * density) / density }), maxWidth: 'none' }} />
        {map.rectsOf(from, to).map((rect) => <div key={rect.y} className="slide-text-swept" style={{ ...place(rect), background: SWEPT_TEXT }} />)}
        {composed && map.rectsOf(composed.from, composed.from + composed.length).map((rect) => (
          <div key={rect.y} className="slide-text-composed" style={{ ...place(rect), borderBottom: `${CARET_PX}px solid ${caret.color}` }} />
        ))}
        {from === to && <Caret caret={caret} scale={scale} />}
        <textarea
          {...props}
          defaultValue={draft.initial}
          aria-label={draft.label}
          wrap="off"
          onPointerDown={undefined} onDoubleClick={undefined} // the editor's
          onChange={onChange}
          onKeyDown={onKeyDown}
          onCompositionStart={(e) => { props.onCompositionStart(e); history.pause(); setComposed({ from: e.target.selectionStart, length: 0 }); }}
          onCompositionUpdate={(e) => { const { length } = e.data; setComposed((c) => c && { ...c, length }); }}
          onCompositionEnd={(e) => { setComposed(null); history.pause(); props.onCompositionEnd(e); }}
          style={{
            position: 'absolute', left: caret.x * scale, top: caret.y * scale, width: 2, height: caret.height * scale, minHeight: 0,
            fontSize: caret.fontSize * scale, lineHeight: `${caret.height * scale}px`, whiteSpace: 'pre', overflow: 'hidden', resize: 'none',
            opacity: 0, padding: 0, margin: 0, border: 'none', outline: 'none', pointerEvents: 'none',
            ...(menuAt && { left: menuAt.x * scale - MENU_PX / 2, top: menuAt.y * scale - MENU_PX / 2, width: MENU_PX, height: MENU_PX, zIndex: 1, pointerEvents: 'auto' }),
          }}
        />
      </div>
      {!draft.plain && <ScopedPortal>
        <FormatBar {...barProps} anchor={areaRef} style={styleOf(selection)} withKeys onDone={doneWithBar}
          onToggle={toggle} onStep={(by) => format('fontSize', ({ fontSize }) => ({ fontSize: Math.max(1, fontSize + by) }))} onColor={(color) => format('color', () => ({ color }))} />
      </ScopedPortal>}
    </>
  );
}
