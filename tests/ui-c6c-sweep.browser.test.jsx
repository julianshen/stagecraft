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
import { Button } from '../packages/react/src/components/ui/Primitives.jsx';
import { Button as SharedButton, buttonVariants } from '../packages/react/src/ui/button.jsx';
import { injectChromeSheets, parkPointer, renderChrome, tokenColor, withoutLegacyReset } from './helpers/chromeCss.js';

const properties = ['appearance', 'backgroundColor', 'backgroundImage', 'boxSizing', 'borderTopColor',
  'borderTopStyle', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth',
  'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontFeatureSettings', 'fontVariationSettings',
  'fontVariant', 'fontStretch', 'fontKerning', 'fontOpticalSizing', 'lineHeight', 'padding', 'cursor', 'color'];
const visualStyles = control => {
  const style = getComputedStyle(control);
  const values = Object.fromEntries(properties.map(property => [property, style[property]]));
  // The browser may supply a color and style for a border that paints nothing.
  if (values.borderTopWidth === '0px') {
    values.borderTopColor = null;
    values.borderTopStyle = null;
  }
  return values;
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

function keyboardStyles(control, context) {
  expect(control.isConnected, context).toBe(true);
  act(() => control.focus({ preventScroll: true }));
  expect(control, context).toHaveFocus();
  expect(control.matches(':focus-visible'), context).toBe(true);
  const group = control.closest('.input-group');
  return { visual: visualStyles(control), outline: outlineOf(control), wrapper: group && outlineOf(group) };
}

async function expectOutlineParity(root, surface, verifyStripped) {
  const candidates = root.matches('input') ? [root] : [...root.querySelectorAll('button, input, select, textarea, [role="radio"][tabindex]')];
  const controls = candidates.filter(control =>
    !control.matches(':disabled, input[type="hidden"]') && control.getClientRects().length &&
    getComputedStyle(control).visibility === 'visible'
  );
  expect(controls.length, surface).toBeGreaterThan(0);

  const before = controls.map(control => {
    const field = control.closest('.field-row');
    const fieldLabel = field?.firstElementChild?.textContent.trim();
    const inputPrefix = control.closest('.input-group')?.querySelector('.ico')?.textContent.trim();
    const label = control.getAttribute('aria-label') || control.title || control.placeholder ||
      control.textContent.trim() || [fieldLabel, inputPrefix].filter(Boolean).join(' ') || control.value || control.tagName;
    const context = `${surface} / ${label}`;
    return { control, context, ...keyboardStyles(control, context) };
  });

  await withoutLegacyReset(legacySheet, () => {
    verifyStripped?.();
    for (const { control, context, visual, outline, wrapper } of before) {
      const after = keyboardStyles(control, context);
      expect(after.visual, context).toEqual(visual);
      expect(after.wrapper, context).toEqual(wrapper);
      if (control.matches('select.select-field-control')) {
        // P2: the legacy select rule adds a visible inner ring. The local wrapper ring
        // remains visible when the legacy rule is removed.
        expect(wrapper, context).toMatchObject({ style: 'solid', width: '2px', offset: '1px' });
        expect(outline, context).toEqual({ style: 'solid', width: '2px', offset: '2px', color: wrapper.color });
        expect(after.outline, context).toMatchObject({ style: 'none', width: '0px', offset: '0px' });
      } else if (wrapper && control.matches('input') && outline.offset === '2px' && after.outline.offset === '0px') {
        // P3: the legacy rule supplies the offset on an unpainted input outline.
        expect(wrapper, context).toMatchObject({ style: 'solid', width: '2px' });
        expect(outline, context).toMatchObject({ style: 'none', width: '0px' });
        expect(after.outline, context).toEqual({ ...outline, offset: '0px' });
      } else {
        expect(after.outline, context).toEqual(outline);
      }
    }
  });
}

it.skipIf(!matchMedia('(hover: hover)').matches)('paints the hovered zoom button in a standalone editor', async () => {
  await parkPointer();
  const { container, getByRole } = renderChrome(<StatusBar zoom={100} setZoom={vi.fn()} />);
  const zoom = getByRole('button', { name: 'Zoom in' });
  expect(container.querySelectorAll('.stagecraft-editor')).toHaveLength(1);
  expect(getComputedStyle(zoom).backgroundColor).toBe('rgba(0, 0, 0, 0)');
  await userEvent.hover(zoom);
  expect(zoom.matches(':hover')).toBe(true);
  expect(getComputedStyle(zoom).backgroundColor).toBe(tokenColor(zoom, '--sc-accent'));
  expect(getComputedStyle(zoom).color).toBe(tokenColor(zoom, '--sc-foreground'));

  // An equal-specificity host override must still win by source order.
  const hostStyle = document.createElement('style');
  hostStyle.textContent = '.stagecraft-editor .status-zoom:hover { background-color: var(--sc-background); }';
  document.head.append(hostStyle);
  try {
    expect(getComputedStyle(zoom).backgroundColor).toBe(tokenColor(zoom, '--sc-background'));
  } finally {
    hostStyle.remove();
  }
});

it.each(['light', 'dark'])('keeps swept editor controls styled without the legacy reset in %s', async theme => {
  await parkPointer();
  const user = userEvent.setup();
  const { container, getByRole } = renderChrome(
    <>
      <Button variant="outline">Outline action</Button>
      <TopBar view="home" />
      <SorterToolbar mode="grid" />
      <StatusBar zoom={100} setZoom={vi.fn()} />
      <PresenterControls idx={0} total={2} elapsed={0} />
      <InspectorBody labels={{ props: 'Properties' }} tab="props" selection={{
        type: 'rect', gradient: { from: '#112233', to: '#445566', angle: 20 }, shadow: { color: '#112233' },
      }} />
      <PropsPanel selected={{ type: 'text', color: '#112233' }} />
    </>,
    { theme, style: { fontVariationSettings: '"wght" 475' } },
  );
  const controls = [...container.querySelectorAll('button, input, select, textarea')];
  const before = controls.map(visualStyles);
  await user.tab();
  await expectOutlineParity(container, 'editor frame', () => {
    document.activeElement.blur();
    for (const [index, control] of controls.entries()) {
      expect(visualStyles(control), control.getAttribute('aria-label') || control.title || control.textContent).toEqual(before[index]);
    }
    const outlineAction = getByRole('button', { name: 'Outline action' });
    expect(getComputedStyle(outlineAction).fontVariationSettings).toBe('"wght" 475');
    const search = getByRole('textbox', { name: 'Search decks and slides' });
    expect(getComputedStyle(search).backgroundColor).toBe('rgba(0, 0, 0, 0)');
    expect(getComputedStyle(search).borderWidth).toBe('0px');
  });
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

  for (const [label, child] of toolbarMenus) {
    await visit(child, async root => {
      const trigger = root.querySelector('button[aria-haspopup]');
      expect(trigger).toHaveFocus();
      await act(async () => user.keyboard('{Enter}'));
      const panel = await screen.findByRole(label === 'Table size' ? 'grid' : 'menu');
      await expect.poll(() => getComputedStyle(panel).visibility).toBe('visible');
      await expectOutlineParity(root, label);
      await act(async () => user.keyboard('{Escape}'));
    });
  }

  const fixtureSlide = SAMPLE_DECK.slides[0];
  const dataPanels = ['chart', 'list', 'roadmap', 'table'].map(layout =>
    [`Data (${layout})`, 'data', SAMPLE_DECK.slides.find(slide => slide.layout === layout)]);
  const inspectorPanels = [
    ['Design', 'design', fixtureSlide],
    ...dataPanels,
    ['Notes', 'notes', fixtureSlide],
    ['Animate', 'anim', { ...fixtureSlide, builds: [{ type: 'fadeIn' }] }],
  ];
  for (const [label, tab, slide] of inspectorPanels) {
    await visit(
      <InspectorBody labels={{ [tab]: label }} tab={tab} deck={SAMPLE_DECK} slide={slide} onApplyPatch={vi.fn()} />,
      () => expectOutlineParity(screen.getByRole('tabpanel'), `Inspector: ${label}`),
    );
  }

  const decks = [{ id: 'review', name: 'Quarterly review', slides: 1, theme: 'indigo', updatedAt: 0 }];
  for (const mode of ['Grid', 'List']) {
    await visit(<HomeView decks={decks} onRenameDeck={vi.fn()} />, async root => {
      fireEvent.click(screen.getByTitle(`${mode} view`));
      await expectOutlineParity(root, `Home ${mode}`);
      fireEvent.click(screen.getByRole('button', { name: 'Actions: Quarterly review' }));
      await expectOutlineParity(root, `Home ${mode} actions`);
      fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
      await expectOutlineParity(root.querySelector('input.deck-rename'), `Home ${mode} rename`);
    });
  }
  const slide = SAMPLE_DECK.slides[0];
  const sections = [{ id: 'section', name: 'Main', slides: [slide.id] }];
  await visit(<ThumbsPane flat={[slide]} sections={sections} curId={slide.id} renderSlide={() => null}
    onRenameSection={vi.fn()} />, async root => {
    await expectOutlineParity(root, 'Slide rail');
    fireEvent.click(screen.getByRole('button', { name: 'Rename: Main' }));
    await expectOutlineParity(root.querySelector('input.deck-rename'), 'Slide rail rename');
  });

  const sorterDeck = { ...SAMPLE_DECK, sections: [{ id: 'section', name: 'Main', slides: [] }] };
  await visit(<SorterGrid deck={sorterDeck} flat={[]} editable onRenameSection={vi.fn()} />, async root => {
    fireEvent.click(screen.getByRole('button', { name: 'Rename section' }));
    await expectOutlineParity(root.querySelector('input.sorter-rename'), 'Sorter rename');
  });

  await visit(<SettingsView tw={{ theme, accent: 'indigo', density: 'default' }} setTw={vi.fn()} />, async root => {
    for (const label of ['AI & Co-pilot', 'Appearance', 'General', 'Export defaults', 'Shortcuts']) {
      fireEvent.click(screen.getByRole('button', { name: label }));
      if (label === 'Export defaults') {
        const select = screen.getByRole('combobox', { name: 'Default format' });
        expect(getComputedStyle(select).fontFeatureSettings)
          .toBe(getComputedStyle(select.closest('.stagecraft-editor')).fontFeatureSettings);
      }
      await expectOutlineParity(root, `Settings: ${label}`);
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
      await expectOutlineParity(modal ? await screen.findByRole('dialog') : root, label);
    });
  }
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
