import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { page } from 'vitest/browser';

import { editorChromeCss } from './helpers/editorChromeCss.js';
import slidesCss from '../packages/react/src/styles/slides.css?raw';
import uiCss from '../packages/react/src/styles/ui.css?raw';
import HomeView from '../apps/playground/src/components/views/HomeView.jsx';
import TemplatePicker from '../apps/playground/src/components/modals/TemplatePicker.jsx';
import ExportModal from '../apps/playground/src/components/modals/ExportModal.jsx';
import { AiDeckModal } from '../apps/playground/src/components/modals/AiDeckModal.jsx';
import ThumbsPane from '../packages/react/src/components/editor/ThumbsPane.jsx';

beforeAll(() => {
  for (const text of [uiCss, editorChromeCss, slidesCss]) {
    const style = document.createElement('style');
    style.textContent = text;
    document.head.append(style);
  }
});
afterEach(cleanup);

const deck = {
  id: 'deck-1', title: 'Keyboard deck', slides: [{ id: 'slide-1', elements: [] }],
};

describe('modal focus return', () => {
  it.each([
    ['Export', close => <ExportModal deck={deck} onClose={close} />],
    ['Templates', close => <TemplatePicker onClose={close} onPick={vi.fn()} />],
    ['Start with AI', close => <AiDeckModal onClose={close} onCreate={vi.fn()} />],
  ])('%s returns focus to the opener when dismissed', async (_name, modal) => {
    const user = userEvent.setup();
    function Harness() {
      const [open, setOpen] = React.useState(false);
      return <div className="stagecraft-editor" data-theme="light">
        <button type="button" onClick={() => setOpen(true)}>Open {_name}</button>
        {open && modal(() => setOpen(false))}
      </div>;
    }

    render(<Harness />);
    const opener = screen.getByRole('button', { name: `Open ${_name}` });
    await user.click(opener);
    await screen.findByRole('dialog');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(opener).toHaveFocus();
  });
});

describe('keyboard reachability on the Files and template surfaces', () => {
  it('opens the new-deck, AI, template, import, and deck cards from the keyboard', async () => {
    const user = userEvent.setup();
    const onNewDeck = vi.fn();
    const onStartWithAI = vi.fn();
    const onOpenTemplates = vi.fn();
    const onOpenDeck = vi.fn();
    const { container } = render(<div className="stagecraft-editor" data-theme="light"><HomeView
      decks={[{ id: 'd1', name: 'Quarterly plan', slides: 4, theme: 'indigo' }]}
      onNewDeck={onNewDeck} onStartWithAI={onStartWithAI}
      onOpenTemplates={onOpenTemplates} onOpenDeck={onOpenDeck}
    /></div>);
    const fileInput = container.querySelector('input[type="file"]');
    const fileClick = vi.spyOn(fileInput, 'click');

    for (const [name, callback, args] of [
      ['Blank deck', onNewDeck, ['blank']],
      ['Start with AI', onStartWithAI, []],
      ['From template', onOpenTemplates, []],
      ['Import PowerPoint', fileClick, []],
      ['Open Quarterly plan', onOpenDeck, ['d1']],
    ]) {
      const button = screen.getByRole('button', { name: new RegExp(name, 'i') });
      button.focus();
      await user.keyboard('{Enter}');
      expect(callback).toHaveBeenCalledWith(...args);
    }

    onOpenDeck.mockClear();
    await user.click(screen.getByRole('button', { name: 'List view' }));
    const rowOpen = screen.getByRole('button', { name: 'Open Quarterly plan' });
    rowOpen.focus();
    await user.keyboard('{Enter}');
    expect(onOpenDeck).toHaveBeenCalledWith('d1');
  });

  it('opens a template card with Enter', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    render(<div className="stagecraft-editor" data-theme="light"><TemplatePicker onClose={vi.fn()} onPick={onPick}/></div>);
    const atlas = screen.getByRole('button', { name: /Atlas/i });
    atlas.focus();
    await user.keyboard('{Enter}');
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ name: 'Atlas' }));
  });

  it('moves through rail thumbnails with arrow keys and selects with Enter', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    const flat = [
      { id: 'slide-1', elements: [] },
      { id: 'slide-2', elements: [] },
    ];
    render(<div className="stagecraft-editor" data-theme="light"><ThumbsPane
      flat={flat}
      sections={[{ id: 'section-1', name: 'Section 1', slides: flat.map(slide => slide.id) }]}
      curId="slide-1"
      onPick={onPick}
      renderSlide={slide => <div>{slide.id} preview</div>}
    /></div>);
    const first = screen.getByRole('button', { name: 'Slide 1' });
    first.focus();
    await user.keyboard('{ArrowDown}');
    const second = screen.getByRole('button', { name: 'Slide 2' });
    expect(second).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(onPick).toHaveBeenCalledWith('slide-2');
  });

  it('keeps a Tab stop on a surviving thumbnail after deleting the current slide', async () => {
    const user = userEvent.setup();
    function Harness() {
      const [flat, setFlat] = React.useState([
        { id: 'slide-1', elements: [] },
        { id: 'slide-2', elements: [] },
      ]);
      const [curId, setCurId] = React.useState('slide-2');
      const sections = [{ id: 'section-1', name: 'Section 1', slides: flat.map(slide => slide.id) }];
      return <>
        <ThumbsPane flat={flat} sections={sections} curId={curId} onPick={setCurId} renderSlide={slide => <div>{slide.id}</div>} />
        <button type="button" onClick={() => { setFlat(slides => slides.filter(slide => slide.id !== curId)); setCurId('slide-1'); }}>
          Delete current slide
        </button>
      </>;
    }

    render(<div className="stagecraft-editor" data-theme="light"><Harness /></div>);
    screen.getByRole('button', { name: 'Slide 2' }).focus();
    await user.click(screen.getByRole('button', { name: 'Delete current slide' }));
    expect(screen.queryByRole('button', { name: 'Slide 2' })).toBeNull();

    screen.getByRole('button', { name: 'Rename: Section 1' }).focus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Slide 1' })).toHaveFocus();
  });

  it('uses Home and End to reach the first and last rail thumbnails', async () => {
    const user = userEvent.setup();
    const flat = [
      { id: 'slide-1', elements: [] },
      { id: 'slide-2', elements: [] },
      { id: 'slide-3', elements: [] },
    ];
    render(<div className="stagecraft-editor" data-theme="light"><ThumbsPane
      flat={flat}
      sections={[{ id: 'section-1', name: 'Section 1', slides: flat.map(slide => slide.id) }]}
      curId="slide-1"
      onPick={() => {}}
      renderSlide={slide => <div>{slide.id}</div>}
    /></div>);

    const first = screen.getByRole('button', { name: 'Slide 1' });
    first.focus();
    await user.keyboard('{End}');
    expect(screen.getByRole('button', { name: 'Slide 3' })).toHaveFocus();
    await user.keyboard('{Home}');
    expect(first).toHaveFocus();
  });

  it('scrolls the rail when keyboard navigation moves focus beyond its viewport', async () => {
    const user = userEvent.setup();
    const flat = Array.from({ length: 12 }, (_, index) => ({ id: `slide-${index + 1}`, elements: [] }));
    const { container } = render(<div className="stagecraft-editor" data-theme="light">
      <ThumbsPane
        flat={flat}
        sections={[{ id: 'section-1', name: 'Section 1', slides: flat.map(slide => slide.id) }]}
        curId="slide-1"
        onPick={() => {}}
        renderSlide={slide => <div>{slide.id}</div>}
      />
    </div>);
    const rail = container.querySelector('[aria-label="Slide navigation"]');
    const viewport = rail.querySelector('.thumbs');
    rail.style.height = '260px';
    rail.style.width = '220px';
    expect(viewport.scrollHeight).toBeGreaterThan(viewport.clientHeight);

    const first = screen.getByRole('button', { name: 'Slide 1' });
    first.focus();
    await user.keyboard('{End}');
    const last = screen.getByRole('button', { name: 'Slide 12' });
    expect(last).toHaveFocus();
    const viewportRect = viewport.getBoundingClientRect();
    const lastRect = last.getBoundingClientRect();
    expect(lastRect.top).toBeGreaterThanOrEqual(viewportRect.top);
    expect(lastRect.bottom).toBeLessThanOrEqual(viewportRect.bottom);

    first.focus();
    for (let index = 0; index < 11; index += 1) await user.keyboard('{ArrowDown}');
    expect(last).toHaveFocus();
    const arrowRect = last.getBoundingClientRect();
    expect(arrowRect.top).toBeGreaterThanOrEqual(viewport.getBoundingClientRect().top);
    expect(arrowRect.bottom).toBeLessThanOrEqual(viewport.getBoundingClientRect().bottom);
  });

  it('moves the single rail tab stop across sections and Home/End span the deck', async () => {
    const user = userEvent.setup();
    const flat = [
      { id: 'slide-1', elements: [] },
      { id: 'slide-2', elements: [] },
      { id: 'slide-3', elements: [] },
      { id: 'slide-4', elements: [] },
    ];
    render(<div className="stagecraft-editor" data-theme="light"><ThumbsPane
      flat={flat}
      sections={[
        { id: 'section-1', name: 'Section 1', slides: ['slide-1', 'slide-2'] },
        { id: 'section-2', name: 'Section 2', slides: ['slide-3', 'slide-4'] },
      ]}
      curId="slide-2"
      onPick={() => {}}
      renderSlide={slide => <div>{slide.id}</div>}
    /></div>);

    const lastInFirstSection = screen.getByRole('button', { name: 'Slide 2' });
    lastInFirstSection.focus();
    await user.keyboard('{ArrowDown}');
    const firstInSecondSection = screen.getByRole('button', { name: 'Slide 3' });
    expect(firstInSecondSection).toHaveFocus();
    await user.keyboard('{End}');
    expect(screen.getByRole('button', { name: 'Slide 4' })).toHaveFocus();
    await user.keyboard('{Home}');
    expect(screen.getByRole('button', { name: 'Slide 1' })).toHaveFocus();
  });

  it('roves only among expanded-section slides after the current section collapses', async () => {
    const user = userEvent.setup();
    const flat = [
      { id: 'slide-1', elements: [] },
      { id: 'slide-2', elements: [] },
      { id: 'slide-3', elements: [] },
      { id: 'slide-4', elements: [] },
    ];
    render(<div className="stagecraft-editor" data-theme="light"><ThumbsPane
      flat={flat}
      sections={[
        { id: 'section-1', name: 'Section 1', slides: ['slide-1', 'slide-2'] },
        { id: 'section-2', name: 'Section 2', slides: ['slide-3', 'slide-4'] },
      ]}
      curId="slide-2"
      onPick={() => {}}
      renderSlide={slide => <div>{slide.id}</div>}
    /></div>);

    await user.click(document.querySelector('button[data-section-id="section-1"]'));
    expect(screen.queryByRole('button', { name: 'Slide 2' })).toBeNull();
    const firstVisible = screen.getByRole('button', { name: 'Slide 3' });
    await waitFor(() => expect(firstVisible).toHaveAttribute('tabindex', '0'));

    screen.getByRole('button', { name: /Rename: Section 2/ }).focus();
    await user.tab();
    await user.tab();
    expect(firstVisible).toHaveFocus();
    await user.keyboard('{ArrowUp}');
    expect(firstVisible).toHaveFocus();
    await user.keyboard('{End}');
    expect(screen.getByRole('button', { name: 'Slide 4' })).toHaveFocus();
    await user.keyboard('{Home}');
    expect(firstVisible).toHaveFocus();
  });
});

