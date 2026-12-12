import { useRef, useState } from 'react';

const MOVE_KEYS = new Set(['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End']);

// Keyboard movement between Sorter cards. `groups` holds each section's slide ids in order; a section
// starts its own row, `columns` cards wide. Returns the id to focus, or undefined to stay put.
export function nextCardId(groups, id, key, columns) {
  const rows = groups.filter(group => group.length > 0);
  const flat = rows.flat();
  const at = flat.indexOf(id);
  if (at === -1) return undefined;
  if (key === 'ArrowRight') return flat[at + 1];
  if (key === 'ArrowLeft') return flat[at - 1];
  if (key === 'Home') return flat[0];
  if (key === 'End') return flat[flat.length - 1];
  if (key !== 'ArrowDown' && key !== 'ArrowUp') return undefined;

  const g = rows.findIndex(group => group.includes(id));
  const group = rows[g];
  const index = group.indexOf(id);
  const column = index % columns;
  const lastRowStart = size => Math.floor((size - 1) / columns) * columns;
  if (key === 'ArrowDown') {
    if (index < lastRowStart(group.length)) return group[Math.min(index + columns, group.length - 1)];
    const below = rows[g + 1];
    return below?.[Math.min(column, below.length - 1)];
  }
  if (index >= columns) return group[index - columns];
  const above = rows[g - 1];
  return above?.[Math.min(lastRowStart(above.length) + column, above.length - 1)];
}

// Each section's slides in order, skipping ids the flattened deck doesn't hold: one definition for both modes.
export function sectionSlides(deck, flat) {
  const byId = new Map(flat.map(slide => [slide.id, slide]));
  return deck.sections.map(sec => sec.slides.map(sid => byId.get(sid)).filter(Boolean));
}

// The accessible name of a Sorter card or outline row: its number and the title the outline shows.
export const slideTitle = slide => slide.title || slide.subtitle || '(untitled)';
export const slideLabel = (slide, index) => `Slide ${index + 1}: ${slideTitle(slide)}`;

// One tab stop for a set of cards (the last focused, else the selected, else the first), with the arrow keys,
// Home and End moving focus between them. `onEnter`, when given, replaces Enter's native click for a card.
export function useCardFocus(groups, active, columns) {
  const rootRef = useRef(null);
  const [focusedId, setFocusedId] = useState(null);
  const ids = groups.flat();
  const tabStop = ids.includes(focusedId) ? focusedId : ids.includes(active) ? active : ids[0];
  const cardProps = (id, onEnter) => ({
    'data-card': id,
    tabIndex: id === tabStop ? 0 : -1,
    onFocus: () => setFocusedId(id),
    onKeyDown: event => {
      // A held modifier makes it someone else's shortcut (Mod+Enter presents, Alt+Left goes back), so
      // the key keeps bubbling; Enter's native button activation is cancelled so a row can't open as well.
      if (event.altKey || event.ctrlKey || event.metaKey) {
        if (event.key === 'Enter') event.preventDefault();
        return;
      }
      if (event.key === 'Enter' && onEnter) {
        event.preventDefault();
        onEnter();
        return;
      }
      if (!MOVE_KEYS.has(event.key)) return;
      event.preventDefault();
      const next = nextCardId(groups, id, event.key, columns);
      [...rootRef.current.querySelectorAll('[data-card]')].find(card => card.dataset.card === next)?.focus();
    },
  });
  return { rootRef, cardProps };
}
