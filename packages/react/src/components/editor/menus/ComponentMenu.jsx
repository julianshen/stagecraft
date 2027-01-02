import React, { useState } from 'react';
import Icon from '../../ui/Icon.jsx';
import { IconButton } from '../../ui/Primitives.jsx';
import { Popover, PopoverContent, PopoverTrigger } from '../../../ui/popover.jsx';
import { MenuIconTile, MenuSectionLabel, menuRowClass, menuRowDescriptionClass } from '../../../ui/menu-parts.jsx';

const COMPONENT_GROUPS = [
  {
    group: 'Content', items: [
      { id: 'agenda', icon: 'list', label: 'Agenda', desc: 'Numbered sections' },
      { id: 'text', icon: 'text', label: 'Text', desc: 'Title + body' },
      { id: 'list', icon: 'list', label: 'Bullet list', desc: 'Numbered points' },
      { id: 'quote', icon: 'message', label: 'Quote', desc: 'Pull quote' },
      { id: 'divider', icon: 'flag', label: 'Section', desc: 'Chapter divider' },
    ]
  },
  {
    group: 'Data', items: [
      { id: 'kpi', icon: 'bolt', label: 'KPI grid', desc: 'Metric cards' },
    ]
  },
  {
    group: 'Planning', items: [
      { id: 'roadmap', icon: 'timeline', label: 'Roadmap', desc: 'Swimlane timeline' },
      { id: 'risks', icon: 'flag', label: 'Risks', desc: 'Severity list' },
    ]
  },
];

/** Insert-component picker. */
export default function ComponentMenu({ onPick }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen} mode="menu" label="Components">
      <PopoverTrigger asChild>
        <IconButton name="component" title="Components" active={open} aria-haspopup="menu" aria-expanded={open} />
      </PopoverTrigger>
      <PopoverContent className="menu-pop max-h-[min(70vh,var(--popover-room))] w-[264px]">
        <div className="px-2 pb-1 pt-1 text-[13px] font-semibold text-foreground">Insert component</div>
        {COMPONENT_GROUPS.map(group => (
          <div key={group.group} className="cmp-group">
            <MenuSectionLabel>{group.group}</MenuSectionLabel>
            {group.items.map(item => (
              <button
                key={item.id}
                type="button"
                role="menuitem"
                tabIndex={-1}
                className={`control-reset ${menuRowClass()} cmp-item h-auto items-start py-1`}
                onClick={() => { onPick && onPick(item.id); setOpen(false); }}
              >
                <MenuIconTile><Icon name={item.icon} size={14} /></MenuIconTile>
                <span className="cmp-meta flex min-w-0 flex-col">
                  <span className="cmp-name text-[12.5px] font-medium text-foreground">{item.label}</span>
                  <span className={`cmp-desc ${menuRowDescriptionClass}`}>{item.desc}</span>
                </span>
              </button>
            ))}
          </div>
        ))}
      </PopoverContent>
    </Popover>
  );
}
