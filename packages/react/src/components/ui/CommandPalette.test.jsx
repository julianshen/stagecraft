import { cleanup, render, within } from '@testing-library/react';
import { CommandPalette } from './CommandPalette.jsx';

// The palette is a modal overlay now (Dialog primitive): one at a time is the real contract, because a
// second modal marks the first `aria-hidden`. The ARIA wiring still has to be per instance, so each mount
// is checked on its own and the two id sets compared.
const getCommands = () => [{ id: 'slide.new', label: 'New slide', run: () => {} }];

const wire = () => {
  const { getByRole } = render(<CommandPalette getCommands={getCommands} onClose={() => {}} />);
  const dialog = getByRole('dialog');
  const input = within(dialog).getByRole('combobox');
  expect(document.getElementById(input.getAttribute('aria-controls'))).toBe(within(dialog).getByRole('listbox'));
  expect(document.getElementById(input.getAttribute('aria-activedescendant'))).toBe(within(dialog).getByRole('option'));
  return {
    listId: input.getAttribute('aria-controls'),
    optionId: input.getAttribute('aria-activedescendant'),
  };
};

it('keeps ARIA references within each palette, and unique per instance', () => {
  const first = wire();
  cleanup();
  const second = wire();
  expect(first.listId).not.toBe(second.listId);
  expect(first.optionId).not.toBe(second.optionId);
});
