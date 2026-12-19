// MOBILE M1a: the editor shell below the wide size class. Layout pixels are checked in a real browser
// (tests/compact-shell.browser.test.jsx); here, what each surface offers and what it calls.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SlideEditor from './SlideEditor.jsx';
import { LayoutSizeProvider, layoutSizeFor } from '../../ui/layoutSize.jsx';

afterEach(cleanup);

const deck = {
  theme: 'indigo',
  sections: [{ id: 'sec1', name: 'Intro', slides: ['sl1', 'sl2'] }],
  slides: [{ id: 'sl1', layout: 'text', title: 'One', elements: [] }, { id: 'sl2', layout: 'text', title: 'Two', elements: [] }],
};
const table = { id: 't1', type: 'table', x: 0, y: 0, w: 400, h: 128, columns: ['A', 'B'], rows: [['1', '2']] };
const renderSlide = () => <div data-testid="slide" />;
const SIZES = { phone: [390, 844], landscape: [844, 390], tablet: [768, 1024], desktop: [1440, 900] };

const editorAt = (size, callbacks = {}, extra = {}) => (
  <LayoutSizeProvider layout={layoutSizeFor(...SIZES[size])}>
    <div className="stagecraft-editor">
      <SlideEditor deck={deck} renderSlide={renderSlide} callbacks={callbacks} currentSlideId="sl1" {...extra} />
    </div>
  </LayoutSizeProvider>
);
function open(size, callbacks = {}, extra = {}) {
  const view = render(editorAt(size, callbacks, extra));
  return {
    ...view,
    body: view.container.querySelector('.body'),
    user: userEvent.setup(),
    resize: (next) => view.rerender(editorAt(next, callbacks, extra)),
  };
}
const bar = () => screen.getByRole('navigation', { name: 'Editor' });
const sheet = (name) => screen.findByRole('dialog', { name });
// On a phone, Edit is a panel docked beside the slide, not a sheet over it.
const editPanel = () => screen.findByRole('region', { name: 'Edit' });

describe('the wide editor', () => {
  it('has no bottom bar and keeps its panes', () => {
    const { body, container } = open('desktop', { onPresent: () => {} });
    expect(screen.queryByRole('navigation', { name: 'Editor' })).toBeNull();
    expect(body.className).not.toMatch(/size-/);
    expect(container.querySelector('.rightpane')).not.toBeNull();
    expect(screen.getByTitle('Align left')).toBeInTheDocument();
  });
});

describe.each(['phone', 'landscape'])('the editor on a %s', (size) => {
  it('marks its body, drops the inspector pane and the desktop tool groups, and keeps the canvas', () => {
    const { body, container } = open(size, { onPresent: () => {}, onUndo: () => {} });
    expect(body).toHaveClass('size-phone');
    expect(body.classList.contains('size-short')).toBe(size === 'landscape');
    expect(container.querySelector('.rightpane')).toBeNull();
    expect(container.querySelector('.canvas-area')).not.toBeNull();
    expect(screen.queryByTitle('Align left')).toBeNull();
    expect(screen.queryByTitle(/^Pen/)).toBeNull();
    expect(screen.getByTitle('Undo')).toBeInTheDocument();
    expect(screen.getByTitle('Redo')).toBeInTheDocument();
  });

  it('offers Insert, Edit, Slides and Present at the bottom', () => {
    open(size, { onPresent: () => {} });
    expect(within(bar()).getAllByRole('button').map((button) => button.textContent)).toEqual(['Insert', 'Edit', 'Slides', 'Present']);
  });

  it('ignores a saved floating layout: no floating inspector', () => {
    const { container } = open(size, {}, { layoutVariant: 'floating' });
    expect(container.querySelector('.leftpane')).not.toBeNull();
    expect(screen.queryByRole('tab', { name: /Props|Properties/ })).toBeNull();
  });
});

describe('the phone editor', () => {
  it('deletes the selection from the toolbar, and only when there is one', async () => {
    const onDeleteElements = vi.fn();
    const { user, unmount } = open('phone', { onDeleteElements }, { selectedElementCount: 2 });
    await user.click(screen.getByTitle('Delete'));
    expect(onDeleteElements).toHaveBeenCalledOnce();
    unmount();
    open('phone', { onDeleteElements });
    expect(screen.getByTitle('Delete')).toBeDisabled();
    cleanup();
    open('phone');
    expect(screen.queryByTitle('Delete')).toBeNull();
  });

  it('does not offer the Co-pilot drawer, which is not laid out for a phone yet', () => {
    open('phone', {}, { renderAIDrawer: () => <div>drawer</div> });
    expect(screen.queryByTitle('Co-pilot')).toBeNull();
    cleanup();
    open('tablet', {}, { renderAIDrawer: () => <div>drawer</div> });
    expect(screen.getByRole('button', { name: 'Co-pilot' })).toBeInTheDocument();
  });

  it('presents from the bottom bar, and offers no Present without a presenter', async () => {
    const onPresent = vi.fn();
    const { user, unmount } = open('phone', { onPresent });
    await user.click(within(bar()).getByRole('button', { name: 'Present' }));
    expect(onPresent).toHaveBeenCalledOnce();
    unmount();
    open('phone');
    expect(within(bar()).queryByRole('button', { name: 'Present' })).toBeNull();
  });

  it('places a text box from the Insert sheet and closes it', async () => {
    const onAddElement = vi.fn();
    const { user } = open('phone', { onAddElement });
    await user.click(within(bar()).getByRole('button', { name: 'Insert' }));
    await user.click(within(await sheet('Insert')).getByRole('button', { name: 'Text box' }));
    expect(onAddElement).toHaveBeenCalledExactlyOnceWith('text', undefined);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('gives a text box placed on a dark slide light text, so it can be seen', async () => {
    const onAddElement = vi.fn();
    const dark = { ...deck, slides: [{ id: 'sl1', layout: 'cover', bg: 'ink', title: 'One' }, deck.slides[1]] };
    const view = render(
      <LayoutSizeProvider layout={layoutSizeFor(...SIZES.phone)}>
        <div className="stagecraft-editor">
          <SlideEditor deck={dark} renderSlide={renderSlide} callbacks={{ onAddElement }} currentSlideId="sl1" />
        </div>
      </LayoutSizeProvider>
    );
    const user = userEvent.setup();
    await user.click(within(within(view.container).getByRole('navigation', { name: 'Editor' })).getByRole('button', { name: 'Insert' }));
    await user.click(within(await sheet('Insert')).getByRole('button', { name: 'Text box' }));
    expect(onAddElement).toHaveBeenCalledExactlyOnceWith('text', { color: '#F8F8F6' });
  });

  it('places a shape by a tap, with no drawing', async () => {
    const onAddElement = vi.fn();
    const { user } = open('phone', { onAddElement });
    await user.click(within(bar()).getByRole('button', { name: 'Insert' }));
    await user.click(within(await sheet('Insert')).getByRole('button', { name: 'Ellipse' }));
    expect(onAddElement).toHaveBeenCalledExactlyOnceWith('circle', undefined);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('inserts a table of the stepped size, leaves the slide uncovered to type on, and Edit opens on Properties', async () => {
    const onAddTable = vi.fn();
    const { user } = open('phone', { onAddTable });
    await user.click(within(bar()).getByRole('button', { name: 'Insert' }));
    const insert = await sheet('Insert');
    const columns = within(insert).getByRole('group', { name: 'Columns' });
    const rows = within(insert).getByRole('group', { name: 'Rows' });
    expect(within(columns).getByRole('status')).toHaveTextContent('3');
    await user.click(within(columns).getByRole('button', { name: 'More columns' }));
    await user.click(within(rows).getByRole('button', { name: 'Fewer rows' }));
    await user.click(within(insert).getByRole('button', { name: 'Insert 4 × 2 table' }));
    expect(onAddTable).toHaveBeenCalledExactlyOnceWith(2, 4);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await user.click(within(bar()).getByRole('button', { name: 'Edit' }));
    const edit = await editPanel();
    expect(within(edit).getByRole('tab', { name: 'Properties' })).toHaveAttribute('aria-selected', 'true');
  });

  it('keeps the table steppers between 1 and 8', async () => {
    const { user } = open('phone', { onAddTable: () => {} });
    await user.click(within(bar()).getByRole('button', { name: 'Insert' }));
    const columns = within(await sheet('Insert')).getByRole('group', { name: 'Columns' });
    for (let i = 0; i < 9; i += 1) await user.click(within(columns).getByRole('button', { name: 'More columns' }));
    expect(within(columns).getByRole('status')).toHaveTextContent('8');
    expect(within(columns).getByRole('button', { name: 'More columns' })).toBeDisabled();
    for (let i = 0; i < 9; i += 1) await user.click(within(columns).getByRole('button', { name: 'Fewer columns' }));
    expect(within(columns).getByRole('status')).toHaveTextContent('1');
    expect(within(columns).getByRole('button', { name: 'Fewer columns' })).toBeDisabled();
  });

  it('leaves the table out of Insert when the host has no table insert or no slide', async () => {
    const { user } = open('phone', { onAddElement: () => {} });
    await user.click(within(bar()).getByRole('button', { name: 'Insert' }));
    expect(within(await sheet('Insert')).queryByRole('group', { name: 'Columns' })).toBeNull();
  });

  it('adds a slide from the Insert sheet', async () => {
    const onNewSlide = vi.fn();
    const { user } = open('phone', { onNewSlide });
    await user.click(within(bar()).getByRole('button', { name: 'Insert' }));
    await user.click(within(await sheet('Insert')).getByRole('button', { name: 'New slide' }));
    expect(onNewSlide).toHaveBeenCalledOnce();
  });

  it('edits the selection in the Edit sheet', async () => {
    const onUpdateElement = vi.fn();
    const { user } = open('phone', { onUpdateElement }, { selectedElement: table, selectedElementCount: 1, selectedElementIds: ['t1'] });
    await user.click(within(bar()).getByRole('button', { name: 'Edit' }));
    const edit = await editPanel();
    const cell = within(edit).getByRole('textbox', { name: 'Row 1, column 1' });
    await user.clear(cell);
    await user.type(cell, 'Name{Enter}');
    expect(onUpdateElement).toHaveBeenCalled();
    expect(onUpdateElement.mock.calls.at(-1)[1].columns).toEqual(['Name', 'B']);
  });

  it('opens no sheet over the slide for a table that becomes the selection, and Edit then opens on Properties', async () => {
    const view = open('phone');
    const withTable = (
      <LayoutSizeProvider layout={layoutSizeFor(...SIZES.phone)}>
        <div className="stagecraft-editor">
          <SlideEditor deck={deck} renderSlide={renderSlide} callbacks={{}} currentSlideId="sl1" selectedElement={table} selectedElementCount={1} />
        </div>
      </LayoutSizeProvider>
    );
    view.rerender(withTable);
    expect(screen.queryByRole('dialog')).toBeNull();
    await view.user.click(within(bar()).getByRole('button', { name: 'Edit' }));
    expect(within(await editPanel()).getByRole('tab', { name: 'Properties' })).toHaveAttribute('aria-selected', 'true');
  });

  it('lists every slide in the Slides sheet and goes to the one tapped', async () => {
    const onCurrentSlideChange = vi.fn();
    const { user } = open('phone', {}, { onCurrentSlideChange });
    await user.click(within(bar()).getByRole('button', { name: 'Slides' }));
    const slides = await sheet('Slides');
    expect(within(slides).getByText(/· Intro$/)).toBeInTheDocument();
    await user.click(within(slides).getByRole('button', { name: 'Slide 2' }));
    expect(onCurrentSlideChange).toHaveBeenCalledWith('sl2');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('keeps the slide strip for one-tap navigation', async () => {
    const onCurrentSlideChange = vi.fn();
    const { user, body } = open('phone', {}, { onCurrentSlideChange });
    await user.click(body.querySelector('button.thumb[data-sid="sl2"]'));
    expect(onCurrentSlideChange).toHaveBeenCalledWith('sl2');
  });

  it('turns deck shortcuts off while a sheet is open', async () => {
    const onDeleteSlide = vi.fn();
    const onNewSlide = vi.fn();
    const { user } = open('phone', { onNewSlide, onDeleteSlide });
    await user.keyboard('{Control>}m{/Control}');
    expect(onNewSlide).toHaveBeenCalledOnce();
    await user.click(within(bar()).getByRole('button', { name: 'Slides' }));
    await sheet('Slides');
    await user.keyboard('{Control>}m{/Control}');
    expect(onNewSlide).toHaveBeenCalledOnce();
  });
});

describe('a drawing tool chosen where there was room for it', () => {
  const overlay = (container) => container.querySelector('.elements-overlay');

  it('is put down when the editor becomes a phone, and stays down when it is wide again', async () => {
    const { user, container, resize } = open('desktop', { onAddElement: () => {} });
    await user.click(screen.getByTitle(/^Pen/));
    expect(overlay(container).style.cursor).toBe('crosshair');
    resize('landscape');
    expect(overlay(container).style.cursor).not.toBe('crosshair');
    resize('desktop');
    expect(overlay(container).style.cursor).not.toBe('crosshair');
  });

  it('cannot be picked up on a phone with its shortcut: nothing is drawing when there is room again', async () => {
    const { user, container, resize } = open('phone', { onAddElement: () => {} });
    await user.keyboard('p');
    expect(overlay(container).style.cursor).not.toBe('crosshair');
    resize('desktop');
    expect(overlay(container).style.cursor).not.toBe('crosshair');
    await user.keyboard('p');
    expect(overlay(container).style.cursor).toBe('crosshair');
  });
});

describe('the Co-pilot drawer', () => {
  const drawer = () => <div data-testid="ai-drawer" />;

  it('closes when the editor becomes a phone and stays closed when it is wide again', async () => {
    const { user, resize } = open('desktop', {}, { renderAIDrawer: drawer });
    await user.click(screen.getByRole('button', { name: 'Co-pilot' }));
    expect(screen.getByTestId('ai-drawer')).toBeInTheDocument();
    resize('phone');
    expect(screen.queryByTestId('ai-drawer')).toBeNull();
    resize('desktop');
    expect(screen.queryByTestId('ai-drawer')).toBeNull();
  });

  it('is not offered by the command palette on a phone', async () => {
    const { user } = open('phone', {}, { renderAIDrawer: drawer });
    await user.keyboard('{Control>}k{/Control}');
    const palette = await screen.findByRole('dialog');
    expect(within(palette).queryByText('Generate with AI')).toBeNull();
  });
});

describe('a sheet and a change of layout', () => {
  it.each(['Insert', 'Slides'])('does not bring %s back after the editor was wide in between', async (name) => {
    const { user, resize } = open('phone', { onAddElement: () => {} });
    await user.click(within(bar()).getByRole('button', { name }));
    await sheet(name);
    resize('desktop');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    resize('phone');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('does not bring the phone\'s Edit panel back after the editor was wide in between', async () => {
    const { user, resize } = open('phone');
    await user.click(within(bar()).getByRole('button', { name: 'Edit' }));
    await editPanel();
    resize('desktop');
    expect(screen.queryByRole('region', { name: 'Edit' })).toBeNull();
    resize('phone');
    expect(screen.queryByRole('region', { name: 'Edit' })).toBeNull();
  });

  it('does not bring the tablet drawer back after the editor was wide in between', async () => {
    const { user, resize } = open('tablet');
    await user.click(screen.getByRole('button', { name: 'Properties' }));
    await sheet('Edit');
    resize('desktop');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    resize('tablet');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes Insert when a phone becomes a tablet, which has no such sheet', async () => {
    const { user, resize } = open('phone', { onAddElement: () => {} });
    await user.click(within(bar()).getByRole('button', { name: 'Insert' }));
    await sheet('Insert');
    resize('tablet');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    resize('phone');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('does not reopen a closed Edit for a table that was already selected when the layout changed', async () => {
    const { user, resize } = open('tablet', {}, { selectedElement: table, selectedElementCount: 1 });
    await user.click(screen.getByRole('button', { name: 'Properties' }));
    await sheet('Edit');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    resize('desktop');
    resize('tablet');
    resize('phone');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Edit' })).toBeNull();
  });

  it('has no right-click menu on the Slides sheet, whose menu would open behind it', async () => {
    const onCurrentSlideChange = vi.fn();
    const { user } = open('phone', { onNewSlide: () => {} }, { onCurrentSlideChange });
    await user.click(within(bar()).getByRole('button', { name: 'Slides' }));
    const slides = await sheet('Slides');
    await user.pointer({ keys: '[MouseRight]', target: within(slides).getByRole('button', { name: 'Slide 2' }) });
    expect(onCurrentSlideChange).not.toHaveBeenCalled();
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('keeps Edit open from portrait to landscape, moving it from under the slide to its side', async () => {
    const { user, resize } = open('phone');
    await user.click(within(bar()).getByRole('button', { name: 'Edit' }));
    expect(await editPanel()).toHaveAttribute('data-side', 'bottom');
    resize('landscape');
    expect(screen.getByRole('region', { name: 'Edit' })).toHaveAttribute('data-side', 'right');
  });
});

describe('the Edit panel on a phone', () => {
  it.each(['phone', 'landscape'])('docks in the %s layout beside the slide: no dialog and no backdrop over it', async (size) => {
    const { user, body } = open(size);
    const edit = within(bar()).getByRole('button', { name: 'Edit' });
    expect(edit).toHaveAttribute('aria-expanded', 'false');
    await user.click(edit);
    const panel = await editPanel();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.querySelector('[data-sheet-backdrop]')).toBeNull();
    expect(body.contains(panel)).toBe(true);
    expect(body.querySelector('.canvas-area')).not.toBeNull();
    expect(edit).toHaveAttribute('aria-expanded', 'true');
    expect(edit).toHaveAttribute('aria-controls', panel.id);
  });

  it('opens with focus on the panel, and the Edit button closes it again', async () => {
    const { user } = open('phone');
    const edit = within(bar()).getByRole('button', { name: 'Edit' });
    await user.click(edit);
    const panel = await editPanel();
    await waitFor(() => expect(panel).toHaveFocus());
    await user.click(edit);
    expect(screen.queryByRole('region', { name: 'Edit' })).toBeNull();
  });

  it('stays open while the slide is pressed, so a change and its effect are both in view', async () => {
    const { user, body } = open('phone');
    await user.click(within(bar()).getByRole('button', { name: 'Edit' }));
    await editPanel();
    fireEvent.pointerDown(body.querySelector('.canvas-area'));
    await user.click(body.querySelector('.canvas-area'));
    expect(screen.getByRole('region', { name: 'Edit' })).toBeInTheDocument();
  });

  it('gives the slide the strip\'s room while it is open', async () => {
    const { user, container } = open('phone');
    expect(container.querySelector('.leftpane')).not.toBeNull();
    await user.click(within(bar()).getByRole('button', { name: 'Edit' }));
    await editPanel();
    expect(container.querySelector('.leftpane')).toBeNull();
  });

  // An input method uses Escape while it composes; the panel leaves that key to it.
  it('stays open for an Escape the input method is composing with, and closes on the next', async () => {
    const { user } = open('phone', {}, { selectedElement: table, selectedElementCount: 1, selectedElementIds: ['t1'] });
    await user.click(within(bar()).getByRole('button', { name: 'Edit' }));
    const cell = within(await editPanel()).getByRole('textbox', { name: 'Row 1, column 1' });
    cell.focus();
    const composing = fireEvent.keyDown(cell, { key: 'Escape', isComposing: true });
    expect(composing).toBe(true); // not prevented: the input method still gets it
    expect(screen.getByRole('region', { name: 'Edit' })).toBeInTheDocument();
    fireEvent.keyDown(cell, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Edit' })).toBeNull());
  });

  it('gives a first Escape to a field with typing in it, and closes on the second', async () => {
    const onUpdateElement = vi.fn();
    const { user } = open('phone', { onUpdateElement }, { selectedElement: table, selectedElementCount: 1, selectedElementIds: ['t1'] });
    await user.click(within(bar()).getByRole('button', { name: 'Edit' }));
    const cell = within(await editPanel()).getByRole('textbox', { name: 'Row 1, column 1' });
    await user.clear(cell);
    await user.type(cell, 'Draft');
    await user.keyboard('{Escape}');
    expect(screen.getByRole('region', { name: 'Edit' })).toBeInTheDocument();
    expect(cell).toHaveValue('A');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Edit' })).toBeNull());
    expect(onUpdateElement).not.toHaveBeenCalled();
  });

  it('keeps a key typed in it from the editor behind', async () => {
    const onUndo = vi.fn();
    const { user } = open('phone', { onUndo });
    await user.click(within(bar()).getByRole('button', { name: 'Edit' }));
    const panel = await editPanel();
    fireEvent.keyDown(panel, { key: 'z', metaKey: true });
    expect(onUndo).not.toHaveBeenCalled();
  });
});

describe('focus after a sheet closes', () => {
  it.each([
    ['Escape', (user) => user.keyboard('{Escape}')],
    ['its close button', (user) => user.click(screen.getByRole('button', { name: 'Close Edit' }))],
  ])('goes back to the Edit button, closed by %s', async (_, close) => {
    const { user } = open('phone', {}, { selectedElement: table, selectedElementCount: 1 });
    await user.click(within(bar()).getByRole('button', { name: 'Edit' }));
    await editPanel();
    await close(user);
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Edit' })).toBeNull());
    expect(within(bar()).getByRole('button', { name: 'Edit' })).toHaveFocus();
  });

  it('goes back to the Properties button on a tablet', async () => {
    const { user } = open('tablet', {}, { selectedElement: table, selectedElementCount: 1 });
    await user.click(screen.getByRole('button', { name: 'Properties' }));
    await sheet('Edit');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('button', { name: 'Properties' })).toHaveFocus();
  });
});

describe('the tablet editor', () => {
  it('keeps the rail and the full toolbar, and opens the inspector as a drawer', async () => {
    const { user, body, container } = open('tablet', { onPresent: () => {} });
    expect(body).toHaveClass('size-medium');
    expect(body).not.toHaveClass('size-phone');
    expect(container.querySelector('.leftpane')).not.toBeNull();
    expect(container.querySelector('.rightpane')).toBeNull();
    expect(screen.queryByRole('navigation', { name: 'Editor' })).toBeNull();
    expect(screen.getByTitle('Align left')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Properties' }));
    const drawer = await sheet('Edit');
    expect(drawer).toHaveAttribute('data-side', 'right');
    expect(within(drawer).getByRole('tab', { name: 'Design' })).toBeInTheDocument();
  });

  it('leaves an inserted table uncovered, with the drawer on Properties when opened', async () => {
    const onAddTable = vi.fn();
    const { user } = open('tablet', { onAddTable });
    await user.click(screen.getByTitle('Add table'));
    await user.click(await screen.findByRole('gridcell', { name: '2 columns by 2 rows' }));
    expect(onAddTable).toHaveBeenCalledWith(2, 2);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await user.click(screen.getByRole('button', { name: 'Properties' }));
    const drawer = await sheet('Edit');
    expect(drawer).toHaveAttribute('data-side', 'right');
    expect(within(drawer).getByRole('tab', { name: 'Properties' })).toHaveAttribute('aria-selected', 'true');
  });
});

describe('an editor that takes keys only while it has focus', () => {
  it('runs no deck shortcut from inside an open sheet', async () => {
    const { StagecraftEditor } = await import('../../StagecraftEditor.jsx');
    const onDeckChange = vi.fn();
    const user = userEvent.setup();
    const { container } = render(<StagecraftEditor deck={{ ...deck, title: 'Deck' }} onDeckChange={onDeckChange} style={{ width: 390, height: 800 }} />);
    const root = container.querySelector('.stagecraft-editor');
    await waitFor(() => expect(root).toHaveAttribute('data-sc-layout-size', 'compact'));
    await user.click(root.querySelector('button.thumb[data-sid="sl2"]'));
    await user.keyboard('{Control>}m{/Control}');
    expect(onDeckChange).toHaveBeenCalledOnce();
    await user.click(within(bar()).getByRole('button', { name: 'Slides' }));
    await sheet('Slides');
    await user.keyboard('{Control>}m{/Control}');
    expect(onDeckChange).toHaveBeenCalledOnce();
  });
});

describe('leaving a field typed on the slide', () => {
  // Safari on an iPhone does not take focus away from a field when something that cannot take focus is
  // pressed (the canvas around the slide, a label), so a press anywhere outside the field closes it itself.
  const box = { id: 'x1', type: 'text', x: 100, y: 100, w: 400, h: 120, content: 'Hello' };
  const withBox = { ...deck, slides: [{ ...deck.slides[0], layout: 'blank', elements: [box] }, deck.slides[1]] };

  it.each([['the text box', box, 'Text box'], ['a table cell', table, /^Cell, row 1, column 1$/]])('closes %s and keeps the typing on a press outside it that moves no focus', async (_, element, name) => {
    const onUpdateElement = vi.fn();
    const slideDeck = { ...withBox, slides: [{ ...withBox.slides[0], elements: [element] }, withBox.slides[1]] };
    render(
      <LayoutSizeProvider layout={layoutSizeFor(...SIZES.phone)}>
        <div className="stagecraft-editor">
          <SlideEditor deck={slideDeck} renderSlide={renderSlide} callbacks={{ onUpdateElement }} currentSlideId="sl1"
            selectedElement={element} selectedElementCount={1} selectedElementIds={[element.id]} />
        </div>
      </LayoutSizeProvider>
    );
    const user = userEvent.setup();
    await user.keyboard('{Enter}');
    const field = await screen.findByRole('textbox', { name });
    fireEvent.change(field, { target: { value: 'Typed' } });
    fireEvent.pointerDown(document.querySelector('.compact-bar'));
    await waitFor(() => expect(screen.queryByRole('textbox', { name })).toBeNull());
    expect(onUpdateElement).toHaveBeenCalledOnce();
  });
});
