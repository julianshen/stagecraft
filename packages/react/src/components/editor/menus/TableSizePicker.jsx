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

const CELL = 'size-4 rounded-sm border border-border transition-colors';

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
    <Popover open={open} onOpenChange={next => { setOpen(next); if (!next) { setDragging(false); setHover({ r: 0, c: 0 }); } }}>
      <PopoverTrigger>
        <Button variant="ghost" className={cn('icon-caret px-1.5', open && 'bg-accent')} title="Add table" aria-haspopup="menu">
          <Icon name="table" size={14} /> <Icon name="chevron-down" size={11} style={{ color: 'var(--ink-4)' }} />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[186px]" onMouseLeave={() => !dragging && setHover({ r: 0, c: 0 })}>
        <div className="px-2 pb-1 pt-1 font-mono text-[10.5px] uppercase tracking-[0.04em] text-muted-foreground">{label}</div>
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
              <div
                key={i}
                role="presentation"
                className={on ? `${CELL} border-primary bg-primary` : `${CELL} bg-muted hover:border-input`}
                onMouseEnter={() => setHover({ r: ri + 1, c: ci + 1 })}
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
