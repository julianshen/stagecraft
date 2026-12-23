// The in-tab server: a static build (no Vite middleware) answers /api/* in the page, with the same handler the
// dev server runs, so the deck library, new / template / import and the save round-trip work on a static host.
import { describe, it, expect, vi } from 'vitest';
import { tabServerFetch, installTabServer } from './tabServer.js';

const ORIGIN = 'https://example.test';
const json = (body) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

describe('tabServerFetch', () => {
  it('answers the deck library in the tab: a created deck is listed and opens', async () => {
    const base = vi.fn();
    const fetch = tabServerFetch(base, { origin: ORIGIN });
    const created = await (await fetch('/api/decks', json({ name: 'Trip', deck: { title: 'Trip', theme: 'indigo', sections: [], slides: [] } }))).json();
    expect(created.id).toBeTruthy();
    const list = await (await fetch('/api/decks')).json();
    expect(list.map((d) => d.name)).toContain('Trip');
    const opened = await fetch(`/api/decks/${created.id}/activate`, { method: 'POST' });
    expect(opened.ok).toBe(true);
    expect((await opened.json()).deck.title).toBe('Trip');
    expect(base).not.toHaveBeenCalled();
  });

  it('keeps the deck an edit pushes, as the dev server does', async () => {
    const fetch = tabServerFetch(vi.fn(), { origin: ORIGIN });
    const put = await fetch('/api/deck', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'Edited', sections: [], slides: [] }) });
    expect(put.ok).toBe(true);
    const state = await (await fetch('/api/deck/state')).json();
    expect(state.deck.title).toBe('Edited');
    expect(state.rev).toBeGreaterThan(0);
  });

  it('answers an unknown /api route with 404, not with the static host', async () => {
    const base = vi.fn();
    const res = await tabServerFetch(base, { origin: ORIGIN })('/api/nothing-here');
    expect(res.status).toBe(404);
    expect(base).not.toHaveBeenCalled();
  });

  it.each([
    ['a page asset', '/assets/app.js'],
    ['another origin', 'https://api.example.org/api/decks'],
    ['a Request outside /api', new Request(`${ORIGIN}/icon-192.png`)],
  ])('passes %s through to the real fetch', async (_, input) => {
    const base = vi.fn(async () => new Response('real'));
    const res = await tabServerFetch(base, { origin: ORIGIN })(input);
    expect(base).toHaveBeenCalledWith(input, undefined);
    expect(await res.text()).toBe('real');
  });

  it('reads the method and body of a Request object', async () => {
    const fetch = tabServerFetch(vi.fn(), { origin: ORIGIN });
    const req = new Request(`${ORIGIN}/api/decks`, json({ name: 'From request', deck: { sections: [], slides: [] } }));
    const res = await fetch(req);
    expect(res.status).toBe(201);
    expect((await res.json()).name).toBe('From request');
  });
});

describe('installTabServer', () => {
  it('serves /api in the tab in a static build', async () => {
    const win = { fetch: vi.fn(), location: { origin: ORIGIN } };
    expect(installTabServer(win, { PROD: true })).toBe(true);
    expect((await (await win.fetch('/api/health')).json()).ok).toBe(true);
  });

  it('leaves fetch alone under the dev server, which has the real /api', () => {
    const real = vi.fn();
    const win = { fetch: real, location: { origin: ORIGIN } };
    expect(installTabServer(win, { PROD: false })).toBe(false);
    expect(win.fetch).toBe(real);
  });
});
