import { useState, useEffect, useLayoutEffect, useRef } from 'react';
import Icon from '../ui/Icon.jsx';
import { segClass, segButtonClass, segButtonActiveClass } from '../ui/Primitives.jsx';
import { cn } from '../../ui/utils.js';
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

// A floating formatting bar for inline-edited template text. It tracks document
// focus: when any [data-fmt-key] field is focused it floats above it (fixed
// viewport coords, so the canvas transform/scroll don't offset it) offering
// B/I/U, a size stepper, and a colour picker. Edits route through `onFormat`
// (which the Editor turns into a validated `fmt` patch). The bar self-manages
// from the DOM rather than a "selected field" state so it stays decoupled from
// the shared renderer — only the focused field's path-key and place matter.
export default function FormatToolbar({ currentSlide, onFormat, rootRef }) {
  // { key, element, fontSize } for the focused field, or null when none is.
  const [active, setActive] = useState(null);
  const ref = useRef(null);

  useEffect(() => {
    let hideTimer = null;
    const cancelHide = () => { if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; } };
    const onIn = (e) => {
      const key = e.target?.dataset?.fmtKey;
      if (key) {
        if (rootRef?.current && !rootRef.current.contains(e.target)) {
          cancelHide();
          setActive(null);
          return;
        }
        cancelHide();
        const fontSize = parseInt(window.getComputedStyle(e.target).fontSize, 10) || null;
        setActive({ key, element: e.target, fontSize });
        return;
      }
      // Non-field focus: keep the bar only if focus entered the toolbar itself
      // (the colour input, or returning from the native picker which blurs with
      // relatedTarget null). Any other control (Co-pilot, inspector) lets the
      // pending hide run, so the bar can't stay bound to a stale field.
      if (ref.current?.contains(e.target)) cancelHide();
    };
    // Defer the hide so the focusin above can cancel it; a genuine blur to
    // nowhere (clicking empty canvas) has no following focusin and proceeds.
    const onOut = () => { cancelHide(); hideTimer = setTimeout(() => setActive(null), 0); };
    document.addEventListener('focusin', onIn);
    document.addEventListener('focusout', onOut);
    return () => {
      cancelHide();
      document.removeEventListener('focusin', onIn);
      document.removeEventListener('focusout', onOut);
    };
  }, [rootRef]);

  // The bar is placed from the field on every frame it is shown. The field moves for many reasons (scrolling, zoom,
  // a new layout, a panel opening), and the slide takes its new scale some time after the event that caused it.
  // A field that is gone (the canvas stage takes its text back when the focus moves to the colour input) keeps the
  // bar in its last place.
  const field = active?.element;
  useLayoutEffect(() => {
    if (!field) return undefined;
    let frame;
    const follow = () => {
      if (field.isConnected && ref.current) place(ref.current, field);
      frame = requestAnimationFrame(follow);
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, [field]);

  if (!active) return null;
  const fmt = currentSlide?.fmt?.[active.key] || {};
  const size = fmt.fontSize ?? active.fontSize; // null when the field has no computed size
  // Keep the contentEditable field focused: a mousedown on a button steals focus
  // (committing the edit and hiding this bar) unless we prevent it. The colour
  // input is exempt — it needs the native focus to open the picker, and the
  // focusin guard above keeps the bar alive while focus is inside the toolbar.
  const keep = (e) => e.preventDefault();
  const toggle = (prop) => onFormat(active.key, prop, !fmt[prop]);
  const step = (delta) => { if (size != null) onFormat(active.key, 'fontSize', Math.max(1, size + delta)); };

  return (
    <div
      ref={ref}
      className="format-toolbar box-border"
      style={{ position: 'fixed', zIndex: 50 }}
    >
      <div className={cn(segClass, 'box-border')}>
        {[['bold', 'Bold'], ['italic', 'Italic'], ['underline', 'Underline']].map(([k, label]) => (
          <button key={k} className={cn(segButtonClass, 'focus-ring', fmt[k] && segButtonActiveClass)} aria-label={label} onMouseDown={keep} onClick={() => toggle(k)}>
            <Icon name={k} size={12} />
          </button>
        ))}
      </div>
      <button aria-label="Decrease size" className="control-reset focus-ring" onMouseDown={keep} onClick={() => step(-SIZE_STEP)}><Icon name="minus" size={12} /></button>
      <span className="fmt-size">{size ?? '—'}</span>
      <button aria-label="Increase size" className="control-reset focus-ring" onMouseDown={keep} onClick={() => step(SIZE_STEP)}><Icon name="plus" size={12} /></button>
      {/* onChange (not onInput): commit once when the pick is settled, so the
          whole editor doesn't re-render on every picker-drag frame. */}
      <input type="color" className="control-reset focus-ring" aria-label="Text color" value={toHex(fmt.color)} onChange={(e) => onFormat(active.key, 'color', e.target.value)} />
    </div>
  );
}
