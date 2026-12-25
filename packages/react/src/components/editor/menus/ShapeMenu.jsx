import React, { useState } from 'react';
import Icon from '../../ui/Icon.jsx';
import { ICON_BUTTON_ACTIVE_CLASS } from '../../ui/Primitives.jsx';
import { Button } from '../../../ui/button.jsx';
import { cn } from '../../../ui/utils.js';
import { ControlName } from '../../../ui/control-label.jsx';
import { Popover, PopoverContent, PopoverTrigger } from '../../../ui/popover.jsx';
import { MenuSectionLabel, menuRowClass } from '../../../ui/menu-parts.jsx';

// Exported for the drift guard: every tool id must resolve to a real shape in
// the shared registry (lib/shapes.js), else it would create an element that
// silently renders/exports as a fallback rect.
export const SHAPE_TOOLS = [
  { id: 'shape', icon: 'shape', label: 'Rectangle' },
  { id: 'rounded', icon: 'rounded-rect', label: 'Rounded' },
  { id: 'circle', icon: 'circle', label: 'Ellipse' },
  { id: 'triangle', icon: 'triangle', label: 'Triangle' },
  { id: 'diamond', icon: 'diamond', label: 'Diamond' },
  { id: 'pentagon', icon: 'pentagon', label: 'Pentagon' },
  { id: 'hexagon', icon: 'hexagon', label: 'Hexagon' },
  { id: 'star', icon: 'star', label: 'Star' },
  { id: 'line', icon: 'line', label: 'Line' },
  { id: 'arrow', icon: 'arrow-shape', label: 'Arrow' },
];
const SHAPE_IDS = SHAPE_TOOLS.map(s => s.id);

export default function ShapeMenu({ tool, setTool, onPick }) {
  const [open, setOpen] = useState(false);
  const active = SHAPE_IDS.includes(tool);
  const current = SHAPE_TOOLS.find(s => s.id === tool) || SHAPE_TOOLS[0];
  return (
    <Popover open={open} onOpenChange={setOpen} mode="menu" label="Shapes">
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className={cn('iconbtn shape-trigger w-[30px] gap-1', active && ICON_BUTTON_ACTIVE_CLASS)}
          title="Shapes"
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => { setTool(current.id); }}
        >
          <Icon name={current.icon} size={14} />
          <ControlName>Shapes</ControlName>
          <span className="shape-caret"><Icon name="chevron-down" size={8} /></span>
        </Button>
      </PopoverTrigger>
      <PopoverContent className="shape-pop w-[212px]">
        <MenuSectionLabel>Shapes</MenuSectionLabel>
        <div className="shape-grid grid grid-cols-5 gap-1 p-0.5">
          {SHAPE_TOOLS.map(shape => (
            <button
              key={shape.id}
              type="button"
              role="menuitemradio"
              aria-checked={tool === shape.id}
              tabIndex={-1}
              className={'control-reset ' + menuRowClass(tool === shape.id) + ' shape-cell size-8 justify-center p-0'}
              title={shape.label}
              onClick={() => { setTool(shape.id); setOpen(false); if (onPick) onPick(shape.id); }}
            >
              <Icon name={shape.icon} size={16} />
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
