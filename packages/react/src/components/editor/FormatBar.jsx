import { useEffect, useLayoutEffect, useRef } from 'react';
import Icon from '../ui/Icon.jsx';
import StyleToggles from './StyleToggles.jsx';
import { toHex } from '@stagecraft/core/lib/color.js';

const SIZE_STEP = 2;
const EDGE = 4; // the least room between the bar and the screen's edge, or the text under it
const RISE = 44; // from the top of the text to the top of the bar, unless the bar is taller

function place(bar, field) {
  const text = field.getBoundingClientRect();
  const { width, height } = bar.getBoundingClientRect();
  const left = Math.max(EDGE, Math.min(text.left, window.innerWidth - width - EDGE));
  const top = Math.max(EDGE, text.top - Math.max(RISE, height + EDGE));
  bar.style.left = `${left}px`;
  bar.style.top = `${top}px`;
}

/**
 * The formatting bar over text being typed. `anchor` is a ref to that text, and `barRef` one for the bar; `style` is what it has ({ bold, italic, underline,
 * fontSize, color }, a size or a colour undefined where it has several); `onToggle(name)`, `onStep(by)` and
 * `onColor(hex)` change it. `withKeys` says that the toggles' shortcuts work. With `onDone`, the bar's keys are its own, and it
 * is called when the picker has its colour or Escape is pressed. Other props go on the bar.
 */
export default function FormatBar({ anchor, style, onToggle, onStep, onColor, onDone, withKeys, barRef, ...rest }) {
  const pickerRef = useRef(null);
  // The bar is placed from the text on every frame it is shown. The text moves for many reasons (scrolling, zoom,
  // a new layout, a panel opening), and the slide takes its new scale some time after the event that caused it.
  // A text that is gone (the canvas stage takes its text back when the focus moves to the colour input) keeps the
  // bar in its last place.
  useLayoutEffect(() => {
    let frame;
    const follow = () => {
      if (anchor.current?.isConnected && barRef.current) place(barRef.current, anchor.current);
      frame = requestAnimationFrame(follow);
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, [anchor, barRef]);

  const done = useRef(onDone);
  done.current = onDone;
  // Listened to as the browser sends them: React's onChange is every colour the picker passes, and the editor's own
  // shortcuts are taken on its root, before React has a key.
  useEffect(() => {
    const listening = new AbortController(), { signal } = listening;
    pickerRef.current.addEventListener('change', () => done.current?.(), { signal });
    barRef.current.addEventListener('keydown', (e) => {
      if (!done.current) return;
      e.stopPropagation();
      if (e.key !== 'Escape') return;
      e.preventDefault();
      done.current();
    }, { signal });
    return () => listening.abort();
  }, [barRef]);

  // Keep the text focused: a mousedown anywhere on the bar takes the focus from it (which ends the typing, or sends the
  // keys to the editor) unless we prevent it. The colour input is exempt: it needs the native focus to open the picker.
  const keepFocus = (e) => { if (e.target !== pickerRef.current) e.preventDefault(); };
  return (
    <div {...rest} ref={barRef} onMouseDown={keepFocus} className="format-toolbar box-border" style={{ position: 'fixed', zIndex: 50 }}>
      <StyleToggles style={style} onToggle={onToggle} withKeys={withKeys} />
      <button aria-label="Decrease size" className="control-reset focus-ring" onClick={() => onStep(-SIZE_STEP)}><Icon name="minus" size={12} /></button>
      <span className="fmt-size">{style.fontSize != null ? Math.round(style.fontSize * 10) / 10 : '—'}</span>
      <button aria-label="Increase size" className="control-reset focus-ring" onClick={() => onStep(SIZE_STEP)}><Icon name="plus" size={12} /></button>
      <input ref={pickerRef} type="color" className="control-reset focus-ring" aria-label="Text color" value={toHex(style.color)} onChange={(e) => onColor(e.target.value)} />
    </div>
  );
}
