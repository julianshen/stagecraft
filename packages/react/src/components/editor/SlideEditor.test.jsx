import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { render, fireEvent, cleanup, within } from '@testing-library/react';
import SlideEditor from './SlideEditor.jsx';
import { GRID } from '@stagecraft/core/lib/elements.js';

vi.mock('./SlideSurface.jsx', () => import('../../../../../tests/helpers/domSurface.jsx')); // jsdom has no canvas to edit on

// jsdom has no ResizeObserver; the thumbnails need
// one. Restore the original afterwards so the stub can't leak across files.
const origRO = globalThis.ResizeObserver;
beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
afterAll(() => { globalThis.ResizeObserver = origRO; });

const deck = {
  theme: 'indigo',
  sections: [{ id: 'sec1', name: 'Intro', slides: ['sl1'] }],
  slides: [{ id: 'sl1', layout: 'text', elements: [] }],
};

// Default count of 3 enables every Arrange button (align needs 2+, distribute 3+).
function renderEditor(callbacks = {}, selectedElementCount = 3, extra = {}) {
  return render(<SlideEditor deck={deck} callbacks={callbacks} selectedElementCount={selectedElementCount} {...extra} />);
}

describe('SlideEditor align toolbar', () => {
  it.each([
    ['Align left', 'left'],
    ['Align center', 'hcenter'],
    ['Align right', 'right'],
    ['Align top', 'top'],
    ['Align middle', 'vmiddle'],
    ['Align bottom', 'bottom'],
  ])('the %s button aligns the selection via onAlignElements(%s)', (title, edge) => {
    const onAlignElements = vi.fn();
    const { getByTitle } = renderEditor({ onAlignElements });
    fireEvent.click(getByTitle(title));
    expect(onAlignElements).toHaveBeenCalledWith(edge);
  });

  it('the Distribute button calls onDistributeElements', () => {
    const onDistributeElements = vi.fn();
    const { getByTitle } = renderEditor({ onDistributeElements });
    fireEvent.click(getByTitle('Distribute'));
    expect(onDistributeElements).toHaveBeenCalled();
  });

  it('the Auto-arrange button tidies the selection via onAutoArrange', () => {
    const onAutoArrange = vi.fn();
    const { getByTitle } = renderEditor({ onAutoArrange });
    fireEvent.click(getByTitle('Auto-arrange'));
    expect(onAutoArrange).toHaveBeenCalled();
  });

  it('disables Auto-arrange when fewer than two elements are selected', () => {
    const { getByTitle } = renderEditor({}, 1);
    expect(getByTitle('Auto-arrange')).toBeDisabled();
  });

  it('disables the align buttons when fewer than two elements are selected', () => {
    const { getByTitle } = renderEditor({}, 1);
    ['Align left', 'Align center', 'Align right', 'Align top', 'Align middle', 'Align bottom']
      .forEach(t => expect(getByTitle(t)).toBeDisabled());
  });

  it('disables only Distribute when exactly two elements are selected', () => {
    const { getByTitle } = renderEditor({}, 2);
    expect(getByTitle('Align left')).not.toBeDisabled();    // align works at 2
    expect(getByTitle('Auto-arrange')).not.toBeDisabled();  // auto-arrange works at 2
    expect(getByTitle('Distribute')).toBeDisabled();        // distribute needs 3
  });

  it('the z-order buttons arrange the single selected element', () => {
    const onArrangeElement = vi.fn();
    const { getByTitle } = renderEditor({ onArrangeElement }, 1);
    fireEvent.click(getByTitle(/^Bring to front/));
    expect(onArrangeElement).toHaveBeenCalledWith('front');
    fireEvent.click(getByTitle(/^Send to back/));
    expect(onArrangeElement).toHaveBeenCalledWith('back');
  });

  it('disables the z-order buttons unless exactly one element is selected', () => {
    expect(renderEditor({}, 1).getByTitle(/^Bring to front/)).not.toBeDisabled();
    cleanup();
    expect(renderEditor({}, 0).getByTitle(/^Bring to front/)).toBeDisabled();
    cleanup();
    expect(renderEditor({}, 2).getByTitle(/^Send to back/)).toBeDisabled();
  });
});

describe('SlideEditor pen tool', () => {
  it('activates pen draw mode on the canvas when the Pen tool is selected', () => {
    const { getByTitle, container } = renderEditor({});
    expect(container.querySelector('.elements-overlay').style.cursor).not.toBe('crosshair'); // select mode
    fireEvent.click(getByTitle('Pen · P'));
    // The Pen tool must reach the canvas as a draw tool (crosshair cursor + draw-through hit boxes).
    expect(container.querySelector('.elements-overlay').style.cursor).toBe('crosshair');
  });
});

describe('SlideEditor undo/redo toolbar', () => {
  it('the Undo button calls onUndo and Redo calls onRedo', () => {
    const onUndo = vi.fn(); const onRedo = vi.fn();
    const { getByTitle } = renderEditor({ onUndo, onRedo }, 0, { canUndo: true, canRedo: true });
    fireEvent.click(getByTitle('Undo'));
    expect(onUndo).toHaveBeenCalledTimes(1);
    fireEvent.click(getByTitle('Redo'));
    expect(onRedo).toHaveBeenCalledTimes(1);
  });

  it('disables Undo when there is nothing to undo, Redo when nothing to redo', () => {
    const { getByTitle } = renderEditor({}, 0, { canUndo: false, canRedo: true });
    expect(getByTitle('Undo')).toBeDisabled();
    expect(getByTitle('Redo')).not.toBeDisabled();
  });

  it('disables both when canUndo/canRedo are omitted (no history wired)', () => {
    const { getByTitle } = renderEditor({}, 0);
    expect(getByTitle('Undo')).toBeDisabled();
    expect(getByTitle('Redo')).toBeDisabled();
  });
});

describe('SlideEditor image insert', () => {
  it('embeds a picked image file as a data URL and adds an image element', async () => {
    const onAddElement = vi.fn();
    const { container } = renderEditor({ onAddElement });
    const input = container.querySelector('input[type="file"]');
    expect(input).toBeTruthy();
    const file = new File(['png-bytes'], 'photo.png', { type: 'image/png' });
    fireEvent.change(input, { target: { files: [file] } });
    // readImageFile resolves async; wait for the callback.
    await vi.waitFor(() => expect(onAddElement).toHaveBeenCalledTimes(1));
    const [type, opts] = onAddElement.mock.calls[0];
    expect(type).toBe('image');
    expect(opts.src).toMatch(/^data:image\/png;base64,/);
  });

  it('does nothing when the picker is dismissed with no file', () => {
    const onAddElement = vi.fn();
    const { container } = renderEditor({ onAddElement });
    const input = container.querySelector('input[type="file"]');
    fireEvent.change(input, { target: { files: [] } });
    expect(onAddElement).not.toHaveBeenCalled();
  });

  it('surfaces an error toast when the picked file is not a readable image', async () => {
    const onAddElement = vi.fn();
    const { container, findByText } = renderEditor({ onAddElement });
    const input = container.querySelector('input[type="file"]');
    // A non-image file makes readImageFile reject with a friendly message.
    const file = new File(['plain text'], 'notes.txt', { type: 'text/plain' });
    fireEvent.change(input, { target: { files: [file] } });
    expect(await findByText('That file is not an image')).toBeInTheDocument();
    expect(onAddElement).not.toHaveBeenCalled();
  });
});

describe('SlideEditor keyboard shortcuts', () => {
  it('⌘/Ctrl-D duplicates the selection', () => {
    const onDuplicateElements = vi.fn();
    renderEditor({ onDuplicateElements }, 1);
    fireEvent.keyDown(document.body, { key: 'd', metaKey: true });
    expect(onDuplicateElements).toHaveBeenCalledTimes(1);
  });

  it('⌘/Ctrl-C copies and ⌘/Ctrl-X cuts the selection', () => {
    const onCopyElements = vi.fn(); const onCutElements = vi.fn();
    renderEditor({ onCopyElements, onCutElements }, 1);
    fireEvent.keyDown(document.body, { key: 'c', ctrlKey: true });
    expect(onCopyElements).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document.body, { key: 'x', ctrlKey: true });
    expect(onCutElements).toHaveBeenCalledTimes(1);
  });

  it('⌘/Ctrl-V pastes even with nothing selected (it acts on the clipboard)', () => {
    const onPasteElements = vi.fn();
    renderEditor({ onPasteElements }, 0); // no selection
    fireEvent.keyDown(document.body, { key: 'v', metaKey: true });
    expect(onPasteElements).toHaveBeenCalledTimes(1);
  });

  it('⌘/Ctrl-G groups the selection (2+ elements)', () => {
    const onGroupElements = vi.fn();
    renderEditor({ onGroupElements }, 2);
    fireEvent.keyDown(document.body, { key: 'g', metaKey: true });
    expect(onGroupElements).toHaveBeenCalledTimes(1);
  });

  it('does not group a single element (⌘G needs 2+)', () => {
    const onGroupElements = vi.fn();
    renderEditor({ onGroupElements }, 1);
    fireEvent.keyDown(document.body, { key: 'g', metaKey: true });
    expect(onGroupElements).not.toHaveBeenCalled();
  });

  it('⌘/Ctrl-Shift-G ungroups the selection', () => {
    const onUngroupElements = vi.fn();
    renderEditor({ onUngroupElements }, 2);
    fireEvent.keyDown(document.body, { key: 'G', metaKey: true, shiftKey: true });
    expect(onUngroupElements).toHaveBeenCalledTimes(1);
  });

  it('does not duplicate on a modified ⌘D (Ctrl+Shift+D etc. pass through to the browser)', () => {
    const onDuplicateElements = vi.fn();
    renderEditor({ onDuplicateElements }, 1);
    fireEvent.keyDown(document.body, { key: 'D', metaKey: true, shiftKey: true });
    expect(onDuplicateElements).not.toHaveBeenCalled();
  });

  it('arrow keys nudge the selection by one grid step (shift = larger)', () => {
    const onNudgeElements = vi.fn();
    renderEditor({ onNudgeElements }, 1);
    fireEvent.keyDown(document.body, { key: 'ArrowRight' });
    expect(onNudgeElements).toHaveBeenCalledWith(GRID, 0);
    fireEvent.keyDown(document.body, { key: 'ArrowUp', shiftKey: true });
    expect(onNudgeElements).toHaveBeenCalledWith(0, -GRID * 5);
  });

  it('Delete removes the selection', () => {
    const onDeleteElements = vi.fn();
    renderEditor({ onDeleteElements }, 1);
    fireEvent.keyDown(document.body, { key: 'Delete' });
    expect(onDeleteElements).toHaveBeenCalledTimes(1);
  });

  it('ignores the shortcuts when no element is selected', () => {
    const cb = { onDuplicateElements: vi.fn(), onNudgeElements: vi.fn(), onDeleteElements: vi.fn() };
    renderEditor(cb, 0);
    fireEvent.keyDown(document.body, { key: 'd', metaKey: true });
    fireEvent.keyDown(document.body, { key: 'ArrowRight' });
    fireEvent.keyDown(document.body, { key: 'Delete' });
    expect(cb.onDuplicateElements).not.toHaveBeenCalled();
    expect(cb.onNudgeElements).not.toHaveBeenCalled();
    expect(cb.onDeleteElements).not.toHaveBeenCalled();
  });

  it('ignores the shortcuts while typing in a field', () => {
    const onDuplicateElements = vi.fn();
    const { container } = renderEditor({ onDuplicateElements }, 1);
    const input = container.querySelector('input'); // the hidden image file input
    fireEvent.keyDown(input, { key: 'd', metaKey: true });
    expect(onDuplicateElements).not.toHaveBeenCalled();
  });
});

describe('SlideEditor canvas context menu', () => {
  // Right-click the canvas area to open the context menu, then act on its items.
  const openCtx = (container) => fireEvent.contextMenu(container.querySelector('.canvas-area'));
  // The drill-in submenu (a popover Menu) identified by its header — scopes
  // option queries to it, since layout/theme names also appear in the inspector.
  const submenu = (container, header) =>
    [...container.querySelectorAll('.ctx')].find((m) => within(m).queryByText(header));

  it('Paste pastes elements onto the current slide via onPasteElements', () => {
    const onPasteElements = vi.fn();
    const { container, getByText } = renderEditor({ onPasteElements });
    openCtx(container);
    fireEvent.click(getByText('Paste'));
    expect(onPasteElements).toHaveBeenCalledTimes(1);
  });

  it('leaves the browser its menu in a text field over the canvas', () => {
    const { container, getByRole } = renderEditor({}, 1, { slots: { belowCanvas: <textarea aria-label="Host notes" /> } });
    expect(fireEvent.contextMenu(getByRole('textbox', { name: 'Host notes' }))).toBe(true); // not prevented
    expect(container.querySelector('.ctx')).toBeNull();
  });

  it('closes the canvas menu for a right-click in a text field', () => {
    const { container, getByRole } = renderEditor({}, 1, { slots: { belowCanvas: <textarea aria-label="Host notes" /> } });
    openCtx(container);
    expect(container.querySelector('.ctx')).not.toBeNull();
    fireEvent.contextMenu(getByRole('textbox', { name: 'Host notes' }));
    expect(container.querySelector('.ctx')).toBeNull();
  });

  it('Generate with AI opens the injected Co-pilot drawer', () => {
    const renderAIDrawer = vi.fn(({ slideNum, onClose }) => (
      <div data-testid="injected-ai-drawer">
        <span>Slide {slideNum}</span>
        <button type="button" onClick={onClose}>Close AI</button>
      </div>
    ));
    const { container, getByText, queryByTestId } = renderEditor({}, 3, { renderAIDrawer });
    expect(queryByTestId('injected-ai-drawer')).toBeNull(); // closed initially
    openCtx(container);
    fireEvent.click(getByText('Generate with AI'));
    expect(queryByTestId('injected-ai-drawer')).not.toBeNull(); // drawer opened
    expect(renderAIDrawer).toHaveBeenCalledWith(expect.objectContaining({
      slideNum: 1,
      slide: expect.objectContaining({ id: 'sl1', layout: 'text' }),
    }));
  });

  it('hides Co-pilot toolbar button and context action when no AI drawer is injected', () => {
    const { container, queryByText } = renderEditor({});
    expect(queryByText('Co-pilot')).toBeNull();
    openCtx(container);
    expect(queryByText('Generate with AI')).toBeNull();
  });

  it('Change layout opens a chooser whose options change the slide layout', () => {
    const onChangeLayout = vi.fn();
    const { container, getByText } = renderEditor({ onChangeLayout });
    openCtx(container);
    fireEvent.click(getByText('Change layout'));
    fireEvent.click(within(submenu(container, 'Change layout')).getByText('Agenda'));
    expect(onChangeLayout).toHaveBeenCalledWith('agenda');
  });

  it('Apply theme opens a chooser whose options change the deck theme', () => {
    const onChangeTheme = vi.fn();
    const { container, getByText } = renderEditor({ onChangeTheme });
    openCtx(container);
    fireEvent.click(getByText('Apply theme'));
    fireEvent.click(within(submenu(container, 'Apply theme')).getByText('Emerald'));
    expect(onChangeTheme).toHaveBeenCalledWith('emerald');
  });

  it('positions the menu from the canvas rect, not the right-clicked child', () => {
    // Position from clientX/Y minus the canvas rect — NOT offsetX/Y, which is
    // relative to whatever child (a shape/text box) was right-clicked, so it
    // mispositions the menu. A non-zero canvas rect distinguishes the two: jsdom
    // mirrors offsetX←clientX, so only the rect-subtracting math gives 150-50.
    const { container } = renderEditor({});
    const canvas = container.querySelector('.canvas-area');
    canvas.getBoundingClientRect = () => ({ left: 50, top: 30, right: 0, bottom: 0, width: 0, height: 0, x: 50, y: 30, toJSON() {} });
    fireEvent.contextMenu(canvas, { clientX: 150, clientY: 200 });
    const menu = container.querySelector('.ctx');
    expect(menu.style.left).toBe('100px'); // 150 - 50
    expect(menu.style.top).toBe('170px');  // 200 - 30
  });

  it('closes the menu on a click outside it (e.g. the toolbar or inspector)', () => {
    // Paste is listed only when wired (unwired commands never show).
    const { container, queryByText } = renderEditor({ onPasteElements: vi.fn() });
    openCtx(container);
    expect(queryByText('Paste')).not.toBeNull(); // open
    fireEvent.click(document.body); // a click outside any .ctx menu
    expect(queryByText('Paste')).toBeNull(); // closed
  });
});

describe('SlideEditor draw tools', () => {
  // A MouseEvent typed as a pointer event carries clientX/button (jsdom drops
  // those from PointerEvent) and still drives React's onPointerDown + listeners.
  const fire = (node, type, init) => fireEvent(node, new MouseEvent(type, { bubbles: true, cancelable: true, ...init }));

  it('picking a shape sets the draw tool without immediately inserting an element', () => {
    const onAddElement = vi.fn();
    const { getByTitle } = renderEditor({ onAddElement });
    fireEvent.click(getByTitle('Shapes'));  // open the shape menu (also sets the tool)
    fireEvent.click(getByTitle('Ellipse')); // pick a shape
    expect(onAddElement).not.toHaveBeenCalled(); // no insert-on-pick; you draw on the canvas
  });

  it('drawing on the canvas with a shape tool adds the sized element and reverts to Select', () => {
    const onAddElement = vi.fn();
    const { container, getByTitle } = renderEditor({ onAddElement });
    fireEvent.click(getByTitle('Shapes')); // activate the default shape tool ('shape')
    const overlay = container.querySelector('.elements-overlay');
    fire(overlay, 'pointerdown', { clientX: 40, clientY: 60, button: 0 });
    fire(window, 'pointermove', { clientX: 240, clientY: 260 });
    fire(window, 'pointerup', { clientX: 240, clientY: 260 });
    expect(onAddElement).toHaveBeenCalledWith('shape', { x: 40, y: 64, w: 200, h: 200 }); // grid-snapped (60→64)
    expect(getByTitle('Select · V').className).toContain('active'); // tool reverted after drawing
  });

  it('inserting a text box while a shape tool is active resets to the Select tool', () => {
    // An insert that doesn't set a tool (Text/Image) must still clear draw mode,
    // or the canvas stays in draw mode and the inserted element can't be grabbed.
    const onAddElement = vi.fn();
    const { getByTitle } = renderEditor({ onAddElement });
    fireEvent.click(getByTitle('Shapes'));   // activate a shape (draw) tool
    fireEvent.click(getByTitle('Text box')); // insert a text element
    expect(onAddElement).toHaveBeenCalledWith('text', undefined); // no geometry opts → factory default
    expect(getByTitle('Select · V').className).toContain('active'); // not left in draw mode
  });

  it('pasting while a shape tool is active resets to the Select tool', () => {
    // Paste creates a fresh selection; it must exit draw mode too, or the pasted
    // elements aren't draggable (frame hidden, hit boxes off).
    const onPasteElements = vi.fn();
    const { getByTitle } = renderEditor({ onPasteElements });
    fireEvent.click(getByTitle('Shapes'));
    fireEvent.keyDown(document.body, { key: 'v', metaKey: true });
    expect(onPasteElements).toHaveBeenCalled();
    expect(getByTitle('Select · V').className).toContain('active');
  });

  it('duplicating while a shape tool is active resets to the Select tool', () => {
    const onDuplicateElements = vi.fn();
    const { getByTitle } = renderEditor({ onDuplicateElements }); // default 3 selected
    fireEvent.click(getByTitle('Shapes'));
    fireEvent.keyDown(document.body, { key: 'd', metaKey: true });
    expect(onDuplicateElements).toHaveBeenCalled();
    expect(getByTitle('Select · V').className).toContain('active');
  });
});

describe('SlideEditor toolbar honesty (A2)', () => {
  it('marks Version history and the Animation timeline as coming soon (no mock drawer opens)', () => {
    const { getByTitle, container } = renderEditor({}, 0);
    for (const name of ['Version history', 'Animation timeline']) {
      const btn = getByTitle(`${name} — coming soon`);
      expect(btn).toHaveAttribute('aria-disabled', 'true');
      expect(btn).toHaveAccessibleName(`${name} — coming soon`);
      fireEvent.click(btn);
    }
    expect(container.querySelector('.timeline')).toBeNull();
  });
});
