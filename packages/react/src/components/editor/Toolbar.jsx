import React, { useLayoutEffect, useReducer, useRef, useState } from 'react';

import { Button, IconButton } from '../ui/Primitives.jsx';
import { Separator } from '../../ui/separator.jsx';
import { cn } from '../../ui/utils.js';
import { observeResize } from '../../ui/observeResize.js';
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
// The tray lists what it holds in the row's own order, left to right.
const ROW_ORDER = ['tools', 'insert', 'design', 'arrange', 'misc', 'actions'];
// The row's gap (gap-1.5) between its parts.
const ROW_GAP = 6;

// How many parts of COLLAPSE_ORDER are behind More tools. The row never scrolls: while it overflows the next part
// goes; while the spacer has room for the last one that went (measured when it was on the row), it comes back.
function useCollapsed(rowRef, spacerRef, moreRef, order) {
  const [count, setCount] = useState(0);
  const [, remeasure] = useReducer((n) => n + 1, 0);
  const widths = useRef({});
  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row) return () => {};
    const stopRow = observeResize(row, remeasure);
    const stopSpacer = observeResize(spacerRef.current, remeasure);
    return () => { stopRow(); stopSpacer(); };
  }, [rowRef, spacerRef]);
  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    for (const part of row.querySelectorAll('[data-toolbar-part]')) widths.current[part.dataset.toolbarPart] = part.getBoundingClientRect().width;
    const shown = Math.min(count, order.length);
    if (row.scrollWidth > row.clientWidth + 0.5) {
      if (shown < order.length) setCount(shown + 1);
      return;
    }
    if (shown === 0) return;
    const back = widths.current[order[shown - 1]];
    // The last part to come back takes More tools away with it.
    const freed = shown === 1 ? (moreRef.current?.getBoundingClientRect().width ?? 0) + ROW_GAP : 0;
    const free = spacerRef.current?.getBoundingClientRect().width ?? 0;
    if (back && free + freed >= back + ROW_GAP) setCount(shown - 1);
  });
  return order.slice(0, Math.min(count, order.length));
}

export default function Toolbar({
  canUndo, canRedo, tools, tool, setTool, insertElement, insertTextBox, insertTable, imageInputRef, onImageFile, penTools,
  comments, hasAIDrawer, setShowAI, canAlign, canDistribute, canArrange, canDelete = false,
  deck, currentLayout, slots, callbacks, layout = 'wide', onOpenInspector, inspectorOpen = false,
}) {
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
        <TableSizePicker onPick={insertTable} disabled={!insertTable} />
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
      inspectorOpen={inspectorOpen} onOpenInspector={onOpenInspector} onPresent={callbacks.onPresent} />
  );
}

function ToolbarRow({ layout, history, parts, imageInput, extras, inspectorOpen, onOpenInspector, onPresent }) {
  const rowRef = useRef(null);
  const spacerRef = useRef(null);
  const moreRef = useRef(null);
  const [trayOpen, setTrayOpen] = useState(false);
  const collapsed = useCollapsed(rowRef, spacerRef, moreRef, COLLAPSE_ORDER.filter((id) => parts[id]));
  const onRow = (id) => parts[id] && !collapsed.includes(id);
  // A tray left open when everything came back to the row is closed, so More tools does not return open.
  if (trayOpen && !collapsed.length) setTrayOpen(false);
  // A part on the row, measured as one box with the divider after it.
  const part = (id, divider = true) => onRow(id) && (
    <div data-toolbar-part={id} className="flex items-center gap-1.5"><Group divider={divider}>{parts[id]}</Group></div>
  );
  return (
    <div ref={rowRef} className={cn('toolbar flex h-[var(--toolbar-h)] shrink-0 items-center gap-1.5 overflow-hidden border-b border-border bg-background px-2 [&>*]:shrink-0',
      layout === 'tablet' && 'size-medium')}>
      <Group>{history}</Group>
      {part('tools')}
      {part('insert')}
      {part('design')}
      {part('arrange')}
      {part('misc')}
      {imageInput}
      {extras}

      <div ref={spacerRef} className="spacer flex-1" />

      <Group className="no-divider" divider={false}>
        {onRow('actions') && <div data-toolbar-part="actions" className="flex items-center gap-0.5">{parts.actions}</div>}
        {collapsed.length > 0 && (
          <Popover open={trayOpen} onOpenChange={setTrayOpen} label="More tools">
            <PopoverTrigger>
              <IconButton ref={moreRef} name="more-h" title="More tools" active={trayOpen} />
            </PopoverTrigger>
            <PopoverContent align="end" role="toolbar" aria-label="More tools" aria-orientation="horizontal"
              className="flex max-w-[min(calc(100vw-16px),360px)] flex-col gap-1">
              {ROW_ORDER.filter((id) => collapsed.includes(id)).map((id, i) => (
                <React.Fragment key={id}>
                  {i > 0 && <Separator />}
                  <div className="group flex flex-wrap items-center gap-0.5" data-tray-part={id}>{parts[id]}</div>
                </React.Fragment>
              ))}
            </PopoverContent>
          </Popover>
        )}
        {layout === 'tablet' && <IconButton name="sidebar" title="Properties" active={inspectorOpen} data-sheet-opener="edit" onClick={onOpenInspector}/>}
        {onPresent && <Button variant="accent" icon="play" onClick={onPresent}>Present</Button>}
      </Group>
    </div>
  );
}
