// Portalled UI must belong to *its* editor (Codex's PR-6 review, P2).
//
// ScopedPortal used to take theme/density from the first `.stagecraft-editor` on the page. With two editors
// mounted — a source editor next to a deck, a presentation next to its editor — a dialog or tooltip could
// inherit the other editor's look, and the owning editor's inline accent tokens were dropped entirely.
// These cases mount two editors with distinct themes and accents and read each portal back.
import { useEffect, useRef, useState } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

import mainCss from '../packages/react/src/styles/main.css?raw';
import uiCss from '../packages/react/src/styles/ui.css?raw';
import { Dialog, DialogContent, DialogTitle } from '../packages/react/src/ui/dialog.jsx';
import { EditorScopeProvider } from '../packages/react/src/ui/scope.jsx';
import { accentTokens } from '../packages/react/src/lib/accentTokens.js';

beforeAll(() => {
  for (const text of [uiCss, mainCss]) {
    const style = document.createElement('style');
    style.textContent = text;
    document.head.append(style);
  }
});
afterEach(cleanup);

// The same shape the real roots use: one element carrying the scope class, the theme/density attributes and
// the accent as inline custom properties, publishing itself to the portal context.
function Editor({ theme, accent, title }) {
  const ref = useRef(null);
  const hostRef = useRef(null);
  const [node, setNode] = useState(null);
  const [host, setHost] = useState(null);
  useEffect(() => { setNode(ref.current); setHost(hostRef.current); }, []);
  return (
    <EditorScopeProvider node={node} host={host}>
      <div ref={ref} className="stagecraft-editor" data-theme={theme} data-density="default" style={accentTokens(accent, theme)}>
        <Dialog open>
          <DialogContent>
            <DialogTitle>{title}</DialogTitle>
          </DialogContent>
        </Dialog>
        <div ref={hostRef} data-host-theme={theme} />
      </div>
    </EditorScopeProvider>
  );
}

const scopeOf = dialog => {
  let node = dialog;
  while (node && !node.classList?.contains('stagecraft-editor') && !node.classList?.contains('stagecraft-presentation')) node = node.parentElement;
  return node;
};

describe('portalled UI belongs to its own editor', () => {
  it('carries each editor’s theme, density and accent into its own dialog', async () => {
    const { container } = render(
      <>
        <Editor theme="light" accent="indigo" title="Light dialog" />
        <Editor theme="dark" accent="emerald" title="Dark dialog" />
      </>,
    );
    expect(container.querySelectorAll('.stagecraft-editor')).toHaveLength(2);

    const light = screen.getByText('Light dialog').closest('[role="dialog"]');
    const dark = screen.getByText('Dark dialog').closest('[role="dialog"]');
    const lightScope = scopeOf(light);
    const darkScope = scopeOf(dark);

    expect(lightScope).toBeTruthy();
    expect(darkScope).toBeTruthy();
    expect(lightScope).not.toBe(darkScope);

    // The first editor on the page is the light one — the old global lookup would have given the dark
    // dialog the light editor's theme and accent.
    // Each portal renders into the host of its own root, so the theme is inherited live.
    expect(light.closest('[data-host-theme]')?.getAttribute('data-host-theme')).toBe('light');
    await waitFor(() => expect(dark.closest('[data-host-theme]')?.getAttribute('data-host-theme')).toBe('dark'));
    expect(lightScope.getAttribute('data-theme')).toBe('light');
    expect(darkScope.getAttribute('data-theme')).toBe('dark');
    expect(darkScope.getAttribute('data-density')).toBe('default');

    // Accent tokens are inline on the owning root, so the portal has to carry them too.
    const lightAccent = accentTokens('indigo', 'light')['--accent'];
    const darkAccent = accentTokens('emerald', 'dark')['--accent'];
    expect(getComputedStyle(lightScope).getPropertyValue('--accent').trim()).toBe(lightAccent);
    expect(getComputedStyle(darkScope).getPropertyValue('--accent').trim()).toBe(darkAccent);
    expect(getComputedStyle(darkScope).getPropertyValue('--sc-primary').trim()).toBe(darkAccent);
    expect(getComputedStyle(darkScope).getPropertyValue('--accent-2').trim())
      .toBe(accentTokens('emerald', 'dark')['--accent-2']);
  });
});

// R1: after a presentation the shell must still own a *live* portal host. The presenting branch renders a
// different root, and a one-shot effect left the host pointing at a detached node — every dialog opened after
// Present→exit portalled into nothing while Radix still blocked the page.
describe('portal host survives a presentation round trip', () => {
  it('re-attaches the host when the shell root is swapped', async () => {
    const Shell = () => {
      const [presenting, setPresenting] = useState(false);
      const [host, setHost] = useState(null);
      return (
        <EditorScopeProvider host={host}>
          <div className="stagecraft-editor" data-theme="light">
            {presenting && <span>presenting</span>}
            <Dialog open>
              <DialogContent>
                <DialogTitle>Export</DialogTitle>
                {/* Inside the dialog: a modal marks the rest of the page `aria-hidden`, so a sibling button
                    is not reachable while it is open. */}
                <button type="button" onClick={() => setPresenting(value => !value)}>Present</button>
              </DialogContent>
            </Dialog>
            <div ref={setHost} data-stagecraft-portal-host="" />
          </div>
        </EditorScopeProvider>
      );
    };

    render(<Shell />);
    await waitFor(() => expect(document.querySelector('[role="dialog"]').closest('[data-stagecraft-portal-host]')).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: 'Present' }));
    await waitFor(() => expect(screen.getByText('presenting')).toBeTruthy());
    expect(screen.getByText('presenting')).toBeTruthy();
    // The host element was re-created with the swapped root; the dialog must be inside the live one.
    await waitFor(() => expect(document.querySelector('[role="dialog"]').closest('[data-stagecraft-portal-host]')).toBeTruthy());
    expect(document.body.contains(document.querySelector('[role="dialog"]'))).toBe(true);
  });
});
