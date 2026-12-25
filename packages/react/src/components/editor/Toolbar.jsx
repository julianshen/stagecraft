import React, { useId, useLayoutEffect, useReducer, useRef, useState } from 'react';

import { Button, IconButton } from '../ui/Primitives.jsx';
import { Separator } from '../../ui/separator.jsx';
import { cn } from '../../ui/utils.js';
import { observeResize } from '../../ui/observeResize.js';
import { ControlNames } from '../../ui/control-label.jsx';
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/popover.jsx';
import ShapeMenu from './menus/ShapeMenu.jsx';
import ComponentMenu from './menus/ComponentMenu.jsx';
import TextMenu from './menus/TextMenu.jsx';
import TableSizePicker from './menus/TableSizePicker.jsx';
import ChartTypePicker from './menus/ChartTypePicker.jsx';
import LayoutMenu from './menus/LayoutMenu.jsx';
import ThemeMenu from './menus/ThemeMenu.jsx';
import { TIPS } from './SlideEditor.jsx';

/**
 * The editor toolbar, extracted from SlideEditor so the chrome has one home and one styling system.
 *
 * Layout is Tailwind (groups of controls separated by a `Separator`), the controls are the shared
 * primitives, and every class the tests and the host rely on (`toolbar`, `group`, `spacer`,
 * `no-divider`) stays on the element as a hook. The legacy `.toolbar` rules in main.css are gone.
 */
function Group({ children, className, divider = true }) {
  return (
    <>
      <div className={cn('group flex items-center gap-0.5', className)}>{children}</div>
      {divider && <Separator orientation="vertical" className="mx-0.5" style={{ height: 'calc(var(--toolbar-h) - 14px)' }} data-group-divider="" />}
    </>
  );
}

// The parts of the row that move behind More tools when it is too narrow, least used first (Figma: Tablet · Editor
// keeps Undo and Redo, the tools, Layout and Theme; the desktop at 1024 px loses only the first two).
const COLLAPSE_ORDER = ['misc', 'arrange', 'actions', 'insert', 'design', 'tools'];
// The row's order, left to right, which the tray keeps for what it holds. Actions sit at the far end, after the spacer.
const ROW_ORDER = ['tools', 'insert', 'design', 'arrange', 'misc', 'actions'];
// How far down COLLAPSE_ORDER the row has given up: the parts before that point are behind More tools. While the row
// overflows, the next part goes (it scrolls only when what always stays does not fit); a part comes back when the spacer, with what More tools
// takes if it is the last one out, has room for it as it was last measured on the row.
function useCollapsed(rowRef, spacerRef, moreRef, present) {
  const [count, setCount] = useState(0);
  const [tick, remeasure] = useReducer((n) => n + 1, 0);
  const widths = useRef({});
  const collapsed = COLLAPSE_ORDER.slice(0, count).filter((id) => present.includes(id));
  const presentKey = present.join();
  // Any box on the row that changes size (a web font arriving, a badge count) can change what fits.
  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row) return undefined;
    return observeResize([row, ...row.children, ...row.querySelectorAll('[data-toolbar-part]')], remeasure);
  }, [rowRef, count, presentKey]);
  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const gap = (node) => parseFloat(getComputedStyle(node).columnGap) || 0;
    // A part's room on the row: its box and the gap before it in its own group.
    for (const part of row.querySelectorAll('[data-toolbar-part]')) {
      widths.current[part.dataset.toolbarPart] = part.getBoundingClientRect().width + gap(part.parentElement);
    }
    let over = row.scrollWidth - row.clientWidth;
    if (over > 0.5) {
      // Every part still on the row was just measured, so the parts that make up the overflow go in one step.
      // More tools arrives with the first of them; if it then overflows, the next pass takes one more.
      let next = count;
      for (let i = count; i < COLLAPSE_ORDER.length && over > 0.5; i += 1) {
        if (!present.includes(COLLAPSE_ORDER[i])) continue;
        over -= widths.current[COLLAPSE_ORDER[i]] ?? 0;
        next = i + 1;
      }
      if (next > count) setCount(next);
      return;
    }
    const last = collapsed.at(-1);
    if (!last) return;
    const more = moreRef.current;
    // The last part to come back takes More tools, and the gap beside it in its group, away with it.
    const freed = collapsed.length === 1 && more ? more.getBoundingClientRect().width + gap(more.closest('.group')) : 0;
    const free = spacerRef.current.getBoundingClientRect().width;
    // A pixel of slack: a part that would fit only by rounding comes back to overflow, and goes again. A part never
    // measured on the row (one the host added while it was collapsed) comes back to be measured, and goes again if
    // it does not fit.
    if (free + freed >= (widths.current[last] ?? 0) + 1) setCount(COLLAPSE_ORDER.indexOf(last));
  }, [tick, count, presentKey]);
  return collapsed;
}

export default function Toolbar({
  canUndo, canRedo, tools, tool, setTool, insertElement, insertTextBox, insertTable, imageInputRef, onImageFile, penTools,
  comments, hasAIDrawer, setShowAI, canAlign, canDistribute, canArrange, canDelete = false,
  deck, currentLayout, slots, callbacks, layout = 'wide', onOpenInspector,
}) {
  // The More tools tray. Its state is here so a picker that commits with no click (the table size grid, from a key
  // or a finger) can close it as it acts.
  const [trayOpen, setTrayOpen] = useState(false);
  const history = (
    <>
      <IconButton name="undo" title="Undo" disabled={!canUndo} onClick={() => callbacks.onUndo && callbacks.onUndo()}/>
      <IconButton name="redo" title="Redo" disabled={!canRedo} onClick={() => callbacks.onRedo && callbacks.onRedo()}/>
    </>
  );
  // The image picker lives here on every layout: the Insert sheet and the `I` shortcut open it through the ref.
  const imageInput = <input ref={imageInputRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={onImageFile} />;

  // On a phone the row keeps what is wanted at any moment; inserting, editing and presenting are in the bottom
  // bar and its sheets, and the tools that need a drag (shapes, pen) wait for the touch gestures. Delete is
  // here because a phone has no Delete key and no right-click menu. The Co-pilot drawer is not laid out for a
  // phone yet, so it is not offered.
  if (layout === 'phone') {
    return (
      <div className="toolbar size-phone flex h-12 shrink-0 items-center gap-1 border-b border-border bg-background pl-[max(4px,env(safe-area-inset-left))] pr-[max(4px,env(safe-area-inset-right))] [&_button]:min-h-11 [&_button]:min-w-11">
        {history}
        {callbacks.onDeleteElements && <IconButton name="trash" title="Delete" disabled={!canDelete} onClick={() => callbacks.onDeleteElements()}/>}
        {imageInput}
        <div className="spacer flex-1" />
        {callbacks.onExport && <IconButton name="download" title="Export" onClick={callbacks.onExport}/>}
      </div>
    );
  }

  const parts = {
    tools: (
      <>
        {tools.map(t => (
          <IconButton
            key={t.id}
            name={t.icon}
            active={tool === t.id}
            onClick={() => setTool(t.id)}
            title={t.title}
          />
        ))}
        {/* Picking a shape only activates the draw tool (ShapeMenu sets `tool`);
            the element is created by drawing on the canvas, not on pick. */}
        <ShapeMenu tool={tool} setTool={setTool}/>
        <IconButton name="text" title="Text box" onClick={insertTextBox}/>
        {/* Image is an insert action (like Text), not a tool toggle — it opens
            the file picker and adds the picked file as an element. */}
        <IconButton name="image" title={TIPS.image} onClick={() => imageInputRef.current?.click()}/>
        {penTools.map(t => (
          <IconButton
            key={t.id}
            name={t.icon}
            active={tool === t.id}
            onClick={() => setTool(t.id)}
            title={t.title}
          />
        ))}
        <ComponentMenu onPick={(id) => callbacks.onAddComponent && callbacks.onAddComponent(id)}/>
      </>
    ),
    insert: (
      <>
        <TextMenu onPick={(style) => callbacks.onAddText && callbacks.onAddText(style)} />
        <TableSizePicker onPick={(rows, columns) => { insertTable(rows, columns); setTrayOpen(false); }} disabled={!insertTable} />
        <ChartTypePicker onPick={(type) => callbacks.onAddChart && callbacks.onAddChart(type)} />
      </>
    ),
    design: (
      <>
        <LayoutMenu current={currentLayout} onPick={(id) => callbacks.onChangeLayout && callbacks.onChangeLayout(id)} />
        <ThemeMenu current={deck.theme} onPick={(id) => callbacks.onChangeTheme && callbacks.onChangeTheme(id)} />
      </>
    ),
    arrange: (
      <>
        <IconButton name="align-left" title="Align left" disabled={!canAlign} onClick={() => callbacks.onAlignElements && callbacks.onAlignElements('left')}/>
        <IconButton name="align-center" title="Align center" disabled={!canAlign} onClick={() => callbacks.onAlignElements && callbacks.onAlignElements('hcenter')}/>
        <IconButton name="align-right" title="Align right" disabled={!canAlign} onClick={() => callbacks.onAlignElements && callbacks.onAlignElements('right')}/>
        <IconButton name="align-top" title="Align top" disabled={!canAlign} onClick={() => callbacks.onAlignElements && callbacks.onAlignElements('top')}/>
        <IconButton name="align-middle" title="Align middle" disabled={!canAlign} onClick={() => callbacks.onAlignElements && callbacks.onAlignElements('vmiddle')}/>
        <IconButton name="align-bottom" title="Align bottom" disabled={!canAlign} onClick={() => callbacks.onAlignElements && callbacks.onAlignElements('bottom')}/>
        <IconButton name="logic" title="Distribute" disabled={!canDistribute} onClick={() => callbacks.onDistributeElements && callbacks.onDistributeElements()}/>
        <IconButton name="chevron-up" title={TIPS.front} disabled={!canArrange} onClick={() => callbacks.onArrangeElement && callbacks.onArrangeElement('front')}/>
        <IconButton name="chevron-down" title={TIPS.back} disabled={!canArrange} onClick={() => callbacks.onArrangeElement && callbacks.onArrangeElement('back')}/>
      </>
    ),
    misc: (
      <>
        <IconButton name="magic" title="Auto-arrange" disabled={!canAlign} onClick={() => callbacks.onAutoArrange && callbacks.onAutoArrange()}/>
        <IconButton name="timeline" title="Animation timeline" soon/>
        <IconButton name="history" title="Version history" soon/>
      </>
    ),
    actions: (callbacks.onComment || hasAIDrawer || callbacks.onExport) ? (
      <>
        {callbacks.onComment && (
          <Button variant="ghost" icon="comment-dot" onClick={callbacks.onComment}>
            Comments
            {comments.length > 0 && (
              <span className="ml-1.5 rounded-lg bg-warning px-[5px] font-mono text-[10.5px] font-semibold text-white">{comments.length}</span>
            )}
          </Button>
        )}
        {hasAIDrawer && <Button variant="ghost" icon="ai" onClick={() => setShowAI(v => !v)}>Co-pilot</Button>}
        {callbacks.onExport && <Button variant="ghost" icon="download" onClick={callbacks.onExport}>Export</Button>}
      </>
    ) : null,
  };
  return (
    <ToolbarRow layout={layout} history={history} parts={parts} imageInput={imageInput} extras={slots.toolbarExtras}
      trayOpen={trayOpen} setTrayOpen={setTrayOpen} onOpenInspector={onOpenInspector} onPresent={callbacks.onPresent} />
  );
}

function ToolbarRow({ layout, history, parts, imageInput, extras, trayOpen, setTrayOpen, onOpenInspector, onPresent }) {
  const rowRef = useRef(null);
  const spacerRef = useRef(null);
  const moreRef = useRef(null);
  // Closing the tray removes the control that had focus (Escape, or a control that acted); focus goes back to More
  // tools rather than to the page. A press outside keeps focus where it landed.
  const trayWasOpen = useRef(false);
  useLayoutEffect(() => {
    const active = document.activeElement;
    if (trayWasOpen.current && !trayOpen && (!active || active === document.body || !active.isConnected)) moreRef.current?.focus({ preventScroll: true });
    trayWasOpen.current = trayOpen;
  }, [trayOpen]);
  const collapsed = useCollapsed(rowRef, spacerRef, moreRef, COLLAPSE_ORDER.filter((id) => parts[id]));
  const trayId = useId();
  const onRow = (id) => parts[id] && !collapsed.includes(id);
  // A tray left open when everything came back to the row is closed, so More tools does not return open.
  if (trayOpen && !collapsed.length) setTrayOpen(false);
  // A part on the row, measured as one box with the divider after it.
  const part = (id, divider = true) => onRow(id) && (
    <div data-toolbar-part={id} className="flex items-center gap-1.5"><Group divider={divider}>{parts[id]}</Group></div>
  );
  return (
    <div ref={rowRef} className={cn('toolbar flex h-[var(--toolbar-h)] shrink-0 items-center gap-1.5 overflow-x-auto overflow-y-hidden border-b border-border bg-background px-2 [&>*]:shrink-0',
      layout === 'tablet' && 'size-medium')}>
      <Group>{history}</Group>
      {ROW_ORDER.filter((id) => id !== 'actions').map((id) => <React.Fragment key={id}>{part(id)}</React.Fragment>)}
      {imageInput}
      {extras}

      <div ref={spacerRef} className="spacer flex-1" />

      <Group className="no-divider" divider={false}>
        {onRow('actions') && <div data-toolbar-part="actions" className="flex items-center gap-0.5">{parts.actions}</div>}
        {collapsed.length > 0 && (
          <Popover open={trayOpen} onOpenChange={setTrayOpen} label="More tools">
            <PopoverTrigger>
              <IconButton ref={moreRef} name="more-h" title="More tools" aria-haspopup="false" aria-controls={trayId} className={cn(trayOpen && 'bg-accent')} />
            </PopoverTrigger>
            {/* The tray closes once one of its controls has acted; a press that opens a picker keeps it, since the
                picker lives inside it, and so does a press on a tool that is not built yet, which does nothing. */}
            <PopoverContent id={trayId} align="end" role="group" aria-label="More tools"
              className="flex max-h-[calc(100dvh-16px)] w-[min(calc(100vw-16px),432px)] flex-col gap-1 overflow-y-auto"
              onClick={(event) => {
                const control = event.target.closest('button');
                if (control && !control.hasAttribute('aria-haspopup') && control.getAttribute('aria-disabled') !== 'true') setTrayOpen(false);
              }}>
              {/* Two columns of controls, each as wide as its column, with its name beside its icon. */}
              <ControlNames.Provider value>
                {ROW_ORDER.filter((id) => collapsed.includes(id)).map((id, i) => (
                  <React.Fragment key={id}>
                    {i > 0 && <Separator />}
                    <div className="group grid grid-cols-2 gap-0.5 [&>button]:w-full [&>button]:min-w-0 [&>button]:justify-start [&>button]:gap-2 [&>button]:px-2" data-tray-part={id}>{parts[id]}</div>
                  </React.Fragment>
                ))}
              </ControlNames.Provider>
            </PopoverContent>
          </Popover>
        )}
        {/* Opens the inspector drawer, which is modal: it is closed from the drawer, not from here. */}
        {layout === 'tablet' && <IconButton name="sidebar" title="Properties" data-sheet-opener="edit" onClick={onOpenInspector}/>}
        {onPresent && <Button variant="accent" icon="play" onClick={onPresent}>Present</Button>}
      </Group>
    </div>
  );
}
