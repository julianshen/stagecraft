import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { LayoutSizeProvider, WIDE_LAYOUT, layoutSizeFor, useLayoutSize, useLayoutSizeRoot } from './layoutSize.jsx';
import { StagecraftEditor } from '../StagecraftEditor.jsx';

const sizes = new WeakMap();
const observers = new Set();
// `mounted` sizes a node by its test id before it exists, for what the very first measurement reads.
let mounted = {};
const boxOf = (node) => sizes.get(node) ?? mounted[node.dataset.testid] ?? [0, 0];
function stubBoxes() {
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function width() { return boxOf(this)[0]; });
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function height() { return boxOf(this)[1]; });
}
function stubObserver() {
  vi.stubGlobal('ResizeObserver', class {
    constructor(notify) { this.notify = notify; this.nodes = new Set(); observers.add(this); }
    observe(node) { this.nodes.add(node); }
    disconnect() { this.nodes.clear(); observers.delete(this); }
  });
}
function resize(node, width, height) {
  sizes.set(node, [width, height]);
  act(() => { for (const observer of observers) if (observer.nodes.has(node)) observer.notify([]); });
}
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); observers.clear(); mounted = {}; });

describe('layoutSizeFor', () => {
  it.each([
    [360, 640, 'compact', false],
    [639, 800, 'compact', false],
    [640, 800, 'medium', false],
    [1023, 768, 'medium', false],
    [1024, 768, 'wide', false],
    [1512, 945, 'wide', false],
    [844, 390, 'medium', true],
    [640, 360, 'medium', true],
    [390, 479, 'compact', true],
    [390, 480, 'compact', false],
    [1024, 300, 'wide', false],
  ])('%i × %i is %s (short: %s)', (width, height, size, short) => {
    expect(layoutSizeFor(width, height)).toEqual({ size, short });
  });

  it('returns the same object for the same class, so a resize inside a class changes nothing', () => {
    expect(layoutSizeFor(400, 700)).toBe(layoutSizeFor(500, 900));
    expect(layoutSizeFor(1400, 900)).toBe(WIDE_LAYOUT);
  });

  it.each([[0, 0], [0, 600], [NaN, 600], [undefined, undefined]])('keeps the class it had when the box cannot be measured (%s × %s)', (width, height) => {
    expect(layoutSizeFor(width, height)).toBe(WIDE_LAYOUT);
    const compact = layoutSizeFor(390, 800);
    expect(layoutSizeFor(width, height, compact)).toBe(compact);
  });

  it('does not call a box short when only its height cannot be measured', () => {
    expect(layoutSizeFor(390, 0)).toEqual({ size: 'compact', short: false });
  });
});

// Counted in the consumer: what a resize inside a class must not do is render the editor under the shell.
let renders = 0;
function Probe({ name = 'probe' }) {
  const layout = useLayoutSize();
  renders += 1;
  return <output data-testid={name}>{`${layout.size}${layout.short ? ' short' : ''}`}</output>;
}
function Shell({ name, children }) {
  const root = useLayoutSizeRoot();
  return (
    <LayoutSizeProvider layout={root.layout}>
      <div ref={root.ref} data-testid={name} {...root.attrs}>{children}</div>
    </LayoutSizeProvider>
  );
}

describe('useLayoutSizeRoot', () => {
  it('reads wide where nothing can be measured, and says so on the root', () => {
    render(<Shell name="shell"><Probe /></Shell>);
    expect(screen.getByTestId('probe')).toHaveTextContent('wide');
    expect(screen.getByTestId('shell')).toHaveAttribute('data-sc-layout-size', 'wide');
    expect(screen.getByTestId('shell')).not.toHaveAttribute('data-sc-layout-short');
  });

  it('takes its class from its own box, not the window, on the first committed frame', () => {
    stubBoxes();
    stubObserver();
    mounted = { shell: [390, 844] };
    const seen = [];
    const Spy = () => { seen.push(useLayoutSize().size); return null; };
    render(<Shell name="shell"><Spy /><Probe /></Shell>);
    expect(screen.getByTestId('shell')).toHaveAttribute('data-sc-layout-size', 'compact');
    expect(screen.getByTestId('probe')).toHaveTextContent('compact');
    expect(seen).toEqual(['wide', 'compact']);
  });

  it('follows its box across the thresholds and renders what is inside only when the class changes', () => {
    stubBoxes();
    stubObserver();
    render(<Shell name="shell"><Probe /></Shell>);
    const shell = screen.getByTestId('shell');
    resize(shell, 639, 800);
    expect(shell).toHaveAttribute('data-sc-layout-size', 'compact');
    const before = renders;
    resize(shell, 500, 700);
    resize(shell, 360, 640);
    expect(renders).toBe(before);
    resize(shell, 640, 800);
    expect(shell).toHaveAttribute('data-sc-layout-size', 'medium');
    resize(shell, 844, 390);
    expect(shell).toHaveAttribute('data-sc-layout-short', '');
    expect(screen.getByTestId('probe')).toHaveTextContent('medium short');
    resize(shell, 1024, 390);
    expect(shell).toHaveAttribute('data-sc-layout-size', 'wide');
    expect(shell).not.toHaveAttribute('data-sc-layout-short');
  });

  it('keeps its class while the host is hidden', () => {
    stubBoxes();
    stubObserver();
    render(<Shell name="shell"><Probe /></Shell>);
    const shell = screen.getByTestId('shell');
    resize(shell, 390, 844);
    resize(shell, 0, 0);
    expect(shell).toHaveAttribute('data-sc-layout-size', 'compact');
  });

  it('follows window resizes where there is no ResizeObserver, and stops when unmounted', () => {
    stubBoxes();
    vi.stubGlobal('ResizeObserver', undefined);
    const view = render(<Shell name="shell"><Probe /></Shell>);
    const shell = screen.getByTestId('shell');
    sizes.set(shell, [700, 900]);
    act(() => { window.dispatchEvent(new Event('resize')); });
    expect(shell).toHaveAttribute('data-sc-layout-size', 'medium');
    const removed = vi.spyOn(window, 'removeEventListener');
    view.unmount();
    expect(removed).toHaveBeenCalledWith('resize', expect.any(Function));
  });

  it('stops observing when unmounted', () => {
    stubObserver();
    const view = render(<Shell name="shell" />);
    expect(observers.size).toBe(1);
    view.unmount();
    expect(observers.size).toBe(0);
  });

  it('moves to the new root when the shell renders a different element', () => {
    stubBoxes();
    stubObserver();
    function Swapping({ presenting }) {
      const root = useLayoutSizeRoot();
      return presenting
        ? <section ref={root.ref} data-testid="presenting" {...root.attrs} />
        : <div ref={root.ref} data-testid="editing" {...root.attrs} />;
    }
    const view = render(<Swapping presenting={false} />);
    resize(screen.getByTestId('editing'), 390, 844);
    view.rerender(<Swapping presenting />);
    expect(screen.getByTestId('presenting')).toHaveAttribute('data-sc-layout-size', 'compact');
    resize(screen.getByTestId('presenting'), 844, 390);
    expect(screen.getByTestId('presenting')).toHaveAttribute('data-sc-layout-size', 'medium');
    view.rerender(<Swapping presenting={false} />);
    expect(screen.getByTestId('editing')).toHaveAttribute('data-sc-layout-size', 'medium');
    expect(observers.size).toBe(1);
  });

  it('gives each shell its own class, also when one is inside the other', () => {
    stubBoxes();
    stubObserver();
    render(
      <Shell name="app">
        <Probe name="app-probe" />
        <Shell name="editor"><Probe name="editor-probe" /></Shell>
      </Shell>
    );
    resize(screen.getByTestId('app'), 1440, 900);
    resize(screen.getByTestId('editor'), 390, 700);
    expect(screen.getByTestId('app-probe')).toHaveTextContent('wide');
    expect(screen.getByTestId('editor-probe')).toHaveTextContent('compact');
  });
});

describe('useLayoutSize', () => {
  it('is wide without a provider', () => {
    render(<Probe />);
    expect(screen.getByTestId('probe')).toHaveTextContent('wide');
  });
});

describe('StagecraftEditor', () => {
  const deck = { theme: 'indigo', title: 'Deck', sections: [{ id: 's', name: 'Main', slides: ['one'] }], slides: [{ id: 'one', layout: 'text', title: 'One', body: 'Body' }] };

  it('publishes its own size class on its root and keeps the root as the keyboard target', () => {
    stubBoxes();
    stubObserver();
    const { container } = render(<StagecraftEditor defaultDeck={deck} slots={{ belowCanvas: <Probe name="inside" /> }} />);
    const root = container.querySelector('.stagecraft-editor');
    expect(root).toHaveAttribute('data-sc-layout-size', 'wide');
    resize(root, 390, 700);
    expect(root).toHaveAttribute('data-sc-layout-size', 'compact');
    expect(screen.getByTestId('inside')).toHaveTextContent('compact');
    act(() => { root.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })); });
    expect(document.activeElement).toBe(root);
  });
});
