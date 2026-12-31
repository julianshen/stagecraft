import React, { useState, useMemo, useEffect, useRef, useCallback, useId } from 'react';
import Icon from '../ui/Icon.jsx';
import { Button, IconButton, Menu } from '../ui/Primitives.jsx';
import { flattenDeck } from '@stagecraft/core/lib/deckOrder.js';
import { textInkOn } from '@stagecraft/core/lib/slideScheme.js';
import { slideDims } from '@stagecraft/core/lib/slideDims.js';
import Ruler from './Ruler.jsx';
import StatusBar, { ZOOM_FIT, ZOOM_MAX, ZOOM_MIN } from './StatusBar.jsx';
import CollabLayer from './CollabLayer.jsx';
import ThumbsPane from './ThumbsPane.jsx';
import SlideSurface from './SlideSurface.jsx';
import FormatToolbar from './FormatToolbar.jsx';
import Toaster from '../ui/Toaster.jsx';
import { useToasts } from '../../hooks/useToasts.js';
import { clampElement, GRID } from '@stagecraft/core/lib/elements.js';
import { readImageFile } from '@stagecraft/core/lib/imageFile.js';
import { isTextEntryTarget, isTextEditingTarget } from '../../lib/domEvents.js';
import { dispatchKey, menuItems, paletteCommands, tooltip } from '../../lib/commands.js';
import { CommandPalette } from '../ui/CommandPalette.jsx';
import Toolbar from './Toolbar.jsx';
import ShapeMenu, { SHAPE_TOOLS } from './menus/ShapeMenu.jsx';
import TextMenu from './menus/TextMenu.jsx';
import TableSizePicker from './menus/TableSizePicker.jsx';
import ChartTypePicker from './menus/ChartTypePicker.jsx';
import LayoutMenu from './menus/LayoutMenu.jsx';
import { LAYOUT_OPTIONS } from './menus/LayoutGrid.jsx';
import ThemeMenu, { THEME_OPTIONS } from './menus/ThemeMenu.jsx';
import ComponentMenu from './menus/ComponentMenu.jsx';
import InspectorPane, { INSPECTOR_LABELS } from './inspector/InspectorPane.jsx';
import FloatingInspector from './inspector/FloatingInspector.jsx';
import InspectorBody from './inspector/InspectorBody.jsx';
import CompactBar from './compact/CompactBar.jsx';
import InsertSheet from './compact/InsertSheet.jsx';
import EditPanel from './compact/EditPanel.jsx';
import { usePinchZoom } from '../../hooks/usePinchZoom.js';
import { canUnlock, unlockSlide } from '@stagecraft/core/lib/unlockLayout.js';
import { createPaintEnv, envMetrics } from '@stagecraft/renderer/canvas/paint.js';
import { Sheet } from '../../ui/sheet.jsx';
import { editorHostFor, useLayoutSize } from '../../ui/layoutSize.jsx';
import { cn } from '../../ui/utils.js';

// Toolbar tooltips naming each command's real, bound shortcut (from the registry).
export const TIPS = {
  image: tooltip('Image', 'insert.image'),
  front: tooltip('Bring to front', 'arrange.front'),
  back: tooltip('Send to back', 'arrange.back'),
  newSlide: tooltip('New slide', 'slide.new'),
};

const DEFAULT_TOOLS = [
  { id:'select', icon:'cursor',  title: tooltip('Select', 'tool.select') },
];

const PEN_TOOLS = [
  { id:'pen',    icon:'pen',     title: tooltip('Pen', 'tool.pen') },
];

// Right-click menus, as registry command ids ('-' = separator). The canvas menu
// adds the layout/theme drill-in choosers between the edit and slide groups.
const ELEMENT_MENU = ['edit.cut', 'edit.copy', 'edit.paste', 'edit.duplicate', 'edit.delete', '-',
  'arrange.front', 'arrange.back', '-', 'arrange.group', 'arrange.ungroup'];
const SLIDE_MENU = ['slide.new', 'slide.duplicate', 'slide.delete'];

// Tool ids that draw an element on the canvas (the shape tools + the pen). When
// one is the active tool, a canvas gesture draws (a shape box, or a freehand pen
// stroke) rather than marquee-selecting.
const DRAW_TOOL_IDS = new Set([...SHAPE_TOOLS, ...PEN_TOOLS].map((t) => t.id));

// The context menu's "Change layout" / "Apply theme" drill-in choosers, built
// from the same option lists the toolbar menus use. One config so the two
// choosers don't duplicate the option→item mapping (theme options carry no icon
// of their own, so they fall back to the menu's palette icon).
const SUBMENU_CHOOSERS = {
  layout: { header: 'Change layout', options: LAYOUT_OPTIONS, cb: 'onChangeLayout' },
  theme: { header: 'Apply theme', options: THEME_OPTIONS, cb: 'onChangeTheme' },
};
const subMenuItems = (kind, callbacks) => {
  const { header, options, cb } = SUBMENU_CHOOSERS[kind];
  return [{ header }, ...options.map((o) => ({
    icon: o.icon || 'palette', label: o.label, onClick: () => callbacks?.[cb]?.(o.id),
  }))];
};

export default function SlideEditor(props) {
  const {
    deck,
    renderSlide,
    renderThumb, // a slide as a thumbnail; falls back to renderSlide, scaled
    renderCanvasSlide, // canvas-only variant with inline text editing; falls back to renderSlide
    canvasStage, // edits on the canvas stage: for a host whose renderSlide draws Stagecraft's own <Slide>; offers Unlock layout
    comments = [],
    layoutVariant = 'default',
    showCollabCursors = false,
    collaborators = [],
    tools = DEFAULT_TOOLS,
    slots = {},
    callbacks = {},
    canUndo = false,
    canRedo = false,
    // False while something modal sits over the editor (Export, Templates):
    // editor shortcuts must not act on the hidden canvas.
    keysEnabled = true,
    keyboardScope = 'window',
    keyboardTargetRef,
    renderAIDrawer,
    theme = {},
  } = props;

  const aiDrawerSlot = renderAIDrawer ?? slots.aiDrawer;
  const hasAIDrawer = Boolean(aiDrawerSlot);

  // Below the wide size class the editor has no room for three columns. A phone (compact, or any box too short
  // for a slide strip, such as a phone held sideways) gets one column with a bottom bar and sheets; a tablet
  // keeps the rail and opens the inspector as a drawer. The host's saved `layoutVariant` is a choice between
  // wide layouts, so it is set aside here and not changed.
  const layoutSize = useLayoutSize();
  const host = editorHostFor(layoutSize);
  const phone = host === 'phone';
  const tablet = host === 'tablet';
  const paneless = phone || tablet;
  const variant = paneless ? 'default' : layoutVariant;
  const [sheet, setSheet] = useState(null);
  // A sheet belongs to the layout that offers it. When the layout changes, a sheet the new one does not have is
  // closed for good, so it is not there again when the first layout comes back.
  const offers = (name) => (phone && Boolean(name)) || (tablet && name === 'edit');
  const openSheet = offers(sheet) ? sheet : null;
  useEffect(() => { setSheet((name) => (offers(name) ? name : null)); }, [phone, tablet]);
  const closeSheet = (open) => { if (!open) setSheet(null); };
  // Edit can open without a press on its own button (a table was inserted from another sheet, or selected on
  // the canvas), so on closing, focus has that button to go to.
  const shellRef = useRef(null);
  const editOpener = () => shellRef.current?.parentElement?.querySelector('[data-sheet-opener="edit"]');
  // On a phone, Edit is a panel docked beside the slide (compact/EditPanel.jsx) instead of a sheet over it; the
  // slide strip gives it its room. A tablet keeps the drawer.
  const editDocked = phone && openSheet === 'edit';
  const editPanelId = useId();
  const closeEdit = () => {
    setSheet(null);
    editOpener()?.focus({ preventScroll: true });
  };

  const flat = useMemo(() => flattenDeck(deck), [deck]);

  const [internalCurId, setInternalCurId] = useState(props.currentSlideId || (flat[3] && flat[3].id) || flat[0]?.id);
  const curId = props.currentSlideId || internalCurId;
  const setCurId = (id) => {
    if (props.onCurrentSlideChange) props.onCurrentSlideChange(id);
    if (!props.currentSlideId) setInternalCurId(id);
  };

  // Selected canvas element (owned by Editor, passed in). PropsPanel edits it by
  // handing back the full updated element, which we forward as a patch.
  const selectedElement = props.selectedElement || null;
  const onSelectElement = props.onSelectElement || (() => {});
  // Properties-panel edits hand back the full element; clamp to bounds (typed
  // values bypass the drag clamps) before forwarding as a patch.
  const updateSelEl = (el, options) => { if (el?.id) callbacks.onUpdateElement?.(el.id, clampElement(el, { bounds: slideDims(deck) }), options); };

  // Transient notifications (image-insert errors today; reusable surface).
  const { toasts, notify, dismiss } = useToasts();
  const canvasAreaRef = useRef(null);
  // The canvas's way to open the selected table or text box for typing (Enter, F2, the palette).
  const canvasEditRef = useRef(null);

  // Image insert: the toolbar's Image button opens this hidden picker; the
  // chosen file is embedded as a data URL and added as an `image` element.
  const imageInputRef = useRef(null);
  const onImageFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // reset so re-picking the same file fires onChange again
    if (file) {
      readImageFile(file)
        .then((src) => insertElement('image', { src }))
        .catch((err) => {
          // Toast the friendly message for the user; keep the raw error in the
          // console for debugging (stack/name a plain message would drop).
          console.error('Could not read the image file', err);
          const msg = err?.message || (typeof err === 'string' ? err : 'Could not read the image file');
          notify(msg, { tone: 'error' });
        });
    }
  };

  // Inspector Data-tab edits commit to the CURRENT slide through the Co-pilot's
  // validated patch path. Undefined when the host wired no patch callback, so
  // DataPanel shows its "unavailable" hint instead of silently frozen inputs.
  // The editors emit gate-valid payloads, so a dropped field means the editor
  // and the schema gate have drifted — warn loudly.
  const applyPatchToCurrent = !callbacks.onApplyAIPatch ? undefined : (patch) => {
    const applied = callbacks.onApplyAIPatch(patch, cur?.id, { typed: {} });
    if (applied) {
      const dropped = Object.keys(patch).filter((k) => !applied.includes(k));
      if (dropped.length) console.warn('Inspector patch fields not applied (schema-gate drift, or the slide was removed):', dropped);
    }
    return applied;
  };

  const [tool, setTool] = useState('select');
  const [showAI, setShowAI] = useState(false);
  // A phone's toolbar has no tools, so a drawing tool chosen while there was room is put down: left active it
  // would turn every press on the canvas into a stroke, with no Select to go back to. The Co-pilot drawer is
  // not laid out for a phone, so it closes too.
  useEffect(() => {
    if (!phone) return;
    setTool('select');
    setShowAI(false);
  }, [phone]);
  const [inspectorTab, setInspectorTab] = useState('design');
  const [zoom, setZoom] = useState(ZOOM_FIT);
  // Zoom on a phone is a factor of fit (1 … 4); elsewhere `zoom` is the frame's width as a % of the area.
  // Two fingers or a trackpad pinch change whichever applies; the area scrolls once the slide is larger.
  const [magnify, setMagnify] = useState(1);
  useEffect(() => { if (!phone) setMagnify(1); }, [phone]);
  const canvasInnerRef = useRef(null);
  const slideSize = useMemo(() => slideDims(deck), [deck?.size?.h]);
  const canvasGestureRef = useRef(null);
  const canvasSurfaceRef = useRef(null); // what is under a pointer: { elementAt(event), covers(event) }
  const slideFrame = useMemo(() => ({ get current() { return canvasInnerRef.current?.querySelector('.slide-frame') ?? null; } }), []);
  usePinchZoom({
    area: canvasInnerRef, frame: slideFrame,
    value: phone ? magnify : zoom, onChange: phone ? setMagnify : setZoom,
    min: phone ? 1 : ZOOM_MIN, max: phone ? 4 : ZOOM_MAX,
    onGestureStart: () => canvasGestureRef.current?.abort(),
    onSlide: (e) => canvasSurfaceRef.current?.covers(e),
    onDoubleTapAround: () => { if (phone) setMagnify(1); },
  });
  // Open right-click menu: { x, y, kind: 'canvas' | 'element' | 'slide', fixed? }.
  const [ctxMenu, setCtxMenu] = useState(null);
  const [showPalette, setShowPalette] = useState(false);
  // Drill-in chooser for the context menu's "Change layout" / "Apply theme":
  // { x, y, kind } — the shared Menu closes on every item click, so we open a
  // second Menu at the same spot rather than nesting.
  const [subMenu, setSubMenu] = useState(null);
  // Dismiss the context menu (and its chooser) on any click outside a menu —
  // the toolbar, inspector, or empty canvas. A click on a `.ctx` item is the
  // item's own job (it commits, then closes), so leave those alone.
  useEffect(() => {
    if (!ctxMenu && !subMenu) return undefined;
    const close = (e) => { if (!e.target.closest('.ctx')) { setCtxMenu(null); setSubMenu(null); } };
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, [ctxMenu, subMenu]);

  // Insert an element and return to the Select tool. Every element-insert path
  // (a drawn shape, the Text Box / Image buttons) routes through here, so an
  // insert never leaves the canvas stuck in a shape draw mode (which hides the
  // selection frame + disables hit boxes — the inserted element couldn't be moved).
  const insertElement = (type, opts) => { callbacks.onAddElement?.(type, opts); setTool('select'); };
  // A text box on a dark slide takes the slide's light ink: the default dark ink would not show there.
  const insertTextBox = () => {
    const color = textInkOn(cur);
    insertElement('text', color ? { color } : undefined);
  };
  // A table goes through the host's own `onAddTable(rows, cols)`, then leaves any draw tool like every other
  // insert and shows Properties, where its cells are edited.
  const insertTable = (rows, cols) => {
    callbacks.onAddTable?.(rows, cols);
    setTool('select');
    setInspectorTab('props');
  };
  // A table's cells are typed on the slide (a press on a cell of the selected table). Rows and columns are added
  // and removed in Properties, so a selected table puts the inspector on Properties: the docked pane, the Edit
  // sheet or drawer below wide (opened from its button, not over the slide being typed on), and on the left-only
  // layout, which has no inspector, a floating one.
  const selectedTableId = selectedElement?.type === 'table' ? selectedElement.id : null;
  const leftOnlyTableId = variant === 'left-only' ? selectedTableId : null;
  useEffect(() => { if (selectedTableId) setInspectorTab('props'); }, [selectedTableId]);
  // Paste and duplicate also create a fresh selection, so they exit draw mode
  // too — otherwise the new elements sit under a hidden frame + disabled hit
  // boxes.
  const pasteElements = () => { callbacks.onPasteElements?.(); setTool('select'); };
  const duplicateElements = () => { callbacks.onDuplicateElements?.(); setTool('select'); };

  const curIdx = flat.findIndex(f => f.id === curId);
  const cur = flat[Math.max(0, curIdx)];

  // Arrange ops act on a multi-selection: align + auto-arrange need 2+, distribute 3+.
  const selCount = props.selectedElementCount || 0;
  const canAlign = selCount >= 2;
  const canDistribute = selCount >= 3;
  const canArrange = selCount === 1; // z-order moves one element through the stack

  // The command context (lib/commands.js): what's selected, and the editor
  // actions commands invoke. An action is a function only when its callback is
  // wired, so commands for unwired actions never show or fire. Rebuilt each
  // render and read through a ref, so the key listener binds once.
  const cb = callbacks;
  const wired = (fn, action) => (fn ? action : undefined);
  const goToSlide = (delta) => {
    const next = flat[curIdx + delta];
    if (curIdx >= 0 && next) setCurId(next.id);
  };
  const cmdCtx = {
    scope: 'editor',
    sel: selCount,
    selType: selCount === 1 ? selectedElement?.type : undefined,
    els: cur?.elements?.length || 0,
    slideText: Boolean(cur && renderCanvasSlide && cur.layout !== 'blank'), // a template's own
    act: {
      // App-scope actions, for the palette (their keys are bound by App).
      undo: canUndo ? cb.onUndo : undefined,
      redo: canRedo ? cb.onRedo : undefined,
      present: cb.onPresent,
      cut: cb.onCutElements,
      copy: cb.onCopyElements,
      paste: wired(cb.onPasteElements, pasteElements),
      duplicate: wired(cb.onDuplicateElements, duplicateElements),
      deleteSelection: cb.onDeleteElements,
      selectAll: wired(cb.onMarqueeSelect, () => cb.onMarqueeSelect((cur?.elements || []).map((e) => e.id))),
      front: wired(cb.onArrangeElement, () => cb.onArrangeElement('front')),
      back: wired(cb.onArrangeElement, () => cb.onArrangeElement('back')),
      group: cb.onGroupElements,
      ungroup: cb.onUngroupElements,
      // Shift = a larger nudge; both grid-aligned.
      nudge: wired(cb.onNudgeElements, (dx, dy, e) => { const step = e?.shiftKey ? GRID * 5 : GRID; cb.onNudgeElements(dx * step, dy * step); }),
      newSlide: cb.onNewSlide,
      duplicateSlide: cb.onDuplicateSlide,
      deleteSlide: wired(cb.onDeleteSlide, () => cb.onDeleteSlide(curId)),
      selectTool: () => setTool('select'),
      penTool: phone ? undefined : () => setTool('pen'),
      insertTextBox,
      editText: wired(callbacks.onUpdateElement, () => canvasEditRef.current?.()),
      insertImage: () => imageInputRef.current?.click(),
      copilot: hasAIDrawer && !phone ? () => setShowAI(true) : undefined,
      palette: () => setShowPalette(true),
      prevSlide: () => goToSlide(-1),
      nextSlide: () => goToSlide(1),
    },
  };
  const cmdCtxRef = useRef(cmdCtx);
  cmdCtxRef.current = cmdCtx;

  // One key handler for every editor shortcut, dispatched through the registry
  // (ignored while typing in a field, and while the palette is open).
  useEffect(() => {
    if (showPalette || !keysEnabled) return undefined;
    const target = keyboardScope === 'focus' ? keyboardTargetRef?.current : window;
    if (!target) return undefined;
    const onKey = (e) => {
      if (e.defaultPrevented) return;
      // Enter on a button, a tab or an open menu is the control's own; it does not open the selected element for typing.
      const onControl = Boolean(e.target.closest?.('button, a[href], select, [role="button"], [role="tab"], [role="menuitem"], [role="option"], [role="menu"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="dialog"]'));
      const handled = (!isTextEntryTarget(e.target) && dispatchKey(e, { ...cmdCtxRef.current, onControl }))
        || (keyboardScope === 'focus' && dispatchKey(e, {
          ...cmdCtxRef.current, scope: 'app', textEditing: isTextEditingTarget(e.target),
        }));
      if (handled && keyboardScope === 'focus') e.stopPropagation();
    };
    target.addEventListener('keydown', onKey);
    return () => target.removeEventListener('keydown', onKey);
  }, [showPalette, keysEnabled, keyboardScope, keyboardTargetRef]);

  // A thumbnail right-click makes that slide current and opens the slide menu
  // at the pointer (fixed-positioned: the thumbs pane is outside the canvas).
  // The latest handler sits in a ref behind a stable wrapper, so the memoized
  // thumbs never re-render for it.
  const thumbMenuRef = useRef(null);
  thumbMenuRef.current = (e, slideId) => {
    setCurId(slideId);
    // Nothing wired to offer → leave the browser's own menu alone.
    if (!menuItems(SLIDE_MENU, cmdCtx).length) return;
    e.preventDefault();
    setSubMenu(null);
    setCtxMenu({ x: e.clientX, y: e.clientY, kind: 'slide', fixed: true });
  };
  const onThumbContextMenu = useCallback((e, slideId) => thumbMenuRef.current(e, slideId), []);

  // A menu needs a name: the role alone announces "menu" with no idea what of.
  const MENU_LABELS = { element: 'Element actions', slide: 'Slide actions', canvas: 'Canvas actions', layout: 'Change layout', theme: 'Apply theme' };
  const menuFor = (kind) => {
    if (kind === 'element') return menuItems(ELEMENT_MENU, cmdCtx);
    if (kind === 'slide') return menuItems([{ header: 'Slide' }, ...SLIDE_MENU], cmdCtx);
    return menuItems([
      { header: 'Canvas' }, 'edit.paste', 'edit.selectAll', 'copilot.open', '-',
      // Drill in: the shared Menu auto-closes on click, so reopen a chooser
      // submenu at the same spot (see subMenu state).
      { icon:'layers', label:'Change layout', onClick: () => setSubMenu({ x: ctxMenu.x, y: ctxMenu.y, kind: 'layout' }) },
      { icon:'palette', label:'Apply theme', onClick: () => setSubMenu({ x: ctxMenu.x, y: ctxMenu.y, kind: 'theme' }) },
      '-', ...SLIDE_MENU,
    ], cmdCtx);
  };

  // Unlock layout: the current slide as elements, its text measured afresh in the fonts there are by now.
  function unlockCurrent() {
    const metrics = envMetrics(createPaintEnv());
    if (metrics) callbacks.onUnlockLayout(unlockSlide(cur, { ...deckCtx, height: slideSize.h }, metrics));
  }
  const deckCtx = useMemo(() => ({
    deck,
    sectionName: cur?.sectionName,
    num: (curIdx < 0 ? 0 : curIdx) + 1,
    total: flat.length,
  }), [deck, cur, curIdx, flat.length]);

  const inspectorProps = {
    tab: inspectorTab,
    setTab: setInspectorTab,
    selection: selectedElement,
    setSelection: updateSelEl,
    count: props.selectedElementCount,
    extras: slots.inspectorExtra,
    slide: cur,
    onApplyPatch: applyPatchToCurrent,
    deck,
    onChangeTheme: callbacks.onChangeTheme,
    onChangeLayout: callbacks.onChangeLayout,
    onAddComponent: callbacks.onAddComponent,
    onChangeHeadingScale: callbacks.onChangeHeadingScale,
    // It makes the slide Stagecraft draws, so not of a slide the host draws in its own way.
    onUnlockLayout: canvasStage && callbacks.onUnlockLayout && canUnlock(cur) ? unlockCurrent : undefined,
  };
  const thumbsProps = {
    flat,
    sections: deck.sections,
    curId,
    onPick: setCurId,
    renderSlide,
    renderThumb,
    deckCtx,
    comments,
    onNewSlide: callbacks.onNewSlide,
    newSlideTitle: TIPS.newSlide,
    onThumbContextMenu,
    onAddSection: callbacks.onAddSection,
    onRenameSection: callbacks.onRenameSection,
    onDeleteSection: callbacks.onDeleteSection,
    onReorder: callbacks.onReorderSlide,
  };

  return (
    <>
      {/* ---------------- Toolbar ---------------- */}
      <Toolbar
        canUndo={canUndo}
        canRedo={canRedo}
        tools={tools}
        tool={tool}
        setTool={setTool}
        insertElement={insertElement}
        insertTextBox={insertTextBox}
        insertTable={cur && callbacks.onAddTable ? insertTable : null}
        imageInputRef={imageInputRef}
        onImageFile={onImageFile}
        penTools={PEN_TOOLS}
        comments={comments}
        hasAIDrawer={hasAIDrawer}
        setShowAI={setShowAI}
        canAlign={canAlign}
        canDistribute={canDistribute}
        canArrange={canArrange}
        canDelete={selCount >= 1}
        deck={deck}
        currentLayout={cur?.layout}
        slots={slots}
        callbacks={callbacks}
        layout={phone ? 'phone' : tablet ? 'tablet' : 'wide'}
        onOpenInspector={() => setSheet('edit')}
      />

      {/* ---------------- Body ---------------- */}
      <div ref={shellRef} className={cn('body', variant === 'floating' && 'layout-floating', variant === 'left-only' && 'layout-left',
        phone && 'size-phone', phone && layoutSize.short && 'size-short', tablet && 'size-medium', editDocked && 'edit-docked')}>
        {variant !== 'floating' && !editDocked && (
          <ThumbsPane {...thumbsProps} />
        )}

        <section ref={canvasAreaRef} className="canvas-area" onContextMenu={(e) => {
          setSubMenu(null);
          // In a text field, the browser's menu (Cut, Copy, Paste, spelling), and not this one beside it.
          if (isTextEditingTarget(e.target)) { setCtxMenu(null); return; }
          // Position relative to the canvas, not e.target: offsetX/Y is measured
          // from whatever child (shape/text box) was right-clicked. (Outside-click
          // dismissal is handled by the document listener above.)
          e.preventDefault();
          const r = e.currentTarget.getBoundingClientRect();
          // On an element: select it (unless it's already part of the
          // selection, so a multi-selection survives) and offer element commands.
          const elId = canvasSurfaceRef.current?.elementAt(e.nativeEvent);
          if (elId && !(props.selectedElementIds || []).includes(elId)) onSelectElement(elId);
          setCtxMenu({ x: e.clientX - r.left, y: e.clientY - r.top, kind: elId ? 'element' : 'canvas' });
        }}>
          {!phone && <Ruler area={canvasInnerRef} slide={slideSize}/>}
          <div className="canvas-inner" ref={canvasInnerRef} style={{ touchAction: 'none' }}>
            <div className="canvas-backdrop"/>
            {cur && (
              <SlideSurface
                stage={canvasStage}
                slide={cur}
                deckCtx={{ ...deckCtx, num: curIdx + 1 }}
                renderSlide={renderCanvasSlide || renderSlide}
                selectedIds={props.selectedElementIds}
                onSelectElement={onSelectElement}
                onUpdateElements={callbacks.onUpdateElements}
                onChangeElement={callbacks.onUpdateElement ? updateSelEl : undefined}
                onTypeField={callbacks.onTypeField}
                onKeyboardDone={() => keyboardTargetRef?.current?.focus({ preventScroll: true })}
                editRef={canvasEditRef}
                gestureRef={canvasGestureRef}
                surfaceRef={canvasSurfaceRef}
                onMarqueeSelect={callbacks.onMarqueeSelect}
                drawTool={!phone && DRAW_TOOL_IDS.has(tool) ? tool : null}
                onDrawElement={insertElement}
                zoom={zoom}
                fit={phone}
                magnify={magnify}
              />
            )}
            {showCollabCursors && <CollabLayer collaborators={collaborators}/>}
          </div>
          {phone && magnify > 1 && (
            <button type="button" className="control-reset zoom-fit focus-ring" aria-label={`Fit slide (${Math.round(magnify * 100)}%)`} onClick={() => setMagnify(1)}>
              <Icon name="expand" size={14} /><span aria-hidden="true">{Math.round(magnify * 100)}%</span>
            </button>
          )}
          {callbacks.onFormatField && <FormatToolbar currentSlide={cur} onFormat={callbacks.onFormatField} rootRef={canvasAreaRef} />}
          <StatusBar zoom={zoom} setZoom={setZoom} selected={selectedElement}/>

          {showAI && hasAIDrawer && (
            typeof aiDrawerSlot === 'function'
              ? aiDrawerSlot({ onClose: () => setShowAI(false), slideNum: curIdx + 1, slide: cur, onApplyPatch: callbacks.onApplyAIPatch })
              : aiDrawerSlot
          )}
          {ctxMenu && (
            <Menu
              label={MENU_LABELS[ctxMenu.kind]}
              style={{ left: ctxMenu.x, top: ctxMenu.y, ...(ctxMenu.fixed && { position: 'fixed' }) }}
              onClose={()=>setCtxMenu(null)}
              items={menuFor(ctxMenu.kind)}
            />
          )}
          {subMenu && (
            <Menu
              label={MENU_LABELS[subMenu.kind]}
              style={{ left: subMenu.x, top: subMenu.y }}
              onClose={()=>setSubMenu(null)}
              items={subMenuItems(subMenu.kind, callbacks)}
            />
          )}
          {slots.belowCanvas}
        </section>

        {!paneless && variant !== 'floating' && variant !== 'left-only' && <InspectorPane {...inspectorProps} />}
        {/* The left-only layout has no inspector, so a selected table brings a floating one: its cells are
            edited in Properties. The saved layout is not changed. */}
        {!paneless && (variant === 'floating' || leftOnlyTableId) && <FloatingInspector {...inspectorProps} />}
        {editDocked && (
          <EditPanel id={editPanelId} side={layoutSize.short ? 'right' : 'bottom'} onClose={closeEdit}>
            <InspectorBody labels={INSPECTOR_LABELS} tabFocusClass="focus-ring-inset" {...inspectorProps} />
          </EditPanel>
        )}
        {phone && (
          <CompactBar items={[
            { id: 'insert', label: 'Insert', icon: 'plus', opensSheet: true, onPress: () => setSheet('insert') },
            { id: 'edit', label: 'Edit', icon: 'pen', opensSheet: true, controls: editPanelId, expanded: editDocked, onPress: () => setSheet((name) => (name === 'edit' ? null : 'edit')) },
            { id: 'slides', label: 'Slides', icon: 'layers', opensSheet: true, onPress: () => setSheet('slides') },
            { id: 'present', label: 'Present', icon: 'play', onPress: callbacks.onPresent },
          ]} />
        )}
      </div>
      <Sheet open={openSheet === 'insert'} onOpenChange={closeSheet} title="Insert">
        <InsertSheet
          onText={callbacks.onAddElement && (() => { insertTextBox(); setSheet(null); })}
          onShape={callbacks.onAddElement && ((shape) => { insertElement(shape); setSheet(null); })}
          onImage={callbacks.onAddElement && (() => { setSheet(null); imageInputRef.current?.click(); })}
          onTable={cur && callbacks.onAddTable ? (rows, cols) => { insertTable(rows, cols); setSheet(null); } : undefined}
          onNewSlide={callbacks.onNewSlide && (() => { callbacks.onNewSlide(); setSheet(null); })}
        />
      </Sheet>
      <Sheet open={tablet && openSheet === 'edit'} onOpenChange={closeSheet} title="Edit" side="right" fallbackFocus={editOpener}>
        <InspectorBody labels={INSPECTOR_LABELS} tabFocusClass="focus-ring-inset" {...inspectorProps} />
      </Sheet>
      <Sheet open={openSheet === 'slides'} onOpenChange={closeSheet} title="Slides">
        {/* No right-click menu here: it opens on the canvas, which is behind this sheet. */}
        <ThumbsPane {...thumbsProps} onThumbContextMenu={undefined} onPick={(id) => { setCurId(id); setSheet(null); }} />
      </Sheet>
      {showPalette && (
        <CommandPalette
          getCommands={(q) => paletteCommands(cmdCtx, q, { scopes: ['editor', 'app'] })}
          onClose={() => {
            setShowPalette(false);
            keyboardTargetRef?.current?.focus({ preventScroll: true });
          }}
        />
      )}
      <Toaster toasts={toasts} onDismiss={dismiss} />
    </>
  );
}
