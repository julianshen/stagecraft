import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { menuRowHighlightedClass, menuRowIdleClass, useRowPointer } from '../../ui/menu-parts.jsx';
import { Kbd } from '../../ui/kbd.jsx';
import { Dialog, DialogContent, DialogTitle } from '../../ui/dialog.jsx';

// ⌘K command palette: a filterable list of the editor commands that apply
// right now (from lib/commands.js). ↑/↓ move the highlight, Enter or a click
// runs the command and closes. Escape and the backdrop belong to the Dialog primitive.
// `getCommands(query)` returns [{ id, label, icon, kbd, run }].
export function CommandPalette({ getCommands, onClose }) {
  const paletteId = useId();
  const listId = `${paletteId}-list`;
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef(null);
  // Recomputed per query, not per hover (hover only moves the highlight).
  const commands = useMemo(() => getCommands(query), [getCommands, query]);
  // Keyed by command, so a filter that slides another command under the pointer counts as a new row; scoped
  // to the filter edit, so a command a filter hid and brought back counts as new too.
  const [edits, setEdits] = useState(0);
  const rowPointer = useRowPointer(id => setActive(commands.findIndex(c => c.id === id)), edits);
  const current = Math.min(active, Math.max(0, commands.length - 1));

  // The Dialog primitive returns focus to its trigger; the palette is opened from a shortcut, so it has no
  // trigger and remembers the element that had focus instead.
  useEffect(() => {
    const previous = document.activeElement;
    inputRef.current?.focus();
    return () => { if (previous && previous.isConnected) previous.focus?.({ preventScroll: true }); };
  }, []);

  // Closing gives focus back (onClose and the effect above) before a command runs, and the command may move it
  // on (Edit text opens a field on the slide). The dialog's own give-back comes later, so after a command it
  // would take focus from where the command put it.
  const ran = useRef(false);
  const run = (cmd) => { ran.current = true; onClose(); cmd.run(); };
  const keepCommandFocus = (event) => { if (ran.current) event.preventDefault(); };
  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(Math.max(0, Math.min(current + 1, commands.length - 1))); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(Math.max(current - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (commands[current]) run(commands[current]); }
  };

  // An overlay, not a block in the flow: PR-3 deleted `.palette*` and PR-6b deleted `.modal*`, so this
  // markup had been rendering under the status bar with no scrim. The Dialog primitive owns the portal,
  // the scrim and the focus trap; the panel sits near the top, the way a command palette should.
  return (
    <Dialog open onOpenChange={next => { if (!next) onClose(); }}>
      <DialogContent showClose={false} placement="top" aria-label="Command palette" className="w-[560px] gap-0 p-0" onCloseAutoFocus={keepCommandFocus}>
        <DialogTitle className="sr-only">Command palette</DialogTitle>
        {/* One ring on the row (focus-within), none on the input — the input keeps focus, the row shows it. */}
        <div className="palette-search box-border">
          <Icon name="search" size={13} />
          <input
            ref={inputRef}
            className="control-reset"
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={commands[current] ? `${paletteId}-${commands[current].id}` : undefined}
            placeholder="Type a command…"
            value={query}
            onChange={(e) => { setQuery(e.target.value); setActive(0); setEdits(n => n + 1); }}
            onKeyDown={onKeyDown}
          />
        </div>
        <ul className="palette-list max-h-[320px] overflow-auto p-1.5" id={listId} role="listbox">
          {commands.length === 0 && <li className="palette-empty px-2 py-3 text-[12.5px] text-muted-foreground">No matching commands</li>}
          {commands.map((c, i) => (
            <li
              key={c.id}
              id={`${paletteId}-${c.id}`}
              role="option"
              aria-selected={i === current}
              className={`ctx-item ${i === current ? menuRowHighlightedClass : menuRowIdleClass}`}
              {...rowPointer(c.id)}
              onClick={() => run(c)}
            >
              <span className="ico">{c.icon && <Icon name={c.icon} size={13} />}</span>
              <span className="lbl">{c.label}</span>
              {c.kbd && <Kbd>{c.kbd}</Kbd>}
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
