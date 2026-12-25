// A deck's cover on Home: its first slide where asked for one, else (and until it arrives) the coloured tile.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { stubLocalStorage } from '../../../../tests/helpers/localStorage.js';
import { generalSettings } from '@stagecraft/react/lib/generalSettings.js';
import DeckCover from './DeckCover.jsx';

// jsdom has no canvas to look at (tests/canvas-renderer.browser.test.jsx has): this stands for the one the slide is drawn on.
vi.mock('@stagecraft/react/components/ui/SlideCanvas.jsx', () => ({
  default: ({ slide, num, total }) => {
    if (slide.title?.not) throw new Error('cannot be drawn');
    return <p data-elements={JSON.stringify(slide.elements)}>{slide.title} {num}/{total}</p>;
  },
}));

stubLocalStorage();
const card = { id: 'd 1', name: 'Plan', slides: 3, tint: 'red', cover: 'P', updatedAt: 1 };
const coverOf = (title) => ({ slide: { id: 'a', layout: 'text', title, body: 'B', sectionName: 'Intro' }, total: 3, deck: { title: 'Plan', author: 'Ada' } });
const answer = (body, ok = true) => vi.fn(async () => ({ ok, status: ok ? 200 : 500, json: async () => body }));
const show = async (deck = card, picture = true) => {
  const view = render(<DeckCover deck={deck} picture={picture} />);
  await act(async () => {});
  return { ...view, update: async (next) => { view.rerender(<DeckCover deck={next} picture={picture} />); await act(async () => {}); } };
};

beforeEach(() => {
  generalSettings.write({ ...generalSettings.defaults, canvasRenderer: true });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({});
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('<DeckCover>', () => {
  it('shows the tile, and asks for nothing, unless asked for the picture', async () => {
    vi.stubGlobal('fetch', answer(coverOf('First')));
    const { container } = await show(card, false);
    expect(fetch).not.toHaveBeenCalled();
    expect(container.textContent).toContain('3 slides');
  });

  it('shows the deck\'s first slide in place of the tile', async () => {
    vi.stubGlobal('fetch', answer(coverOf('First')));
    const { container } = await show();
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(['/api/decks/d%201/cover']);
    expect(container.textContent).toContain('First');
    expect(container.textContent).toContain('1/3');
    expect(container.textContent).not.toContain('3 slides');
  });

  it('leaves out a picture from outside the deck: browsing Home must not fetch it', async () => {
    const image = (id, src) => ({ id, type: 'image', x: 0, y: 0, w: 100, h: 100, src });
    const own = 'data:image/png;base64,iVBORw0KGgo=';
    const elements = [image('a', 'https://example.com/a.png'), null, image('b', '//example.com/b.png'), image('c', own), image('d', '/d.png'), { id: 't', type: 'text', x: 0, y: 0, w: 500, h: 100, content: 'Words', color: '#000000' }];
    vi.stubGlobal('fetch', answer({ ...coverOf('x'), slide: { id: 's', layout: 'blank', elements } }));
    const { container } = await show();
    const shown = JSON.parse(container.querySelector('[data-elements]').dataset.elements);
    expect(shown.map((el) => el?.id)).toEqual([undefined, 'c', 't']);
  });

  it('keeps the tile where the slide would show as HTML, whose fills can name a picture elsewhere', async () => {
    const elements = [{ id: 'r', type: 'rect', x: 0, y: 0, w: 100, h: 100, fill: 'url(https://example.com/a.png)' }];
    vi.stubGlobal('fetch', answer({ ...coverOf('x'), slide: { id: 's', layout: 'mystery', title: 'Strange', elements } }));
    const { container } = await show();
    expect(container.textContent).toContain('3 slides');
    expect(container.textContent).not.toContain('Strange');
  });

  it('asks again when the deck was edited, and not for another render', async () => {
    vi.stubGlobal('fetch', answer(coverOf('First')));
    const { container, update } = await show();
    await update({ ...card });
    expect(fetch).toHaveBeenCalledTimes(1);
    vi.stubGlobal('fetch', answer(coverOf('Second')));
    await update({ ...card, updatedAt: 2 });
    expect(container.textContent).toContain('Second');
  });

  it('keeps the tile for a deck with no slides, a failed request, and a slide that cannot be drawn', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const broken = { ...coverOf('x'), slide: { id: 'a', layout: 'text', title: { not: 'text' } } };
    for (const fetchFn of [answer({ ...coverOf('x'), slide: null }), answer({}, false), answer(broken)]) {
      vi.stubGlobal('fetch', fetchFn);
      const { container, unmount } = await show();
      expect(fetchFn).toHaveBeenCalled();
      expect(container.textContent).toContain('3 slides');
      unmount();
    }
  });

  it('tries again once a slide that could not be drawn is edited', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('fetch', answer({ ...coverOf('x'), slide: { id: 'a', layout: 'text', title: { not: 'text' } } }));
    const { container, update } = await show();
    vi.stubGlobal('fetch', answer(coverOf('Mended')));
    await update({ ...card, updatedAt: 2 });
    expect(container.textContent).toContain('Mended');
  });
});
