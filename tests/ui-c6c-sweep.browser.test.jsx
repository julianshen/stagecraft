import { beforeAll, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { userEvent } from 'vitest/browser';
import PresenterControls from '../apps/playground/src/components/presenter/PresenterControls.jsx';
import SorterToolbar from '../apps/playground/src/components/sorter/SorterToolbar.jsx';
import TopBar from '../apps/playground/src/components/TopBar.jsx';
import StatusBar from '../packages/react/src/components/editor/StatusBar.jsx';
import InspectorBody from '../packages/react/src/components/editor/inspector/InspectorBody.jsx';
import PropsPanel from '../packages/react/src/components/editor/inspector/PropsPanel.jsx';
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
beforeAll(() => { legacySheet = injectChromeSheets(); });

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
    await user.tab();
    await user.tab();
    expect(live).toHaveFocus();
    await expect.poll(() => getComputedStyle(live).outlineColor).toBe(tokenColor(live, '--accent'));
    expectAccentRing(live);
    await user.tab();
    expect(upcoming).toHaveFocus();
    await user.hover(upcoming);
    expect(getComputedStyle(upcoming).backgroundColor).toBe('rgba(0, 0, 0, 0)');
  } finally {
    legacySheet.replaceChildren(original);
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
