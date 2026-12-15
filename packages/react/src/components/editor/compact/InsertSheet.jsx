import React, { useState } from 'react';
import Icon from '../../ui/Icon.jsx';
import { SHAPE_TOOLS } from '../menus/ShapeMenu.jsx';

const TABLE_MAX = 8;
const TABLE_START = { columns: 3, rows: 3 };

const Row = ({ icon, children, ...props }) => (
  <button type="button" className="control-reset sheet-row focus-ring-inset" {...props}>
    <Icon name={icon} size={18} />
    <span>{children}</span>
  </button>
);

function Stepper({ label, unit, value, onChange }) {
  const step = (delta) => onChange(Math.min(TABLE_MAX, Math.max(1, value + delta)));
  return (
    <div role="group" aria-label={label} className="flex items-center justify-between gap-3">
      <span className="text-[13px] text-foreground">{label}</span>
      <div className="flex items-center gap-1">
        <button type="button" className="control-reset sheet-step focus-ring-inset" aria-label={`Fewer ${unit}`} disabled={value <= 1} onClick={() => step(-1)}>−</button>
        <span role="status" className="w-8 text-center font-mono text-[14px] text-foreground">{value}</span>
        <button type="button" className="control-reset sheet-step focus-ring-inset" aria-label={`More ${unit}`} disabled={value >= TABLE_MAX} onClick={() => step(1)}>+</button>
      </div>
    </div>
  );
}

/**
 * What the phone layout's Insert sheet offers. Everything is placed by a tap: a shape arrives at its default
 * size in the middle of the slide (dragging one out needs the touch gestures), and a table's size is stepped,
 * because the desktop grid's 16 px cells are not finger-sized. Each handler is optional and its entry is left
 * out without it; the sheet's owner closes it after a pick.
 */
export default function InsertSheet({ onText, onShape, onImage, onTable, onNewSlide }) {
  const [size, setSize] = useState(TABLE_START);
  return (
    <div className="flex flex-col gap-1 p-2">
      {onText && <Row icon="text" onClick={onText}>Text box</Row>}
      {onImage && <Row icon="image" onClick={onImage}>Image</Row>}
      {onShape && (
        <div role="group" aria-label="Shapes" className="grid grid-cols-4 gap-1 py-1">
          {SHAPE_TOOLS.map((shape) => (
            <button key={shape.id} type="button" className="control-reset sheet-tile focus-ring-inset" aria-label={shape.label} onClick={() => onShape(shape.id)}>
              <Icon name={shape.icon} size={20} />
              <span aria-hidden="true">{shape.label}</span>
            </button>
          ))}
        </div>
      )}
      {onTable && (
        <div className="flex flex-col gap-2 rounded-md border border-border p-3">
          <Stepper label="Columns" unit="columns" value={size.columns} onChange={(columns) => setSize((s) => ({ ...s, columns }))} />
          <Stepper label="Rows" unit="rows" value={size.rows} onChange={(rows) => setSize((s) => ({ ...s, rows }))} />
          <Row icon="table" aria-label={`Insert ${size.columns} × ${size.rows} table`} onClick={() => onTable(size.rows, size.columns)}>
            Insert {size.columns} × {size.rows} table
          </Row>
        </div>
      )}
      {onNewSlide && <Row icon="plus" onClick={onNewSlide}>New slide</Row>}
    </div>
  );
}
