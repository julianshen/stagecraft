import React, { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Sheet } from './sheet.jsx';

afterEach(cleanup);

function Demo({ side }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="stagecraft-editor">
      <button type="button" onClick={() => setOpen(true)}>Open tools</button>
      <Sheet open={open} onOpenChange={setOpen} title="Insert" side={side}>
        <button type="button">First</button>
        <input aria-label="Name" />
        <button type="button">Last</button>
      </Sheet>
    </div>
  );
}

describe('Sheet', () => {
  it('opens as a labelled modal dialog and holds focus inside', async () => {
    const user = userEvent.setup();
    render(<Demo />);
    await user.click(screen.getByRole('button', { name: 'Open tools' }));
    const sheet = await screen.findByRole('dialog', { name: 'Insert' });
    expect(sheet).toHaveAttribute('data-side', 'bottom');
    expect(sheet.contains(document.activeElement)).toBe(true);
    for (let i = 0; i < 6; i += 1) {
      await user.tab();
      expect(sheet.contains(document.activeElement)).toBe(true);
    }
  });

  // Focus on the Close button drew its focus ring on every open, after a tap as much as after a key.
  it('opens with focus on the sheet itself, and Tab reaches Close first', async () => {
    const user = userEvent.setup();
    render(<Demo />);
    await user.click(screen.getByRole('button', { name: 'Open tools' }));
    const sheet = await screen.findByRole('dialog', { name: 'Insert' });
    await waitFor(() => expect(sheet).toHaveFocus());
    await user.tab();
    expect(screen.getByRole('button', { name: 'Close Insert' })).toHaveFocus();
  });

  it.each([
    ['the close button', (user) => user.click(screen.getByRole('button', { name: 'Close Insert' }))],
    ['Escape', (user) => user.keyboard('{Escape}')],
    ['a press on the backdrop', (user) => user.click(document.querySelector('[data-sheet-backdrop]'))],
  ])('closes by %s and gives focus back to what opened it', async (_, close) => {
    const user = userEvent.setup();
    render(<Demo />);
    const opener = screen.getByRole('button', { name: 'Open tools' });
    await user.click(opener);
    await screen.findByRole('dialog', { name: 'Insert' });
    await close(user);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(opener).toHaveFocus();
  });

  it('keeps keys typed in it from the page behind, and still closes on Escape', async () => {
    const user = userEvent.setup();
    const heard = [];
    const listen = (event) => heard.push(event.key);
    window.addEventListener('keydown', listen);
    try {
      render(<Demo />);
      await user.click(screen.getByRole('button', { name: 'Open tools' }));
      await screen.findByRole('dialog', { name: 'Insert' });
      await user.keyboard('{Control>}z{/Control}');
      // In a field, where Enter presses nothing: the host's Present is Mod+Enter.
      await user.click(screen.getByRole('textbox', { name: 'Name' }));
      await user.keyboard('{Meta>}{Enter}{/Meta}b');
      expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('b');
      expect(heard.filter((key) => ['z', 'Enter', 'b'].includes(key))).toEqual([]);
      await user.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    } finally {
      window.removeEventListener('keydown', listen);
    }
  });

  it('gives focus to the fallback when what opened it is gone', async () => {
    const user = userEvent.setup();
    function Handoff() {
      const [open, setOpen] = useState(false);
      const [gone, setGone] = useState(false);
      return (
        <div className="stagecraft-editor">
          <button type="button" data-testid="stays">Stays</button>
          {!gone && <button type="button" onClick={() => { setOpen(true); setGone(true); }}>Leaves</button>}
          <Sheet open={open} onOpenChange={setOpen} title="Edit" fallbackFocus={() => screen.getByTestId('stays')}>
            <button type="button">Inside</button>
          </Sheet>
        </div>
      );
    }
    render(<Handoff />);
    await user.click(screen.getByRole('button', { name: 'Leaves' }));
    await screen.findByRole('dialog', { name: 'Edit' });
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByTestId('stays')).toHaveFocus();
  });

  it('can sit on the right as a drawer', async () => {
    const user = userEvent.setup();
    render(<Demo side="right" />);
    await user.click(screen.getByRole('button', { name: 'Open tools' }));
    expect(await screen.findByRole('dialog', { name: 'Insert' })).toHaveAttribute('data-side', 'right');
  });

  it('renders nothing while closed', () => {
    render(<Demo />);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText('First')).toBeNull();
  });
});
