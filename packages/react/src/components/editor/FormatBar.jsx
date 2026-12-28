import { useEffect, useLayoutEffect, useRef } from 'react';
import Icon from '../ui/Icon.jsx';
import { segClass, segButtonClass, segButtonActiveClass } from '../ui/Primitives.jsx';
import { cn } from '../../ui/utils.js';
import { toHex } from '@stagecraft/core/lib/color.js';

const SIZE_STEP = 2;
const EDGE = 4; // the least room between the bar and the screen's edge, or the text under it
const RISE = 44; // from the top of the text to the top of the bar, unless the bar is taller
const TOGGLES = [['bold', 'Bold'], ['italic', 'Italic'], ['underline', 'Underline']];

function place(bar, field) {
  const text = field.getBoundingClientRect();
  const { width, height } = bar.getBoundingClientRect();
  const left = Math.max(EDGE, Math.min(text.left, window.innerWidth - width - EDGE));
  const top = Math.max(EDGE, text.top - Math.max(RISE, height + EDGE));
  bar.style.left = `${left}px`;
  bar.style.top = `${top}px`;
}

/**
 * The formatting bar over text being typed. `anchor` is a ref to that text; `style` what it has ({ bold, italic, underline,
 * fontSize, color }, a size or a colour undefined where it has several); `onToggle(name)`, `onStep(by)` and
 * `onColor(hex)` change it. `titles` are the toggles' tooltips, by name. With `onDone`, the bar's keys are its own, and it
 * is called when the picker has its colour or Escape is pressed. Other props go on the bar.
 */
export default function FormatBar({ anchor, style, onToggle, onStep, onColor, onDone, titles, barRef, ...rest }) {
  const own = useRef(null), ref = barRef ?? own;
  const pickerRef = useRef(null);
  // The bar is placed from the text on every frame it is shown. The text moves for many reasons (scrolling, zoom,
  // a new layout, a panel opening), and the slide takes its new scale some time after the event that caused it.
  // A text that is gone (the canvas stage takes its text back when the focus moves to the colour input) keeps the
  // bar in its last place.
  useLayoutEffect(() => {
    let frame;
    const follow = () => {
      if (anchor.current?.isConnected && ref.current) place(ref.current, anchor.current);
      frame = requestAnimationFrame(follow);
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, [anchor, ref]);

  const done = useRef(onDone);
  done.current = onDone;
  // Listened to as the browser sends them: React's onChange is every colour the picker passes, and the editor's own
  // shortcuts are taken on its root, before React has a key.
  useEffect(() => {
    const listening = new AbortController(), { signal } = listening;
    pickerRef.current.addEventListener('change', () => done.current?.(), { signal });
    ref.current.addEventListener('keydown', (e) => {
      if (!done.current) return;
      e.stopPropagation();
      if (e.key !== 'Escape') return;
      e.preventDefault();
      done.current();
    }, { signal });
    return () => listening.abort();
  }, [ref]);

  // Keep the text focused: a mousedown on a button steals focus (which ends the typing and hides this bar) unless we
  // prevent it. The colour input is exempt: it needs the native focus to open the picker.
  const keep = (e) => e.preventDefault();
  return (
    <div {...rest} ref={ref} className="format-toolbar box-border" style={{ position: 'fixed', zIndex: 50 }}>
      <div className={cn(segClass, 'box-border')}>
        {TOGGLES.map(([k, label]) => (
          <button key={k} className={cn(segButtonClass, 'focus-ring', style[k] && segButtonActiveClass)} aria-label={label} aria-pressed={Boolean(style[k])} title={titles?.[k]}
            onMouseDown={keep} onClick={() => onToggle(k)}>
            <Icon name={k} size={12} />
          </button>
        ))}
      </div>
      <button aria-label="Decrease size" className="control-reset focus-ring" onMouseDown={keep} onClick={() => onStep(-SIZE_STEP)}><Icon name="minus" size={12} /></button>
      <span className="fmt-size">{style.fontSize != null ? Math.round(style.fontSize * 10) / 10 : '—'}</span>
      <button aria-label="Increase size" className="control-reset focus-ring" onMouseDown={keep} onClick={() => onStep(SIZE_STEP)}><Icon name="plus" size={12} /></button>
      <input ref={pickerRef} type="color" className="control-reset focus-ring" aria-label="Text color" value={toHex(style.color)} onChange={(e) => onColor(e.target.value)} />
    </div>
  );
}
