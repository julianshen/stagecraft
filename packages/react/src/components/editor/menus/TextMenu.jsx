import React, { useState } from 'react';
import Icon from '../../ui/Icon.jsx';
import { Button } from '../../ui/Primitives.jsx';
import { cn } from '../../../ui/utils.js';
import { ControlName } from '../../../ui/control-label.jsx';
import { Popover, PopoverContent, PopoverTrigger } from '../../../ui/popover.jsx';
import { MenuSectionLabel, menuRowClass, menuRowDescriptionClass } from '../../../ui/menu-parts.jsx';

const TEXT_STYLES = [
  { id: 'heading', label: 'Heading', sample: 'Aa', size: '30px', weight: 700, desc: 'Large title' },
  { id: 'subheading', label: 'Subheading', sample: 'Aa', size: '20px', weight: 600, desc: 'Section label' },
  { id: 'body', label: 'Body', sample: 'Aa', size: '14px', weight: 400, desc: 'Paragraph text' },
];

export default function TextMenu({ onPick }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen} mode="menu" label="Add text">
      <PopoverTrigger asChild>
        <Button variant="ghost" className={cn('icon-caret px-1.5', open && 'bg-accent')} title="Add text" aria-expanded={open} aria-haspopup="menu">
          <Icon name="text" size={14} /> <ControlName>Add text</ControlName> <Icon name="chevron-down" size={11} className="text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="menu-pop w-[212px]">
        <MenuSectionLabel>Add text</MenuSectionLabel>
        {TEXT_STYLES.map(style => (
          <button
            key={style.id}
            type="button"
            role="menuitem"
            tabIndex={-1}
            className={`control-reset ${menuRowClass()} text-opt h-auto items-center py-1`}
            onClick={() => { onPick && onPick(style.id); setOpen(false); }}
          >
            <span className="text-sample grid w-9 shrink-0 place-items-center text-muted-foreground" style={{ fontSize: style.size, fontWeight: style.weight, lineHeight: 1 }}>{style.sample}</span>
            <span className="text-meta flex min-w-0 flex-col">
              <span className="text-name text-[12.5px] font-medium text-foreground">{style.label}</span>
              <span className={`text-desc ${menuRowDescriptionClass}`}>{style.desc}</span>
            </span>
          </button>
        ))}
      </PopoverContent>
    </Popover>
  );
}
