import React, { useCallback, useRef, useState } from 'react';
import Icon from '../../ui/Icon.jsx';
import { Button } from '../../ui/Primitives.jsx';
import { cn } from '../../../ui/utils.js';
import { ControlName } from '../../../ui/control-label.jsx';
import { Popover, PopoverContent, PopoverTrigger } from '../../../ui/popover.jsx';
import { useRowPointer } from '../../../ui/menu-parts.jsx';

// The last toolbar picker still hand-rolling its own dropdown, and the only one whose styles were deleted
// with the legacy sheet (`.tsp-pop` / `.tsp-label` / `.tsp-grid`): it rendered as an unanchored, unstyled
// block. It now uses the shared popover and the shared menu vocabulary.
const TSP_MAX_C = 8;
const TSP_MAX_R = 8;

const CELL = 'control-reset focus-ring size-4 rounded-sm border border-border transition-colors';

const cancel = event => event.preventDefault();

// The cell a touch on the grid counts for: the one under it, or the nearest when it lands in a gap between cells,
// which a fingertip often does on 16 px cells. None once the touch is off the grid.
function cellNear(event) {
  const grid = event.currentTarget;
  const { clientX: x, clientY: y } = event;
  const box = grid.getBoundingClientRect();
  if (x < box.left || x > box.right || y < box.top || y > box.bottom) return null;
  let nearest = null;
  let nearestDistance = Infinity;
  for (const cell of grid.querySelectorAll('[role="gridcell"]')) {
    const r = cell.getBoundingClientRect();
    const distance = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
    if (distance < nearestDistance) {
      nearest = cell;
      nearestDistance = distance;
    }
  }
  return nearest;
}

export default function TableSizePicker({ onPick, disabled = false }) {
  const [open, setOpen] = useState(false);
  const [hover, setHover] = useState({ r: 0, c: 0 });
  const [dragging, setDragging] = useState(false);
  // Counts opens, so a cell the pointer was over when the grid last closed counts as new in the next one.
  const [opens, setOpens] = useState(0);
  const cellPointer = useRowPointer(i => setHover({ r: Math.floor(i / TSP_MAX_C) + 1, c: (i % TSP_MAX_C) + 1 }), opens);
  // The finger pressing the grid. Touch is handled by the pointer events alone: the grid cancels each touch's
  // compatibility mouse events and click, so a lift that closes the grid can't click what the grid uncovered.
  const press = useRef(null);
  // React listens for touchstart passively, where preventDefault is ignored.
  const cancelTouchMouse = useCallback(node => node?.addEventListener('touchstart', cancel, { passive: false }), []);

  function commit(r, c) {
    if (r > 0 && c > 0 && onPick) onPick(r, c);
    setOpen(false);
    setDragging(false);
    setHover({ r: 0, c: 0 });
  }

  // A press ends on the cell it comes up on (a tap or a click that didn't move has no hover), or on the last
  // highlighted size when it ends between cells.
  function commitCell(cell) {
    if (cell) commit(Number(cell.dataset.row) + 1, Number(cell.dataset.column) + 1);
    else commit(hover.r, hover.c);
  }

  function highlightCell(cell) {
    const r = Number(cell.dataset.row) + 1;
    const c = Number(cell.dataset.column) + 1;
    setHover(current => (current.r === r && current.c === c ? current : { r, c }));
  }

  return (
    <Popover mode="grid" label="Insert table size" open={open} onOpenChange={next => {
      setOpen(next);
      if (next) { setHover({ r: 1, c: 1 }); setOpens(n => n + 1); }
      else { setDragging(false); setHover({ r: 0, c: 0 }); press.current = null; }
    }}>
      <PopoverTrigger>
        <Button variant="ghost" className={cn('icon-caret px-1.5', open && 'bg-accent')} title="Add table" disabled={disabled}>
          <Icon name="table" size={14} /> <ControlName>Add table</ControlName> <Icon name="chevron-down" size={11} style={{ color: 'var(--ink-4)' }} />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-[186px] max-h-[min(70vh,var(--popover-room))]"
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
          ref={cancelTouchMouse}
          className="grid grid-cols-8 gap-1"
          onMouseDown={event => setDragging(event.button === 0 && Boolean(event.target.closest('[role="gridcell"]')))}
          onPointerDown={event => {
            if (event.pointerType !== 'touch' || !event.isPrimary) return;
            const cell = cellNear(event);
            if (!cell) return;
            press.current = event.pointerId;
            highlightCell(cell);
          }}
          onPointerMove={event => {
            if (event.pointerId !== press.current) return;
            const cell = cellNear(event);
            if (cell) highlightCell(cell);
          }}
          onPointerUp={event => {
            if (event.pointerId !== press.current) return;
            press.current = null;
            // A lift off the grid inserts nothing, as a mouse released outside it does.
            const cell = cellNear(event);
            if (cell) commitCell(cell);
          }}
          onPointerCancel={event => { if (event.pointerId === press.current) press.current = null; }}
          onMouseUp={event => {
            // A pick is a left press that began on a cell.
            if (dragging && event.button === 0) commitCell(event.target.closest('[role="gridcell"]'));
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
