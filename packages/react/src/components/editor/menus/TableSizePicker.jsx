import React, { useState } from 'react';
import Icon from '../../ui/Icon.jsx';
import { Button } from '../../ui/Primitives.jsx';
import { cn } from '../../../ui/utils.js';
import { Popover, PopoverContent, PopoverTrigger } from '../../../ui/popover.jsx';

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

  function commit(r, c) {
    if (r > 0 && c > 0 && onPick) onPick(r, c);
    setOpen(false);
    setDragging(false);
    setHover({ r: 0, c: 0 });
  }

  const label = (hover.c && hover.r) ? `${hover.c} × ${hover.r}` : 'Pick size';

  return (
    <Popover mode="grid" label="Insert table size" open={open} onOpenChange={next => {
      setOpen(next);
      if (next) setHover({ r: 1, c: 1 });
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
          const cell = event.target.closest('[role="gridcell"]');
          const row = Number(cell?.dataset.row ?? 0);
          const col = Number(cell?.dataset.column ?? 0);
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
          {hover.r && hover.c ? `${hover.c} × ${hover.r} table` : label}
        </div>
        <div
          className="grid grid-cols-8 gap-1"
          onMouseDown={() => setDragging(true)}
          onMouseUp={() => { if (hover.r && hover.c) commit(hover.r, hover.c); }}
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
                onPointerMove={event => {
                  // Chromium replays a move at a resting pointer when the grid opens beneath it, with no
                  // movement; only a pointer that actually moved may take over the keyboard's size.
                  if (!event.movementX && !event.movementY) return;
                  if (hover.r !== ri + 1 || hover.c !== ci + 1) setHover({ r: ri + 1, c: ci + 1 });
                }}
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
