import { useRef, useLayoutEffect } from 'react';
import { shown } from '@stagecraft/core/lib/chartGraphic.js';
import { retypeRuns } from '@stagecraft/core/lib/slideFmt.js';
import { inputMethodHas } from '../../lib/domEvents.js';
import { selectIn, selectionIn } from '../../lib/editableText.js';

// The editable branch: an uncontrolled `contentEditable`. React never owns its
// children (that would reset the caret on every parent re-render), so the DOM
// holds the live text and we read it back on commit. The effect seeds the
// initial text and re-syncs only when `value` changes from outside (e.g. a
// Co-pilot edit) — never mid-typing, since the prop is unchanged until commit.
// Commit fires on blur or Enter, skipping a no-op edit. (Single-line by design;
// Shift+Enter is left to the browser.)
// A field formatted in part (`runs`) starts with a span for each run, and is drawn again when its value or its
// formatting changes; words typed meanwhile stay, and the caret where it is.
const styleOfRun = (run) => run.style ?? {};

function EditableField({ value, runs, runStyle, onCommit, as: Tag, className, style, fmtKey }) {
  const ref = useRef(null);
  const text = shown(value);
  const seeded = useRef(null); // the text it was last given
  const typed = useRef(null); // its runs, as the edits since have left them
  const touched = useRef(false); // typed in since: the browser changes the spans as it likes
  const seed = (words = text) => {
    seeded.current = text;
    touched.current = words !== text;
    ref.current.style.lineHeight = style?.lineHeight ?? '';
    typed.current = runs && (words === text ? runs : retypeRuns(runs, words));
    if (!runs) { ref.current.textContent = words; return; }
    ref.current.replaceChildren(...typed.current.map((run) => {
      const span = document.createElement('span');
      for (const [k, v] of Object.entries(runStyle(run))) if (v != null) span.style[k] = k === 'fontSize' ? `${v}px` : v;
      span.textContent = run.text;
      return span;
    }));
  };
  const drawn = JSON.stringify(runs?.map((run) => [run.text, runStyle(run)]));
  useLayoutEffect(() => {
    const el = ref.current;
    // Its formatting alone changed: what is typed in it takes the new one.
    const words = seeded.current === text ? el.textContent : text;
    if (!runs && !el.children.length && el.textContent === words) { seeded.current = text; return; }
    // (Selecting in a field focuses it, so not in one just left.)
    const caret = el.getRootNode().activeElement === el ? selectionIn(el) : null;
    seed(words);
    if (caret) selectIn(el, caret);
  }, [text, drawn]);
  // Commit on blur. `onCommit` may return false to signal the edit was rejected
  // (e.g. the patch failed validation) — since a rejected edit triggers no state
  // change, the effect won't re-sync, so revert the DOM to `value` here rather
  // than leave the unsaved text stranded in the field.
  const commit = (e) => {
    const next = e.currentTarget.textContent;
    if (next === text) { if (touched.current) seed(); return; }
    if (onCommit?.(next, ...(typed.current ? [typed.current] : [])) === false) seed();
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
      onInput={(e) => {
        touched.current = true;
        // One edit at a time, so that what is between two of them keeps its formatting.
        if (typed.current) {
          const { anchor, focus } = selectionIn(e.currentTarget) ?? {};
          typed.current = retypeRuns(typed.current, e.currentTarget.textContent, anchor == null ? undefined : Math.max(anchor, focus));
        }
        // Words typed after all the runs are gone need a line of their own height, which only the runs had.
        if (runs && !e.currentTarget.children.length) e.currentTarget.style.lineHeight = runStyle(runs[0]).lineHeight ?? '';
      }}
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

// One slide text field, `runs` ([{ text, … }], `runStyle(run)` the CSS of each, by default its `style`) its value formatted in part: read-only by default, editable in place on the canvas.
// Read-only renders the plain tag with NO hooks — important because the shared
// renderer mounts one of these per text field per slide in the thumbnail rail
// and sorter, where only the editable branch (canvas) needs the ref/effect.
export default function EditableText({ editable = false, value, runs, runStyle = styleOfRun, onCommit, as: Tag = 'span', className, style, fmtKey }) {
  if (!editable) {
    if (!runs) return <Tag className={className} style={style}>{value}</Tag>;
    return <Tag className={className} style={style} data-runs="">{runs.map((run, i) => <span key={i} style={runStyle(run)}>{run.text}</span>)}</Tag>;
  }
  return <EditableField value={value} runs={runs} runStyle={runStyle} onCommit={onCommit} as={Tag} className={className} style={style} fmtKey={fmtKey} />;
}
