import { useRef, useLayoutEffect } from 'react';
import { inputMethodHas } from '../../lib/domEvents.js';
import { selectIn, selectionIn } from '../../lib/editableText.js';

// The editable branch: an uncontrolled `contentEditable`. React never owns its
// children (that would reset the caret on every parent re-render), so the DOM
// holds the live text and we read it back on commit. The effect seeds the
// initial text and re-syncs only when `value` changes from outside (e.g. a
// Co-pilot edit) — never mid-typing, since the prop is unchanged until commit.
// Commit fires on blur or Enter, skipping a no-op edit. (Single-line by design;
// Shift+Enter is left to the browser.)
// A field formatted in part (`runs`) starts with a span for each run, and has them again when its value or its
// formatting changes; words typed meanwhile, and the caret, stay as they are.
function EditableField({ value, runs, onCommit, as: Tag, className, style, fmtKey }) {
  const ref = useRef(null);
  const text = String(value ?? '');
  const seeded = useRef(null); // the text it was last given
  const seed = () => {
    seeded.current = text;
    ref.current.style.lineHeight = style?.lineHeight ?? '';
    if (!runs) { ref.current.textContent = text; return; }
    ref.current.replaceChildren(...runs.map((run) => {
      const span = document.createElement('span');
      for (const [k, v] of Object.entries(run.style ?? {})) if (v != null) span.style[k] = k === 'fontSize' ? `${v}px` : v;
      span.textContent = run.text;
      return span;
    }));
  };
  const drawn = JSON.stringify(runs);
  useLayoutEffect(() => {
    const el = ref.current;
    if (seeded.current === text && el.textContent !== text) return; // being typed in
    if (!runs && !el.children.length && el.textContent === text) { seeded.current = text; return; }
    const caret = selectionIn(el);
    seed();
    if (caret) selectIn(el, caret);
  }, [text, drawn]);
  // Commit on blur. `onCommit` may return false to signal the edit was rejected
  // (e.g. the patch failed validation) — since a rejected edit triggers no state
  // change, the effect won't re-sync, so revert the DOM to `value` here rather
  // than leave the unsaved text stranded in the field.
  const commit = (e) => {
    const next = e.currentTarget.textContent;
    if (next === text) return;
    if (onCommit?.(next) === false) seed();
  };
  return (
    <Tag
      ref={ref}
      className={className}
      style={style}
      role="textbox"
      data-fmt-key={fmtKey}
      contentEditable
      suppressContentEditableWarning
      onBlur={commit}
      // Words typed after all the runs are gone need a line of their own height, which only the runs had.
      onInput={runs && ((e) => { if (!e.currentTarget.children.length) e.currentTarget.style.lineHeight = runs[0].style?.lineHeight ?? ''; })}
      onKeyDown={(e) => {
        if (inputMethodHas(e)) return;
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.blur(); }
        else if (e.key === 'Escape') {
          // Cancel: restore the original text and blur — the blur then commits a
          // no-op (next === text) so the edit is discarded.
          e.preventDefault();
          seed();
          e.currentTarget.blur();
        }
      }}
    />
  );
}

// One slide text field, `runs` ([{ text, style }]) its value formatted in part: read-only by default, editable in place on the canvas.
// Read-only renders the plain tag with NO hooks — important because the shared
// renderer mounts one of these per text field per slide in the thumbnail rail
// and sorter, where only the editable branch (canvas) needs the ref/effect.
export default function EditableText({ editable = false, value, runs, onCommit, as: Tag = 'span', className, style, fmtKey }) {
  if (!editable) {
    if (!runs) return <Tag className={className} style={style}>{value}</Tag>;
    return <Tag className={className} style={style} data-runs="">{runs.map((run, i) => <span key={i} style={run.style}>{run.text}</span>)}</Tag>;
  }
  return <EditableField value={value} runs={runs} onCommit={onCommit} as={Tag} className={className} style={style} fmtKey={fmtKey} />;
}
