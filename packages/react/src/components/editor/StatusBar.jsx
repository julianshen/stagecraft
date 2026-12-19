import React, { useState } from 'react';
import Icon from '../ui/Icon.jsx';
import { SHAPE_TOOLS } from './menus/ShapeMenu.jsx';
import { readGeneralSettings } from '../../lib/generalSettings.js';
import { GRID, SLIDE_W, SLIDE_H } from '@stagecraft/core/lib/elements.js';

const ELEMENT_LABELS = Object.freeze({
  ...Object.fromEntries(SHAPE_TOOLS.map(s => [s.id, s.label])),
  text: 'Text',
  rect: 'Rectangle',
  ellipse: 'Ellipse',
  image: 'Image',
  path: 'Path',
});

function formatElementLabel(element) {
  return Object.hasOwn(ELEMENT_LABELS, element.type) ? ELEMENT_LABELS[element.type] : (element.type || 'Element');
}

// Every value here is real: the slide size, and the Settings → General snapping
// and ruler toggles (read on mount, like the canvas that obeys them). Save state
// lives in the top bar's badge; there's no language setting to report.
//
// Three columns on the status bar's own grid (size · canvas state · selection), so the middle values
// stop drifting with the selection's length, and every control is named — the zoom buttons used to be
// the only two icon buttons in the app with no accessible name.
//
// `shrink-0`: the bar is a fixed-height row in the canvas column, and the old `.statusbar` rule carried
// flex-shrink: 0. Without it a short column squashes the bar instead of letting the canvas above it. 
// The desktop zoom: the slide's width as a % of the area. Fit is the default; past the area's width it scrolls.
export const ZOOM_MIN = 20;
export const ZOOM_MAX = 200;
export const ZOOM_FIT = 62;

export default function StatusBar({ zoom, setZoom, selected }) {
  const [{ snapToGrid, showRulers }] = useState(readGeneralSettings);
  return (
    <div className="statusbar grid h-[var(--statusbar-h)] shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-3 border-t border-border bg-muted px-2 font-mono text-[10.5px] text-muted-foreground">
      <div className="flex items-center gap-3">
        <span>{SLIDE_W}×{SLIDE_H}</span>
        <span>{snapToGrid ? `Snap: ${GRID}px grid + guides` : 'Snap: off'}</span>
        <span>Rulers: {showRulers ? 'on' : 'off'}</span>
      </div>
      <span className="text-center text-secondary-foreground">
        {selected ? `${formatElementLabel(selected)} · x ${selected.x} y ${selected.y} · w ${selected.w} h ${selected.h}` : ''}
      </span>
      <div className="zoom flex items-center justify-end gap-1">
        <button
          type="button"
          className="control-reset status-zoom focus-ring-inset"
          aria-label="Zoom out"
          title="Zoom out"
          onClick={() => setZoom(z => Math.max(ZOOM_MIN, z - 8))}
        >
          <Icon name="minus" size={11} />
        </button>
        <span className="val w-9 text-center text-foreground">{Math.round(zoom)}%</span>
        <button
          type="button"
          className="control-reset status-zoom focus-ring-inset"
          aria-label="Zoom in"
          title="Zoom in"
          onClick={() => setZoom(z => Math.min(ZOOM_MAX, z + 8))}
        >
          <Icon name="plus" size={11} />
        </button>
        <button
          type="button"
          className="control-reset status-zoom focus-ring-inset"
          aria-label="Fit slide"
          title="Fit slide"
          onClick={() => setZoom(ZOOM_FIT)}
        >
          <Icon name="expand" size={11} />
        </button>
      </div>
    </div>
  );
}
