import React, { useState } from 'react';
import Icon from '../../ui/Icon.jsx';
import { LAYOUT_LABELS, LayoutGrid } from './LayoutGrid.jsx';
import { ControlName } from '../../../ui/control-label.jsx';
import { Popover, PopoverContent, PopoverTrigger } from '../../../ui/popover.jsx';

export default function LayoutMenu({ current, onPick }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen} mode="menu" label="Change layout">
      <PopoverTrigger asChild>
        <button className={`control-reset select inline-flex items-center gap-1 h-[var(--sc-control-h)] rounded-md border border-transparent px-1.5 text-[12.5px] font-medium text-secondary-foreground outline-none transition-colors hover:bg-accent focus-ring-inset${open ? ' open bg-accent' : ''}`} aria-haspopup="menu" aria-expanded={open}>
          <Icon name="template" size={13} /> <ControlName>Layout</ControlName> <span className="tb-select-value">{LAYOUT_LABELS[current] || 'Blank'}</span> <Icon name="chevron-down" size={11} className="chev" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="menu-pop w-[286px]">
        <div className="px-2 pb-1 pt-1 text-[13px] font-semibold text-foreground">Change layout</div>
        <LayoutGrid menu current={current} onPick={(id) => { onPick?.(id); setOpen(false); }} />
      </PopoverContent>
    </Popover>
  );
}
