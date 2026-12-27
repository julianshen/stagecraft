import React from 'react';
import { slideDims } from '@stagecraft/core/lib/slideDims.js';

import { cn } from '../../../ui/utils.js';
import DesignPanel from './DesignPanel.jsx';
import PropsPanel from './PropsPanel.jsx';
import AnimPanel from './AnimPanel.jsx';
import DataPanel from './DataPanel.jsx';
import NotesPanel from './NotesPanel.jsx';

// The tab strip + panel switch shared by the docked (InspectorPane) and
// floating (FloatingInspector) shells. `labels` supplies the per-shell button
// copy and its key order is the tab order — so a new tab is wired here (the
// panel switch) plus a label entry in each shell.
export default function InspectorBody({ labels, tabFocusClass = 'focus-ring', tab, setTab, selection, setSelection, count, extras, slide, onApplyPatch, deck, onChangeTheme, onChangeLayout, onAddComponent, onChangeHeadingScale, onUnlockLayout }) {
  return (
    <>
      {/* One selection language with the top bar's view tabs: an accent underline, not a filled tab. */}
      <div className="inspector-tabs flex items-center gap-1 border-b border-border px-2" role="tablist" aria-label="Inspector">
        {Object.keys(labels).map(t => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            className={cn(
              'control-reset -mb-px h-[var(--sc-control-h-lg)] shrink-0 border-b-2 border-transparent px-1 text-[12.5px] transition-colors',
              tabFocusClass,
              tab === t ? 'active border-primary font-medium text-foreground' : 'text-muted-foreground hover:text-foreground',
            )}
            onClick={() => setTab(t)}
          >
            {labels[t]}
          </button>
        ))}
      </div>
      <div className="inspector-body flex-1 overflow-y-auto px-3 overflow-x-clip" role="tabpanel">
        {tab === 'design' && <DesignPanel deck={deck} current={slide?.layout} slide={slide} onChangeLayout={onChangeLayout} onChangeTheme={onChangeTheme} onAddComponent={onAddComponent} onChangeHeadingScale={onChangeHeadingScale} onUnlockLayout={onUnlockLayout} />}
        {tab === 'props' && <PropsPanel slideSize={slideDims(deck)} selected={selection} setSelected={setSelection} count={count} />}
        {tab === 'data' && <DataPanel slide={slide} onApply={onApplyPatch} />}
        {tab === 'notes' && <NotesPanel slide={slide} onApply={onApplyPatch} />}
        {tab === 'anim' && <AnimPanel slide={slide} onApply={onApplyPatch} />}
        {extras}
      </div>
    </>
  );
}
