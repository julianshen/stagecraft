import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import TweaksPanel, { TWEAK_DEFAULTS } from './TweaksPanel.jsx';

async function openTweaks(setState = vi.fn()) {
  render(<TweaksPanel state={TWEAK_DEFAULTS} setState={setState}/>);
  window.postMessage({ type: '__activate_edit_mode' }, '*');
  await screen.findByRole('heading', { name: 'Tweaks' });
  return setState;
}

describe('TweaksPanel controls (B5)', () => {
  it('makes each accent swatch a named button that announces the selected accent', async () => {
    const setState = await openTweaks();
    const indigo = screen.getByRole('button', { name: 'Indigo' });
    expect(indigo).toHaveAttribute('aria-pressed', 'true');
    const amber = screen.getByRole('button', { name: 'Amber' });
    expect(amber).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(amber);
    expect(setState).toHaveBeenCalledWith({ ...TWEAK_DEFAULTS, accent: 'amber' });
  });

  it('names the icon-only theme buttons and announces the selected theme', async () => {
    await openTweaks();
    expect(screen.getByRole('button', { name: 'Light theme' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Dark theme' })).toHaveAttribute('aria-pressed', 'false');
  });
});
