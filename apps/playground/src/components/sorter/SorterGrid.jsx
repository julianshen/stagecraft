import { IconButton, ScaledSlide } from '@stagecraft/react/components/ui/Primitives.jsx';
import { Slide } from '@stagecraft/react/components/slides/SlideRenderer.jsx';
import Icon from '@stagecraft/react/components/ui/Icon.jsx';
import { useReorderDrag } from '@stagecraft/react/hooks/useReorderDrag.js';
import { useSectionRename } from '@stagecraft/react/hooks/useSectionRename.js';
import { cn } from '@stagecraft/react/ui/utils.js';
import { CARD_BUTTON, GRID_COLUMNS, NARROW_GRID_COLUMNS, NARROW_SORTER_GRID, NARROW_SORTER_PADDING, SECTION_LABEL, SORTER_GRID, SORTER_ROOT } from './classes.js';
import { useLayoutSize } from '@stagecraft/react/ui/layoutSize.jsx';
import { sectionSlides, slideLabel, useCardFocus } from './cardNav.js';

export default function SorterGrid({ deck, flat, active, setActive, onOpenSlide, editable, onReorder, onRenameSection, onDeleteSection }) {
  // Drag-to-reorder mechanics shared with the editor's thumbnail rail.
  // `sectionDropProps` lets a slide be dropped into an empty section's area
  // (a card drop wins via stopPropagation; the container append is the fallback).
  const { dragProps, sectionDropProps } = useReorderDrag(onReorder);

  const { editingId, draft, setDraft, startRename, commitRename } = useSectionRename(onRenameSection);

  const sections = sectionSlides(deck, flat);
  const narrow = useLayoutSize().size === 'compact';
  const { rootRef, cardProps } = useCardFocus(sections.map(slides => slides.map(s => s.id)), active, narrow ? NARROW_GRID_COLUMNS : GRID_COLUMNS);

  return (
    <div ref={rootRef} className={cn(SORTER_ROOT, narrow && NARROW_SORTER_PADDING)}>
      {deck.sections.map((sec, si) => {
        const slides = sections[si];
        return (
          <div key={sec.id} data-section-drop={sec.id} style={{ marginBottom: 36 }} {...(editable ? sectionDropProps(sec) : {})}>
            <div className="mb-5 flex items-center justify-between">
              <h2 className={SECTION_LABEL}>
                <Icon name="chevron-down" size={11} style={{ marginRight: 6 }}/>
                {String(si + 1).padStart(2, '0')} ·{' '}
                {editingId === sec.id ? (
                  <input
                    className="control-reset sorter-rename focus-ring"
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
                <span style={{ marginLeft: 12, color: 'var(--ink-2)', fontFamily: 'var(--f-mono)' }}>{slides.length} slides</span>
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
                style={{ minHeight: 132, display: 'grid', placeItems: 'center', border: '1px dashed var(--line, #2a2f3a)', borderRadius: 10, color: 'var(--ink-2)', fontSize: 13 }}
              >
                Drop slides here
              </div>
            )}
            <div className={narrow ? NARROW_SORTER_GRID : SORTER_GRID}>
              {slides.map(s => {
                const idx = flat.findIndex(f => f.id === s.id);
                return (
                  // Click or Space selects; double-click or Enter opens.
                  <button
                    type="button"
                    key={s.id}
                    data-sid={s.id}
                    aria-label={slideLabel(s, idx)}
                    aria-pressed={active === s.id}
                    // Only an idle card lifts; the active one keeps its accent border and ring under the pointer.
                    className={cn(CARD_BUTTON, 'sorter-card chrome-transition relative cursor-pointer overflow-hidden rounded-md border bg-card',
                      active === s.id ? 'active border-primary ring-2 ring-accent-wash' : 'hover-lift border-border hover:border-input hover:shadow-md')}
                    // Safari doesn't focus a clicked button; focus it so the clicked card is the tab stop everywhere.
                    onClick={event => { setActive(s.id); event.currentTarget.focus(); }}
                    onDoubleClick={() => onOpenSlide(idx)}
                    {...cardProps(s.id, () => onOpenSlide(idx))}
                    {...(editable ? dragProps(s.id, sec) : {})}
                  >
                    <div className="cover relative aspect-video overflow-hidden bg-white">
                      <ScaledSlide>
                        <Slide slide={s} deck={deck} sectionName={s.sectionName} num={idx + 1} total={flat.length}/>
                      </ScaledSlide>
                    </div>
                    <div className="foot flex items-center justify-between border-t border-border bg-muted px-2.5 py-1.5 font-mono text-[10.5px] text-muted-foreground">
                      <span>{String(idx + 1).padStart(2, '0')}</span>
                      <span className="uppercase tracking-wider">{s.layout}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
