import { useState, useRef } from 'react';
import Icon from '@stagecraft/react/components/ui/Icon.jsx';
import { Button, IconButton, inputGroupClass } from '@stagecraft/react/components/ui/Primitives.jsx';
import { TEMPLATES } from '@stagecraft/core/data/deck.js';
import { useFocusShortcut } from '@stagecraft/react/hooks/useFocusShortcut.js';
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@stagecraft/react/ui/dialog.jsx';
import { Kbd } from '@stagecraft/react/ui/kbd.jsx';
import { cn } from '@stagecraft/react/ui/utils.js';
import { useLayoutSize } from '@stagecraft/react/ui/layoutSize.jsx';
import { deckCardClasses } from '../deckCardClasses.js';

function TemplatePreview({ vibe }) {
  const styles = {
    blank:   { bg: 'white', a: null },
    mono:    { bg: '#111', a:
      <div style={{ position: 'absolute', left: '8%', bottom: '10%', fontSize: 20, fontWeight: 600, color: 'white', letterSpacing: '-0.03em' }}>MONOLITH.</div>
    },
    grid:    { bg: 'oklch(0.96 0.01 85)', a:
      <div style={{ position: 'absolute', inset: '20%', display: 'grid', gridTemplateColumns: 'repeat(6,1fr)', gap: 2 }}>
        {Array.from({ length: 30 }).map((_, i) => <div key={i} style={{ background: '#ddd', opacity: 0.3 + (i % 5) / 10 }}/>)}
      </div>
    },
    cart:    { bg: 'oklch(0.95 0.03 75)', a:
      <div style={{ position: 'absolute', inset: '15%', border: '2px solid #222', borderRadius: 6 }}>
        <div style={{ padding: '6px 10px', fontFamily: 'monospace', fontSize: 9, borderBottom: '2px solid #222', color: '#222' }}>▌ CART · 01</div>
      </div>
    },
    atlas:   { bg: 'oklch(0.22 0.02 260)', a:
      <div style={{ position: 'absolute', left: '8%', top: '25%', color: 'white' }}>
        <div style={{ fontSize: 10, opacity: 0.6, fontFamily: 'monospace' }}>ATLAS · Q3</div>
        <div style={{ fontSize: 24, fontWeight: 600, letterSpacing: '-0.03em', marginTop: 6 }}>Quarterly<br/>Review</div>
      </div>
    },
    ledger:  { bg: 'oklch(0.97 0.01 75)', a:
      <>
        <div style={{ position: 'absolute', top: 10, left: 10, right: 10, display: 'flex', justifyContent: 'space-between', fontFamily: 'monospace', fontSize: 8, color: '#888' }}>
          <span>LEDGER · 2026</span><span>PAGE 01</span>
        </div>
        <div style={{ position: 'absolute', left: '8%', right: '8%', top: '35%', fontFamily: 'serif', fontSize: 22, fontStyle: 'italic' }}>On precision,<br/>first.</div>
      </>
    },
    field:   { bg: 'oklch(0.94 0.03 75)', a:
      <>
        <div style={{ position: 'absolute', inset: '10%', border: '1px dashed #aaa' }}/>
        <div style={{ position: 'absolute', left: '15%', top: '40%', fontSize: 20, fontWeight: 600 }}>Field Notes,<br/>Q3.</div>
      </>
    },
    subs:    { bg: 'oklch(0.1 0.01 260)', a:
      <>
        <div style={{ position: 'absolute', inset: 0, background: 'radial-gradient(circle at 30% 40%, oklch(0.4 0.18 265 / 0.6), transparent 50%)' }}/>
        <div style={{ position: 'absolute', left: '8%', bottom: '15%', color: 'white', fontSize: 22, fontWeight: 600 }}>SUBSTRATE</div>
      </>
    },
    dossier: { bg: 'oklch(0.97 0.02 75)', a:
      <>
        <div style={{ position: 'absolute', left: '10%', top: '15%', border: '1px solid #444', padding: '2px 8px', fontFamily: 'monospace', fontSize: 8 }}>CLASSIFIED · LEVEL 3</div>
        <div style={{ position: 'absolute', left: '10%', top: '45%', fontSize: 24, fontWeight: 700, fontFamily: 'serif' }}>The<br/>Dossier.</div>
      </>
    },
  };
  const s = styles[vibe] || styles.blank;
  return (
    <div style={{ width: '100%', height: '100%', background: s.bg, position: 'relative', overflow: 'hidden' }}>
      {s.a}
    </div>
  );
}

export default function TemplatePicker({ onClose, onPick }) {
  // Two to a row on a narrow screen: at three, a card's name and tag do not fit.
  const narrow = useLayoutSize().size === 'compact';
  const [cat, setCat] = useState('All');
  const [query, setQuery] = useState('');
  const searchRef = useRef(null);
  const searchKeys = useFocusShortcut('templates.search', searchRef);
  const cats = ['All', ...Array.from(new Set(TEMPLATES.map(t => t.cat)))];
  // Filter by the active category AND a case-insensitive name match (trimmed).
  const trimmed = query.trim();
  const q = trimmed.toLowerCase();
  const shown = TEMPLATES.filter(t => (cat === 'All' || t.cat === cat) && (q === '' || t.name.toLowerCase().includes(q)));

  return (
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent size="lg" aria-describedby={undefined}>
        <DialogHeader>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 12 }}>
            <DialogTitle>Templates</DialogTitle>
            <span style={{ fontFamily: 'var(--f-mono)', fontSize: 11.5, color: 'var(--ink-3)' }}>{shown.length} · of {TEMPLATES.length}</span>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <div className={inputGroupClass} style={{ width: 240 }}>
              <span className="ico"><Icon name="search" size={12}/></span>
              <input ref={searchRef} className="control-reset" placeholder="Search templates" aria-label="Search templates" value={query} onChange={e => setQuery(e.target.value)}/>
              <Kbd>{searchKeys}</Kbd>
            </div>
          </div>
        </DialogHeader>
        <DialogBody>
          <div className="mb-5 flex flex-wrap gap-1 text-[12px]">
            {cats.map(c => (
              <button key={c} className={cn(
                'control-reset h-(--sc-control-h) rounded-full border px-3 text-[12px] focus-ring',
                cat === c ? 'border-foreground bg-foreground text-background' : 'border-border bg-transparent text-muted-foreground',
              )} onClick={() => setCat(c)}>{c}</button>
            ))}
          </div>
          <div className={cn('tmpl-grid grid gap-[14px]', narrow ? 'grid-cols-[repeat(2,minmax(0,1fr))]' : 'grid-cols-[repeat(3,1fr)]')}>
            {shown.map(t => (
              <button key={t.id} type="button" className={cn(deckCardClasses.card, 'control-reset block w-full text-left text-foreground focus-ring-inset')} onClick={() => onPick && onPick(t)} aria-label={`Use ${t.name} template`}>
                <div className={deckCardClasses.cover}>
                  <TemplatePreview vibe={t.vibe}/>
                </div>
                <div className={deckCardClasses.detail}>
                  <div className={deckCardClasses.title}>
                    <span>{t.name}</span>
                    <span className={cn(deckCardClasses.badge, 'bg-muted text-muted-foreground')}>{t.cat.toUpperCase()}</span>
                  </div>
                  <div className={deckCardClasses.meta}>
                    <span>{8 + ((t.id.charCodeAt(1) || 0) % 12)} slides</span>
                    <span className="text-[var(--ink-4)]">·</span>
                    <span>Dark + Light</span>
                  </div>
                </div>
              </button>
            ))}
          </div>
          {shown.length === 0 && (
            <div style={{ padding: '40px 0', textAlign: 'center', color: 'var(--ink-3)', fontSize: 13 }}>
              No templates match “{trimmed}”.
            </div>
          )}
        </DialogBody>
        <DialogFooter>
          <span style={{ flex: 1, fontSize: 12, color: 'var(--ink-3)' }}>Templates are fully editable. Swap theme tokens any time.</span>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="accent" onClick={onClose}>Create deck</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
