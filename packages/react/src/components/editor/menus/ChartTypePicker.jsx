import React, { useState } from 'react';
import Icon from '../../ui/Icon.jsx';
import { Button } from '../../ui/Primitives.jsx';
import { cn } from '../../../ui/utils.js';
import { CHART_TYPES, CHART_TYPE_LABELS } from '@stagecraft/core/lib/chartSpec.js';
import { ControlName } from '../../../ui/control-label.jsx';
import { Popover, PopoverContent, PopoverTrigger } from '../../../ui/popover.jsx';
import { MenuSectionLabel } from '../../../ui/menu-parts.jsx';

// An icon per pickable type; the list and labels come from chartSpec.
const ICONS = {
  line: <polyline points="3,17 9,11 14,13 21,5" fill="none" stroke="currentColor" strokeWidth="2" />,
  bar: <g fill="currentColor"><rect x="3" y="11" width="4" height="8" /><rect x="10" y="6" width="4" height="13" /><rect x="17" y="9" width="4" height="10" /></g>,
  area: <g><polygon points="3,17 9,11 14,13 21,5 21,19 3,19" fill="currentColor" opacity="0.25" /><polyline points="3,17 9,11 14,13 21,5" fill="none" stroke="currentColor" strokeWidth="2" /></g>,
  donut: <g fill="none" stroke="currentColor" strokeWidth="4"><circle cx="12" cy="12" r="8" opacity="0.25" /><path d="M12 4 a8 8 0 0 1 7 11" /></g>,
};
const PICKER_TYPES = CHART_TYPES.map((id) => ({ id, label: CHART_TYPE_LABELS[id], draw: ICONS[id] }));

export default function ChartTypePicker({ onPick }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen} mode="menu" label="Chart type">
      <PopoverTrigger asChild>
        <Button variant="ghost" className={cn('icon-caret px-1.5', open && 'bg-accent')} title="Add chart" aria-expanded={open} aria-haspopup="menu">
          <Icon name="chart-bar" size={14} /> <ControlName>Add chart</ControlName> <Icon name="chevron-down" size={11} className="text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="ctp-pop w-[268px]">
        <MenuSectionLabel>Chart type</MenuSectionLabel>
        <div className="ctp-grid grid grid-cols-2 gap-1">
          {PICKER_TYPES.map(chart => (
            <button
              key={chart.id}
              type="button"
              role="menuitem"
              tabIndex={-1}
              className="control-reset ctp-cell flex flex-col items-center gap-1 rounded-md border border-border px-2 py-3 text-[12.5px] text-foreground transition-colors hover:bg-accent focus-ring"
              onClick={() => { onPick && onPick(chart.id); setOpen(false); }}
            >
              <svg viewBox="0 0 24 24" width="32" height="32">{chart.draw}</svg>
              <span>{chart.label}</span>
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
