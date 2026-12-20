import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { LayoutSizeProvider, WIDE_LAYOUT, editorHostFor, layoutSizeFor, useLayoutSize, useLayoutSizeRoot } from './layoutSize.jsx';
import { StrictMode } from 'react';
import { StagecraftEditor } from '../StagecraftEditor.jsx';

const observers = new Set();
function stubObserver() {
  vi.stubGlobal('ResizeObserver', class {
    constructor(notify) { this.notify = notify; this.nodes = new Set(); observers.add(this); }
    observe(node) { this.nodes.add(node); }
    disconnect() { this.nodes.clear(); observers.delete(this); }
  });
}
const px = (value) => (value ? `${value}px` : '');
// jsdom lays nothing out; its computed width and height are the inline ones, which is what a shell reads.
function resize(node, width, height) {
  act(() => {
    Object.assign(node.style, { width: px(width), height: px(height) });
    for (const observer of observers) if (observer.nodes.has(node)) observer.notify([]);
  });
}
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); observers.clear(); });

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
function Shell({ name, width, height, style, children }) {
  const root = useLayoutSizeRoot();
  return (
    <LayoutSizeProvider layout={root.layout}>
      <div ref={root.ref} data-testid={name} {...root.attrs} style={{ width, height, ...style }}>{children}</div>
    </LayoutSizeProvider>
  );
}

describe('editorHostFor', () => {
  it('gives a phone the compact and the short classes, a tablet the medium one and the rest the wide editor', () => {
    expect(editorHostFor(layoutSizeFor(390, 844))).toBe('phone');
    expect(editorHostFor(layoutSizeFor(844, 390))).toBe('phone');
    expect(editorHostFor(layoutSizeFor(390, 460))).toBe('phone');
    expect(editorHostFor(layoutSizeFor(800, 900))).toBe('tablet');
    expect(editorHostFor(layoutSizeFor(1440, 400))).toBe('wide');
  });
});

describe('useLayoutSizeRoot', () => {
  it('reads wide where nothing can be measured, and says so on the root', () => {
    render(<Shell name="shell"><Probe /></Shell>);
    expect(screen.getByTestId('probe')).toHaveTextContent('wide');
    expect(screen.getByTestId('shell')).toHaveAttribute('data-sc-layout-size', 'wide');
    expect(screen.getByTestId('shell')).not.toHaveAttribute('data-sc-layout-short');
  });

  it('takes its class from its own box, not the window', () => {
    stubObserver();
    render(<Shell name="shell" width={390} height={844}><Probe /></Shell>);
    expect(window.innerWidth).toBeGreaterThanOrEqual(1024);
    expect(screen.getByTestId('shell')).toHaveAttribute('data-sc-layout-size', 'compact');
    expect(screen.getByTestId('probe')).toHaveTextContent('compact');
  });

  it('has measured before anything is painted: ahead of the passive effects of the same commit', () => {
    stubObserver();
    const computed = vi.spyOn(window, 'getComputedStyle');
    const measuredBy = [];
    function AfterPaint() {
      React.useEffect(() => { measuredBy.push(computed.mock.calls.filter(([node]) => node.dataset?.testid === 'shell').length); }, []);
      return null;
    }
    render(<Shell name="shell" width={390} height={844}><AfterPaint /></Shell>);
    expect(measuredBy).toEqual([1]);
  });

  it('measures the room inside its padding and border, to a fraction of a pixel', () => {
    stubObserver();
    render(<Shell name="edge" width={639.75} height={479.75}><Probe /></Shell>);
    expect(screen.getByTestId('probe')).toHaveTextContent('compact short');
    cleanup();
    const boxed = { boxSizing: 'border-box', paddingLeft: 4, paddingRight: 4, borderLeft: '2px solid', borderRight: '2px solid', paddingTop: 6, borderBottom: '4px solid' };
    render(<Shell name="boxed" width={650} height={489} style={boxed}><Probe /></Shell>);
    expect(screen.getByTestId('probe')).toHaveTextContent('compact short');
    cleanup();
    render(<Shell name="content" width={640} height={480} style={{ padding: 20, border: '3px solid' }}><Probe /></Shell>);
    expect(screen.getByTestId('probe')).toHaveTextContent(/^medium$/);
  });

  it.each([
    ['is not displayed', { display: 'none', width: 390 }],
    ['has a width that is not a length yet', { width: '50%' }],
  ])('keeps its class when its box %s', (_, style) => {
    stubObserver();
    render(<Shell name="shell" style={style}><Probe /></Shell>);
    expect(screen.getByTestId('probe')).toHaveTextContent('wide');
  });

  it('follows its box across the thresholds and renders what is inside only when the class changes', () => {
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

  it('takes its class when a host that started hidden is shown', () => {
    stubObserver();
    render(<Shell name="shell" style={{ display: 'none' }}><Probe /></Shell>);
    const shell = screen.getByTestId('shell');
    expect(screen.getByTestId('probe')).toHaveTextContent('wide');
    act(() => { shell.style.display = ''; });
    resize(shell, 390, 844);
    expect(screen.getByTestId('probe')).toHaveTextContent('compact');
  });

  it('keeps its class while the host is hidden', () => {
    stubObserver();
    render(<Shell name="shell"><Probe /></Shell>);
    const shell = screen.getByTestId('shell');
    resize(shell, 390, 844);
    resize(shell, 0, 0);
    expect(shell).toHaveAttribute('data-sc-layout-size', 'compact');
  });

  it('follows window resizes where there is no ResizeObserver, and stops when unmounted', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    const view = render(<Shell name="shell"><Probe /></Shell>);
    const shell = screen.getByTestId('shell');
    Object.assign(shell.style, { width: '700px', height: '900px' });
    act(() => { window.dispatchEvent(new Event('resize')); });
    expect(shell).toHaveAttribute('data-sc-layout-size', 'medium');
    const removed = vi.spyOn(window, 'removeEventListener');
    view.unmount();
    expect(removed).toHaveBeenCalledWith('resize', expect.any(Function));
  });

  it('keeps one observer on its root under StrictMode, and none after unmount', () => {
    stubObserver();
    const view = render(<StrictMode><Shell name="shell" width={390} height={700}><Probe /></Shell></StrictMode>);
    expect(observers.size).toBe(1);
    resize(screen.getByTestId('shell'), 700, 700);
    expect(screen.getByTestId('probe')).toHaveTextContent('medium');
    view.unmount();
    expect(observers.size).toBe(0);
  });

  it('stops observing when unmounted', () => {
    stubObserver();
    const view = render(<Shell name="shell" />);
    expect(observers.size).toBe(1);
    view.unmount();
    expect(observers.size).toBe(0);
  });

  it('moves to the new root when the shell renders a different element', () => {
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
  it('mounts, follows window resizes and unmounts where there is no ResizeObserver', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    const added = vi.spyOn(window, 'addEventListener');
    const removed = vi.spyOn(window, 'removeEventListener');
    const deck = { theme: 'indigo', title: 'Deck', sections: [{ id: 's', name: 'Main', slides: ['one'] }], slides: [{ id: 'one', layout: 'text', title: 'One', body: 'Body' }] };
    const view = render(<StagecraftEditor defaultDeck={deck} />);
    const root = view.container.querySelector('.stagecraft-editor');
    expect(root.querySelector('.canvas-area')).not.toBeNull();
    Object.assign(root.style, { width: '390px', height: '700px' });
    act(() => { window.dispatchEvent(new Event('resize')); });
    expect(root).toHaveAttribute('data-sc-layout-size', 'compact');
    const listening = added.mock.calls.filter(([type]) => type === 'resize').map(([, listener]) => listener);
    expect(listening.length).toBeGreaterThanOrEqual(3);
    view.unmount();
    const stopped = removed.mock.calls.filter(([type]) => type === 'resize').map(([, listener]) => listener);
    for (const listener of listening) expect(stopped).toContain(listener);
  });

  const deck = { theme: 'indigo', title: 'Deck', sections: [{ id: 's', name: 'Main', slides: ['one'] }], slides: [{ id: 'one', layout: 'text', title: 'One', body: 'Body' }] };

  it('publishes its own size class on its root and keeps the root as the keyboard target', () => {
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
