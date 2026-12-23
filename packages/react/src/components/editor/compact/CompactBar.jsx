import React from 'react';
import Icon from '../../ui/Icon.jsx';

/**
 * The phone layout's bottom bar: the four things a thumb reaches for. Each entry is
 * `{ id, label, icon, onPress, opensSheet, controls, expanded }`; an entry with no `onPress` is left out, so the bar never
 * offers what the host has not wired. `controls` names a panel the entry shows and hides (Edit's), with `expanded`.
 */
export default function CompactBar({ items }) {
  return (
    <nav className="compact-bar" aria-label="Editor">
      {items.filter((item) => item.onPress).map((item) => (
        <button key={item.id} type="button" data-sheet-opener={item.opensSheet ? item.id : undefined}
          aria-controls={item.controls} aria-expanded={item.controls ? Boolean(item.expanded) : undefined} className="control-reset compact-bar-item focus-ring-inset" onClick={item.onPress}>
          <Icon name={item.icon} size={20} />
          <span>{item.label}</span>
        </button>
      ))}
    </nav>
  );
}
