// Host-page isolation for the shipped UI stylesheet (UI-SHADCN §2.2).
//
// The contract: a consumer's page must look exactly the same with our CSS loaded. Tailwind v4 has no
// utility prefix, so this is guaranteed by the scope pass (every selector lives under
// `.stagecraft-editor`/`.stagecraft-presentation`) plus the absence of preflight. This test proves it
// against a deliberately hostile host page, using the *generated* artefact — not the Tailwind input.
import { beforeAll, describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';

import uiCss from '../packages/react/src/styles/ui.css?raw';
import { Button } from '../packages/react/src/ui/button.jsx';
import { ScrollArea } from '../packages/react/src/ui/scroll-area.jsx';

const HOST_CSS = `
  *, *::before, *::after { box-sizing: content-box; }
  button { background-color: rgb(1, 2, 3); color: rgb(4, 5, 6); padding: 0; border: 0; font: inherit; }
  .flex { display: block; }
  .bg-primary { background-color: rgb(7, 8, 9); }
  :root { --radius: 0px; --bg: rgb(10, 11, 12); }
`;

beforeAll(() => {
  for (const [id, text] of [['host', HOST_CSS], ['ui', uiCss]]) {
    const style = document.createElement('style');
    style.dataset.testid = `style-${id}`;
    style.textContent = text;
    document.head.append(style);
  }
});

const styleOf = element => getComputedStyle(element);

describe('host page isolation', () => {
  it('leaves host elements exactly as the host styled them', () => {
    const { container } = render(
      <>
        <button data-testid="host-button" className="flex">Host</button>
        <div data-testid="host-div" className="bg-primary">Host surface</div>
      </>,
    );
    const button = container.querySelector('[data-testid="host-button"]');
    // Host rules win over nothing of ours: our utilities are scoped away from this element.
    expect(styleOf(button).backgroundColor).toBe('rgb(1, 2, 3)');
    expect(styleOf(button).display).toBe('block');
    expect(styleOf(container.querySelector('[data-testid="host-div"]')).backgroundColor).toBe('rgb(7, 8, 9)');
    // No preflight: the host's own box model stands.
    expect(styleOf(button).boxSizing).toBe('content-box');
  });

  it('styles our components inside the editor root', () => {
    const { container } = render(
      <div className="stagecraft-editor">
        <Button data-testid="ui-button">Stagecraft</Button>
      </div>,
    );
    const button = container.querySelector('[data-testid="ui-button"]');
    expect(styleOf(button).display).toBe('inline-flex');
    expect(styleOf(button).alignItems).toBe('center');
    // Height comes from the density token (26px default), not a Tailwind default.
    expect(styleOf(button).height).toBe('26px');
    // The radius alias is live: the host's hostile `--radius: 0px` flows through our token, which is
    // exactly the intended behaviour (a consumer can retheme us by setting the Stagecraft tokens).
    // Concrete value: this host overrides `--radius` to 0px, and the button obeys it — a button that
    // ignored the token would be 4px here. (The assertion this replaced resolved to '0px' on both
    // branches, so it could never fail.)
    expect(styleOf(button).borderTopLeftRadius).toBe('0px');
  });

  it('renders a scrollable viewport inside the editor root, where layout exists', () => {
    const { container } = render(
      <div className="stagecraft-editor">
        <ScrollArea style={{ height: 80, width: 120 }}>
          <div style={{ height: 400 }}>Tall content</div>
        </ScrollArea>
      </div>,
    );
    // The primitive is wired: the viewport really overflows (scrollbars are Radix's business).
    const viewport = container.querySelector('[data-radix-scroll-area-viewport]');
    expect(viewport).toBeTruthy();
    expect(viewport.scrollHeight).toBeGreaterThan(viewport.clientHeight);
  });

  it('adds no global custom properties to the document', () => {
    const rootStyle = styleOf(document.documentElement);
    for (const name of ['--sc-background', '--sc-ring', '--color-background', '--spacing']) {
      expect(rootStyle.getPropertyValue(name), `${name} must not be set on :root`).toBe('');
    }
  });
});
