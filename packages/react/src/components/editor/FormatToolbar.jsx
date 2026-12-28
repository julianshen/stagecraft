import { useState, useEffect, useRef } from 'react';
import FormatBar from './FormatBar.jsx';

// The formatting bar (FormatBar) for inline-edited template text. It tracks document
// focus: when any [data-fmt-key] field is focused it floats above it (fixed
// viewport coords, so the canvas transform/scroll don't offset it) offering
// B/I/U, a size stepper, and a colour picker. Edits route through `onFormat`
// (which the Editor turns into a validated `fmt` patch). The bar self-manages
// from the DOM rather than a "selected field" state so it stays decoupled from
// the shared renderer — only the focused field's path-key and place matter.
export default function FormatToolbar({ currentSlide, onFormat, rootRef }) {
  // { key, anchor, fontSize } for the focused field, or null when none is.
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
        setActive({ key, anchor: { current: e.target }, fontSize });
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

  if (!active) return null;
  const fmt = currentSlide?.fmt?.[active.key] || {};
  const size = fmt.fontSize ?? active.fontSize; // null when the field has no computed size
  const format = (prop, value) => onFormat(active.key, prop, value);
  return (
    <FormatBar barRef={ref} anchor={active.anchor} style={{ ...fmt, fontSize: size }}
      onToggle={(prop) => format(prop, !fmt[prop])} onStep={(by) => { if (size != null) format('fontSize', Math.max(1, size + by)); }} onColor={(color) => format('color', color)} />
  );
}
