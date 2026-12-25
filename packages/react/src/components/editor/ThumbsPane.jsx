import React, { useEffect, useState } from 'react';
import Icon from '../ui/Icon.jsx';
import { IconButton, ScaledSlide } from '../ui/Primitives.jsx';
import { DECK_CHROME_FIELDS } from '../slides/SlideRenderer.jsx';
import { useReorderDrag } from '../../hooks/useReorderDrag.js';
import { useSectionRename } from '../../hooks/useSectionRename.js';
import { slideDims } from '@stagecraft/core/lib/slideDims.js';
import { shallowEqual } from '../../lib/shallowEqual.js';

// flattenDeck rebuilds every slide wrapper per render, so wrapper identity
// can't drive the memo — compare the wrapper's own values instead (untouched
// slides keep field identity through applySlidePatch). The deck object also
// changes identity per edit; only DECK_CHROME_FIELDS (the renderer's memo
// contract) and the slide size matter for a thumb's pixels.
//
// Handler and `renderSlide` identity is deliberately skipped (`renderThumb` is compared). That's safe on two
// conditions: (1) everything their closures READ is part of this comparison —
// the drag closure captures `sec`, whose `.slides` rides along as the
// `secSlides` sentinel prop, so a section-order change trips the comparator and
// rebuilds the closure; numbering (idx/total) and deck chrome are compared too;
// (2) everything they WRITE goes through functional updaters
// (`onDeckChange(prev => …)`, Editor's callback contract), so a stale closure
// still mutates the latest deck.
//
// Unknown props fail CLOSED: anything not explicitly skipped is compared with
// ===, so a future Thumb prop participates by default (worst case it defeats
// the memo, never staleness).
const SKIP_IDENTITY = new Set(['slide', 'deck', 'dragHandlers', 'onPick', 'renderSlide']);
function thumbPropsEqual(prev, next) {
  const keys = Object.keys(next);
  if (keys.length !== Object.keys(prev).length) return false;
  for (const k of keys) {
    if (SKIP_IDENTITY.has(k)) continue;
    if (prev[k] !== next[k]) return false;
  }
  return shallowEqual(prev.slide, next.slide)
    && DECK_CHROME_FIELDS.every((f) => prev.deck?.[f] === next.deck?.[f])
    && slideDims(prev.deck).h === slideDims(next.deck).h;
}

// One thumbnail card. Memoized so a per-keystroke deck edit (Data tab,
// Co-pilot) re-renders only the edited slide's thumb instead of all N —
// each thumb is a full <Slide> render behind a ResizeObserver.
const Thumb = React.memo(function Thumb({ slide, idx, total, isActive, nComments, deck, renderSlide, renderThumb, onPick, onContextMenu, dragHandlers, tabIndex, onFocusThumb }) {
  const place = { deck, sectionName: slide.sectionName, num: idx + 1, total };
  return (
    <button
      type="button"
      data-sid={slide.id}
      className={`control-reset thumb ${isActive ? 'active' : ''}`}
      aria-label={`Slide ${idx + 1}`}
      aria-current={isActive ? 'true' : undefined}
      tabIndex={tabIndex}
      onFocus={() => onFocusThumb(slide.id)}
      onClick={() => onPick(slide.id)}
      onKeyDown={event => {
        if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        const rail = event.currentTarget.closest('[aria-label="Slide navigation"]');
        const visible = Array.from(rail?.querySelectorAll('button.thumb[data-sid]') ?? []);
        const current = visible.indexOf(event.currentTarget);
        const target = event.key === 'Home' ? visible[0]
          : event.key === 'End' ? visible[visible.length - 1]
            : visible[current + (event.key === 'ArrowDown' ? 1 : -1)];
        target?.focus();
      }}
      onContextMenu={onContextMenu ? (e) => onContextMenu(e, slide.id) : undefined}
      {...dragHandlers}
    >
      <div className="thumb-num">{String(idx + 1).padStart(2, '0')}</div>
      <div className="thumb-slide">
        {renderThumb ? renderThumb(slide, place) : <ScaledSlide>{renderSlide(slide, place)}</ScaledSlide>}
        {nComments > 0 && <div className="thumb-comments">{nComments}</div>}
      </div>
    </button>
  );
}, thumbPropsEqual);

// `renderThumb` draws a whole thumbnail at its frame's width; without it, `renderSlide`'s slide is scaled to fit.
export default function ThumbsPane({ flat, sections, curId, onPick, renderSlide, renderThumb, deckCtx = {}, comments = [], onNewSlide, newSlideTitle = 'New slide', onThumbContextMenu, onReorder, onAddSection, onRenameSection, onDeleteSection }) {
  const [collapsed, setCollapsed] = useState(new Set());
  const [rovingId, setRovingId] = useState(curId || flat[0]?.id);
  const idxById = new Map(flat.map((slide, index) => [slide.id, index]));
  const visibleSlideIds = sections.flatMap(section => collapsed.has(section.id) ? [] : section.slides)
    .filter(id => idxById.has(id));
  const visibleSlideIdSet = new Set(visibleSlideIds);
  const rovingTarget = visibleSlideIdSet.has(rovingId)
    ? rovingId
    : visibleSlideIdSet.has(curId) ? curId : visibleSlideIds[0];
  useEffect(() => {
    if (rovingId !== rovingTarget) setRovingId(rovingTarget);
  }, [rovingId, rovingTarget]);
  function toggleSection(id) {
    setCollapsed(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  const { editingId, draft, setDraft, startRename, commitRename } = useSectionRename(onRenameSection);

  // Drag-to-reorder mechanics shared with the Sorter grid.
  const { dragProps } = useReorderDrag(onReorder);
  // Hoisted out of the thumb loop: per-slide lookups would be O(n²)/O(n·m)
  // per render, and ThumbsPane itself re-renders on every deck edit.
  const commentCounts = new Map();
  for (const c of comments) commentCounts.set(c.slide, (commentCounts.get(c.slide) || 0) + 1);
  return (
    <aside className="leftpane" aria-label="Slide navigation">
      <div className="pane-header">
        <span>Slides · {flat.length}</span>
        <div className="actions">
          <IconButton name="plus" title={newSlideTitle} onClick={onNewSlide} />
          <IconButton name="outline" title="Outline view" soon />
          <IconButton name="more-h" title="More" soon />
        </div>
      </div>
      <div className="thumbs">
        {sections.map((sec, si) => {
          const isCollapsed = collapsed.has(sec.id);
          return (
          <React.Fragment key={sec.id}>
            <div className="sec-row sticky top-0 z-10 flex w-full items-center gap-0.5 border-b border-border bg-muted box-content min-h-[var(--ctrl-h)]">
              {editingId === sec.id ? (
                <input
                  autoFocus
                  className="control-reset deck-rename focus-ring text-[10.5px]"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onBlur={() => commitRename(true)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitRename(true);
                    else if (e.key === 'Escape') commitRename(false);
                  }}
                  style={{ flex: 1, minWidth: 0, fontFamily: 'inherit', fontWeight: 'inherit', lineHeight: 'inherit', padding: '2px 4px', borderRadius: 4, border: '1px solid var(--accent)', background: 'var(--bg)', color: 'var(--ink)', margin: '2px 4px', alignSelf: 'stretch' }}
                />
              ) : (
                <button
                  type="button"
                  data-section-id={sec.id}
                  onClick={() => toggleSection(sec.id)}
                  aria-expanded={!isCollapsed}
                  className="control-reset flex flex-1 items-center justify-between self-stretch px-1 text-left focus-ring-inset"
                >
                  <span className="font-mono text-[10.5px] uppercase tracking-[0.06em] text-muted-foreground">
                    <Icon name={isCollapsed ? 'chevron-right' : 'chevron-down'} size={10} style={{ marginRight: 4 }} />
                    {String(si + 1).padStart(2, '0')} · {sec.name}
                  </span>
                  <span className="font-mono text-[10px] text-muted-foreground">{sec.slides.length}</span>
                </button>
              )}
              {editingId !== sec.id && <>
                <IconButton name="pen" size={11} title={`Rename: ${sec.name}`} onClick={() => startRename(sec)} style={{ flexShrink: 0 }} />
                <IconButton name="trash" size={11} title={`Delete: ${sec.name}`} disabled={sections.length <= 1} onClick={() => onDeleteSection?.(sec.id)} style={{ flexShrink: 0 }} />
              </>}
            </div>
            {!isCollapsed && sec.slides.map((sid) => {
              const idx = idxById.get(sid);
              const s = idx === undefined ? null : flat[idx];
              if (!s) return null;
              return (
                <Thumb
                  key={sid}
                  slide={s}
                  idx={idx}
                  total={flat.length}
                  isActive={sid === curId}
                  nComments={commentCounts.get(sid) || 0}
                  deck={deckCtx.deck}
                  renderSlide={renderSlide}
                  renderThumb={renderThumb}
                  onPick={onPick}
                  tabIndex={sid === rovingTarget ? 0 : -1}
                  onFocusThumb={setRovingId}
                  onContextMenu={onThumbContextMenu}
                  // Load-bearing: Thumb never reads secSlides, but the memo
                  // comparator does — its identity changes when this section is
                  // reordered, rebuilding the (skipped-identity) drag closure
                  // below. Pinned by the "section-order change" memo test.
                  secSlides={sec.slides}
                  dragHandlers={dragProps(sid, sec)}
                />
              );
            })}
          </React.Fragment>
          );
        })}
        <button
          className="control-reset focus-ring-inset"
          style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 6px', minHeight: 'var(--ctrl-h)', color: 'var(--ink-3)', fontSize: 12.5, width: '100%' }}
          onClick={() => onAddSection?.()}
        >
          <Icon name="plus" size={12} /> New section
        </button>
      </div>
    </aside>
  );
}
