import { useState, useRef } from 'react';
import Icon from '@stagecraft/react/components/ui/Icon.jsx';
import SoonTag from '@stagecraft/react/components/ui/SoonTag.jsx';
import { Button, IconButton } from '@stagecraft/react/components/ui/Primitives.jsx';
import { cn } from '@stagecraft/react/ui/utils.js';
import { useLayoutSize } from '@stagecraft/react/ui/layoutSize.jsx';
import { deckCardClasses } from '../deckCardClasses.js';
import { themeTint, initials, relativeTime } from '../../lib/decksApi.js';

// Turn a deck-library metadata record into the card view-model the grid renders.
function toCard(meta) {
  const name = meta.name || 'Untitled deck';
  return {
    id: meta.id,
    name,
    slides: meta.slides ?? 0,
    edited: meta.updatedAt ? relativeTime(meta.updatedAt) : '—',
    tint: themeTint(meta.theme),
    cover: initials(name),
    active: !!meta.active,
  };
}

function DeckCover({ deck }) {
  return (
    <div style={{ width: '100%', height: '100%', background: deck.tint, position: 'relative', color: 'white', overflow: 'hidden' }}>
      <div style={{ position: 'absolute', bottom: 10, left: 12, fontFamily: 'var(--f-mono)', fontSize: 10, opacity: 0.6 }}>{deck.slides} slides</div>
      <div style={{ position: 'absolute', top: 10, right: 12, fontFamily: 'var(--f-mono)', fontSize: 10, opacity: 0.7 }}>{deck.cover}</div>
      <div style={{ position: 'absolute', bottom: 14, right: 14, width: 34, height: 34, borderRadius: '50%', border: '1.5px solid rgba(255,255,255,0.3)' }}/>
      <div style={{ position: 'absolute', bottom: 20, right: 24, width: 18, height: 18, borderRadius: '50%', background: 'rgba(255,255,255,0.8)' }}/>
      <div style={{ position: 'absolute', left: '10%', top: '45%', fontSize: 15, fontWeight: 600, letterSpacing: '-0.02em', color: 'white', lineHeight: 1.1, maxWidth: '65%' }}>{deck.name}</div>
    </div>
  );
}

const TABLE_ROW = 'row grid grid-cols-[1fr_110px_120px_140px_100px] items-center border-b border-border px-3.5 py-2.5';
const MONO_CELL = 'font-mono text-[11px] text-muted-foreground';
const DECK_MENU_ITEM = 'control-reset block w-full text-left px-2.5 py-1.5 rounded-sm focus-ring';

function DeckMenu({ confirmingDelete, onRename, onDelete }) {
  return (
    <div className="absolute right-0 top-full z-10 min-w-[130px] rounded-[8px] border border-border bg-card p-1 shadow-md">
      <button type="button" className={cn(DECK_MENU_ITEM, 'text-foreground')} onClick={onRename}>Rename</button>
      <button
        type="button"
        className={cn(DECK_MENU_ITEM, 'text-destructive-text', confirmingDelete && 'bg-accent-wash')}
        style={{ fontWeight: confirmingDelete ? 600 : 400 }}
        onClick={onDelete}
      >{confirmingDelete ? 'Confirm delete' : 'Delete'}</button>
    </div>
  );
}

function RenameInput({ value, onChange, onFinish, grid }) {
  return (
    <input
      autoFocus
      className={cn('control-reset deck-rename focus-ring', grid && 'pointer-events-auto')}
      value={value}
      onClick={event => event.stopPropagation()}
      onChange={event => onChange(event.target.value)}
      onKeyDown={event => {
        if (event.key === 'Enter') onFinish(true);
        else if (event.key === 'Escape') onFinish(false);
      }}
      onBlur={() => onFinish(true)}
      style={{
        ...(grid ? { flex: 1, minWidth: 0 } : { width: '100%' }),
        font: 'inherit', fontSize: 13, padding: '2px 4px', borderRadius: 4,
        border: '1px solid var(--accent)', background: 'var(--bg)', color: 'var(--ink)',
      }}
    />
  );
}

// Greet by the local time of day: morning 5–11, afternoon 12–17, else evening.
function greeting(now) {
  const h = now.getHours();
  if (h >= 5 && h < 12) return 'Good morning.';
  if (h >= 12 && h < 18) return 'Good afternoon.';
  return 'Good evening.';
}

export default function HomeView({ decks = [], onOpenDeck, onNewDeck, onOpenTemplates, onStartWithAI, onImportPptx, onRenameDeck, onDeleteDeck, searchQuery = '', tabOnly = false }) {
  const [sortDir, setSortDir] = useState(null); // null = incoming order · 'desc' | 'asc' by edited time
  const [view, setView] = useState('grid');
  // Below the wide size the Library column goes (it has one working entry, and its room is the cards'); a
  // narrow screen also puts the cards two to a row.
  const layoutSize = useLayoutSize().size;
  const narrow = layoutSize === 'compact';
  const libraryShown = layoutSize === 'wide';
  const [menuId, setMenuId] = useState(null);   // card whose actions menu is open
  const [confirmingDelete, setConfirmingDelete] = useState(false); // delete armed in the open menu
  const [renaming, setRenaming] = useState(null); // card being renamed inline
  const [renameValue, setRenameValue] = useState('');

  // The Import card opens a native .pptx picker; the chosen file goes to the App
  // (which parses, saves and opens it). The value is reset so picking the same
  // file again still fires `change`.
  const fileRef = useRef(null);
  const onPickFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) onImportPptx?.(file);
  };
  const onNewCard = (id) => {
    if (id === 'tmpl') onOpenTemplates();
    else if (id === 'ai') onStartWithAI?.();
    else if (id === 'import') fileRef.current?.click();
    else onNewDeck(id);
  };

  const toggleMenu = (id) => { setMenuId(menuId === id ? null : id); setConfirmingDelete(false); };

  const deleteFromMenu = (id) => {
    if (!confirmingDelete) {
      setConfirmingDelete(true);
      return;
    }
    setMenuId(null);
    setConfirmingDelete(false);
    onDeleteDeck?.(id);
  };

  const q = searchQuery.trim().toLowerCase();
  const filtered = q ? decks.filter((d) => (d.name || '').toLowerCase().includes(q)) : decks;
  // Sort composes with search: order the filtered metas by edited time, then map to cards.
  const sorted = sortDir
    ? [...filtered].sort((a, b) => (sortDir === 'desc' ? 1 : -1) * ((b.updatedAt ?? 0) - (a.updatedAt ?? 0)))
    : filtered;
  const cards = sorted.map(toCard);

  // A rename session ends exactly once. Enter/blur both route here, and clearing
  // `renaming` unmounts the input which fires another blur — the ref makes that
  // re-entry a no-op (a stale-closure state check wouldn't, since the unmounting
  // input's handler closes over the pre-clear `renaming`). Escape ends without
  // committing.
  const renameSettled = useRef(false);
  const startRename = (card) => { renameSettled.current = false; setMenuId(null); setRenaming(card.id); setRenameValue(card.name); };
  // A list-row press that starts during that row's rename ends the rename (the input blurs on mousedown,
  // clearing `renaming` before the click arrives) and must not also open the deck.
  const rowPressDuringRename = useRef(false);
  const endRename = (id, commit) => {
    if (renameSettled.current) return;
    renameSettled.current = true;
    const name = renameValue.trim();
    setRenaming(null);
    if (commit && name) onRenameDeck?.(id, name);
  };

  // Only "All files" is a real view today; the rest are visible-but-not-yet
  // surfaces (honest UI) rendered non-interactive with a Soon tag.
  const sections = [
    { id: 'all',     label: 'All files', count: decks.length, icon: 'grid' },
    { id: 'recent',  label: 'Recent',    icon: 'history', soon: true },
    { id: 'starred', label: 'Starred',   icon: 'star',    soon: true },
    { id: 'trash',   label: 'Trash',     icon: 'trash',   soon: true },
  ];

  const newCards = [
    { id: 'blank',  title: 'Blank deck',    meta: '16:9 · 1920×1080', ico: 'plus',     primary: true },
    { id: 'ai',     title: 'Start with AI', meta: 'From a prompt',     ico: 'ai' },
    { id: 'tmpl',   title: 'From template', meta: '30+ templates',     ico: 'template' },
    { id: 'import', title: 'Import PowerPoint', meta: '.pptx',         ico: 'upload' },
  ];

  return (
    <div className={cn('home grid h-full min-h-0', libraryShown ? 'grid-cols-[220px_1fr]' : 'grid-cols-1')}>
      <aside className={cn('flex flex-col gap-0.5 overflow-y-auto border-r border-border bg-muted px-2 py-3', !libraryShown && 'hidden')}>
        <div className="px-2.5 pt-3 pb-1 font-mono text-[10.5px] tracking-[0.08em] text-[var(--ink-2)] uppercase">Library</div>
        {sections.map(s => (
          <div
            key={s.id}
            className={cn('side-item flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[12.5px]', s.soon ? 'is-soon cursor-default text-secondary-foreground hover:bg-secondary hover:text-foreground' : 'active cursor-pointer bg-accent-wash text-primary')}
            aria-disabled={s.soon || undefined}
          >
            <Icon name={s.icon} size={14} />
            <span>{s.label}</span>
            {s.soon
              ? <span className="ml-auto"><SoonTag /></span>
              : <span className="count ml-auto font-mono text-[10.5px] text-[var(--ink-2)]">{String(s.count).padStart(2, '0')}</span>}
          </div>
        ))}
      </aside>

      <main className={cn('home-main overflow-y-auto', narrow ? 'p-[20px_16px_40px] pb-[max(40px,env(safe-area-inset-bottom))]' : 'p-[28px_36px_60px]')}>
        <h1 className="m-0 mb-0.5 font-sans text-[22px] font-semibold tracking-[-0.02em]">{greeting(new Date())}</h1>
        <p className="home-sub mt-0 mb-6 text-[13px] text-muted-foreground">You have <b>{decks.length} {decks.length === 1 ? 'deck' : 'decks'}</b> in your library.{tabOnly && ' Decks are kept in this tab only and are gone when it reloads.'}</p>

        <input
          ref={fileRef} type="file" hidden onChange={onPickFile}
          accept=".pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation"
        />
        <div className={cn('home-actions mb-9 grid gap-2.5', narrow ? 'grid-cols-2' : 'grid-cols-4')}>
          {newCards.map(c => (
            <button
              key={c.id}
              type="button"
              className={cn('control-reset new-card relative flex w-full flex-col justify-between overflow-hidden rounded-lg border p-4 text-left aspect-[4/3] chrome-transition hover-lift hover:shadow-md focus-ring', c.primary ? 'primary border-foreground bg-foreground text-background' : 'border-border bg-card text-foreground hover:border-input')}
              onClick={() => onNewCard(c.id)}
              aria-label={`${c.title}${c.meta ? `, ${c.meta}` : ''}`}
            >
              <div className={`preview relative mb-3 flex-1 overflow-hidden rounded-md ${c.primary ? 'bg-black/20' : 'bg-muted'}`}>
                <div className={cn('grid size-full place-items-center', !c.primary && 'text-[var(--ink-3)]')}>
                  {c.primary
                    ? <div className="grid size-12 place-items-center rounded-xl border-[1.5px] border-dashed border-background/30">
                        <Icon name={c.ico} size={20}/>
                      </div>
                    : <Icon name={c.ico} size={22}/>}
                </div>
              </div>
              <div>
                <div className="title mb-0.5 text-[13px] font-[550]">{c.title}</div>
                <div className={`meta font-mono text-[11.5px] ${c.primary ? 'text-background/70' : 'text-muted-foreground'}`}>{c.meta}</div>
              </div>
            </button>
          ))}
        </div>

        <div className="mb-3.5 flex flex-wrap items-center justify-between gap-y-2">
          <h2 className="m-0 font-mono text-[13px] font-semibold tracking-[0.04em] text-muted-foreground uppercase">Your decks · {cards.length}</h2>
          <div className="flex items-center gap-3">
            <Button variant="ghost" icon="filter" soon>Filter</Button>
            <Button
              variant="ghost"
              icon="sort"
              className={sortDir ? 'active' : ''}
              aria-pressed={!!sortDir}
              title={sortDir === 'desc' ? 'Sorted by edited · newest first' : sortDir === 'asc' ? 'Sorted by edited · oldest first' : 'Sort by edited time'}
              onClick={() => setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))}
            >Edited</Button>
            <div className="flex gap-0.5">
              <IconButton name="grid"  active={view === 'grid'} title="Grid view" onClick={() => setView('grid')}/>
              <IconButton name="list"  active={view === 'list'} title="List view" onClick={() => setView('list')}/>
            </div>
          </div>
        </div>

        {cards.length === 0 ? (
          <div style={{ padding: '48px 0', textAlign: 'center', color: 'var(--ink-3)' }}>
            <Icon name="frame" size={28}/>
            {q ? (
              <p style={{ marginTop: 12 }}>No decks match &ldquo;{searchQuery}&rdquo;.</p>
            ) : (
              <>
                <p style={{ marginTop: 12 }}>No decks yet — create one to get started.</p>
                <Button variant="accent" icon="plus" onClick={() => onNewDeck()}>New deck</Button>
              </>
            )}
          </div>
        ) : view === 'grid' ? (
          <div className={cn('deck-grid mb-8 grid gap-3.5', narrow ? 'grid-cols-2' : 'grid-cols-4')}>
            {cards.map((d) => (
              <div key={d.id} className={cn('deck-card', deckCardClasses.card, renaming === d.id && 'cursor-default')}>
                <button
                  type="button"
                  className="control-reset deck-card-open absolute inset-0 z-1 h-full w-full rounded-[inherit] focus-ring-inset"
                  aria-label={`Open ${d.name}`}
                  onClick={event => { event.stopPropagation(); onOpenDeck(d.id); }}
                  hidden={renaming === d.id}
                />
                <div className={cn('pointer-events-none', deckCardClasses.cover)} aria-hidden="true">
                  <DeckCover deck={d}/>
                </div>
                <div className={deckCardClasses.detail} aria-hidden={renaming !== d.id}>
                  <div className={deckCardClasses.title}>
                    {renaming === d.id ? (
                      <RenameInput value={renameValue} onChange={setRenameValue} onFinish={commit => endRename(d.id, commit)} grid/>
                    ) : (
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.name}</span>
                    )}
                    {d.active && <span className={cn(deckCardClasses.badge, 'bg-accent-wash text-primary')}>LIVE</span>}
                  </div>
                  <div className={cn('sub', deckCardClasses.meta)}>
                    <span>{d.slides} slides</span>
                    <span className="text-[var(--ink-4)]">·</span>
                    <span>{d.edited}</span>
                  </div>
                </div>
                <div className="absolute top-2 right-2 z-2" onClick={event => event.stopPropagation()}>
                  <IconButton name="more-h" size={13} title={`Actions: ${d.name}`} onClick={() => toggleMenu(d.id)} />
                  {menuId === d.id && (
                    <DeckMenu confirmingDelete={confirmingDelete} onRename={() => startRename(d)} onDelete={() => deleteFromMenu(d.id)}/>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className={cn('deck-table rounded-lg border border-border bg-card', narrow && 'overflow-x-auto [&>.row]:min-w-[560px]')}>
            <div className={cn(TABLE_ROW, 'header rounded-t-lg bg-muted font-mono text-[10.5px] font-medium tracking-[0.05em] text-muted-foreground uppercase')}>
              <div>Name</div>
              <div>Slides</div>
              <div>Last edited</div>
              <div>Status</div>
              <div></div>
            </div>
            {cards.map((d) => (
              <div key={d.id} className={cn(TABLE_ROW, 'text-[12.5px] hover:bg-muted last:border-b-0', menuId === d.id && 'relative z-1')}
                onMouseDown={() => { rowPressDuringRename.current = renaming === d.id; }}
                onClick={event => {
                  // A click with detail 0 (keyboard or assistive) had no press, so no flag of its own.
                  if (event.detail === 0 || !rowPressDuringRename.current) onOpenDeck(d.id);
                  rowPressDuringRename.current = false;
                }}>
                <div className="flex items-center gap-2.5">
                  <div className="aspect-video w-10 shrink-0 overflow-hidden rounded-sm border border-border" aria-hidden="true" style={{ background: d.tint, color: 'white', display: 'grid', placeItems: 'center', fontFamily: 'var(--f-mono)', fontSize: 10, fontWeight: 700 }}>{d.cover}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    {renaming === d.id ? (
                      <RenameInput value={renameValue} onChange={setRenameValue} onFinish={commit => endRename(d.id, commit)}/>
                    ) : (
                      <button type="button" className="control-reset deck-row-open text-foreground text-left focus-ring" style={{ fontWeight: 550 }} aria-label={`Open ${d.name}`} onClick={event => { event.stopPropagation(); onOpenDeck(d.id); }}>{d.name}</button>
                    )}
                    <div className="font-mono text-[10px] text-muted-foreground">{d.id}.deck</div>
                  </div>
                </div>
                <div className={MONO_CELL}>{String(d.slides).padStart(2, '0')}</div>
                <div className={MONO_CELL}>{d.edited}</div>
                <div>
                  <span className={cn('font-mono text-[10.5px] px-2 py-0.5 rounded-[3px]', d.active ? 'bg-accent-wash text-primary' : 'bg-muted text-muted-foreground')}>
                    {d.active ? 'LIVE' : 'READY'}
                  </span>
                </div>
                <div className="relative" onClick={(e) => e.stopPropagation()}>
                  <IconButton name="more-h" size={13} title={`Actions: ${d.name}`} onClick={() => toggleMenu(d.id)} />
                  {menuId === d.id && (
                    <DeckMenu confirmingDelete={confirmingDelete} onRename={() => startRename(d)} onDelete={() => deleteFromMenu(d.id)}/>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
