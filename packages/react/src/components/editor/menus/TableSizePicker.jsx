import React, { useRef, useState } from 'react';
import Icon from '../../ui/Icon.jsx';
import { Button } from '../../ui/Primitives.jsx';
import { cn } from '../../../ui/utils.js';
import { Popover, PopoverContent, PopoverTrigger } from '../../../ui/popover.jsx';
import { useRowPointer } from '../../../ui/menu-parts.jsx';

// The last toolbar picker still hand-rolling its own dropdown, and the only one whose styles were deleted
// with the legacy sheet (`.tsp-pop` / `.tsp-label` / `.tsp-grid`): it rendered as an unanchored, unstyled
// block. It now uses the shared popover and the shared menu vocabulary.
const TSP_MAX_C = 8;
const TSP_MAX_R = 8;

const CELL = 'control-reset focus-ring size-4 rounded-sm border border-border transition-colors';

export default function TableSizePicker({ onPick }) {
  const [open, setOpen] = useState(false);
  const [hover, setHover] = useState({ r: 0, c: 0 });
  const [dragging, setDragging] = useState(false);
  // Counts opens, so a cell the pointer was over when the grid last closed counts as new in the next one.
  const [opens, setOpens] = useState(0);
  const cellPointer = useRowPointer(i => setHover({ r: Math.floor(i / TSP_MAX_C) + 1, c: (i % TSP_MAX_C) + 1 }), opens);
  // The finger or pen pressing the grid: the cell it went down on and whether it has crossed to another one.
  const press = useRef(null);

  function commit(r, c) {
    if (r > 0 && c > 0 && onPick) onPick(r, c);
    setOpen(false);
    setDragging(false);
    setHover({ r: 0, c: 0 });
  }

  return (
    <Popover mode="grid" label="Insert table size" open={open} onOpenChange={next => {
      setOpen(next);
      if (next) { setHover({ r: 1, c: 1 }); setOpens(n => n + 1); }
      else { setDragging(false); setHover({ r: 0, c: 0 }); }
    }}>
      <PopoverTrigger>
        <Button variant="ghost" className={cn('icon-caret px-1.5', open && 'bg-accent')} title="Add table">
          <Icon name="table" size={14} /> <Icon name="chevron-down" size={11} style={{ color: 'var(--ink-4)' }} />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-[186px] max-h-[70vh] overflow-y-auto"
        onMouseLeave={() => !dragging && setHover({ r: 0, c: 0 })}
        onKeyDown={event => {
          if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'Enter', ' '].includes(event.key)) return;
          event.preventDefault();
          if (event.key === 'Enter' || event.key === ' ') {
            commit(hover.r, hover.c);
            return;
          }
          // Keys move on from the highlighted size, which the pointer may have moved away from the focused cell.
          const cell = event.target.closest('[role="gridcell"]');
          const row = hover.r ? hover.r - 1 : Number(cell?.dataset.row ?? 0);
          const col = hover.c ? hover.c - 1 : Number(cell?.dataset.column ?? 0);
          const nextRow = event.key === 'Home' || event.key === 'End' ? row
            : event.key === 'ArrowDown' ? Math.min(TSP_MAX_R - 1, row + 1)
            : event.key === 'ArrowUp' ? Math.max(0, row - 1) : row;
          const nextCol = event.key === 'Home' ? 0
            : event.key === 'End' ? TSP_MAX_C - 1
              : event.key === 'ArrowRight' ? Math.min(TSP_MAX_C - 1, col + 1)
            : event.key === 'ArrowLeft' ? Math.max(0, col - 1) : col;
          setHover({ r: nextRow + 1, c: nextCol + 1 });
          event.currentTarget.querySelector(`[data-row="${nextRow}"][data-column="${nextCol}"]`)?.focus();
        }}
      >
        <div className="px-2 pb-1 pt-1 font-mono text-[10.5px] uppercase tracking-[0.04em] text-muted-foreground" role="status" aria-live="polite">
          {hover.r && hover.c ? `${hover.c} × ${hover.r} table` : 'Pick size'}
        </div>
        <div
          className="grid touch-none grid-cols-8 gap-1"
          onMouseDown={event => setDragging(event.button === 0 && Boolean(event.target.closest('[role="gridcell"]')))}
          onPointerDown={event => {
            const cell = event.target.closest('[role="gridcell"]');
            if (event.pointerType === 'mouse' || !cell) return;
            // A touch stays captured by the cell it pressed; released, the cells it crosses see it.
            cell.releasePointerCapture(event.pointerId);
            press.current = { id: event.pointerId, start: cell, moved: false };
          }}
          onPointerMove={event => {
            const current = press.current;
            if (current?.id === event.pointerId && event.target.closest('[role="gridcell"]') !== current.start) current.moved = true;
          }}
          onPointerUp={event => {
            const current = press.current;
            press.current = null;
            // A tap is picked by the click that follows it. A drag gets no click, so its lift picks the size.
            if (current?.id !== event.pointerId || !current.moved) return;
            const cell = event.target.closest('[role="gridcell"]');
            if (cell) commit(Number(cell.dataset.row) + 1, Number(cell.dataset.column) + 1);
            else commit(hover.r, hover.c);
          }}
          onPointerCancel={() => { press.current = null; }}
          onMouseUp={event => {
            // A pick is a left press that began on a cell. Its size is the cell the button comes up on (a tap or a
            // click that didn't move has no hover), or the last hovered one when a drag ends between cells.
            if (!dragging || event.button !== 0) return;
            const cell = event.target.closest('[role="gridcell"]');
            if (cell) commit(Number(cell.dataset.row) + 1, Number(cell.dataset.column) + 1);
            else commit(hover.r, hover.c);
          }}
        >
          {Array.from({ length: TSP_MAX_R * TSP_MAX_C }).map((_, i) => {
            const ri = Math.floor(i / TSP_MAX_C);
            const ci = i % TSP_MAX_C;
            const on = ri < hover.r && ci < hover.c;
            return (
              <button
                key={i}
                type="button"
                role="gridcell"
                aria-label={`${ci + 1} column${ci === 0 ? '' : 's'} by ${ri + 1} row${ri === 0 ? '' : 's'}`}
                aria-selected={on}
                tabIndex={hover.r === ri + 1 && hover.c === ci + 1 ? 0 : -1}
                data-row={ri}
                data-column={ci}
                className={on ? `${CELL} border-primary bg-primary` : `${CELL} bg-muted hover:border-input`}
                {...cellPointer(i)}
                onClick={() => commit(ri + 1, ci + 1)}
              />
            );
          })}
        </div>
        <div className="px-2 pt-1.5 font-mono text-[10px] text-muted-foreground">Drag or click to size · {TSP_MAX_C}×{TSP_MAX_R} max</div>
      </PopoverContent>
    </Popover>
  );
}
