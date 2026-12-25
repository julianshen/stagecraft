import { useRef, useState } from 'react';
import { Button, FieldRow, Select, inputGroupClass } from '@stagecraft/react/components/ui/Primitives.jsx';
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@stagecraft/react/ui/dialog.jsx';
import { cn } from '@stagecraft/react/ui/utils.js';
import { useLayoutSize } from '@stagecraft/react/ui/layoutSize.jsx';
import SoonTag from '@stagecraft/react/components/ui/SoonTag.jsx';
import { exportToPPTX } from '@stagecraft/pptx/lib/pptxExport.js';
import { layoutTextMetrics } from '@stagecraft/react/lib/layoutTextMetrics.js';
import { exportToPDF } from '../../lib/pdfExport.js';
import { flattenDeck } from '@stagecraft/core/lib/deckOrder.js';
import { readExportSettings } from '../../lib/exportSettings.js';

const RANGE_FIELD = 'control-reset h-[var(--sc-control-h)] w-[72px] rounded-md border border-input bg-background px-2 text-[12.5px] text-foreground transition-colors placeholder:text-muted-foreground focus-ring';

export default function ExportModal({ onClose, deck }) {
  // A narrow screen gives the options one column: two side by side cut the second's label off.
  const narrow = useLayoutSize().size === 'compact';
  // Preselected from Settings → Export defaults (read once per open).
  const [defaults] = useState(readExportSettings);
  const [fmt, setFmt] = useState(defaults.format);
  const [includeNotes, setIncludeNotes] = useState(defaults.includeNotes);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState(null);
  // The range is 1-indexed over the FLATTENED slides (the order + count the export
  // actually emits — single-sourced via flattenDeck so the bounds can't drift).
  const total = flattenDeck(deck).length;
  // Empty = "the live bound" (1 / total): an untouched field tracks `total` as it
  // recomputes, so a deck that grows under an open modal (live MCP/co-pilot edits)
  // can't be silently truncated by a stale snapshot. Placeholders show the bounds.
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const opts = [
    { id: 'pptx',  title: 'PowerPoint · .pptx',  sub: 'Editable, preserves type & shapes',    ext: 'PPT' },
    { id: 'key',   title: 'Keynote · .key',       sub: 'Native Keynote package',               ext: 'KEY', soon: true },
    { id: 'pdf',   title: 'PDF',                  sub: 'One page per slide, hi-res',           ext: 'PDF' },
    { id: 'png',   title: 'PNG sequence',         sub: '1920×1080, one file per slide',        ext: 'PNG', soon: true },
    { id: 'video', title: 'MP4 video',            sub: 'Renders transitions & animations',     ext: 'MP4', soon: true },
    { id: 'link',  title: 'Shareable link',       sub: 'Web viewer with access controls',      ext: 'URL', soon: true },
  ];

  // ARIA radio-group keyboard support (roving tabindex). Selection follows
  // focus on arrows, per the radio convention: arrows wrap around the ENABLED
  // options only (soon formats are skipped entirely), so no key path can land
  // on — let alone activate — a soon option. With one live format today the
  // arrows simply stay put, but the wrap/skip logic is generic for when more
  // formats go live.
  const optionRefs = useRef({});
  function onOptionKeyDown(e, o) {
    const isArrow = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key);
    if (isArrow || e.key === ' ') e.preventDefault(); // arrows/Space must not scroll the modal
    if (o.soon) return; // a soon option (even if keyed directly) never selects
    if (isArrow) {
      const enabled = opts.filter(x => !x.soon);
      const dir = (e.key === 'ArrowDown' || e.key === 'ArrowRight') ? 1 : -1;
      const idx = enabled.findIndex(x => x.id === o.id);
      const next = enabled[(idx + dir + enabled.length) % enabled.length];
      setFmt(next.id);
      optionRefs.current[next.id]?.focus();
    } else if (e.key === 'Enter' || e.key === ' ') {
      setFmt(o.id);
    }
  }

  // Parse each field (empty/invalid → the full bound; a typed 0 clamps to 1
  // rather than falling through), clamp to [1, total], then normalise start≤end;
  // send a range only when it actually narrows the deck (a full range stays unranged).
  const bound = (s, full) => { const n = parseInt(s, 10); return Number.isNaN(n) ? full : n; };
  const lo = Math.max(1, Math.min(total, bound(from, 1)));
  const hi = Math.max(1, Math.min(total, bound(to, total)));
  const start = Math.min(lo, hi), end = Math.max(lo, hi);
  const range = (start > 1 || end < total) ? { from: start, to: end } : undefined;
  const count = total ? end - start + 1 : 0;

  async function handleExport() {
    // Only PPTX + PDF are implemented; soon options can't be selected, but guard
    // anyway so no format silently no-ops.
    if (fmt !== 'pptx' && fmt !== 'pdf') return;
    setExporting(true);
    setError(null);
    try {
      if (fmt === 'pdf') {
        await exportToPDF(deck, range ? { range } : {});
      } else {
        const exportOpts = { includeNotes, textMetrics: await layoutTextMetrics() };
        if (range) exportOpts.range = range;
        await exportToPPTX(deck, exportOpts);
      }
    } catch (err) {
      // PDF: surface the failure inline and keep the modal open so the user can
      // retry — a silent close on the most portable export would hide data loss.
      if (fmt === 'pdf') {
        setExporting(false);
        setError('PDF export failed — please try again.');
        return;
      }
      // PPTX behaviour is unchanged (log + close); upgrading it is Ask-first (SPEC).
      console.error('PPTX export failed:', err);
    }
    setExporting(false);
    onClose();
  }

  return (
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent size="md" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>Export · {deck?.title || 'Presentation'}</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <div role="radiogroup" aria-label="Export format">
            {opts.map(o => {
              const on = fmt === o.id;
              return (
                <div
                  key={o.id}
                  ref={el => { optionRefs.current[o.id] = el; }}
                  role="radio"
                  aria-checked={on}
                  tabIndex={on ? 0 : -1}
                  className={cn(
                    'export-opt mb-2.5 box-border grid grid-cols-[40px_1fr_auto] items-center gap-3.5 rounded-md border p-3.5 transition-[border-color] duration-[.12s] ease-[ease] focus-ring',
                    on ? 'selected border-primary bg-accent-wash' : 'border-border',
                    o.soon ? 'is-soon cursor-default' : 'cursor-pointer',
                    !o.soon && !on && 'hover:border-input',
                  )}
                  aria-disabled={o.soon || undefined}
                  onClick={o.soon ? undefined : () => setFmt(o.id)}
                  onKeyDown={e => onOptionKeyDown(e, o)}
                >
                  <div className="grid box-border size-10 place-items-center rounded-md border border-border bg-muted font-mono text-[11px] font-semibold text-muted-foreground">{o.ext}</div>
                  <div>
                    <div className="text-[13px] font-[550]">{o.title}</div>
                    <div className="mt-0.5 text-[11.5px] text-muted-foreground">{o.sub}</div>
                  </div>
                  {o.soon ? <SoonTag/> : <div className={cn(
                    'relative box-border size-4 rounded-[50%] border-[1.5px]',
                    on ? 'border-primary after:absolute after:inset-0.5 after:rounded-[50%] after:bg-primary' : 'border-input',
                  )}/>}
                </div>
              );
            })}
          </div>
          <div style={{ marginTop: 16, paddingTop: 16, borderTop: '1px solid var(--line)' }}>
            <div className="text-muted-foreground" style={{ fontFamily: 'var(--f-mono)', fontSize: 10.5, letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: 10 }}>Options</div>
            <div style={{ display: 'grid', gridTemplateColumns: narrow ? 'minmax(0, 1fr)' : '1fr 1fr', gap: 12 }}>
              <FieldRow label="RANGE">
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <input type="number" min={1} max={total || 1} value={from} placeholder="1" aria-label="Range from" onChange={(e) => setFrom(e.target.value)} className={RANGE_FIELD}/>
                  <span style={{ color: 'var(--ink-3)' }}>–</span>
                  <input type="number" min={1} max={total || 1} value={to} placeholder={String(total)} aria-label="Range to" onChange={(e) => setTo(e.target.value)} className={RANGE_FIELD}/>
                  <span className="whitespace-nowrap text-[11px] text-muted-foreground">of {total}</span>
                </div>
              </FieldRow>
              <FieldRow label="QUALITY">
                <div className={cn(inputGroupClass, 'is-soon')}><input className="control-reset" value="High" disabled aria-label="Quality"/><SoonTag/></div>
              </FieldRow>
              <FieldRow label="NOTES">
                {/* PDF is a visual artifact — it carries no speaker notes, so the
                    control is disabled (and ignored: exportToPDF takes no notes). */}
                <Select ariaLabel="Speaker notes" className={fmt === 'pdf' ? 'is-soon' : undefined}
                  value={fmt === 'pdf' ? 'exclude' : (includeNotes ? 'include' : 'exclude')} disabled={fmt === 'pdf'}
                  onChange={(v) => setIncludeNotes(v === 'include')}
                  options={[{ value: 'include', label: 'Include speaker notes' }, { value: 'exclude', label: 'Exclude speaker notes' }]} />
              </FieldRow>
              <FieldRow label="COMMENTS">
                <div className={cn(inputGroupClass, 'is-soon')}><input className="control-reset" value="Exclude" disabled aria-label="Comments"/><SoonTag/></div>
              </FieldRow>
            </div>
          </div>
        </DialogBody>
        <DialogFooter>
          <span style={{ flex: 1, fontSize: 12.5, fontFamily: 'var(--f-mono)', color: error ? 'var(--danger)' : 'var(--ink-3)' }} role={error ? 'alert' : undefined}>
            {error || `${fmt.toUpperCase()} · ${count} ${count === 1 ? 'slide' : 'slides'}`}
          </span>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="accent" icon="download" onClick={handleExport} disabled={exporting}>
            {exporting ? 'Exporting…' : `Export ${fmt.toUpperCase()}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
