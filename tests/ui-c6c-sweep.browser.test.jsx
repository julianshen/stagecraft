import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { userEvent } from 'vitest/browser';
import slidesCss from '../packages/react/src/styles/slides.css?raw';
import { SAMPLE_DECK } from '@stagecraft/core/data/deck.js';
import DefaultAIDrawer from '../apps/playground/src/components/editor/drawers/DefaultAIDrawer.jsx';
import ExportModal from '../apps/playground/src/components/modals/ExportModal.jsx';
import TemplatePicker from '../apps/playground/src/components/modals/TemplatePicker.jsx';
import PresenterControls from '../apps/playground/src/components/presenter/PresenterControls.jsx';
import SorterGrid from '../apps/playground/src/components/sorter/SorterGrid.jsx';
import SorterToolbar from '../apps/playground/src/components/sorter/SorterToolbar.jsx';
import TopBar from '../apps/playground/src/components/TopBar.jsx';
import HomeView from '../apps/playground/src/components/views/HomeView.jsx';
import SettingsView from '../apps/playground/src/components/views/SettingsView.jsx';
import ThumbsPane from '../packages/react/src/components/editor/ThumbsPane.jsx';
import StatusBar from '../packages/react/src/components/editor/StatusBar.jsx';
import InspectorBody from '../packages/react/src/components/editor/inspector/InspectorBody.jsx';
import PropsPanel from '../packages/react/src/components/editor/inspector/PropsPanel.jsx';
import ChartTypePicker from '../packages/react/src/components/editor/menus/ChartTypePicker.jsx';
import ComponentMenu from '../packages/react/src/components/editor/menus/ComponentMenu.jsx';
import LayoutMenu from '../packages/react/src/components/editor/menus/LayoutMenu.jsx';
import ShapeMenu from '../packages/react/src/components/editor/menus/ShapeMenu.jsx';
import TableSizePicker from '../packages/react/src/components/editor/menus/TableSizePicker.jsx';
import TextMenu from '../packages/react/src/components/editor/menus/TextMenu.jsx';
import ThemeMenu from '../packages/react/src/components/editor/menus/ThemeMenu.jsx';
import Toaster from '../packages/react/src/components/ui/Toaster.jsx';
import { Button, IconButton } from '../packages/react/src/components/ui/Primitives.jsx';
import { Button as SharedButton, buttonVariants } from '../packages/react/src/ui/button.jsx';
import { expectAccentRing, injectChromeSheets, legacyReset, parkPointer, renderChrome, stripRules, tokenColor } from './helpers/chromeCss.js';

const properties = ['appearance', 'backgroundColor', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth',
  'borderLeftWidth', 'fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'padding', 'cursor', 'color'];
const visualStyles = control => {
  const style = getComputedStyle(control);
  return Object.fromEntries(properties.map(property => [property, style[property]]));
};

let legacySheet;
const sweepStyles = document.createElement('style');
beforeAll(() => {
  legacySheet = injectChromeSheets();
  sweepStyles.textContent = slidesCss + '\n.stagecraft-editor * { transition: none !important; }';
  document.head.append(sweepStyles);
});
afterAll(() => sweepStyles.remove());

const outlineOf = element => {
  const { outlineStyle, outlineWidth, outlineOffset, outlineColor } = getComputedStyle(element);
  return { style: outlineStyle, width: outlineWidth, offset: outlineOffset, color: outlineColor };
};

function snapshotKeyboardOutlines(root, surface) {
  const candidates = root.matches('input') ? [root] : [...root.querySelectorAll('button, input, select, textarea, [role="radio"][tabindex]')];
  const controls = candidates.filter(control =>
    !control.matches(':disabled, input[type="hidden"]') && control.getClientRects().length &&
    getComputedStyle(control).visibility === 'visible'
  );
  expect(controls.length, surface).toBeGreaterThan(0);

  return controls.map(control => {
    const field = control.closest('.field-row');
    const fieldLabel = field?.firstElementChild?.textContent.trim();
    const inputPrefix = control.closest('.input-group')?.querySelector('.ico')?.textContent.trim();
    const label = control.getAttribute('aria-label') || control.title || control.placeholder ||
      control.textContent.trim() || [fieldLabel, inputPrefix].filter(Boolean).join(' ') || control.value || control.tagName;
    act(() => control.focus({ preventScroll: true }));
    expect(control, `${surface} / ${label}`).toHaveFocus();
    expect(control.matches(':focus-visible'), `${surface} / ${label}`).toBe(true);
    const group = control.closest('.input-group');
    const before = outlineOf(control);
    const wrapperBefore = group && outlineOf(group);
    const original = legacySheet.textContent;
    try {
      stripRules(legacySheet.sheet, legacyReset, 4);
      return {
        surface, label, before, after: outlineOf(control),
        wrapperBefore, wrapperAfter: group && outlineOf(group),
        type: control.matches('select.select-field-control') ? 'compound select'
          : group && control.matches('input') ? 'compound input' : 'standalone',
      };
    } finally {
      legacySheet.replaceChildren(original);
    }
  });
}

function expectKeyboardOutlineParity(snapshots) {
  for (const { surface, label, before, after, type, wrapperBefore, wrapperAfter } of snapshots) {
    const context = `${surface} / ${label}`;
    expect(wrapperAfter, context).toEqual(wrapperBefore);
    if (type === 'compound select') {
      // P2: the legacy select rule adds a visible inner ring. The local wrapper ring
      // remains visible when the legacy rule is removed.
      expect(wrapperBefore, context).toMatchObject({ style: 'solid', width: '2px', offset: '1px' });
      expect(before, context).toEqual({ style: 'solid', width: '2px', offset: '2px', color: wrapperBefore.color });
      expect(after, context).toMatchObject({ style: 'none', width: '0px', offset: '0px' });
    } else if (type === 'compound input' && before.offset === '2px' && after.offset === '0px') {
      // P3: the legacy rule supplies the offset on an unpainted input outline.
      expect(before, context).toMatchObject({ style: 'none', width: '0px' });
      expect(after, context).toEqual({ ...before, offset: '0px' });
    } else {
      expect(after, context).toEqual(before);
    }
  }
}

it.each(['light', 'dark'])('keeps swept editor controls styled without the legacy reset in %s', async theme => {
  await parkPointer();
  const user = userEvent.setup();
  const { container, getByRole } = renderChrome(
    <>
      <Button variant="outline">Outline action</Button>
      <IconButton name="plus" title="Live icon" />
      <IconButton name="plus" title="Disabled icon" disabled />
      <IconButton name="plus" title="Future icon" soon />
      <TopBar view="home" />
      <SorterToolbar mode="grid" />
      <StatusBar zoom={100} setZoom={vi.fn()} />
      <PresenterControls idx={0} total={2} elapsed={0} />
      <InspectorBody labels={{ props: 'Properties' }} tab="props" selection={{
        type: 'rect', gradient: { from: '#112233', to: '#445566', angle: 20 }, shadow: { color: '#112233' },
      }} />
      <PropsPanel selected={{ type: 'text', color: '#112233' }} />
    </>,
    { theme },
  );
  await user.tab();
  expectKeyboardOutlineParity(snapshotKeyboardOutlines(container, 'editor frame'));
  document.activeElement.blur();
  const controls = [...container.querySelectorAll('button, input, select, textarea')];
  const before = controls.map(visualStyles);
  const original = legacySheet.textContent;
  try {
    stripRules(legacySheet.sheet, legacyReset, 4);
    expect(controls.length).toBeGreaterThan(40);
    for (const [index, control] of controls.entries()) {
      expect(visualStyles(control), control.getAttribute('aria-label') || control.title || control.textContent).toEqual(before[index]);
    }
    const live = getByRole('button', { name: 'Live icon' });
    const upcoming = getByRole('button', { name: /Future icon/ });
    expect(getComputedStyle(live).backgroundColor).toBe('rgba(0, 0, 0, 0)');
    expect(getComputedStyle(upcoming).cursor).toBe('default');
    expect(getComputedStyle(getByRole('button', { name: 'Disabled icon' })).pointerEvents).toBe('none');
    getByRole('button', { name: 'Outline action' }).focus();
    await user.tab();
    expect(live).toHaveFocus();
    await expect.poll(() => getComputedStyle(live).outlineColor).toBe(tokenColor(live, '--accent'));
    expectAccentRing(live);
    await user.tab();
    expect(upcoming).toHaveFocus();
    await user.hover(upcoming);
    expect(getComputedStyle(upcoming).backgroundColor).toBe('rgba(0, 0, 0, 0)');
    const propertiesTab = getByRole('tab', { name: 'Properties' });
    propertiesTab.focus();
    expectAccentRing(propertiesTab);
  } finally {
    legacySheet.replaceChildren(original);
  }
});


const toolbarMenus = [
  ['Layout', <LayoutMenu current="cover" />],
  ['Theme', <ThemeMenu current="indigo" />],
  ['Components', <ComponentMenu />],
  ['Shapes', <ShapeMenu tool="select" setTool={vi.fn()} />],
  ['Text', <TextMenu />],
  ['Chart type', <ChartTypePicker />],
  ['Table size', <TableSizePicker />],
];

it.each(['light', 'dark'])('compares keyboard outlines on popovers and the remaining swept surfaces in %s', async theme => {
  const user = userEvent.setup();
  const snapshots = [];
  async function visit(child, visitSurface) {
    await parkPointer();
    const mounted = renderChrome(child, { theme });
    try {
      await act(async () => user.tab());
      await visitSurface(mounted.container);
    } finally {
      mounted.unmount();
    }
  }
  const probe = (root, label) => snapshots.push(...snapshotKeyboardOutlines(root, label));

  for (const [label, child] of toolbarMenus) {
    await visit(child, async root => {
      const trigger = root.querySelector('button[aria-haspopup]');
      expect(trigger).toHaveFocus();
      await act(async () => user.keyboard('{Enter}'));
      const panel = await screen.findByRole(label === 'Table size' ? 'grid' : 'menu');
      await expect.poll(() => getComputedStyle(panel).visibility).toBe('visible');
      probe(root, label);
      await act(async () => user.keyboard('{Escape}'));
    });
  }

  const decks = [{ id: 'review', name: 'Quarterly review', slides: 1, theme: 'indigo', updatedAt: 0 }];
  for (const mode of ['Grid', 'List']) {
    await visit(<HomeView decks={decks} onRenameDeck={vi.fn()} />, async root => {
      fireEvent.click(screen.getByTitle(`${mode} view`));
      probe(root, `Home ${mode}`);
      fireEvent.click(screen.getByRole('button', { name: 'Actions: Quarterly review' }));
      probe(root, `Home ${mode} actions`);
      fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
      probe(root.querySelector('input.deck-rename'), `Home ${mode} rename`);
    });
  }
  const slide = SAMPLE_DECK.slides[0];
  const sections = [{ id: 'section', name: 'Main', slides: [slide.id] }];
  await visit(<ThumbsPane flat={[slide]} sections={sections} curId={slide.id} renderSlide={() => null}
    onRenameSection={vi.fn()} />, async root => {
    probe(root, 'Slide rail');
    fireEvent.click(screen.getByRole('button', { name: 'Rename: Main' }));
    probe(root.querySelector('input.deck-rename'), 'Slide rail rename');
  });

  const sorterDeck = { ...SAMPLE_DECK, sections: [{ id: 'section', name: 'Main', slides: [] }] };
  await visit(<SorterGrid deck={sorterDeck} flat={[]} editable onRenameSection={vi.fn()} />, async root => {
    fireEvent.click(screen.getByRole('button', { name: 'Rename section' }));
    probe(root.querySelector('input.sorter-rename'), 'Sorter rename');
  });

  await visit(<SettingsView tw={{ theme, accent: 'indigo', density: 'default' }} setTw={vi.fn()} />, async root => {
    for (const label of ['AI & Co-pilot', 'Appearance', 'General', 'Export defaults', 'Shortcuts']) {
      fireEvent.click(screen.getByRole('button', { name: label }));
      probe(root, `Settings: ${label}`);
    }
  });

  for (const [label, child] of [
    ['Export', <ExportModal deck={SAMPLE_DECK} />],
    ['Templates', <TemplatePicker />],
    ['Co-pilot', <DefaultAIDrawer slideNum={1} />],
    ['Toaster', <Toaster toasts={[{ id: 'toast', message: 'Saved' }]} />],
  ]) {
    await visit(child, async root => {
      const modal = label === 'Export' || label === 'Templates';
      probe(modal ? await screen.findByRole('dialog') : root, label);
    });
  }
  expectKeyboardOutlineParity(snapshots);
});


it('preserves the shared button styles in a standalone presentation', () => {
  const { getByRole } = render(
    <section className="stagecraft-presentation">
      <SharedButton>Shared button</SharedButton>
      <button className={buttonVariants()}>Presentation baseline</button>
    </section>,
  );
  expect(visualStyles(getByRole('button', { name: 'Shared button' })))
    .toEqual(visualStyles(getByRole('button', { name: 'Presentation baseline' })));
});
