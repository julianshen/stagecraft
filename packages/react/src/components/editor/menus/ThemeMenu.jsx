import React, { useState } from 'react';
import Icon from '../../ui/Icon.jsx';
import { ControlName } from '../../../ui/control-label.jsx';
import { Popover, PopoverContent, PopoverTrigger } from '../../../ui/popover.jsx';
import { MenuSectionLabel, menuRowClass } from '../../../ui/menu-parts.jsx';

const cap = s => s ? s.charAt(0).toUpperCase() + s.slice(1) : s;

export const THEME_OPTIONS = [
  { id: 'indigo', label: 'Indigo', hue: 265, chroma: 0.17 },
  { id: 'emerald', label: 'Emerald', hue: 155, chroma: 0.13 },
  { id: 'amber', label: 'Amber', hue: 75, chroma: 0.15 },
  { id: 'coral', label: 'Coral', hue: 25, chroma: 0.17 },
  { id: 'magenta', label: 'Magenta', hue: 335, chroma: 0.18 },
  { id: 'slate', label: 'Slate', hue: 260, chroma: 0.04 },
];

// The accent a deck theme renders as — single-sourced so every swatch (this
// menu, the Design panel's grid, and its accent token) stays identical.
// Lightness is fixed at 0.62; each theme varies only chroma + hue.
export const accentColor = (o) => `oklch(0.62 ${o.chroma} ${o.hue})`;

// The same accent as a compact readout for the Design panel's Tokens row, e.g.
// "oklch(.62/.13/155)". The leading zero is dropped only when a decimal follows
// (`/^0(?=\.)/`), so a whole-number chroma like 0 stays "0" instead of
// collapsing to an empty "//" component.
export const accentLabel = (o) => `oklch(.62/${String(o.chroma).replace(/^0(?=\.)/, '')}/${o.hue})`;

export default function ThemeMenu({ current, onPick }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen} mode="menu" label="Deck theme">
      <PopoverTrigger asChild>
        <button className={`control-reset select inline-flex items-center gap-1 h-[var(--sc-control-h)] rounded-md border border-transparent px-1.5 text-[12.5px] font-medium text-secondary-foreground outline-none transition-colors hover:bg-accent focus-ring-inset${open ? ' open bg-accent' : ''}`} aria-haspopup="menu" aria-expanded={open}>
          <Icon name="palette" size={13} /> <ControlName>Theme</ControlName> <span className="tb-select-value">{cap(current) || 'Default'}</span> <Icon name="chevron-down" size={11} className="chev" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="menu-pop w-[188px]">
        <MenuSectionLabel>Deck theme</MenuSectionLabel>
        {THEME_OPTIONS.map(option => (
          <button
            key={option.id}
            type="button"
            role="menuitemradio"
            aria-checked={current === option.id}
            tabIndex={-1}
            className={'control-reset ' + menuRowClass(current === option.id) + ' theme-opt'}
            onClick={() => { onPick && onPick(option.id); setOpen(false); }}
          >
            <span className="theme-sw" style={{ background: accentColor(option) }} />
            <span className="theme-name">{option.label}</span>
            {current === option.id && <Icon name="check" size={13} className="ml-auto text-primary" />}
          </button>
        ))}
      </PopoverContent>
    </Popover>
  );
}
