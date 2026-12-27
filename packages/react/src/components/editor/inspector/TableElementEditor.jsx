import React, { useEffect, useRef, useState } from 'react';
import { Button, IconButton } from '../../ui/Primitives.jsx';
import { cellInputClass } from './classes.js';
import { TABLE_MAX_COLUMNS, TABLE_MAX_ROWS, isTableData, tableRowCount } from '@stagecraft/core/lib/tableData.js';
import { addTableColumn, addTableRow, deleteTableColumn, deleteTableRow, setTableCell } from '@stagecraft/core/lib/tableElement.js';

// Each committed cell and each added or deleted row or column is its own undo step (useDeckHistory).
const OWN_STEP = Object.freeze({ isolated: true });

const withDraft = (table, draft) => (draft ? setTableCell(table, draft.row, draft.column, draft.text) : table);

// The cells of a selected table element. Row 1 is the header. A cell is a local draft while it is typed in: it
// is committed once, when the field loses focus, on Enter, or when something outside this editor is pressed, and
// given up on Escape; an unchanged cell commits nothing. Adding or deleting a row or column carries a pending
// draft with it, as one change, so the structural edit never restores an older cell. `onChange(table, options)`
// receives the whole edited element. `slideSize` is what a table that grows is kept inside (slideDims).
//
// While an input method is composing, the field holds text that is not final: nothing is committed (and the
// row and column buttons wait) until the composition ends, and Escape is the input method's.
export default function TableElementEditor({ table, slideSize, onChange }) {
  const [draft, setDraft] = useState(null); // { row, column, text }
  const [composing, setComposing] = useState(false);
  // A commit asked for during a composition, made when it ends.
  const commitWanted = useRef(false);
  const root = useRef(null);

  const send = (next) => { setDraft(null); if (next !== table) onChange(next, OWN_STEP); };
  const commitDraft = () => {
    if (composing) commitWanted.current = true;
    else send(withDraft(table, draft));
  };

  // A press on the canvas changes the selection without blurring the field, and this editor goes with it. The
  // draft is committed as the press starts, while its table is still there. It is NOT committed as the editor
  // leaves: by then the table may be gone (deleted, or undone by the host), and a change sent for it would be
  // against a document that has moved on.
  const pressOutside = useRef(null);
  // Whether the pointer click that the last press turns into is held back with it.
  const holdClick = useRef(false);
  pressOutside.current = (event) => {
    holdClick.current = false;
    if (!draft || root.current?.contains(event.target)) return;
    commitDraft();
    if (!composing) return;
    // The text is not final yet. This press only ends the composition: neither it nor the click it turns into
    // goes any further, so the selection and this panel stay and the field is still here when the final text
    // arrives. Ending the focus ends the composition. The next press is an ordinary one.
    event.stopPropagation();
    holdClick.current = true;
    if (root.current?.contains(document.activeElement)) document.activeElement.blur();
  };
  useEffect(() => {
    const onPress = (event) => pressOutside.current(event);
    // Only the click that a pointer made of that press is held: it carries a click count. An activation from
    // the keyboard, assistive technology or a script carries none and always goes through; either way the guard
    // is spent. A cancelled press makes no click, so it clears the guard itself.
    const onClick = (event) => {
      if (!holdClick.current) return;
      holdClick.current = false;
      if (event.detail === 0) return;
      event.stopPropagation();
      event.preventDefault();
    };
    const onCancel = () => { holdClick.current = false; };
    document.addEventListener('pointerdown', onPress, true);
    document.addEventListener('pointercancel', onCancel, true);
    document.addEventListener('click', onClick, true);
    return () => {
      document.removeEventListener('pointerdown', onPress, true);
      document.removeEventListener('pointercancel', onCancel, true);
      document.removeEventListener('click', onClick, true);
    };
  }, []);

  if (!isTableData(table)) {
    return <div className="pane-section text-[12.5px] text-muted-foreground">This table's stored cells are damaged, so they can't be edited here. It can still be moved, resized or deleted.</div>;
  }

  const restructure = (edit) => send(edit(withDraft(table, draft)));
  const field = (row, column, text) => {
    const editing = draft && draft.row === row && draft.column === column;
    return (
      <input
        key={`${row}:${column}`}
        className={cellInputClass}
        aria-label={`Row ${row + 1}, column ${column + 1}`}
        style={row === 0 ? { fontWeight: 600 } : undefined}
        value={editing ? draft.text : text}
        onChange={(event) => { if (draft && !editing) commitDraft(); setDraft({ row, column, text: event.target.value }); }}
        onBlur={() => { if (editing) commitDraft(); }}
        onCompositionStart={() => setComposing(true)}
        onCompositionEnd={(event) => {
          setComposing(false);
          if (!commitWanted.current) return;
          commitWanted.current = false;
          send(setTableCell(table, row, column, event.target.value));
        }}
        onKeyDown={(event) => {
          if (composing || event.nativeEvent.isComposing) return;
          if (event.key === 'Enter') commitDraft();
          else if (event.key === 'Escape' && editing) { event.stopPropagation(); setDraft(null); }
        }}
      />
    );
  };

  const columnCount = table.columns.length;
  return (
    <div className="pane-section" ref={root}>
      <h4>Cells</h4>
      <div className="overflow-x-auto">
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${columnCount}, minmax(56px, 1fr)) 22px`, gap: 4, alignItems: 'center' }}>
          {table.columns.map((_, column) => (
            <IconButton key={`dc${column}`} name="trash" size={11} title={`Delete column ${column + 1}`}
              disabled={composing || columnCount <= 1} onClick={() => restructure((base) => deleteTableColumn(base, column))} />
          ))}
          <span />
          {table.columns.map((text, column) => field(0, column, text))}
          <span />
          {table.rows.map((line, body) => (
            <React.Fragment key={body}>
              {line.map((text, column) => field(body + 1, column, text))}
              <IconButton name="trash" size={11} title={`Delete row ${body + 2}`} disabled={composing}
                onClick={() => restructure((base) => deleteTableRow(base, body + 1))} />
            </React.Fragment>
          ))}
        </div>
      </div>
      <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
        <Button variant="outline" style={{ height: 26, fontSize: 11 }} disabled={composing || columnCount >= TABLE_MAX_COLUMNS}
          onClick={() => restructure((base) => addTableColumn(base, { bounds: slideSize }))}>Add column</Button>
        <Button variant="outline" style={{ height: 26, fontSize: 11 }} disabled={composing || tableRowCount(table) >= TABLE_MAX_ROWS}
          onClick={() => restructure((base) => addTableRow(base, { bounds: slideSize }))}>Add row</Button>
      </div>
    </div>
  );
}
