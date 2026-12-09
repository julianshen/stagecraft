import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { stubLocalStorage } from '../../../../../tests/helpers/localStorage.js';
import { GENERAL_STORAGE_KEY } from '../../lib/generalSettings.js';
import StatusBar from './StatusBar.jsx';

const store = stubLocalStorage();
const renderBar = (props = {}) => render(<StatusBar zoom={62} setZoom={vi.fn()} {...props} />);

describe('StatusBar', () => {
  it('reports the real snapping and ruler settings (defaults on)', () => {
    renderBar();
    expect(screen.getByText('Snap: 8px grid + guides')).toBeInTheDocument();
    expect(screen.getByText('Rulers: on')).toBeInTheDocument();
  });

  it('reflects settings turned off in Settings → General', () => {
    store.set(GENERAL_STORAGE_KEY, JSON.stringify({ snapToGrid: false, showRulers: false }));
    renderBar();
    expect(screen.getByText('Snap: off')).toBeInTheDocument();
    expect(screen.getByText('Rulers: off')).toBeInTheDocument();
  });

  it('shows no static save badge or language (the top bar owns save state; language is not supported)', () => {
    const { container } = renderBar();
    expect(container.textContent).not.toMatch(/autosave|Saved|en-US/);
  });

  it('shows the slide size and derives the selection label from element type', () => {
    renderBar({ selected: { id: 'el-rect', type: 'rect', x: 10, y: 20, w: 30, h: 40 } });
    expect(screen.getByText('1920×1080')).toBeInTheDocument();
    expect(screen.getByText(/Rectangle · x 10 y 20 · w 30 h 40/)).toBeInTheDocument();
    expect(screen.queryByText(/undefined/)).toBeNull();
  });

  it.each([
    ['text', 'Text'],
    ['ellipse', 'Ellipse'],
    ['rounded', 'Rounded'],
    ['line', 'Line'],
    ['image', 'Image'],
    ['circle', 'Ellipse'],
    ['arrow', 'Arrow'],
    ['path', 'Path'],
    ['constructor', 'constructor'],
  ])('formats element type %s as %s without a label property', (type, expected) => {
    renderBar({ selected: { id: `el-${type}`, type, x: 0, y: 0, w: 100, h: 50 } });
    expect(screen.getByText(new RegExp(`^${expected} · x 0 y 0 · w 100 h 50$`))).toBeInTheDocument();
  });
});

describe('StatusBar accessible names', () => {
  it('names every zoom control, so the only unnamed icon buttons in the app are gone', () => {
    render(<StatusBar zoom={62} setZoom={() => {}} selected={null} />);
    expect(screen.getByRole('button', { name: 'Zoom out' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Zoom in' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Fit slide' })).toBeTruthy();
  });
});
