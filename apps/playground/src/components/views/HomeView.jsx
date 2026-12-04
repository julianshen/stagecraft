import { useState, useRef } from 'react';
import Icon from '@stagecraft/react/components/ui/Icon.jsx';
import SoonTag from '@stagecraft/react/components/ui/SoonTag.jsx';
import { Button, IconButton } from '@stagecraft/react/components/ui/Primitives.jsx';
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
      <div style={{ position: 'absolute', bottom: 10, left: 12, fontFamily: 'var(--f-mono)', fontSize: 9, opacity: 0.6 }}>{deck.slides} slides</div>
      <div style={{ position: 'absolute', top: 10, right: 12, fontFamily: 'var(--f-mono)', fontSize: 9, opacity: 0.7 }}>{deck.cover}</div>
      <div style={{ position: 'absolute', bottom: 14, right: 14, width: 34, height: 34, borderRadius: '50%', border: '1.5px solid rgba(255,255,255,0.3)' }}/>
      <div style={{ position: 'absolute', bottom: 20, right: 24, width: 18, height: 18, borderRadius: '50%', background: 'rgba(255,255,255,0.8)' }}/>
      <div style={{ position: 'absolute', left: '10%', top: '45%', fontSize: 15, fontWeight: 600, letterSpacing: '-0.02em', color: 'white', lineHeight: 1.1, maxWidth: '65%' }}>{deck.name}</div>
    </div>
  );
}

// Greet by the local time of day: morning 5–11, afternoon 12–17, else evening.
function greeting(now) {
  const h = now.getHours();
  if (h >= 5 && h < 12) return 'Good morning.';
  if (h >= 12 && h < 18) return 'Good afternoon.';
  return 'Good evening.';
}

export default function HomeView({ decks = [], onOpenDeck, onNewDeck, onOpenTemplates, onStartWithAI, onImportPptx, onRenameDeck, onDeleteDeck, searchQuery = '' }) {
  const [sortDir, setSortDir] = useState(null); // null = incoming order · 'desc' | 'asc' by edited time
  const [view, setView] = useState('grid');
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
    <div className="home grid h-full min-h-0 grid-cols-[220px_1fr]">
      <aside className="home-side flex flex-col gap-[2px] overflow-y-auto border-r border-border bg-muted px-2 py-3">
        <div className="group-label px-[10px] pt-3 pb-1 font-mono text-[10px] tracking-[0.08em] text-[var(--ink-4)] uppercase">Library</div>
        {sections.map(s => (
          <div
            key={s.id}
            className={`side-item flex cursor-pointer items-center gap-[10px] rounded-md px-[10px] py-1.5 text-[12.5px] ${s.soon ? 'is-soon text-[var(--ink-2)] hover:bg-secondary hover:text-foreground' : 'active bg-accent-wash text-primary hover:bg-accent-wash hover:text-primary'}`}
            aria-disabled={s.soon || undefined}
            style={s.soon ? { cursor: 'default' } : undefined}
          >
            <Icon name={s.icon} size={14} />
            <span>{s.label}</span>
            {s.soon
              ? <span style={{ marginLeft: 'auto' }}><SoonTag /></span>
              : <span className="count ml-auto font-mono text-[10.5px] text-[var(--ink-4)]">{String(s.count).padStart(2, '0')}</span>}
          </div>
        ))}
      </aside>

      <main className="home-main overflow-y-auto p-[28px_36px_60px]">
        <h1 className="m-0 mb-[2px] font-sans text-[22px] font-semibold tracking-[-0.02em]">{greeting(new Date())}</h1>
        <p className="home-sub mt-0 mb-6 text-[13px] text-muted-foreground">You have <b>{decks.length} {decks.length === 1 ? 'deck' : 'decks'}</b> in your library.</p>

        <input
          ref={fileRef} type="file" hidden onChange={onPickFile}
          accept=".pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation"
        />
        <div className="home-actions mb-9 grid grid-cols-4 gap-[10px]">
          {newCards.map(c => (
            <button
              key={c.id}
              type="button"
              className={`new-card relative flex w-full flex-col justify-between overflow-hidden rounded-xl !border !p-4 text-left aspect-[4/3] cursor-pointer transition-[border-color,transform,box-shadow] duration-[120ms] ease-[ease] hover:[transform:translateY(-2px)] hover:shadow-md focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-primary focus-visible:outline-offset-2 motion-reduce:hover:[transform:none] ${c.primary ? 'primary !border-foreground !bg-foreground !text-background hover:!border-foreground' : '!border-border !bg-card !text-foreground hover:!border-[var(--line-2)]'}`}
              onClick={() => onNewCard(c.id)}
              aria-label={`${c.title}${c.meta ? `, ${c.meta}` : ''}`}
            >
              <div className={`preview relative mb-3 flex-1 overflow-hidden rounded-md ${c.primary ? 'bg-black/20 text-background' : 'bg-muted'}`}>
                {c.primary
                  ? <div style={{ display: 'grid', placeItems: 'center', width: '100%', height: '100%' }}>
                      <div style={{ width: 48, height: 48, borderRadius: 12, border: '1.5px dashed rgba(255,255,255,0.3)', display: 'grid', placeItems: 'center' }}>
                        <Icon name={c.ico} size={20}/>
                      </div>
                    </div>
                  : <div style={{ display: 'grid', placeItems: 'center', width: '100%', height: '100%', color: 'var(--ink-3)' }}>
                      <Icon name={c.ico} size={22}/>
                    </div>}
              </div>
              <div>
                <div className="title mb-0.5 text-[13px] font-[550]">{c.title}</div>
                <div className={`meta font-mono text-[11.5px] ${c.primary ? 'text-background/70' : 'text-muted-foreground'}`}>{c.meta}</div>
              </div>
            </button>
          ))}
        </div>

        <div className="section-head mb-[14px] flex items-center justify-between">
          <h2 className="m-0 font-mono text-[13px] font-semibold tracking-[0.04em] text-[var(--ink-2)] uppercase">Your decks · {cards.length}</h2>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
            <Button variant="ghost" icon="filter" soon>Filter</Button>
            <Button
              variant="ghost"
              icon="sort"
              className={sortDir ? 'active' : ''}
              aria-pressed={!!sortDir}
              title={sortDir === 'desc' ? 'Sorted by edited · newest first' : sortDir === 'asc' ? 'Sorted by edited · oldest first' : 'Sort by edited time'}
              onClick={() => setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))}
            >Edited</Button>
            <div className="toggles flex gap-0.5">
              <IconButton name="grid"  active={view === 'grid'} title="Grid view" onClick={() => setView('grid')}/>
              <IconButton name="list"  active={view === 'list'} title="List view" onClick={() => setView('list')}/>
            </div>
          </div>
        </div>

        {cards.length === 0 ? (
          <div className="deck-empty" style={{ padding: '48px 0', textAlign: 'center', color: 'var(--ink-3)' }}>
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
          <div className="deck-grid mb-8 grid grid-cols-4 gap-[14px]">
            {cards.map((d) => (
              <div key={d.id} className="deck-card relative cursor-pointer overflow-hidden rounded-xl border border-border bg-card transition-[border-color] duration-[120ms] hover:border-[var(--line-2)]" onClick={() => onOpenDeck(d.id)}>
                <button
                  type="button"
                  className="deck-card-open absolute inset-0 z-[1] h-full w-full !border-0 !bg-transparent !p-0 rounded-[inherit] cursor-pointer focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-primary focus-visible:outline-offset-[-2px]"
                  aria-label={`Open ${d.name}`}
                  onClick={event => { event.stopPropagation(); onOpenDeck(d.id); }}
                  hidden={renaming === d.id}
                />
                <div className="cover pointer-events-none relative aspect-video overflow-hidden border-b border-border bg-muted" aria-hidden="true">
                  <DeckCover deck={d}/>
                </div>
                <div className="info pointer-events-none p-[10px_12px]" aria-hidden={renaming !== d.id}>
                  <div className="title mb-0.5 flex items-center justify-between text-[12.5px] font-[550]">
                    {renaming === d.id ? (
                      <input
                        autoFocus
                        className="deck-rename"
                        value={renameValue}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => setRenameValue(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') endRename(d.id, true);
                          else if (e.key === 'Escape') endRename(d.id, false);
                        }}
                        onBlur={() => endRename(d.id, true)}
                        style={{ flex: 1, minWidth: 0, font: 'inherit', fontSize: 13, padding: '2px 4px', borderRadius: 4, border: '1px solid var(--accent)', background: 'var(--bg)', color: 'var(--ink)' }}
                      />
                    ) : (
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.name}</span>
                    )}
                    {d.active && <span className="badge rounded-sm px-[5px] py-px font-mono text-[9.5px] font-medium" style={{ background: 'var(--accent-wash)', color: 'var(--accent)' }}>LIVE</span>}
                  </div>
                  <div className="sub flex items-center gap-2 font-mono text-[10.5px] text-muted-foreground">
                    <span>{d.slides} slides</span>
                    <span style={{ color: 'var(--ink-4)' }}>·</span>
                    <span>{d.edited}</span>
                  </div>
                </div>
                <div className="deck-card-actions pointer-events-auto absolute top-2 right-2 z-[2]" onClick={event => event.stopPropagation()}>
                  <IconButton name="more-h" size={13} title={`Actions: ${d.name}`} onClick={() => toggleMenu(d.id)} />
                  {menuId === d.id && (
                    <div className="deck-menu" style={{ position: 'absolute', right: 0, top: '100%', zIndex: 10, background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: 8, boxShadow: 'var(--shadow-2)', padding: 4, minWidth: 130 }}>
                      <button className="menu-item" style={{ display: 'block', width: '100%', textAlign: 'left', padding: '6px 10px', background: 'none', border: 0, color: 'var(--ink)', cursor: 'pointer', borderRadius: 4 }} onClick={() => startRename(d)}>Rename</button>
                      <button
                        className="menu-item"
                        style={{ display: 'block', width: '100%', textAlign: 'left', padding: '6px 10px', background: confirmingDelete ? 'var(--accent-wash)' : 'none', border: 0, color: 'var(--danger)', cursor: 'pointer', borderRadius: 4, fontWeight: confirmingDelete ? 600 : 400 }}
                        onClick={() => {
                          if (confirmingDelete) { setMenuId(null); setConfirmingDelete(false); onDeleteDeck?.(d.id); }
                          else setConfirmingDelete(true);
                        }}
                      >{confirmingDelete ? 'Confirm delete' : 'Delete'}</button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="deck-table overflow-visible rounded-xl border border-border bg-card">
            <div className="row header grid grid-cols-[1fr_110px_120px_140px_100px] items-center rounded-t-xl border-b border-border bg-muted px-[14px] py-[10px] font-mono text-[10.5px] font-medium tracking-[0.05em] text-muted-foreground uppercase">
              <div>Name</div>
              <div>Slides</div>
              <div>Last edited</div>
              <div>Status</div>
              <div></div>
            </div>
            {cards.map((d) => (
              <div key={d.id} className="row grid grid-cols-[1fr_110px_120px_140px_100px] items-center border-b border-border px-[14px] py-[10px] text-[12.5px] hover:bg-muted last:border-b-0" style={menuId === d.id ? { position: 'relative', zIndex: 1 } : undefined} onClick={() => onOpenDeck(d.id)}>
                <div className="name-cell flex items-center gap-[10px]">
                  <div className="mini aspect-video w-10 shrink-0 overflow-hidden rounded-sm border border-border" aria-hidden="true" style={{ background: d.tint, color: 'white', display: 'grid', placeItems: 'center', fontFamily: 'var(--f-mono)', fontSize: 9, fontWeight: 700 }}>{d.cover}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    {renaming === d.id ? (
                      <input
                        autoFocus
                        className="deck-rename"
                        value={renameValue}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => setRenameValue(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') endRename(d.id, true);
                          else if (e.key === 'Escape') endRename(d.id, false);
                        }}
                        onBlur={() => endRename(d.id, true)}
                        style={{ width: '100%', font: 'inherit', fontSize: 13, padding: '2px 4px', borderRadius: 4, border: '1px solid var(--accent)', background: 'var(--bg)', color: 'var(--ink)' }}
                      />
                    ) : (
                      <button type="button" className="deck-row-open !border-0 !bg-transparent !p-0 !font-[inherit] !text-foreground font-[550] text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-primary focus-visible:outline-offset-2" aria-label={`Open ${d.name}`} onClick={event => { event.stopPropagation(); onOpenDeck(d.id); }}>{d.name}</button>
                    )}
                    <div className="mono font-mono text-[10px] text-muted-foreground">{d.id}.deck</div>
                  </div>
                </div>
                <div className="mono font-mono text-[11px] text-muted-foreground">{String(d.slides).padStart(2, '0')}</div>
                <div className="mono font-mono text-[11px] text-muted-foreground">{d.edited}</div>
                <div>
                  <span style={{
                    fontFamily: 'var(--f-mono)', fontSize: 10.5, padding: '2px 8px', borderRadius: 3,
                    background: d.active ? 'var(--accent-wash)' : 'var(--bg-2)',
                    color: d.active ? 'var(--accent)' : 'var(--ink-2)',
                  }}>
                    {d.active ? 'LIVE' : 'READY'}
                  </span>
                </div>
                <div style={{ position: 'relative' }} onClick={(e) => e.stopPropagation()}>
                  <IconButton name="more-h" size={13} title={`Actions: ${d.name}`} onClick={() => toggleMenu(d.id)} />
                  {menuId === d.id && (
                    <div className="deck-menu" style={{ position: 'absolute', right: 0, top: '100%', zIndex: 10, background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: 8, boxShadow: 'var(--shadow-2)', padding: 4, minWidth: 130 }}>
                      <button className="menu-item" style={{ display: 'block', width: '100%', textAlign: 'left', padding: '6px 10px', background: 'none', border: 0, color: 'var(--ink)', cursor: 'pointer', borderRadius: 4 }} onClick={() => startRename(d)}>Rename</button>
                      <button
                        className="menu-item"
                        style={{ display: 'block', width: '100%', textAlign: 'left', padding: '6px 10px', background: confirmingDelete ? 'var(--accent-wash)' : 'none', border: 0, color: 'var(--danger)', cursor: 'pointer', borderRadius: 4, fontWeight: confirmingDelete ? 600 : 400 }}
                        onClick={() => {
                          if (confirmingDelete) { setMenuId(null); setConfirmingDelete(false); onDeleteDeck?.(d.id); }
                          else setConfirmingDelete(true);
                        }}
                      >{confirmingDelete ? 'Confirm delete' : 'Delete'}</button>
                    </div>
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
