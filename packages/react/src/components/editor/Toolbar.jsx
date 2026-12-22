import React from 'react';

import { Button, IconButton } from '../ui/Primitives.jsx';
import { Separator } from '../../ui/separator.jsx';
import { cn } from '../../ui/utils.js';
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

export default function Toolbar({
  canUndo, canRedo, tools, tool, setTool, insertElement, insertTextBox, insertTable, imageInputRef, onImageFile, penTools,
  comments, hasAIDrawer, setShowAI, canAlign, canDistribute, canArrange, canDelete = false,
  deck, currentLayout, slots, callbacks, layout = 'wide', onOpenInspector,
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

  return (
    <div className={cn('toolbar flex h-[var(--toolbar-h)] shrink-0 items-center gap-1.5 border-b border-border bg-background px-2',
      // A tablet's row is narrower than its controls: it scrolls sideways and nothing is squeezed or clipped.
      layout === 'tablet' && 'size-medium overflow-x-auto [&>*]:shrink-0')}>
      <Group>{history}</Group>

      <Group>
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
        {imageInput}
      </Group>

      <Group>
        <TextMenu onPick={(style) => callbacks.onAddText && callbacks.onAddText(style)} />
        <TableSizePicker onPick={insertTable} disabled={!insertTable} />
        <ChartTypePicker onPick={(type) => callbacks.onAddChart && callbacks.onAddChart(type)} />
      </Group>

      <Group>
        <LayoutMenu current={currentLayout} onPick={(id) => callbacks.onChangeLayout && callbacks.onChangeLayout(id)} />
        <ThemeMenu current={deck.theme} onPick={(id) => callbacks.onChangeTheme && callbacks.onChangeTheme(id)} />
      </Group>

      <Group>
        <IconButton name="align-left" title="Align left" disabled={!canAlign} onClick={() => callbacks.onAlignElements && callbacks.onAlignElements('left')}/>
        <IconButton name="align-center" title="Align center" disabled={!canAlign} onClick={() => callbacks.onAlignElements && callbacks.onAlignElements('hcenter')}/>
        <IconButton name="align-right" title="Align right" disabled={!canAlign} onClick={() => callbacks.onAlignElements && callbacks.onAlignElements('right')}/>
        <IconButton name="align-top" title="Align top" disabled={!canAlign} onClick={() => callbacks.onAlignElements && callbacks.onAlignElements('top')}/>
        <IconButton name="align-middle" title="Align middle" disabled={!canAlign} onClick={() => callbacks.onAlignElements && callbacks.onAlignElements('vmiddle')}/>
        <IconButton name="align-bottom" title="Align bottom" disabled={!canAlign} onClick={() => callbacks.onAlignElements && callbacks.onAlignElements('bottom')}/>
        <IconButton name="logic" title="Distribute" disabled={!canDistribute} onClick={() => callbacks.onDistributeElements && callbacks.onDistributeElements()}/>
        <IconButton name="chevron-up" title={TIPS.front} disabled={!canArrange} onClick={() => callbacks.onArrangeElement && callbacks.onArrangeElement('front')}/>
        <IconButton name="chevron-down" title={TIPS.back} disabled={!canArrange} onClick={() => callbacks.onArrangeElement && callbacks.onArrangeElement('back')}/>
      </Group>

      <Group>
        <IconButton name="magic" title="Auto-arrange" disabled={!canAlign} onClick={() => callbacks.onAutoArrange && callbacks.onAutoArrange()}/>
        <IconButton name="timeline" title="Animation timeline" soon/>
        <IconButton name="history" title="Version history" soon/>
      </Group>

      {slots.toolbarExtras}

      <div className="spacer flex-1" />

      <Group className="no-divider" divider={false}>
        {callbacks.onComment && (
          <Button variant="ghost" icon="comment-dot" onClick={callbacks.onComment}>
            Comments
            {comments.length > 0 && (
              <span className="ml-1.5 rounded-lg bg-warning px-[5px] font-mono text-[10.5px] font-semibold text-white">{comments.length}</span>
            )}
          </Button>
        )}
        {layout === 'tablet' && <Button variant="ghost" icon="sidebar" data-sheet-opener="edit" onClick={onOpenInspector}>Properties</Button>}
        {hasAIDrawer && <Button variant="ghost" icon="ai" onClick={() => setShowAI(v => !v)}>Co-pilot</Button>}
        {callbacks.onExport && <Button variant="ghost" icon="download" onClick={callbacks.onExport}>Export</Button>}
        {callbacks.onPresent && <Button variant="accent" icon="play" onClick={callbacks.onPresent}>Present</Button>}
      </Group>
    </div>
  );
}
