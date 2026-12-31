import React from 'react';
import { THEME_OPTIONS, accentColor, accentLabel } from '../menus/ThemeMenu.jsx';
import { LayoutGrid } from '../menus/LayoutGrid.jsx';
import { Button, Select } from '../../ui/Primitives.jsx';
import { HEADING_SCALES, resolveHeadingScale, effectiveTitlePx } from '@stagecraft/core/lib/headingScale.js';
import { SCHEME_COLORS } from '@stagecraft/core/lib/slideScheme.js';

const SCALE_OPTIONS = HEADING_SCALES.map((s) => ({ value: String(s.value), label: `${s.label} (${s.value}×)` }));
// The presets, plus the current scale when it isn't one (see below).
const scaleOptions = (scale) => (HEADING_SCALES.some((s) => s.value === scale)
  ? SCALE_OPTIONS
  : [...SCALE_OPTIONS, { value: String(scale), label: `Custom (${scale}×)` }]);

// Insertable components → createComponentSlide ids (via onAddComponent).
const COMPONENTS = [
  { label: 'KPI', id: 'kpi' }, { label: 'Chart', id: 'chart' }, { label: 'Table', id: 'table' }, { label: 'Agenda', id: 'agenda' },
  { label: 'List', id: 'list' }, { label: 'Risks', id: 'risks' }, { label: 'Roadmap', id: 'roadmap' }, { label: 'Quote', id: 'quote' },
];
// The text colour of a white slide. The ink
// token isn't user-editable yet (canvas light-bg/dark-text vs export dark-bg/white
// is a separate reconciliation), so the row is an honest readout of what renders.
const SLIDE_INK = `#${SCHEME_COLORS[''].ink.toLowerCase()}`;

export default function DesignPanel({ deck, current, slide, onChangeLayout, onChangeTheme, onAddComponent, onChangeHeadingScale, onUnlockLayout }) {
  const theme = deck?.theme;
  // The accent token mirrors the live deck theme (same source as the swatch
  // grid above), so the Tokens readout can't drift from the chosen accent.
  const active = THEME_OPTIONS.find(o => o.id === theme) || THEME_OPTIONS[0];
  const accentCss = accentColor(active);
  const accentVal = accentLabel(active);
  // The live deck heading scale + the px the current slide's title actually renders
  // at under it (single-sourced with the canvas via headingPx) — so the H1 readout
  // can't drift from the slide, the way the accent token tracks the theme.
  const scale = resolveHeadingScale(deck);
  return (
    <>
      {/* Per-slide layout picker — a second entry point to the toolbar Layout menu,
          rendered from the shared LayoutGrid so the two pickers can't drift. The
          active card mirrors the current slide's layout; a pick swaps it. */}
      <div className="pane-section">
        <h4 className="pb-2 font-mono text-[10.5px] uppercase tracking-[0.04em] text-muted-foreground">Layout</h4>
        <LayoutGrid current={current} onPick={onChangeLayout} />
        {/* Offered only where the layout can become elements (canUnlock); one undo step takes it back. */}
        {onUnlockLayout && (
          <div className="mt-3">
            <Button variant="outline" size="lg" icon="unlock" className="w-full" onClick={onUnlockLayout}>Unlock layout</Button>
            <p className="mt-1.5 text-[11.5px] leading-snug text-muted-foreground">Turns this slide's text and shapes into boxes you can move and resize. The slide becomes Blank.</p>
          </div>
        )}
      </div>
      <div className="pane-section">
        <h4 className="pb-2 font-mono text-[10.5px] uppercase tracking-[0.04em] text-muted-foreground">Theme</h4>
        <div className="swatch-grid">
          {THEME_OPTIONS.map(o => (
            <button
              key={o.id}
              type="button"
              className={`swatch control-reset border focus-ring-inset ${theme === o.id ? 'active' : ''}`}
              title={o.label}
              aria-label={`${o.id} theme`}
              style={{ background: accentColor(o) }}
              onClick={() => onChangeTheme?.(o.id)}
            />
          ))}
        </div>
      </div>
      <div className="pane-section">
        <h4 className="pb-2 font-mono text-[10.5px] uppercase tracking-[0.04em] text-muted-foreground">Tokens</h4>
        <div className="tokens-row"><div className="swatch-s" style={{ background: SLIDE_INK }} /><div className="name">ink</div><div className="val">{SLIDE_INK}</div></div>
        <div className="tokens-row"><div className="swatch-s" style={{ background: accentCss }} /><div className="name">accent</div><div className="val">{accentVal}</div></div>
        {/* H1 token: a real editable heading scale (deck-wide) + a live readout of the
            current slide's resulting title px — the size the canvas/export render. */}
        <div className="tokens-row">
          <div className="swatch-s grid place-items-center bg-foreground text-[10px] font-semibold text-background">Aa</div>
          <div className="name">H1 · {effectiveTitlePx(slide, deck)}px</div>
          {/* A gate-bypassing write can set an in-range non-preset scale; surface it
              so the control reflects what the slide actually renders (resolveHeadingScale
              clamps a range, not a preset set) rather than snapping to a preset. */}
          <Select ariaLabel="Heading scale" value={String(scale)} style={{ marginLeft: 'auto', minWidth: 96 }}
            onChange={(v) => onChangeHeadingScale?.(Number(v))}
            options={scaleOptions(scale)} />
        </div>
      </div>
      <div className="pane-section">
        <h4 className="pb-2 font-mono text-[10.5px] uppercase tracking-[0.04em] text-muted-foreground">Components</h4>
        <div className="lib-rail">
          {COMPONENTS.map(({ label, id }) => (
            <button className="control-reset lib-chip focus-ring" key={id} type="button" title={`Add ${label}`} onClick={() => onAddComponent?.(id)}>
              <div className="lib-chip-inner"><span style={{ fontFamily: 'var(--f-mono)', fontSize: 11, color: 'var(--ink-3)' }}>{label[0]}</span></div>
              <div className="lib-chip-name">{label}</div>
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
