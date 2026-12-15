// MOBILE M0: an editor takes its size class from its own box, in a real browser with real layout. These are the
// narrow-root fixtures the later layout work is tested on: a narrow editor on a wide page, two editors of
// different sizes, and a narrow editor inside a wide shell.
import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import App from '../apps/playground/src/App.jsx';
import { StagecraftEditor } from '../packages/react/src/StagecraftEditor.jsx';
import { LayoutSizeProvider, useLayoutSize, useLayoutSizeRoot } from '../packages/react/src/ui/layoutSize.jsx';
import { injectChromeSheets } from './helpers/chromeCss.js';
import { DESKTOP_PAGE, useDesktopPage } from './helpers/desktopPage.js';
import slidesCss from '../packages/react/src/styles/slides.css?raw';

beforeAll(() => injectChromeSheets(slidesCss));
afterEach(() => { cleanup(); localStorage.removeItem('stagecraft.view'); vi.unstubAllGlobals(); });

const slide = (id) => ({ id, layout: 'text', title: `Slide ${id}`, body: 'Body' });
const deck = { theme: 'indigo', title: 'Deck', sections: [{ id: 'sec', name: 'Main', slides: ['one', 'two'] }], slides: ['one', 'two'].map(slide) };
const Probe = ({ name }) => { const layout = useLayoutSize(); return <output data-testid={name}>{`${layout.size}${layout.short ? ' short' : ''}`}</output>; };
const Host = ({ name, width, height = 700, left = 0, children }) => (
  <div data-testid={name} style={{ position: 'fixed', left, top: 0, width, height }}>{children}</div>
);
const editorIn = (name, probe) => (
  <StagecraftEditor defaultDeck={deck} style={{ height: '100%' }} slots={{ belowCanvas: <Probe name={probe ?? `${name}-probe`} /> }} />
);
const rootIn = (name) => screen.getByTestId(name).querySelector('.stagecraft-editor');
const sizeOf = (node) => node.getAttribute('data-sc-layout-size');

describe('on a desktop-sized page', () => {
  useDesktopPage();

  it('calls a narrow editor compact although the page is wide', () => {
    render(<Host name="phone" width={390}>{editorIn('phone')}</Host>);
    expect(window.innerWidth).toBe(DESKTOP_PAGE.width);
    expect(sizeOf(rootIn('phone'))).toBe('compact');
    expect(screen.getByTestId('phone-probe')).toHaveTextContent('compact');
  });

  it('gives two editors side by side their own classes', () => {
    render(
      <>
        <Host name="narrow" width={390}>{editorIn('narrow')}</Host>
        <Host name="tablet" width={800} left={400}>{editorIn('tablet')}</Host>
      </>
    );
    expect(sizeOf(rootIn('narrow'))).toBe('compact');
    expect(sizeOf(rootIn('tablet'))).toBe('medium');
    expect(screen.getByTestId('narrow-probe')).toHaveTextContent('compact');
    expect(screen.getByTestId('tablet-probe')).toHaveTextContent('medium');
  });

  it('keeps a wide shell wide around the narrow editor inside it', () => {
    function Shell() {
      const root = useLayoutSizeRoot();
      return (
        <LayoutSizeProvider layout={root.layout}>
          <div ref={root.ref} data-testid="shell" {...root.attrs} style={{ position: 'fixed', inset: 0 }}>
            <Probe name="shell-probe" />
            <Host name="inner" width={390}>{editorIn('inner')}</Host>
          </div>
        </LayoutSizeProvider>
      );
    }
    render(<Shell />);
    expect(sizeOf(screen.getByTestId('shell'))).toBe('wide');
    expect(screen.getByTestId('shell-probe')).toHaveTextContent('wide');
    expect(sizeOf(rootIn('inner'))).toBe('compact');
    expect(screen.getByTestId('inner-probe')).toHaveTextContent('compact');
  });

  it('switches class at 640 and 1024 px, and for a short landscape box, without mounting the editor again', async () => {
    const view = render(<Host name="host" width={639}>{editorIn('host')}</Host>);
    const root = rootIn('host');
    const canvas = root.querySelector('.canvas-area');
    await userEvent.setup().click(view.container.querySelector('button.thumb[data-sid="two"]'));
    const at = async (width, height, size, short) => {
      view.rerender(<Host name="host" width={width} height={height}>{editorIn('host')}</Host>);
      await waitFor(() => expect([sizeOf(root), root.hasAttribute('data-sc-layout-short')]).toEqual([size, short]));
    };
    expect(sizeOf(root)).toBe('compact');
    await at(640, 700, 'medium', false);
    await at(1023, 700, 'medium', false);
    await at(1024, 700, 'wide', false);
    await at(844, 390, 'medium', true);
    await at(390, 844, 'compact', false);
    expect(rootIn('host')).toBe(root);
    expect(root.querySelector('.canvas-area')).toBe(canvas);
    expect(view.container.querySelector('button.thumb[data-sid="two"]')).toHaveAttribute('aria-current', 'true');
  });

  it('reads the room inside the box, to a fraction of a pixel', async () => {
    const view = render(<Host name="host" width={639.75} height={479.75}>{editorIn('host')}</Host>);
    const root = rootIn('host');
    expect([sizeOf(root), root.hasAttribute('data-sc-layout-short')]).toEqual(['compact', true]);
    view.rerender(<Host name="host" width={1023.75} height={700}>{editorIn('host')}</Host>);
    await waitFor(() => expect(sizeOf(root)).toBe('medium'));
  });

  it('follows the room left inside a fixed box when its border takes some of it', async () => {
    const editor = (border) => (
      <Host name="host" width={650}>
        <StagecraftEditor defaultDeck={deck} style={{ height: '100%', boxSizing: 'border-box', border: `${border}px solid transparent` }} />
      </Host>
    );
    const view = render(editor(0));
    const root = rootIn('host');
    expect(sizeOf(root)).toBe('medium');
    view.rerender(editor(10));
    await waitFor(() => expect(sizeOf(root)).toBe('compact'));
    expect(root.offsetWidth).toBe(650);
  });

  it('is not misled by a scaled ancestor: a transform gives no room', () => {
    render(
      <div style={{ transform: 'scale(2)', transformOrigin: '0 0' }}>
        <div data-testid="scaled" style={{ width: 390, height: 700 }}>{editorIn('scaled')}</div>
      </div>
    );
    expect(sizeOf(rootIn('scaled'))).toBe('compact');
  });

  it('leaves the editor where it was: the size class adds no layout of its own', () => {
    const boxes = (name) => [...rootIn(name).querySelectorAll('.toolbar, .thumbs, .canvas-area, .statusbar')].map((node) => {
      const box = node.getBoundingClientRect();
      return [node.className, box.left, box.top, box.width, box.height];
    });
    render(<Host name="wide" width={1280}>{editorIn('wide')}</Host>);
    const measured = boxes('wide');
    expect(measured.length).toBeGreaterThanOrEqual(3);
    const root = rootIn('wide');
    for (const name of ['data-sc-layout-size', 'data-sc-layout-short']) root.removeAttribute(name);
    expect(boxes('wide')).toEqual(measured);
  });
});

describe('the playground shell on the phone-sized harness page', () => {
  it('reads compact, while presenting and after it', async () => {
    const user = userEvent.setup();
    localStorage.setItem('stagecraft.view', 'editor');
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      const path = String(url).split('?')[0];
      if (path === '/api/decks') return { ok: true, json: async () => [] };
      if (path === '/api/deck/state') return { ok: true, json: async () => ({ deck: null, rev: 0 }) };
      return { ok: true, json: async () => ({ rev: 1 }) };
    }));
    const { container } = render(<App />);
    const shell = () => container.querySelector('.app.stagecraft-editor');
    expect(window.innerWidth).toBeLessThan(640);
    await waitFor(() => expect(sizeOf(shell())).toBe('compact'));
    await waitFor(() => expect(shell().querySelector('.canvas-area')).not.toBeNull());

    await user.click(await screen.findByRole('button', { name: /^Present/ }));
    await waitFor(() => expect(shell().querySelector('.canvas-area')).toBeNull());
    expect(sizeOf(shell())).toBe('compact');

    await user.keyboard('{Escape}');
    await waitFor(() => expect(shell().querySelector('.canvas-area')).not.toBeNull());
    expect(sizeOf(shell())).toBe('compact');
  });
});
