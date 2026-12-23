// The in-tab server. Under `npm run dev` the Vite middleware answers /api/*; a static build (`vite build`,
// served by GitHub Pages or `vite preview`) has no middleware, so every /api request failed and the deck
// library, New deck, templates, Import and the save round-trip did nothing. Here the page answers those
// requests itself with the same handler and store the dev server runs, held in memory for the life of the tab.
import { createDeckStore, handleApiRequest } from '../server/api.js';

const isApi = (url, origin) => url.origin === origin && url.pathname.startsWith('/api/');

// A fetch that answers same-origin /api/* from `store` and hands everything else to `baseFetch` untouched.
export function tabServerFetch(baseFetch, { origin, store = createDeckStore() }) {
  return async function tabFetch(input, init) {
    const request = input instanceof Request ? input : null;
    const url = new URL(request ? request.url : String(input), origin);
    if (!isApi(url, origin)) return baseFetch(input, init);
    const method = (init?.method ?? request?.method ?? 'GET').toUpperCase();
    const text = init?.body ?? (request ? await request.text() : undefined);
    const body = text ? JSON.parse(text) : undefined;
    const result = await handleApiRequest(store, { method, url: url.pathname + url.search, body }, { fetch: baseFetch });
    if (!result) return new Response(JSON.stringify({ error: 'Not found' }), { status: 404, headers: { 'Content-Type': 'application/json' } });
    return new Response(JSON.stringify(result.body), { status: result.status, headers: { 'Content-Type': 'application/json' } });
  };
}

// Serve /api in the tab when this is a static build. Returns whether it did.
export function installTabServer(win, env) {
  if (!env.PROD) return false;
  win.fetch = tabServerFetch(win.fetch.bind(win), { origin: win.location.origin });
  return true;
}
