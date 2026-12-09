import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { userEvent } from 'vitest/browser';
import {
  disabledRecipes, disabledSurfaceStyles, EDITOR_FONT, frameFocusStyles, MONO_FONT, NATIVE,
  sharedControlStyles, styleRecipes, surfaceStyles,
} from './fixtures/c6c2-control-styles.js';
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
import FloatingInspector from '../packages/react/src/components/editor/inspector/FloatingInspector.jsx';
import InspectorPane from '../packages/react/src/components/editor/inspector/InspectorPane.jsx';
import { Input } from '../packages/react/src/ui/input.jsx';
import { Toggle } from '../packages/react/src/ui/toggle.jsx';
import { ToggleGroup, ToggleGroupItem } from '../packages/react/src/ui/toggle-group.jsx';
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
import {
  expectAccentRing, expectCompoundSelectRing, expectWrapperRing, injectChromeSheets,
  nativeControlStyles, parkPointer, renderChrome, tokenColor,
} from './helpers/chromeCss.js';

const properties = ['appearance', 'backgroundColor', 'backgroundImage', 'boxSizing', 'borderTopColor',
  'borderTopStyle', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth',
  'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontFeatureSettings', 'fontVariationSettings',
  'fontVariant', 'fontStretch', 'fontKerning', 'fontOpticalSizing', 'lineHeight', 'paddingBlock', 'paddingInline', 'cursor', 'color'];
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

const sweepStyles = document.createElement('style');
beforeAll(() => {
  injectChromeSheets();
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

function checkOutline(actual, expected, context) {
  if (expected === 'auto') {
    expect(actual.style, context).toBe('auto');
    expect(parseFloat(actual.width), context).toBeGreaterThan(0);
  } else if (expected === 'none') {
    expect(actual, context).toMatchObject({ style: 'none', width: '0px' });
  } else {
    expect(actual, context).toEqual(expected);
  }
}

const forTheme = (value, theme) => value?.[theme] ?? value;

const FRAME_FONT_VARIATION = '"wght" 475';

function editorFonts(control) {
  const editor = control.closest('.stagecraft-editor');
  const mono = document.createElement('span');
  mono.style.fontFamily = 'var(--f-mono)';
  editor.append(mono);
  try {
    return {
      [EDITOR_FONT]: getComputedStyle(editor).fontFamily,
      [MONO_FONT]: getComputedStyle(mono).fontFamily,
    };
  } finally {
    mono.remove();
  }
}

function controlLabel(control) {
  const fieldLabel = control.closest('.field-row')?.firstElementChild?.textContent.trim();
  const inputPrefix = control.closest('.input-group')?.querySelector('.ico')?.textContent.trim();
  return control.getAttribute('aria-label') || control.title || control.placeholder ||
    control.textContent.trim() || [fieldLabel, inputPrefix].filter(Boolean).join(' ') || control.value || control.tagName;
}

function expectVisualStyles(control, actual, overrides, { fonts, theme, frame, context }) {
  const expected = { ...sharedControlStyles, ...overrides };
  if (frame) expected.fontVariationSettings = FRAME_FONT_VARIATION;
  const nativeProperties = Object.keys(expected).filter(key => expected[key] === NATIVE);
  const native = nativeControlStyles(control, nativeProperties);
  for (const [name, value] of Object.entries(expected)) {
    if (value === NATIVE) {
      expected[name] = native[name];
    } else if (value === EDITOR_FONT || value === MONO_FONT) {
      expected[name] = fonts[value];
    } else {
      expected[name] = forTheme(value, theme);
    }
  }
  expect(actual, context).toEqual(expected);
}

function checkControls(root, surface, { theme, resting = false }) {
  const candidates = root.matches('input') ? [root] : [...root.querySelectorAll('button, input, select, textarea, [role="radio"][tabindex]')];
  const visible = candidates.filter(control => !control.matches('input[type="hidden"]') &&
    control.getClientRects().length && getComputedStyle(control).visibility === 'visible');
  const enabled = visible.filter(control => !control.matches(':disabled'));
  const recipes = surfaceStyles[surface];
  expect(enabled, surface).toHaveLength(recipes.length);

  const fonts = editorFonts(enabled[0]);
  const frame = surface === 'editor frame';
  if (resting) document.activeElement.blur();
  if (resting || !frame) {
    const disabled = visible.filter(control => control.matches(':disabled'));
    const expectedDisabled = disabledSurfaceStyles[surface] ?? [];
    expect(disabled.map(controlLabel), `${surface} disabled controls`).toEqual(expectedDisabled.map(([label]) => label));
    for (const [index, control] of disabled.entries()) {
      const [label, recipe] = expectedDisabled[index];
      expectVisualStyles(control, visualStyles(control), disabledRecipes[recipe], {
        fonts, theme, frame, context: `${surface} / disabled ${label}`,
      });
    }
  }

  for (const [index, control] of enabled.entries()) {
    const context = `${surface} / ${controlLabel(control)}`;
    const recipe = recipes[index];
    const focusStyles = frame && !resting ? frameFocusStyles[recipe] : {};
    const { outline: expectedRing, wrapper: expectedWrapper = null, compoundSelect, ...overrides } = {
      ...styleRecipes[recipe], ...focusStyles,
    };
    const actual = resting ? { visual: visualStyles(control) } : keyboardStyles(control, context);
    expectVisualStyles(control, actual.visual, overrides, { fonts, theme, frame, context });
    if (resting) continue;
    if (compoundSelect) {
      expectCompoundSelectRing(control);
    } else {
      checkOutline(actual.outline, forTheme(expectedRing, theme), context);
      checkOutline(actual.wrapper, forTheme(expectedWrapper, theme), `${context} wrapper`);
    }
  }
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

describe('Editor chrome style sweep', () => {
  it.each(['light', 'dark'])('keeps the swept editor frame styles and rings in %s', async theme => {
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
      { theme, style: { fontVariationSettings: FRAME_FONT_VARIATION } },
    );
    checkControls(container, 'editor frame', { theme, resting: true });
    await user.tab();
    checkControls(container, 'editor frame', { theme });
    const search = getByRole('textbox', { name: 'Search decks and slides' });
    expect(getComputedStyle(search).backgroundColor).toBe('rgba(0, 0, 0, 0)');
    expect(getComputedStyle(search).borderWidth).toBe('0px');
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

  it.each(['light', 'dark'])('pins styles and keyboard outlines on popovers and the remaining swept surfaces in %s', async theme => {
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
        checkControls(root, label, { theme });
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
        () => checkControls(screen.getByRole('tabpanel'), `Inspector: ${label}`, { theme }),
      );
    }

    const decks = [{ id: 'review', name: 'Quarterly review', slides: 1, theme: 'indigo', updatedAt: 0 }];
    for (const mode of ['Grid', 'List']) {
      await visit(<HomeView decks={decks} onRenameDeck={vi.fn()} />, async root => {
        fireEvent.click(screen.getByTitle(`${mode} view`));
        checkControls(root, `Home ${mode}`, { theme });
        fireEvent.click(screen.getByRole('button', { name: 'Actions: Quarterly review' }));
        checkControls(root, `Home ${mode} actions`, { theme });
        fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
        checkControls(root.querySelector('input.deck-rename'), `Home ${mode} rename`, { theme });
      });
    }
    const slide = SAMPLE_DECK.slides[0];
    const sections = [{ id: 'section', name: 'Main', slides: [slide.id] }];
    await visit(<ThumbsPane flat={[slide]} sections={sections} curId={slide.id} renderSlide={() => null}
      onRenameSection={vi.fn()} />, async root => {
      checkControls(root, 'Slide rail', { theme });
      fireEvent.click(screen.getByRole('button', { name: 'Rename: Main' }));
      checkControls(root.querySelector('input.deck-rename'), 'Slide rail rename', { theme });
    });

    const sorterDeck = { ...SAMPLE_DECK, sections: [{ id: 'section', name: 'Main', slides: [] }] };
    await visit(<SorterGrid deck={sorterDeck} flat={[]} editable onRenameSection={vi.fn()} />, async root => {
      fireEvent.click(screen.getByRole('button', { name: 'Rename section' }));
      checkControls(root.querySelector('input.sorter-rename'), 'Sorter rename', { theme });
    });

    await visit(<SettingsView tw={{ theme, accent: 'indigo', density: 'default' }} setTw={vi.fn()} />, async root => {
      for (const label of ['AI & Co-pilot', 'Appearance', 'General', 'Export defaults', 'Shortcuts']) {
        fireEvent.click(screen.getByRole('button', { name: label }));
        if (label === 'Export defaults') {
          const select = screen.getByRole('combobox', { name: 'Default format' });
          expect(getComputedStyle(select).fontFeatureSettings)
            .toBe(getComputedStyle(select.closest('.stagecraft-editor')).fontFeatureSettings);
        }
        checkControls(root, `Settings: ${label}`, { theme });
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
        checkControls(modal ? await screen.findByRole('dialog') : root, label, { theme });
      });
    }
  });

  it.each([
    ['docked', InspectorPane, '-2px'],
    ['floating', FloatingInspector, '2px'],
  ])('keeps the keyboard outline visible on %s tabs', async (_layout, Inspector, offset) => {
    await parkPointer();
    const { getByRole } = renderChrome(<Inspector tab="design" deck={SAMPLE_DECK} />);
    await userEvent.tab();
    const tab = getByRole('tab', { name: 'Design' });
    expect(tab).toHaveFocus();
    expectAccentRing(tab, offset);
  });

  it('keeps native pointer focus on the inspector checkbox and a single ring on the Co-pilot field', async () => {
    await parkPointer();
    const { getByRole, getByPlaceholderText } = renderChrome(<>
      <PropsPanel selected={{ type: 'rect', gradient: { from: '#112233', to: '#445566', angle: 20 } }} setSelected={vi.fn()} />
      <DefaultAIDrawer slideNum={1} />
    </>);
    const checkbox = getByRole('checkbox', { name: /Gradient/ });
    await userEvent.click(checkbox);
    expect(checkbox).toHaveFocus();
    expect(checkbox.matches(':focus-visible')).toBe(false);
    checkOutline(outlineOf(checkbox), 'none', 'Gradient pointer focus');

    const input = getByPlaceholderText(/Ask Co-pilot/);
    await userEvent.click(input);
    expect(input).toHaveFocus();
    checkOutline(outlineOf(input), 'none', 'Co-pilot pointer focus');
    expectWrapperRing(input.closest('.input-group'));
  });

  it('shows no ring on a clicked Settings slider and the accent ring on a clicked inspector textarea', async () => {
    await parkPointer();
    const { container } = renderChrome(<>
      <SettingsView tw={{ theme: 'light', accent: 'indigo', density: 'default' }} setTw={vi.fn()} />
      <PropsPanel selected={{ type: 'text', content: 'Release plan' }} setSelected={vi.fn()} />
    </>);
    const slider = container.querySelector('input[type="range"]');
    await userEvent.click(slider);
    expect(slider).toHaveFocus();
    expect(slider.matches(':focus-visible')).toBe(false);
    checkOutline(outlineOf(slider), 'none', 'Settings slider pointer focus');

    // A text field matches :focus-visible however it was focused, so a click shows the same ring as Tab.
    const textarea = container.querySelector('textarea.inspector-textarea');
    await userEvent.click(textarea);
    expect(textarea).toHaveFocus();
    expectAccentRing(textarea);

  });

  it('rings the Settings Test connection button on keyboard focus', async () => {
    await parkPointer();
    const { getByRole } = renderChrome(
      <SettingsView tw={{ theme: 'light', accent: 'indigo', density: 'default' }} setTw={vi.fn()} />,
    );
    const test = getByRole('button', { name: 'Test connection' });
    await userEvent.keyboard('{Shift}');
    act(() => test.focus());
    expect(test).toHaveFocus();
    expectAccentRing(test);
  });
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

it('keeps Input, Toggle, ToggleGroupItem and IconButton defaults in a standalone presentation', () => {
  const { getByRole } = render(
    <section className="stagecraft-presentation">
      <Input aria-label="Plain input" />
      <Toggle aria-label="Plain toggle" />
      <ToggleGroup type="single">
        <ToggleGroupItem aria-label="Plain item" value="item" />
      </ToggleGroup>
      <IconButton name="plus" title="Plain icon" />
    </section>,
  );
  const input = getByRole('textbox', { name: 'Plain input' });
  expect(visualStyles(input)).toMatchObject({
    ...nativeControlStyles(input, ['appearance', 'paddingBlock']), borderTopWidth: '1px', paddingInline: '8px',
  });
  for (const [role, name] of [['button', 'Plain toggle'], ['radio', 'Plain item'], ['button', 'Plain icon']]) {
    const button = getByRole(role, { name });
    expect(visualStyles(button), name).toMatchObject(nativeControlStyles(button, ['appearance', 'cursor']));
  }
});

it.each([
  ['Toggle', <Toggle aria-label="Control" />, 'button', '0px'],
  ['ToggleGroupItem', <ToggleGroup type="single"><ToggleGroupItem aria-label="Control" value="item" /></ToggleGroup>, 'radio', '0px'],
  ['Input', <Input aria-label="Control" />, 'textbox', '1px'],
])('restores editor defaults and keyboard focus on a bare %s', async (_name, child, role, borderTopWidth) => {
  await parkPointer();
  const { getByRole } = renderChrome(child, { style: { fontFamily: 'Georgia, serif' } });
  const control = getByRole(role, { name: 'Control' });
  const editor = control.closest('.stagecraft-editor');
  expect(visualStyles(control)).toMatchObject({
    borderTopWidth,
    backgroundColor: role === 'textbox' ? tokenColor(control, '--sc-background') : 'rgba(0, 0, 0, 0)',
    fontFamily: getComputedStyle(editor).fontFamily,
  });

  await userEvent.keyboard('{Shift}');
  control.focus();
  expect(control).toHaveFocus();
  expectAccentRing(control);
});
