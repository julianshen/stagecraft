import { IconButton, ScaledSlide } from '@stagecraft/react/components/ui/Primitives.jsx';
import { Slide } from '@stagecraft/react/components/slides/SlideRenderer.jsx';
import Icon from '@stagecraft/react/components/ui/Icon.jsx';
import { useReorderDrag } from '@stagecraft/react/hooks/useReorderDrag.js';
import { useSectionRename } from '@stagecraft/react/hooks/useSectionRename.js';

export default function SorterGrid({ deck, flat, active, setActive, onOpenSlide, editable, onReorder, onRenameSection, onDeleteSection }) {
  // Drag-to-reorder mechanics shared with the editor's thumbnail rail.
  // `sectionDropProps` lets a slide be dropped into an empty section's area
  // (a card drop wins via stopPropagation; the container append is the fallback).
  const { dragProps, sectionDropProps } = useReorderDrag(onReorder);

  const { editingId, draft, setDraft, startRename, commitRename } = useSectionRename(onRenameSection);

  return (
    <div className="sorter h-full overflow-y-auto bg-secondary p-7">
      {deck.sections.map((sec, si) => {
        const slides = sec.slides.map(sid => flat.find(f => f.id === sid)).filter(Boolean);
        return (
          <div key={sec.id} data-section-drop={sec.id} style={{ marginBottom: 36 }} {...(editable ? sectionDropProps(sec) : {})}>
            <div className="sorter-head mb-5 flex items-center justify-between">
              <h2 className="m-0 font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground">
                <Icon name="chevron-down" size={11} style={{ marginRight: 6 }}/>
                {String(si + 1).padStart(2, '0')} ·{' '}
                {editingId === sec.id ? (
                  <input
                    className="sorter-rename"
                    autoFocus
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onBlur={() => commitRename(true)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitRename(true);
                      else if (e.key === 'Escape') commitRename(false);
                    }}
                  />
                ) : sec.name}
                <span style={{ marginLeft: 12, color: 'var(--ink-4)', fontFamily: 'var(--f-mono)' }}>{slides.length} slides</span>
              </h2>
              {editable && editingId !== sec.id && (
                <div style={{ display: 'flex', gap: 4 }}>
                  <IconButton name="pen" title="Rename section" onClick={() => startRename(sec)}/>
                  {/* Deleting the last section is a no-op (a deck keeps ≥1 section), so
                      disable rather than offer a dead click. */}
                  <IconButton name="trash" title="Delete section" disabled={deck.sections.length <= 1} onClick={() => onDeleteSection?.(sec.id)}/>
                </div>
              )}
            </div>
            {editable && slides.length === 0 && (
              // An empty section's grid collapses to zero height, leaving no
              // visible place to drop. Give it a real drop target (the wrapper's
              // sectionDropProps catches the drop via bubbling).
              <div
                className="sorter-empty"
                style={{ minHeight: 132, display: 'grid', placeItems: 'center', border: '1px dashed var(--line, #2a2f3a)', borderRadius: 10, color: 'var(--ink-4)', fontSize: 13 }}
              >
                Drop slides here
              </div>
            )}
            <div className="sorter-grid grid grid-cols-4 gap-5">
              {slides.map(s => {
                const idx = flat.findIndex(f => f.id === s.id);
                return (
                  <div
                    key={s.id}
                    data-sid={s.id}
                    className={`sorter-card relative cursor-pointer overflow-hidden rounded-md border bg-card transition-[border-color,transform,box-shadow] duration-[120ms] ease-[ease] motion-reduce:hover:[transform:none] ${active === s.id
                      ? 'active border-primary ring-2 ring-accent-wash'
                      // The lift and the big shadow are hover affordances for a *selectable* card; the active
                      // card keeps its accent border and wash ring instead (main.css's `.active` used to win
                      // by order, which a variant cannot be relied on to reproduce).
                      : 'border-border hover:[transform:translateY(-2px)] hover:border-input hover:shadow-lg'}`}
                    onClick={() => setActive(s.id)}
                    onDoubleClick={() => onOpenSlide(idx)}
                    {...(editable ? dragProps(s.id, sec) : {})}
                  >
                    <div className="cover relative aspect-video overflow-hidden">
                      <ScaledSlide>
                        <Slide slide={s} deck={deck} sectionName={s.sectionName} num={idx + 1} total={flat.length}/>
                      </ScaledSlide>
                    </div>
                    <div className="foot flex items-center justify-between border-t border-border bg-muted px-2.5 py-1.5 font-mono text-[10.5px] text-muted-foreground">
                      <span>{String(idx + 1).padStart(2, '0')}</span>
                      <span style={{ textTransform: 'uppercase', letterSpacing: '0.05em' }}>{s.layout}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
