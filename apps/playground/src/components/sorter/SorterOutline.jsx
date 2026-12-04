export default function SorterOutline({ deck, flat, active, setActive, onOpenSlide }) {
  return (
    <div className="sorter h-full overflow-y-auto bg-secondary p-7">
      <div style={{ maxWidth: 1100 }}>
        {deck.sections.map((sec, si) => (
          <div key={sec.id} style={{ marginBottom: 30 }}>
            <h2 className="m-0 mb-3.5 font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground">
              {String(si + 1).padStart(2, '0')} · {sec.name}
            </h2>
            {sec.slides.map(sid => {
              const idx = flat.findIndex(f => f.id === sid);
              const s = flat[idx];
              if (!s) return null;
              const bodyPreview = s.body
                || (s.items ? s.items.map(it => it.t || it).slice(0, 3).join(' · ') : null)
                || (s.kpis ? s.kpis.map(k => `${k.label}: ${k.val}`).join(' · ') : null)
                || s.subtitle
                || '—';
              return (
                <div key={sid} className="outline-section mb-2.5 grid cursor-pointer grid-cols-[56px_1fr_120px] items-start gap-3.5 rounded-md border border-border bg-card px-3.5 py-3 transition-[border-color] hover:border-input" onClick={() => onOpenSlide(idx)}>
                  <div className="num font-mono text-[11px] text-muted-foreground">{String(idx + 1).padStart(2, '0')}</div>
                  <div>
                    <div className="ol-title mb-1 text-[15px] font-semibold tracking-[-0.01em]">{s.title || s.subtitle || '(untitled)'}</div>
                    <div className="ol-body text-[12.5px] leading-[1.5] text-muted-foreground">{bodyPreview}</div>
                  </div>
                  <div className="ol-meta flex flex-col items-end gap-1 text-right font-mono text-[10.5px] text-muted-foreground">
                    <span style={{ textTransform: 'uppercase', letterSpacing: '0.05em' }}>{s.layout}</span>
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
