import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import App from '../apps/playground/src/App.jsx';
import { editorChromeCss } from './helpers/editorChromeCss.js';
import slidesCss from '../packages/react/src/styles/slides.css?raw';
import uiCss from '../packages/react/src/styles/ui.css?raw';

beforeAll(() => {
  for (const text of [uiCss, editorChromeCss, slidesCss]) {
    const style = document.createElement('style');
    style.textContent = text;
    document.head.append(style);
  }
});

afterEach(() => {
  cleanup();
  localStorage.removeItem('stagecraft.view');
  vi.unstubAllGlobals();
});

describe('template creation focus', () => {
  it('moves focus into the editor after a template deck is created', async () => {
    const user = userEvent.setup();
    localStorage.setItem('stagecraft.view', 'home');
    let createdDeck;
    vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
      const path = String(url).split('?')[0];
      if (path === '/api/decks' && init.method === 'POST') {
        createdDeck = JSON.parse(init.body).deck;
        return { ok: true, json: async () => ({ id: 'template-deck', name: 'Atlas' }) };
      }
      if (path === '/api/decks/template-deck/activate') {
        return { ok: true, json: async () => ({ deck: createdDeck, rev: 1 }) };
      }
      if (path === '/api/decks') return { ok: true, json: async () => [] };
      if (path === '/api/deck/state') return { ok: true, json: async () => ({ deck: null, rev: 0 }) };
      if (path === '/api/deck' && init.method === 'PUT') return { ok: true, json: async () => ({ rev: 1 }) };
      return { ok: true, json: async () => ({}) };
    }));

    render(<App />);
    await user.click(await screen.findByRole('button', { name: /From template/i }));
    await user.click(await screen.findByRole('button', { name: /Use Atlas template/i }));

    const firstSlide = await screen.findByRole('button', { name: 'Slide 1' });
    await waitFor(() => expect(firstSlide).toHaveFocus());
  });

});
