import { CARD_BUTTON, NARROW_SORTER_PADDING, SECTION_LABEL, SORTER_ROOT } from './classes.js';
import { useLayoutSize } from '@stagecraft/react/ui/layoutSize.jsx';
import { cn } from '@stagecraft/react/ui/utils.js';
import { sectionSlides, slideLabel, slideTitle, useCardFocus } from './cardNav.js';

export default function SorterOutline({ deck, flat, active, onOpenSlide }) {
  const { rootRef, cardProps } = useCardFocus(sectionSlides(deck, flat).map(slides => slides.map(s => s.id)), active, 1);
  const narrow = useLayoutSize().size === 'compact';
  return (
    <div ref={rootRef} className={cn(SORTER_ROOT, narrow && NARROW_SORTER_PADDING)}>
      <div style={{ maxWidth: 1100 }}>
        {deck.sections.map((sec, si) => (
          <div key={sec.id} style={{ marginBottom: 30 }}>
            <h2 className={`${SECTION_LABEL} mb-3.5`}>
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
                <button type="button" key={sid} aria-label={slideLabel(s, idx)} className={`${CARD_BUTTON} outline-section mb-2.5 grid cursor-pointer grid-cols-[56px_1fr_120px] items-start gap-3.5 rounded-md border border-border bg-card px-3.5 py-3 chrome-transition hover:border-input`} onClick={() => onOpenSlide(idx)} {...cardProps(sid)}>
                  <div className="font-mono text-[11px] text-muted-foreground">{String(idx + 1).padStart(2, '0')}</div>
                  <div>
                    <div className="mb-1 text-[15px] font-semibold tracking-[-0.01em]">{slideTitle(s)}</div>
                    <div className="text-[12.5px] leading-[1.5] text-muted-foreground">{bodyPreview}</div>
                  </div>
                  <div className="flex flex-col items-end gap-1 text-right font-mono text-[10.5px] text-muted-foreground">
                    <span className="uppercase tracking-wider">{s.layout}</span>
                  </div>
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
