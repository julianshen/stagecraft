import React, { useState, useRef, useEffect } from 'react';
import Icon from '../../ui/Icon.jsx';
import { Button } from '../../ui/Primitives.jsx';
import { cn } from '../../../ui/utils.js';
import { CHART_TYPES, CHART_TYPE_LABELS } from '@stagecraft/core/lib/chartSpec.js';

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
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    function onDoc(e) { if (ref.current && !ref.current.contains(e.target)) setOpen(false); }
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <Button variant="ghost" className={cn('icon-caret px-1.5', open && 'bg-accent')} title="Add chart" aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen(v => !v)}>
        <Icon name="chart-bar" size={14} /> <Icon name="chevron-down" size={11} style={{ color: 'var(--ink-4)' }} />
      </Button>
      {open && (
        <div className="ctp-pop">
          <div className="tsp-label">Chart type</div>
          <div className="ctp-grid">
            {PICKER_TYPES.map(ct => (
              <button key={ct.id} className="ctp-cell" onClick={() => { onPick && onPick(ct.id); setOpen(false); }}>
                <svg viewBox="0 0 24 24" width="38" height="38">{ct.draw}</svg>
                <span>{ct.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
