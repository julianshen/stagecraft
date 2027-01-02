import { describe, it, expect, vi } from 'vitest';
import { createDeckStore, handleApiRequest, MCP_MANIFEST } from './api.js';

function deck() {
  return {
    id: 'd1',
    title: 'Demo',
    theme: 'indigo',
    sections: [
      { id: 's1', name: 'Intro', slides: ['a'] },
      { id: 's2', name: 'Body', slides: ['b', 'c'] },
    ],
    slides: [
      { id: 'a', layout: 'cover', title: 'A' },
      { id: 'b', layout: 'text', title: 'B' },
      { id: 'c', layout: 'text', title: 'C' },
    ],
  };
}

const req = (method, url, body = null) => ({ method, url, body });

describe('routing basics', () => {
  it('health responds', async () => {
    const r = await handleApiRequest(createDeckStore(), req('GET', '/api/health'));
    expect(r).toEqual({ status: 200, body: { ok: true, version: '1.0.0' } });
  });

  it('returns null for unhandled routes (falls through to next)', async () => {
    expect(await handleApiRequest(createDeckStore(), req('GET', '/api/nope'))).toBeNull();
    // known path, wrong method
    expect(await handleApiRequest(createDeckStore(), req('PATCH', '/api/deck'))).toBeNull();
  });

  it('ignores the query string when matching', async () => {
    const r = await handleApiRequest(createDeckStore(), req('GET', '/api/health?cb=1'));
    expect(r.status).toBe(200);
  });

  it('serves the MCP manifest with all six tools', async () => {
    const r = await handleApiRequest(createDeckStore(), req('GET', '/api/mcp'));
    expect(r.body).toBe(MCP_MANIFEST);
    expect(r.body.tools.map((t) => t.name)).toEqual([
      'get_deck', 'add_slide', 'update_slide', 'delete_slide', 'reorder_slides', 'set_theme',
    ]);
  });
});

describe('deck REST', () => {
  it('GET /api/deck returns {} when empty, deck once set', async () => {
    const store = createDeckStore();
    expect((await handleApiRequest(store, req('GET', '/api/deck'))).body).toEqual({});
    await handleApiRequest(store, req('PUT', '/api/deck', deck()));
    expect((await handleApiRequest(store, req('GET', '/api/deck'))).body.title).toBe('Demo');
  });

  it('PUT /api/deck?forId ignores a write meant for a no-longer-active deck', async () => {
    const store = createDeckStore(deck());
    const first = store.activeId;
    const second = (await handleApiRequest(store, req('POST', '/api/decks', { name: 'Two' }))).body.id;
    const untouched = JSON.stringify(store.decks[second].deck);
    // A stale in-flight PUT meant for `first` lands after the switch to `second`.
    const r = await handleApiRequest(store, req('PUT', `/api/deck?forId=${first}`, { title: 'CLOBBER', slides: [], sections: [] }));
    expect(r.body.ok).toBe(false);
    expect(JSON.stringify(store.decks[second].deck)).toBe(untouched); // active deck not corrupted
  });

  it('PUT /api/deck?forId applies when it matches the active deck', async () => {
    const store = createDeckStore(deck());
    await handleApiRequest(store, req('PUT', `/api/deck?forId=${store.activeId}`, { title: 'OK', slides: [], sections: [] }));
    expect(store.deck.title).toBe('OK');
  });

  it('PUT /api/deck returns the active deck id so writes can be tagged immediately', async () => {
    const store = createDeckStore();
    const r = await handleApiRequest(store, req('PUT', '/api/deck', deck())); // seed creates + activates
    expect(r.body.activeId).toBe(store.activeId);
    expect(r.body.activeId).not.toBeNull();
  });

  it('keeps the library name in step with the deck title on a content write', async () => {
    const store = createDeckStore(deck()); // title 'Demo' → name 'Demo'
    const id = store.activeId;
    await handleApiRequest(store, req('PUT', '/api/deck', { ...deck(), title: 'Renamed in editor' }));
    expect(store.decks[id].name).toBe('Renamed in editor');
  });

  it('GET /api/deck/state reports the active deck id', async () => {
    const store = createDeckStore(deck());
    expect((await handleApiRequest(store, req('GET', '/api/deck/state'))).body.activeId).toBe(store.activeId);
  });

  it('PUT /api/deck with no active deck creates and activates one (seed flow)', async () => {
    const store = createDeckStore();
    expect(store.activeId).toBeNull();
    await handleApiRequest(store, req('PUT', '/api/deck', deck()));
    expect(store.activeId).not.toBeNull();
    expect(store.deck.title).toBe('Demo');          // getter follows the active record
    expect(Object.keys(store.decks)).toHaveLength(1); // and it joined the library
  });
});

describe('multi-deck store', () => {
  it('createDeckStore(legacyDeck) wraps it as the active deck', () => {
    const store = createDeckStore(deck());
    expect(store.deck.title).toBe('Demo');
    expect(store.decks[store.activeId].deck.title).toBe('Demo');
  });

  it('createDeckStore restores a { decks, activeId } snapshot', () => {
    const snap = { decks: { x: { id: 'x', name: 'X', deck: deck(), updatedAt: 5 } }, activeId: 'x' };
    const store = createDeckStore(snap);
    expect(store.activeId).toBe('x');
    expect(store.deck.title).toBe('Demo');
  });

  it('mutating store.deck writes through to the active record', () => {
    const store = createDeckStore(deck());
    store.deck.slides.push({ id: 'z', layout: 'text' });
    expect(store.decks[store.activeId].deck.slides.map((s) => s.id)).toContain('z');
  });
});

describe('decks library REST', () => {
  it('GET /api/decks lists deck metadata with an active flag', async () => {
    const store = createDeckStore(deck());
    const r = await handleApiRequest(store, req('GET', '/api/decks'));
    expect(r.status).toBe(200);
    expect(r.body).toHaveLength(1);
    expect(r.body[0]).toMatchObject({ id: store.activeId, name: 'Demo', slides: 3, active: true });
  });

  it('POST /api/decks creates and activates a new deck', async () => {
    const store = createDeckStore(deck());
    const r = await handleApiRequest(store, req('POST', '/api/decks', { name: 'Fresh' }));
    expect(r.status).toBe(201);
    expect(r.body.id).toBeTruthy();
    expect(store.activeId).toBe(r.body.id);          // newly created deck is active
    expect(store.deck.slides).toEqual([]);            // blank deck
    expect(Object.keys(store.decks)).toHaveLength(2);
  });

  it('POST /api/decks replays a repeated requestId instead of creating a duplicate', async () => {
    const store = createDeckStore(deck());
    const first = await handleApiRequest(store, req('POST', '/api/decks', { name: 'AI', requestId: 'r-1' }));
    await handleApiRequest(store, req('POST', '/api/decks', { name: 'Other' })); // something else becomes active
    const again = await handleApiRequest(store, req('POST', '/api/decks', { name: 'AI', requestId: 'r-1' }));
    expect(again.status).toBe(200);
    expect(again.body.id).toBe(first.body.id);
    expect(store.activeId).toBe(first.body.id);        // the replay activates it, like the original did
    expect(Object.keys(store.decks)).toHaveLength(3);  // demo + AI + Other — no duplicate
    expect(again.body).not.toHaveProperty('requestId'); // the key is not part of the public meta
    const other = await handleApiRequest(store, req('POST', '/api/decks', { name: 'AI', requestId: 'r-2' }));
    expect(other.body.id).not.toBe(first.body.id);     // a new key is a new deck
  });

  it('POST /api/decks ignores a requestId that is not a short string', async () => {
    const store = createDeckStore(deck());
    for (const requestId of [42, 'x'.repeat(201), '']) {
      await handleApiRequest(store, req('POST', '/api/decks', { requestId }));
      await handleApiRequest(store, req('POST', '/api/decks', { requestId }));
    }
    expect(Object.keys(store.decks)).toHaveLength(7); // every POST created a deck
  });

  it('GET /api/decks/:id returns the full deck, 404 for unknown', async () => {
    const store = createDeckStore(deck());
    const id = store.activeId;
    expect((await handleApiRequest(store, req('GET', `/api/decks/${id}`))).body.deck.title).toBe('Demo');
    expect((await handleApiRequest(store, req('GET', '/api/decks/nope'))).status).toBe(404);
  });

  it('GET /api/decks/:id/cover returns the first slide shown and what it prints, without the other slides', async () => {
    const store = createDeckStore({ ...deck(), author: 'Ada', sections: [{ id: 's0', name: 'Empty', slides: [] }, { id: 's1', name: 'Intro', slides: ['b', 'a'] }] });
    const r = await handleApiRequest(store, req('GET', `/api/decks/${store.activeId}/cover`));
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ slide: { id: 'b', sectionName: 'Intro' }, total: 2, deck: { title: 'Demo', author: 'Ada' } });
    expect(r.body.deck).not.toHaveProperty('slides');
    expect((await handleApiRequest(store, req('GET', '/api/decks/nope/cover'))).status).toBe(404);
  });

  it('GET /api/decks/:id/cover has no slide for an empty deck, and the deck\'s name for a missing title', async () => {
    const store = createDeckStore();
    const { id } = (await handleApiRequest(store, req('POST', '/api/decks', { name: 'Fresh' }))).body;
    const cover = async () => (await handleApiRequest(store, req('GET', `/api/decks/${id}/cover`))).body;
    expect((await cover()).slide).toBeNull();
    await handleApiRequest(store, req('POST', '/api/slides', { title: 'One' }));
    expect(await cover()).toMatchObject({ slide: { title: 'One' }, deck: { title: 'Fresh' } });
  });

  it('POST /api/decks/:id/activate switches the active deck and returns it', async () => {
    const store = createDeckStore(deck());
    const first = store.activeId;
    const created = (await handleApiRequest(store, req('POST', '/api/decks', { name: 'Two' }))).body.id;
    const r = await handleApiRequest(store, req('POST', `/api/decks/${first}/activate`));
    expect(r.status).toBe(200);
    expect(store.activeId).toBe(first);
    expect(store.deck.title).toBe('Demo');
    expect(r.body.deck.title).toBe('Demo');
    expect(typeof r.body.rev).toBe('number');
    expect(created).not.toBe(first);
    expect((await handleApiRequest(store, req('POST', '/api/decks/nope/activate'))).status).toBe(404);
  });

  it('PUT /api/decks/:id renames a deck', async () => {
    const store = createDeckStore(deck());
    const id = store.activeId;
    const r = await handleApiRequest(store, req('PUT', `/api/decks/${id}`, { name: 'Renamed' }));
    expect(r.status).toBe(200);
    expect(store.decks[id].name).toBe('Renamed');
    expect((await handleApiRequest(store, req('PUT', '/api/decks/nope', { name: 'x' }))).status).toBe(404);
  });

  it('PUT /api/decks/:id rename also updates the deck content title (single source)', async () => {
    const store = createDeckStore(deck());
    const id = store.activeId;
    await handleApiRequest(store, req('PUT', `/api/decks/${id}`, { name: 'Renamed' }));
    expect(store.decks[id].name).toBe('Renamed');
    expect(store.decks[id].deck.title).toBe('Renamed'); // chrome reads deck.title — keep it in step
  });

  it('PUT /api/decks/:id without a valid name is a no-op (no rev bump)', async () => {
    const store = createDeckStore(deck());
    const id = store.activeId;
    const revBefore = store.rev;
    const stampBefore = store.decks[id].updatedAt;
    const r = await handleApiRequest(store, req('PUT', `/api/decks/${id}`, {}));
    expect(r.status).toBe(200);
    expect(store.rev).toBe(revBefore);
    expect(store.decks[id].updatedAt).toBe(stampBefore);
  });

  it('does not treat prototype keys as decks (no pollution)', async () => {
    const store = createDeckStore(deck());
    expect((await handleApiRequest(store, req('GET', '/api/decks/__proto__'))).status).toBe(404);
    expect((await handleApiRequest(store, req('DELETE', '/api/decks/constructor'))).status).toBe(404);
    expect((await handleApiRequest(store, req('POST', '/api/decks/__proto__/activate'))).status).toBe(404);
    expect({}.polluted).toBeUndefined();
  });

  it('renaming a non-active deck stamps that deck, not the active one', async () => {
    const store = createDeckStore(deck());
    const first = store.activeId;
    const second = (await handleApiRequest(store, req('POST', '/api/decks', { name: 'Two' }))).body.id;
    const activeStamp = store.decks[second].updatedAt;
    store.decks[first].updatedAt = 1; // make the non-active deck obviously stale
    await handleApiRequest(store, req('PUT', `/api/decks/${first}`, { name: 'Renamed' }));
    expect(store.decks[first].updatedAt).toBeGreaterThan(1);  // the renamed deck is stamped
    expect(store.decks[second].updatedAt).toBe(activeStamp);  // the active deck is untouched
  });

  it('DELETE /api/decks/:id removes it and reassigns active when needed', async () => {
    const store = createDeckStore(deck());
    const first = store.activeId;
    const second = (await handleApiRequest(store, req('POST', '/api/decks', { name: 'Two' }))).body.id;
    // second is active now; delete it → active falls back to a remaining deck.
    const r = await handleApiRequest(store, req('DELETE', `/api/decks/${second}`));
    expect(r.status).toBe(200);
    expect(store.decks[second]).toBeUndefined();
    expect(store.activeId).toBe(first);
    // deleting the last deck leaves no active deck.
    await handleApiRequest(store, req('DELETE', `/api/decks/${first}`));
    expect(store.activeId).toBeNull();
    expect((await handleApiRequest(store, req('DELETE', '/api/decks/nope'))).status).toBe(404);
  });
});

describe('slides REST', () => {
  it('GET /api/slides is [] without a deck', async () => {
    const r = await handleApiRequest(createDeckStore(), req('GET', '/api/slides'));
    expect(r.body).toEqual([]);
  });

  it('POST without a deck → 400', async () => {
    const r = await handleApiRequest(createDeckStore(), req('POST', '/api/slides', { title: 'X' }));
    expect(r).toEqual({ status: 400, body: { error: 'No deck loaded' } });
  });

  it('GET /api/slides returns the pool when a deck is loaded', async () => {
    const store = createDeckStore(deck());
    const r = await handleApiRequest(store, req('GET', '/api/slides'));
    expect(r.body.map((s) => s.id)).toEqual(['a', 'b', 'c']);
  });

  it('POST appends a slide and registers it in the last section', async () => {
    const store = createDeckStore(deck());
    const r = await handleApiRequest(store, req('POST', '/api/slides', { layout: 'kpi', title: 'New' }));
    expect(r.body.layout).toBe('kpi');
    expect(store.deck.slides).toHaveLength(4);
    expect(store.deck.sections[1].slides).toContain(r.body.id);
  });

  it('PUT/DELETE on a missing deck → 400', async () => {
    expect((await handleApiRequest(createDeckStore(), req('PUT', '/api/slides/a', { title: 'Z' }))).status).toBe(400);
    expect((await handleApiRequest(createDeckStore(), req('DELETE', '/api/slides/a'))).status).toBe(400);
  });

  it('PUT merges updates; unknown id → 404', async () => {
    const store = createDeckStore(deck());
    const r = await handleApiRequest(store, req('PUT', '/api/slides/b', { title: 'B2' }));
    expect(r.body.title).toBe('B2');
    expect(store.deck.slides.find((s) => s.id === 'b').title).toBe('B2');
    expect((await handleApiRequest(store, req('PUT', '/api/slides/zzz', {}))).status).toBe(404);
  });

  it('DELETE removes the slide from pool and sections', async () => {
    const store = createDeckStore(deck());
    const r = await handleApiRequest(store, req('DELETE', '/api/slides/b'));
    expect(r.body).toEqual({ ok: true });
    expect(store.deck.slides.map((s) => s.id)).toEqual(['a', 'c']);
    expect(store.deck.sections[1].slides).toEqual(['c']);
  });
});

describe('export trigger', () => {
  it('acknowledges POST /api/export/pptx', async () => {
    const r = await handleApiRequest(createDeckStore(), req('POST', '/api/export/pptx'));
    expect(r.body.ok).toBe(true);
  });
});

describe('MCP tools/call', () => {
  it('get_deck returns the current deck', async () => {
    const store = createDeckStore(deck());
    const r = await handleApiRequest(store, req('POST', '/api/mcp/tools/call', { name: 'get_deck' }));
    expect(r.body.result.title).toBe('Demo');
  });

  it('add_slide appends with defaults and merges args', async () => {
    const store = createDeckStore(deck());
    const r = await handleApiRequest(store, req('POST', '/api/mcp/tools/call', { name: 'add_slide', arguments: { title: 'T' } }));
    expect(r.body.result).toMatchObject({ layout: 'text', title: 'T' });
    expect(store.deck.sections[1].slides).toContain(r.body.result.id);
  });

  it.each([
    ['update_slide', () => req('POST', '/api/mcp/tools/call', { name: 'update_slide', arguments: { id: 'a', updates: { title: 'Plan' } } })],
    ['PUT /api/slides/:id', () => req('PUT', '/api/slides/a', { title: 'Plan' })],
    ['PUT /api/deck', (deck) => req('PUT', '/api/deck', { ...deck, slides: deck.slides.map((s) => (s.id === 'a' ? { ...s, title: 'Plan' } : s)) })],
  ])('%s leaves no copy of the words it replaces in the formatting', async (_, request) => {
    const store = createDeckStore(deck());
    Object.assign(store.deck.slides.find((s) => s.id === 'a'), { title: 'Secret', fmt: { title: { runs: [{ text: 'Sec', bold: true }, { text: 'ret' }] } } });
    await handleApiRequest(store, request(structuredClone(store.deck)));
    expect(store.deck.slides.find((s) => s.id === 'a').title).toBe('Plan');
    expect(JSON.stringify(store.deck)).not.toContain('Sec');
  });

  it('update_slide merges; missing id → 404', async () => {
    const store = createDeckStore(deck());
    const ok = await handleApiRequest(store, req('POST', '/api/mcp/tools/call', { name: 'update_slide', arguments: { id: 'a', updates: { title: 'A2' } } }));
    expect(ok.body.result.title).toBe('A2');
    const miss = await handleApiRequest(store, req('POST', '/api/mcp/tools/call', { name: 'update_slide', arguments: { id: 'x', updates: {} } }));
    expect(miss.status).toBe(404);
  });

  it('delete_slide and reorder_slides mutate order', async () => {
    const store = createDeckStore(deck());
    await handleApiRequest(store, req('POST', '/api/mcp/tools/call', { name: 'delete_slide', arguments: { id: 'a' } }));
    expect(store.deck.slides.map((s) => s.id)).toEqual(['b', 'c']);
    await handleApiRequest(store, req('POST', '/api/mcp/tools/call', { name: 'reorder_slides', arguments: { order: ['c', 'b'] } }));
    expect(store.deck.slides.map((s) => s.id)).toEqual(['c', 'b']);
  });

  // The deck's render order is defined by iterating sections[] then each
  // section's slides[]. reorder_slides honors an arbitrary global order by
  // collapsing membership: every slide follows its predecessor into the first
  // slide's section, so the flatten exactly matches the request.
  const flatten = (d) => d.sections.flatMap((sec) => sec.slides);

  it('reorder_slides honors a cross-boundary order by collapsing into the first slide section', async () => {
    const store = createDeckStore(deck());
    // s1=Intro[a], s2=Body[b,c]; reorder to [c,b,a]. The first slide 'c' lives
    // in Body, so every slide collapses into Body and Intro empties out.
    await handleApiRequest(store, req('POST', '/api/mcp/tools/call', { name: 'reorder_slides', arguments: { order: ['c', 'b', 'a'] } }));
    expect(store.deck.slides.map((s) => s.id)).toEqual(['c', 'b', 'a']);
    expect(flatten(store.deck)).toEqual(['c', 'b', 'a']);
    expect(store.deck.sections.find((s) => s.name === 'Body').slides).toEqual(['c', 'b', 'a']);
    expect(store.deck.sections.find((s) => s.name === 'Intro').slides).toEqual([]);
  });

  it('reorder_slides honors an order that interleaves two multi-slide sections', async () => {
    const d = {
      id: 'd', title: 'Demo', theme: 'indigo',
      sections: [
        { id: 's1', name: 'One', slides: ['a', 'c'] },
        { id: 's2', name: 'Two', slides: ['b', 'd'] },
      ],
      slides: ['a', 'b', 'c', 'd'].map((id) => ({ id, layout: 'text', title: id })),
    };
    const store = createDeckStore(d);
    // Interleaved request [a,b,c,d] would render as [a,c,b,d] under section
    // grouping; collapsing membership makes it render exactly as requested.
    await handleApiRequest(store, req('POST', '/api/mcp/tools/call', { name: 'reorder_slides', arguments: { order: ['a', 'b', 'c', 'd'] } }));
    expect(flatten(store.deck)).toEqual(['a', 'b', 'c', 'd']);
    expect(store.deck.sections.find((s) => s.name === 'One').slides).toEqual(['a', 'b', 'c', 'd']);
    expect(store.deck.sections.find((s) => s.name === 'Two').slides).toEqual([]);
  });

  it('reorder_slides omits slide IDs not in the order (drops them)', async () => {
    const store = createDeckStore(deck());
    // Reorder with only [b] — slides a and c should be dropped from pool
    await handleApiRequest(store, req('POST', '/api/mcp/tools/call', { name: 'reorder_slides', arguments: { order: ['b'] } }));
    expect(store.deck.slides.map((s) => s.id)).toEqual(['b']);
    expect(flatten(store.deck)).toEqual(['b']);
    expect(store.deck.sections.find((s) => s.name === 'Body').slides).toEqual(['b']);
    expect(store.deck.sections.find((s) => s.name === 'Intro').slides).toEqual([]);
  });

  it('reorder_slides tolerates null or malformed sections without throwing', async () => {
    const store = createDeckStore(deck());
    store.deck.sections = [null, { id: 's2', name: 'Body', slides: ['b', 'c'] }, { id: 's3', name: 'Bad' }];
    const r = await handleApiRequest(store, req('POST', '/api/mcp/tools/call', { name: 'reorder_slides', arguments: { order: ['c', 'b'] } }));
    expect(r.status).toBe(200);
    expect(flatten(store.deck)).toEqual(['c', 'b']);
  });

  it('reorder_slides places an orphan first slide into the first section', async () => {
    const store = createDeckStore(deck());
    // 'orphan' exists in the pool but is referenced by no section.
    store.deck.slides.push({ id: 'orphan', layout: 'text', title: 'O' });
    await handleApiRequest(store, req('POST', '/api/mcp/tools/call', { name: 'reorder_slides', arguments: { order: ['orphan', 'a'] } }));
    expect(flatten(store.deck)).toEqual(['orphan', 'a']);
    expect(store.deck.sections.find((s) => s.name === 'Intro').slides).toEqual(['orphan', 'a']);
  });

  it('reorder_slides with only unknown IDs clears the deck', async () => {
    const store = createDeckStore(deck());
    await handleApiRequest(store, req('POST', '/api/mcp/tools/call', { name: 'reorder_slides', arguments: { order: ['zzz'] } }));
    expect(store.deck.slides).toEqual([]);
    expect(flatten(store.deck)).toEqual([]);
  });

  it('reorder_slides rejects non-array order', async () => {
    const store = createDeckStore(deck());
    const r = await handleApiRequest(store, req('POST', '/api/mcp/tools/call', { name: 'reorder_slides', arguments: { order: 'not-an-array' } }));
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/order must be an array/);
  });

  it('set_theme updates the deck theme', async () => {
    const store = createDeckStore(deck());
    await handleApiRequest(store, req('POST', '/api/mcp/tools/call', { name: 'set_theme', arguments: { theme: 'emerald' } }));
    expect(store.deck.theme).toBe('emerald');
  });

  it('tools require a loaded deck → 400', async () => {
    const r = await handleApiRequest(createDeckStore(), req('POST', '/api/mcp/tools/call', { name: 'add_slide', arguments: {} }));
    expect(r).toEqual({ status: 400, body: { error: 'No deck loaded' } });
  });

  it('unknown tool → 400', async () => {
    const store = createDeckStore(deck());
    const r = await handleApiRequest(store, req('POST', '/api/mcp/tools/call', { name: 'frobnicate' }));
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/Unknown tool/);
  });

  it('add_slide pushes to pool only when sections is empty', async () => {
    const d = { ...deck(), sections: [] };
    const store = createDeckStore(d);
    const r = await handleApiRequest(store, req('POST', '/api/mcp/tools/call', { name: 'add_slide', arguments: { title: 'Orphan' } }));
    expect(r.body.result.title).toBe('Orphan');
    // Slide added to pool but not to any section (sections is empty)
    expect(store.deck.slides).toHaveLength(4);
    expect(store.deck.sections).toHaveLength(0);
  });

  it('DELETE slide with null sections', async () => {
    const d = { ...deck(), sections: null };
    const store = createDeckStore(d);
    const r = await handleApiRequest(store, req('DELETE', '/api/slides/b'));
    expect(r.body).toEqual({ ok: true });
    // Should not throw even when sections is null
    expect(store.deck.slides.map((s) => s.id)).toEqual(['a', 'c']);
  });

  it('MCP tool call with null body falls back to empty args', async () => {
    const store = createDeckStore(deck());
    // body is null → arguments is undefined → args defaults to {}
    const r = await handleApiRequest(store, req('POST', '/api/mcp/tools/call', null));
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/Unknown tool/);
  });
});

describe('deck revisions (round-trip sync)', () => {
  it('createDeckStore starts at rev 0', () => {
    expect(createDeckStore(deck()).rev).toBe(0);
  });

  it('GET /api/deck/state returns the deck and current rev', async () => {
    const store = createDeckStore(deck());
    const r = await handleApiRequest(store, req('GET', '/api/deck/state'));
    expect(r.status).toBe(200);
    expect(r.body.rev).toBe(0);
    expect(r.body.deck.id).toBe('d1');
  });

  it('GET /api/deck/state returns deck:null when no deck is loaded', async () => {
    const r = await handleApiRequest(createDeckStore(), req('GET', '/api/deck/state'));
    expect(r.body).toEqual({ deck: null, rev: 0, activeId: null });
  });

  it('PUT /api/deck bumps rev and returns it', async () => {
    const store = createDeckStore(deck());
    const r1 = await handleApiRequest(store, req('PUT', '/api/deck', { id: 'd2', slides: [], sections: [] }));
    expect(r1.body).toEqual({ ok: true, rev: 1, activeId: store.activeId });
    const r2 = await handleApiRequest(store, req('PUT', '/api/deck', { id: 'd3', slides: [], sections: [] }));
    expect(r2.body.rev).toBe(2);
    expect(store.rev).toBe(2);
  });

  it('every mutating tool and REST write bumps the rev by exactly one', async () => {
    const store = createDeckStore(deck());
    let rev = 0;
    const expectBump = async (request) => {
      await handleApiRequest(store, request);
      expect(store.rev).toBe(++rev);
    };
    await expectBump(req('POST', '/api/mcp/tools/call', { name: 'add_slide', arguments: { title: 'X' } }));
    await expectBump(req('POST', '/api/mcp/tools/call', { name: 'update_slide', arguments: { id: 'a', updates: { title: 'Y' } } }));
    await expectBump(req('POST', '/api/mcp/tools/call', { name: 'set_theme', arguments: { theme: 'emerald' } }));
    await expectBump(req('POST', '/api/mcp/tools/call', { name: 'reorder_slides', arguments: { order: ['b', 'a'] } }));
    await expectBump(req('POST', '/api/mcp/tools/call', { name: 'delete_slide', arguments: { id: 'b' } }));
    await expectBump(req('POST', '/api/slides', { title: 'Z' }));
    await expectBump(req('PUT', '/api/slides/a', { title: 'AA' }));
    await expectBump(req('DELETE', '/api/slides/a'));
  });

  it('read-only and failed operations leave the rev unchanged', async () => {
    const store = createDeckStore(deck());
    await handleApiRequest(store, req('GET', '/api/deck'));
    await handleApiRequest(store, req('GET', '/api/deck/state'));
    await handleApiRequest(store, req('GET', '/api/slides'));
    await handleApiRequest(store, req('POST', '/api/mcp/tools/call', { name: 'get_deck' }));
    await handleApiRequest(store, req('POST', '/api/mcp/tools/call', { name: 'update_slide', arguments: { id: 'nope', updates: {} } })); // 404
    await handleApiRequest(store, req('POST', '/api/mcp/tools/call', { name: 'reorder_slides', arguments: { order: 'bad' } })); // 400
    expect(store.rev).toBe(0);
  });
});

// Provider-response stub: a 2xx JSON reply unless overridden.
const providerRes = (body, { ok = true, status = 200 } = {}) => ({ ok, status, json: async () => body });

describe('LLM proxy', () => {
  it('routes anthropic and extracts content text', async () => {
    const fetch = vi.fn().mockResolvedValue(providerRes({ content: [{ text: 'hi from claude' }] }));
    const r = await handleApiRequest(createDeckStore(), req('POST', '/api/llm', { provider: 'anthropic', apiKey: 'k', messages: [] }), { fetch });
    expect(fetch.mock.calls[0][0]).toContain('api.anthropic.com');
    expect(r.body).toEqual({ text: 'hi from claude' });
  });

  it('defaults to anthropic when provider is omitted', async () => {
    const fetch = vi.fn().mockResolvedValue(providerRes({ content: [{ text: 'x' }] }));
    await handleApiRequest(createDeckStore(), req('POST', '/api/llm', { apiKey: 'k', messages: [] }), { fetch });
    expect(fetch.mock.calls[0][0]).toContain('anthropic');
  });

  it('routes OpenAI-compatible providers and honors baseUrl', async () => {
    const fetch = vi.fn().mockResolvedValue(providerRes({ choices: [{ message: { content: 'hi from gpt' } }] }));
    const r = await handleApiRequest(createDeckStore(), req('POST', '/api/llm', { provider: 'openai', baseUrl: 'http://local:1234/v1', messages: [] }), { fetch });
    expect(fetch.mock.calls[0][0]).toBe('http://local:1234/v1/chat/completions');
    expect(r.body).toEqual({ text: 'hi from gpt' });
  });

  it.each([
    ['openai', 'https://api.openai.com/v1/chat/completions'],
    ['google', 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions'],
    ['openrouter', 'https://openrouter.ai/api/v1/chat/completions'],
  ])('sends a %s request, and its key, to that provider', async (provider, url) => {
    const fetch = vi.fn().mockResolvedValue(providerRes({ choices: [{ message: { content: 'hi' } }] }));
    const r = await handleApiRequest(createDeckStore(), req('POST', '/api/llm', { provider, apiKey: 'k', messages: [] }), { fetch });
    expect(fetch.mock.calls.map(([to, { headers }]) => [to, headers.Authorization])).toEqual([[url, 'Bearer k']]);
    expect(r.body).toEqual({ text: 'hi' });
  });

  it('forwards explicit model / maxTokens / temperature to anthropic', async () => {
    const fetch = vi.fn().mockResolvedValue(providerRes({ content: [{ text: 'x' }] }));
    await handleApiRequest(createDeckStore(), req('POST', '/api/llm', { provider: 'anthropic', model: 'claude-opus-4', maxTokens: 512, temperature: 0.1, apiKey: 'k', messages: [] }), { fetch });
    const sent = JSON.parse(fetch.mock.calls[0][1].body);
    expect(sent).toMatchObject({ model: 'claude-opus-4', max_tokens: 512, temperature: 0.1 });
  });

  it('forwards explicit model / maxTokens / temperature to openai-compatible', async () => {
    const fetch = vi.fn().mockResolvedValue(providerRes({ choices: [{ message: { content: 'x' } }] }));
    await handleApiRequest(createDeckStore(), req('POST', '/api/llm', { provider: 'openai', model: 'gpt-4.1', maxTokens: 256, temperature: 0.9, apiKey: 'k', messages: [] }), { fetch });
    const sent = JSON.parse(fetch.mock.calls[0][1].body);
    expect(sent).toMatchObject({ model: 'gpt-4.1', max_tokens: 256, temperature: 0.9 });
  });

  it('forwards top_p to the provider when given, omits it otherwise', async () => {
    const fetch = vi.fn().mockResolvedValue(providerRes({ content: [{ text: 'x' }] }));
    await handleApiRequest(createDeckStore(), req('POST', '/api/llm', { provider: 'anthropic', apiKey: 'k', topP: 0.9, messages: [] }), { fetch });
    expect(JSON.parse(fetch.mock.calls[0][1].body).top_p).toBe(0.9);
    fetch.mockResolvedValue(providerRes({ choices: [{ message: { content: 'x' } }] }));
    await handleApiRequest(createDeckStore(), req('POST', '/api/llm', { provider: 'openai', apiKey: 'k', topP: 0, messages: [] }), { fetch });
    expect(JSON.parse(fetch.mock.calls[1][1].body).top_p).toBe(0); // 0 is a real value, not "unset"
    await handleApiRequest(createDeckStore(), req('POST', '/api/llm', { provider: 'anthropic', apiKey: 'k', messages: [] }), { fetch });
    expect(JSON.parse(fetch.mock.calls[2][1].body)).not.toHaveProperty('top_p');
  });

  it('treats topP of 1 as unset — temperature stays (external callers bypass callLLM)', async () => {
    const fetch = vi.fn().mockResolvedValue(providerRes({ content: [{ text: 'x' }] }));
    await handleApiRequest(createDeckStore(), req('POST', '/api/llm', { provider: 'anthropic', apiKey: 'k', topP: 1, temperature: 0.6, messages: [] }), { fetch });
    const sent = JSON.parse(fetch.mock.calls[0][1].body);
    expect(sent).not.toHaveProperty('top_p');
    expect(sent.temperature).toBe(0.6);
  });

  it('sends top_p INSTEAD of temperature — sampling params are exclusive', async () => {
    // Claude 4+ rejects requests carrying both temperature and top_p (OpenAI
    // documents "alter one, not both"); the explicitly-configured one wins.
    const fetch = vi.fn().mockResolvedValue(providerRes({ content: [{ text: 'x' }] }));
    await handleApiRequest(createDeckStore(), req('POST', '/api/llm', { provider: 'anthropic', apiKey: 'k', topP: 0.9, temperature: 0.6, messages: [] }), { fetch });
    const sent = JSON.parse(fetch.mock.calls[0][1].body);
    expect(sent.top_p).toBe(0.9);
    expect(sent).not.toHaveProperty('temperature');
  });

  it('uses globalThis.fetch when no fetch dependency is injected', async () => {
    const g = vi.fn().mockResolvedValue(providerRes({ content: [{ text: 'global' }] }));
    vi.stubGlobal('fetch', g);
    const r = await handleApiRequest(createDeckStore(), req('POST', '/api/llm', { provider: 'anthropic', apiKey: 'k', messages: [] }));
    expect(g).toHaveBeenCalled();
    expect(r.body).toEqual({ text: 'global' });
    vi.unstubAllGlobals();
  });

  it('classifies a 200-with-error-body provider reply as a provider failure (not assistant text)', async () => {
    // Some OpenAI-compatible local servers report errors in a 2xx body; that
    // must reach the client as a classified error, never as a "reply".
    const fetch = vi.fn().mockResolvedValue(providerRes({ error: { message: 'model not loaded' } }));
    const r = await handleApiRequest(createDeckStore(), req('POST', '/api/llm', { provider: 'anthropic', apiKey: 'k' }), { fetch });
    expect(r.status).toBe(502);
    expect(r.body.error).toBe('model not loaded');
    expect(r.body.reason).toBe('provider');
  });

  it('forwards empty-string system prompt to Anthropic (not omitted)', async () => {
    const fetch = vi.fn().mockResolvedValue(providerRes({ content: [{ text: 'hi' }] }));
    await handleApiRequest(createDeckStore(), req('POST', '/api/llm', { provider: 'anthropic', apiKey: 'k', messages: [], system: '' }), { fetch });
    const sent = JSON.parse(fetch.mock.calls[0][1].body);
    expect(sent).toHaveProperty('system', '');
  });

  it('deduplicates existing system messages for OpenAI-compatible providers', async () => {
    const fetch = vi.fn().mockResolvedValue(providerRes({ choices: [{ message: { content: 'hi' } }] }));
    await handleApiRequest(createDeckStore(), req('POST', '/api/llm', { provider: 'openai', apiKey: 'k', messages: [{ role: 'system', content: 'old' }, { role: 'user', content: 'test' }], system: 'new' }), { fetch });
    const sent = JSON.parse(fetch.mock.calls[0][1].body);
    expect(sent.messages).toHaveLength(2);
    expect(sent.messages[0]).toEqual({ role: 'system', content: 'new' });
    expect(sent.messages[1]).toEqual({ role: 'user', content: 'test' });
  });

  it('returns 502 when the upstream call throws', async () => {
    const fetch = vi.fn().mockRejectedValue(new Error('network down'));
    const r = await handleApiRequest(createDeckStore(), req('POST', '/api/llm', { provider: 'anthropic', apiKey: 'k' }), { fetch });
    expect(r.status).toBe(502);
    expect(r.body.error).toBe('network down');
  });

  it('returns 502 with stringified error when thrown value has no message', async () => {
    const fetch = vi.fn().mockRejectedValue('raw error string');
    const r = await handleApiRequest(createDeckStore(), req('POST', '/api/llm', { provider: 'anthropic', apiKey: 'k' }), { fetch });
    expect(r.status).toBe(502);
    expect(r.body.error).toBe('raw error string');
  });

  it('forwards system prompt to Anthropic', async () => {
    const fetch = vi.fn().mockResolvedValue(providerRes({ content: [{ text: 'hi' }] }));
    await handleApiRequest(createDeckStore(), req('POST', '/api/llm', { provider: 'anthropic', apiKey: 'k', messages: [], system: 'You are a slide assistant.' }), { fetch });
    const sent = JSON.parse(fetch.mock.calls[0][1].body);
    expect(sent.system).toBe('You are a slide assistant.');
  });

  it('converts system prompt to a system message for OpenAI-compatible providers', async () => {
    const fetch = vi.fn().mockResolvedValue(providerRes({ choices: [{ message: { content: 'hi' } }] }));
    await handleApiRequest(createDeckStore(), req('POST', '/api/llm', { provider: 'openai', apiKey: 'k', messages: [{ role: 'user', content: 'test' }], system: 'You are a slide assistant.' }), { fetch });
    const sent = JSON.parse(fetch.mock.calls[0][1].body);
    expect(sent.messages[0]).toEqual({ role: 'system', content: 'You are a slide assistant.' });
    expect(sent.messages[1]).toEqual({ role: 'user', content: 'test' });
    expect(sent).not.toHaveProperty('system');
  });
});

describe('LLM proxy error classification', () => {
  it('returns 401 unconfigured for anthropic without a key — provider never called', async () => {
    const fetch = vi.fn();
    const r = await handleApiRequest(createDeckStore(), req('POST', '/api/llm', { provider: 'anthropic', messages: [] }), { fetch });
    expect(r.status).toBe(401);
    expect(r.body.reason).toBe('unconfigured');
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(['openai', 'google', 'openrouter'])('returns 401 unconfigured for %s at its own address without a key', async (provider) => {
    const fetch = vi.fn();
    const r = await handleApiRequest(createDeckStore(), req('POST', '/api/llm', { provider, messages: [] }), { fetch });
    expect([r.status, r.body.reason]).toEqual([401, 'unconfigured']);
    expect(fetch).not.toHaveBeenCalled();
  });

  // Its key must go nowhere else instead.
  it.each(['custom', 'someone-else'])('refuses a %s request without an address — no provider is called', async (provider) => {
    const fetch = vi.fn();
    const r = await handleApiRequest(createDeckStore(), req('POST', '/api/llm', { provider, apiKey: 'k', messages: [] }), { fetch });
    expect([r.status, r.body.reason]).toEqual([400, 'no-address']);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('proxies a custom call to its address, with its key or without one', async () => {
    const fetch = vi.fn().mockResolvedValue(providerRes({ choices: [{ message: { content: 'hi' } }] }));
    for (const apiKey of ['k', '']) {
      await handleApiRequest(createDeckStore(), req('POST', '/api/llm', { provider: 'custom', baseUrl: 'https://gw/v1', apiKey, messages: [] }), { fetch });
    }
    expect(fetch.mock.calls.map(([to, { headers }]) => [to, headers.Authorization]))
      .toEqual([['https://gw/v1/chat/completions', 'Bearer k'], ['https://gw/v1/chat/completions', 'Bearer ']]);
  });

  it('routes a keyless local-provider call to the default Ollama endpoint (not unconfigured, not api.openai.com)', async () => {
    // The Settings "Local" provider sends no apiKey and (today) no baseUrl.
    const fetch = vi.fn().mockResolvedValue(providerRes({ choices: [{ message: { content: 'hi from ollama' } }] }));
    const r = await handleApiRequest(createDeckStore(), req('POST', '/api/llm', { provider: 'local', messages: [] }), { fetch });
    expect(fetch.mock.calls[0][0]).toBe('http://localhost:11434/v1/chat/completions');
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ text: 'hi from ollama' });
  });

  it('lets an explicit baseUrl override the local default', async () => {
    const fetch = vi.fn().mockResolvedValue(providerRes({ choices: [{ message: { content: 'x' } }] }));
    await handleApiRequest(createDeckStore(), req('POST', '/api/llm', { provider: 'local', baseUrl: 'http://lmstudio:1234/v1', messages: [] }), { fetch });
    expect(fetch.mock.calls[0][0]).toBe('http://lmstudio:1234/v1/chat/completions');
  });

  it('proxies a keyless openai call when a custom baseUrl is set (local servers)', async () => {
    const fetch = vi.fn().mockResolvedValue(providerRes({ choices: [{ message: { content: 'local hi' } }] }));
    const r = await handleApiRequest(createDeckStore(), req('POST', '/api/llm', { provider: 'openai', baseUrl: 'http://localhost:11434/v1', messages: [] }), { fetch });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ text: 'local hi' });
  });

  it('passes a provider 401 through classified as auth (not unconfigured)', async () => {
    const fetch = vi.fn().mockResolvedValue(providerRes({ error: { message: 'invalid x-api-key' } }, { ok: false, status: 401 }));
    const r = await handleApiRequest(createDeckStore(), req('POST', '/api/llm', { provider: 'anthropic', apiKey: 'bad', messages: [] }), { fetch });
    expect(r.status).toBe(401);
    expect(r.body.error).toBe('invalid x-api-key');
    expect(r.body.reason).toBe('auth');
  });

  it('passes a provider 429 through classified as rate-limit', async () => {
    const fetch = vi.fn().mockResolvedValue(providerRes({ error: { message: 'rate limited' } }, { ok: false, status: 429 }));
    const r = await handleApiRequest(createDeckStore(), req('POST', '/api/llm', { provider: 'anthropic', apiKey: 'k', messages: [] }), { fetch });
    expect(r.status).toBe(429);
    expect(r.body.error).toBe('rate limited');
    expect(r.body.reason).toBe('rate-limit');
  });

  it('maps provider 5xx failures to 502 (bad gateway)', async () => {
    const fetch = vi.fn().mockResolvedValue(providerRes({ error: 'overloaded' }, { ok: false, status: 500 }));
    const r = await handleApiRequest(createDeckStore(), req('POST', '/api/llm', { provider: 'anthropic', apiKey: 'k', messages: [] }), { fetch });
    expect(r.status).toBe(502);
    expect(r.body.error).toBe('overloaded');
    expect(r.body.reason).toBe('provider');
  });

  it('falls back to a generic message when the provider error body is unreadable', async () => {
    const fetch = vi.fn().mockResolvedValue({ ok: false, status: 503, json: async () => { throw new Error('not json'); } });
    const r = await handleApiRequest(createDeckStore(), req('POST', '/api/llm', { provider: 'anthropic', apiKey: 'k', messages: [] }), { fetch });
    expect(r.status).toBe(502);
    expect(r.body.error).toBe('Provider error (503)');
    expect(r.body.reason).toBe('provider');
  });

  it('answers "No response" (not a crash) when a 2xx provider body is literal null', async () => {
    const fetch = vi.fn().mockResolvedValue(providerRes(null));
    const r = await handleApiRequest(createDeckStore(), req('POST', '/api/llm', { provider: 'anthropic', apiKey: 'k', messages: [] }), { fetch });
    expect(r.status).toBe(200);
    expect(r.body.text).toBe('No response');
  });

  it('answers 502 (not a crash) when the upstream rejects with a nullish value', async () => {
    const fetch = vi.fn().mockRejectedValue(null);
    const r = await handleApiRequest(createDeckStore(), req('POST', '/api/llm', { provider: 'anthropic', apiKey: 'k', messages: [] }), { fetch });
    expect(r.status).toBe(502);
  });

  const ask = (provider, reply, init, body = {}) => {
    const fetch = vi.fn().mockResolvedValue(providerRes(reply, init));
    return handleApiRequest(createDeckStore(), req('POST', '/api/llm', { provider, apiKey: 'k', messages: [], ...body }), { fetch })
      .then((r) => ({ ...r, sent: JSON.parse(fetch.mock.calls[0][1].body) }));
  };

  it('reads an error from Google, which puts it in an array, and its 400 for a bad key as auth', async () => {
    const bad = (message) => [[{ error: { code: 400, message, status: 'INVALID_ARGUMENT' } }], { ok: false, status: 400 }];
    expect((await ask('google', ...bad('Please pass a valid API key'))).body).toEqual({ error: 'Please pass a valid API key', reason: 'auth' });
    expect((await ask('google', ...bad('Unknown model'))).body).toEqual({ error: 'Unknown model', reason: 'provider' });
  });

  it('says what an OpenRouter 403 is about: a spent budget or a blocked region, not the key', async () => {
    const r = await ask('openrouter', { error: { code: 403, message: 'Budget limit exceeded' } }, { ok: false, status: 403 });
    expect([r.status, r.body]).toEqual([403, { error: 'Budget limit exceeded', reason: 'provider' }]);
    expect((await ask('openai', { error: { message: 'no' } }, { ok: false, status: 403 })).body.reason).toBe('auth');
  });

  it('reports a reply that failed part way, or was cut off before it began, as an error', async () => {
    const failed = await ask('openrouter', { choices: [{ message: { content: '{"lay' }, finish_reason: 'error', error: { message: 'Upstream died' } }] });
    expect([failed.status, failed.body]).toEqual([502, { error: 'Upstream died', reason: 'provider' }]);
    const unexplained = await ask('openrouter', { choices: [{ message: { content: 'x' }, finish_reason: 'error' }] });
    expect([unexplained.status, unexplained.body.reason]).toEqual([502, 'provider']);
    const cut = await ask('google', { choices: [{ message: {}, finish_reason: 'length' }] });
    expect([cut.status, cut.body.reason]).toEqual([502, 'provider']);
    expect(cut.body.error).toMatch(/cut off/);
    expect((await ask('openai', { choices: [{ message: { content: 'long' }, finish_reason: 'length' }] })).body).toEqual({ text: 'long' });
  });

  it('leaves a Gemini model room to think on top of the reply asked for', async () => {
    const reply = { choices: [{ message: { content: 'x' } }] };
    expect((await ask('google', reply, {}, { maxTokens: 1000 })).sent).toMatchObject({ reasoning_effort: 'low', max_tokens: 3048 });
    const { sent } = await ask('openai', reply, {}, { maxTokens: 1000 });
    expect(sent.max_tokens).toBe(1000);
    expect(sent).not.toHaveProperty('reasoning_effort');
  });

  it('every reason the proxy mints maps to specific (non-fallback) client copy', async () => {
    // Parity lock: the reason strings are a cross-module contract (minted here,
    // mapped in llmClient's LLM_ERROR_MESSAGES). A rename on one side must fail
    // this test instead of silently degrading to the generic fallback copy.
    const { describeLLMError } = await import('../lib/llmClient.js');
    const generic = describeLLMError(new Error('unclassified'));
    for (const reason of ['unconfigured', 'no-address', 'auth', 'rate-limit', 'provider']) {
      expect(describeLLMError({ reason, message: 'x' })).not.toBe(generic);
    }
  });
});

describe('slide insertion keeps a closing thanks slide last', () => {
  const closerDeck = () => ({
    title: 'T',
    sections: [{ id: 's1', name: 'Main', slides: ['a', 'z'] }],
    slides: [{ id: 'a', layout: 'text', title: 'A' }, { id: 'z', layout: 'thanks', title: 'Thanks' }],
  });

  it('MCP add_slide inserts before a trailing thanks closer', async () => {
    const store = createDeckStore(closerDeck());
    const r = await handleApiRequest(store, req('POST', '/api/mcp/tools/call', { name: 'add_slide', arguments: { title: 'New' } }));
    const id = r.body.result.id;
    expect(store.deck.sections[0].slides).toEqual(['a', id, 'z']);
  });

  it('POST /api/slides inserts before a trailing thanks closer', async () => {
    const store = createDeckStore(closerDeck());
    const r = await handleApiRequest(store, req('POST', '/api/slides', { title: 'New' }));
    expect(store.deck.sections[0].slides).toEqual(['a', r.body.id, 'z']);
  });

  it('appends normally when the deck does not end in a thanks slide', async () => {
    const store = createDeckStore({ title: 'T', sections: [{ id: 's1', name: 'M', slides: ['a'] }], slides: [{ id: 'a', layout: 'text' }] });
    const r = await handleApiRequest(store, req('POST', '/api/slides', { title: 'New' }));
    expect(store.deck.sections[0].slides).toEqual(['a', r.body.id]);
  });
});

describe('model migration (text fill → color)', () => {
  const legacyText = { id: 't', type: 'text', x: 0, y: 0, w: 10, h: 10, content: 'Hi', fill: '#ff0000' };
  const legacyDeck = () => ({ ...deck(), slides: [{ id: 'a', layout: 'blank', elements: [legacyText] }] });
  const ink = (store) => store.deck.slides[0].elements[0];

  it('migrates a legacy deck wrapped as the active one', () => {
    expect(ink(createDeckStore(legacyDeck())).color).toBe('#ff0000');
  });

  it('migrates decks restored from a persisted snapshot', () => {
    const store = createDeckStore({ decks: { d1: { id: 'd1', name: 'D', deck: legacyDeck(), updatedAt: 1 } }, activeId: 'd1' });
    expect(ink(store)).toMatchObject({ color: '#ff0000' });
    expect(ink(store)).not.toHaveProperty('fill');
  });

  it('migrates a deck that arrives by PUT /api/deck and POST /api/decks', async () => {
    const store = createDeckStore(deck());
    await handleApiRequest(store, req('PUT', '/api/deck', legacyDeck()));
    expect(ink(store).color).toBe('#ff0000');
    await handleApiRequest(store, req('POST', '/api/decks', { deck: legacyDeck() }));
    expect(ink(store).color).toBe('#ff0000');
  });

  it('migrates elements written through the MCP update_slide tool', async () => {
    const store = createDeckStore(deck());
    await handleApiRequest(store, req('POST', '/api/mcp/tools/call', { name: 'update_slide', arguments: { id: 'a', updates: { elements: [legacyText] } } }));
    expect(store.deck.slides.find((s) => s.id === 'a').elements[0]).toMatchObject({ color: '#ff0000' });
  });
});

describe('slide writes return the stored (migrated) slide', () => {
  const legacyText = { id: 't', type: 'text', x: 0, y: 0, w: 10, h: 10, content: 'Hi', fill: '#ff0000' };
  it('MCP add_slide and POST /api/slides echo the slide as stored', async () => {
    const store = createDeckStore(deck());
    const viaMcp = await handleApiRequest(store, req('POST', '/api/mcp/tools/call', { name: 'add_slide', arguments: { layout: 'blank', elements: [legacyText] } }));
    expect(viaMcp.body.result.elements[0]).toMatchObject({ color: '#ff0000' });
    expect(viaMcp.body.result.elements[0]).not.toHaveProperty('fill');
    const viaRest = await handleApiRequest(store, req('POST', '/api/slides', { layout: 'blank', elements: [legacyText] }));
    expect(viaRest.body.elements[0]).toMatchObject({ color: '#ff0000' });
    expect(viaRest.body.elements[0]).not.toHaveProperty('fill');
    expect(store.deck.slides.find((s) => s.id === viaRest.body.id)).toEqual(viaRest.body);
  });
});

describe('words written to the content of formatted text', () => {
  const paragraphs = [{ runs: [{ text: 'old', bold: true }] }];
  const text = { id: 't', type: 'text', x: 0, y: 0, w: 100, h: 50, color: '#000000', content: 'old', paragraphs };
  const deck = () => ({ title: 'D', sections: [{ id: 's', name: 'S', slides: ['a'] }], slides: [{ id: 'a', layout: 'blank', elements: [text] }] });
  const edited = { elements: [{ ...text, content: 'new' }] };
  it.each([
    ['update_slide', req('POST', '/api/mcp/tools/call', { name: 'update_slide', arguments: { id: 'a', updates: edited } })],
    ['PUT /api/slides/:id', req('PUT', '/api/slides/a', edited)],
    ['PUT /api/deck', req('PUT', '/api/deck', { ...deck(), slides: [{ ...deck().slides[0], ...edited }] })],
  ])('are kept, as plain text (%s)', async (_, request) => {
    const store = createDeckStore(deck());
    await handleApiRequest(store, request);
    expect(store.deck.slides[0].elements[0].content).toBe('new');
    expect(store.deck.slides[0].elements[0]).not.toHaveProperty('paragraphs');
  });
  it.each([
    ['add_slide', req('POST', '/api/mcp/tools/call', { name: 'add_slide', arguments: { layout: 'blank', ...edited } })],
    ['POST /api/slides', req('POST', '/api/slides', { layout: 'blank', ...edited })],
  ])('are kept on a copy of the slide too (%s)', async (_, request) => {
    const store = createDeckStore(deck());
    await handleApiRequest(store, request);
    expect(store.deck.slides[1].elements[0]).toMatchObject({ content: 'new' });
    expect(store.deck.slides[1].elements[0]).not.toHaveProperty('paragraphs');
  });
});
