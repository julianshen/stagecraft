import React, { useEffect, useRef, useState } from 'react';
import { Button, IconButton } from '../../ui/Primitives.jsx';
import { cellInputClass } from './classes.js';
import { TABLE_MAX_COLUMNS, TABLE_MAX_ROWS, isTableData, tableRowCount } from '@stagecraft/core/lib/tableData.js';
import { addTableColumn, addTableRow, deleteTableColumn, deleteTableRow, setTableCell } from '@stagecraft/core/lib/tableElement.js';

// Each committed cell and each added or deleted row or column is its own undo step (useDeckHistory).
const OWN_STEP = Object.freeze({ isolated: true });

const withDraft = (table, draft) => (draft ? setTableCell(table, draft.row, draft.column, draft.text) : table);

// The cells of a selected table element. Row 1 is the header. A cell is a local draft while it is typed in: it
// is committed once, when the field loses focus or on Enter, and given up on Escape; an unchanged cell commits
// nothing. Adding or deleting a row or column carries a pending draft with it, as one change, so the structural
// edit never restores an older cell. `onChange(table, options)` receives the whole edited element.
export default function TableElementEditor({ table, onChange }) {
  const [draft, setDraft] = useState(null); // { row, column, text }

  // A press on the canvas changes the selection without blurring the field, and this editor goes with it: what
  // was being typed is committed as the editor leaves. The refs hold what the last render saw.
  const latest = useRef({ table, draft, onChange });
  latest.current = { table, draft, onChange };
  useEffect(() => () => {
    const { table: last, draft: pending, onChange: send } = latest.current;
    const next = withDraft(last, pending);
    if (next !== last) send(next, OWN_STEP);
  }, []);

  if (!isTableData(table)) {
    return <div className="pane-section text-[12px] text-muted-foreground">This table's stored cells are damaged, so they can't be edited here. It can still be moved, resized or deleted.</div>;
  }

  const send = (next) => { setDraft(null); if (next !== table) onChange(next, OWN_STEP); };
  const commitDraft = () => send(withDraft(table, draft));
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
        onKeyDown={(event) => {
          // Enter that ends an input method's composition belongs to the composition, not to the cell.
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) commitDraft();
          else if (event.key === 'Escape' && editing) { event.stopPropagation(); setDraft(null); }
        }}
      />
    );
  };

  const columnCount = table.columns.length;
  return (
    <div className="pane-section">
      <h4>Cells</h4>
      <div className="overflow-x-auto">
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${columnCount}, minmax(56px, 1fr)) 22px`, gap: 4, alignItems: 'center' }}>
          {table.columns.map((_, column) => (
            <IconButton key={`dc${column}`} name="trash" size={11} title={`Delete column ${column + 1}`}
              disabled={columnCount <= 1} onClick={() => restructure((base) => deleteTableColumn(base, column))} />
          ))}
          <span />
          {table.columns.map((text, column) => field(0, column, text))}
          <span />
          {table.rows.map((line, body) => (
            <React.Fragment key={body}>
              {line.map((text, column) => field(body + 1, column, text))}
              <IconButton name="trash" size={11} title={`Delete row ${body + 2}`}
                onClick={() => restructure((base) => deleteTableRow(base, body + 1))} />
            </React.Fragment>
          ))}
        </div>
      </div>
      <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
        <Button variant="outline" style={{ height: 26, fontSize: 11 }} disabled={columnCount >= TABLE_MAX_COLUMNS}
          onClick={() => restructure(addTableColumn)}>Add column</Button>
        <Button variant="outline" style={{ height: 26, fontSize: 11 }} disabled={tableRowCount(table) >= TABLE_MAX_ROWS}
          onClick={() => restructure(addTableRow)}>Add row</Button>
      </div>
    </div>
  );
}
