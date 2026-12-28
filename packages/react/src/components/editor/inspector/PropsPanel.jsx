import React, { useId } from 'react';
import Icon from '../../ui/Icon.jsx';
import { FieldRow, InputGroup, Seg, Select, segClass, segButtonClass, segButtonActiveClass } from '../../ui/Primitives.jsx';
import { cn } from '../../../ui/utils.js';
import { inspectorTextareaClass } from './classes.js';
import { toHex } from '@stagecraft/core/lib/color.js';
import { isStrokeableShape, isFillableShape } from '@stagecraft/core/lib/shapes.js';
import { DEFAULT_SHADOW, DEFAULT_GRADIENT, STROKE_DASHES, INK, borderStyle, valignOf, fitOf, canRotate, takesEffects } from '@stagecraft/core/lib/elements.js';
import { requiresFill } from '@stagecraft/core/lib/deckUtils.js';
import { isRichText, setBoxStyle } from '@stagecraft/core/lib/richText.js';
import TableElementEditor from './TableElementEditor.jsx';

// Line-spacing presets for the dropdown (the field itself is a continuous
// multiplier — the gate accepts any positive, a non-preset value is shown too).
const LINE_SPACINGS = Object.freeze([1, 1.15, 1.2, 1.5, 2, 2.5, 3]);
const NATIVE_FIELD = 'control-reset focus-ring';
// A number field's text size is a class: set inline it would beat the 16 px rule for fields on a touch screen.
const NUMBER_FIELD = `${NATIVE_FIELD} text-[12.5px]`;
const numberField = (width, padX) => ({
  width, height: 28, padding: `0 ${padX}px`, border: '1px solid var(--sc-input)', borderRadius: 4,
  background: 'var(--bg)', color: 'var(--ink)', fontFamily: 'var(--f-mono)',
});
const FONT_FAMILIES = Object.freeze(['Inter', 'Georgia', 'JetBrains Mono', 'Courier New', 'Arial', 'Calibri']);
// PowerPoint's picture fit names for the model's IMAGE_FITS (elements.js).
const IMAGE_FIT_OPTIONS = Object.freeze([
  { v: 'cover', l: 'Fill', title: 'Fill — crop the picture to fill the box' },
  { v: 'contain', l: 'Fit', title: 'Fit — show the whole picture inside the box' },
  { v: 'stretch', l: 'Stretch', title: 'Stretch — distort the picture to the box' },
]);

// A titled solid-colour section: a swatch + its hex.
function ColorSection({ title, ariaLabel, value, onChange }) {
  const hex = toHex(value);
  return (
    <div className="pane-section">
      <h4>{title}</h4>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0' }}>
        <input className={NATIVE_FIELD} type="color" aria-label={ariaLabel} value={hex} onChange={e => onChange(e.target.value)}
          style={{ width: 28, height: 28, padding: 0, border: '1px solid var(--line)', borderRadius: 4, background: 'none' }} />
        <div style={{ fontFamily: 'var(--f-mono)', fontSize: 12.5 }}>{hex}</div>
      </div>
    </div>
  );
}

export default function PropsPanel({ selected, setSelected, count = 0, slideSize }) {
  const noteId = useId();
  if (count > 1) return <div className="pane-section text-[12.5px] text-muted-foreground">{count} elements selected — drag to move them together, or align via the toolbar.</div>;
  if (!selected) return <div className="pane-section text-[12.5px] text-muted-foreground">Select an element.</div>;
  // Line-spacing dropdown options: the presets, plus the current value if it's a
  // non-preset (a continuous field) so the control reflects it rather than blanking.
  const sp = selected.lineSpacing ?? 1.2;
  const spOpts = LINE_SPACINGS.includes(sp) ? LINE_SPACINGS : [...LINE_SPACINGS, sp].sort((a, b) => a - b);
  // Like spacing: an imported family (e.g. PowerPoint's Calibri) joins the list.
  const fam = selected.fontFamily ?? 'Inter';
  const famOpts = FONT_FAMILIES.includes(fam) ? FONT_FAMILIES : [...FONT_FAMILIES, fam];
  const rich = isRichText(selected);
  // A text box's type fields are for all of its text, formatted runs included. (What is set is merged into the element, so
  // `paragraphs` has to be named to go.)
  const setType = (patch) => setSelected({ ...(rich && { paragraphs: undefined }), ...setBoxStyle(selected, patch) });
  return (
    <>
      <div className="pane-section">
        <h4>{selected.label || (selected.type ? `${selected.type[0].toUpperCase()}${selected.type.slice(1)} element` : 'Element')}</h4>
        <FieldRow label="POS">
          <div className="double-input grid grid-cols-2 gap-1">
            <InputGroup icoLeft="X" value={selected.x} onChange={v => setSelected({ ...selected, x: +v || 0 })} unit="px" />
            <InputGroup icoLeft="Y" value={selected.y} onChange={v => setSelected({ ...selected, y: +v || 0 })} unit="px" />
          </div>
        </FieldRow>
        <FieldRow label="SIZE">
          <div className="double-input grid grid-cols-2 gap-1">
            <InputGroup icoLeft="W" value={selected.w} onChange={v => setSelected({ ...selected, w: +v || 0 })} unit="px" />
            <InputGroup icoLeft="H" value={selected.h} onChange={v => setSelected({ ...selected, h: +v || 0 })} unit="px" />
          </div>
        </FieldRow>
        {canRotate(selected) && (
          <FieldRow label="ANGLE">
            <InputGroup icoLeft="°" value={selected.rot ?? 0} onChange={v => setSelected({ ...selected, rot: +v || 0 })} unit="deg" />
          </FieldRow>
        )}
        {takesEffects(selected) && (
          <FieldRow label="OPACITY">
            <InputGroup value={selected.opacity ?? 100} onChange={v => setSelected({ ...selected, opacity: Math.max(0, Math.min(100, +v || 0)) })} unit="%" />
          </FieldRow>
        )}
      </div>

      {selected.type === 'table' && <TableElementEditor key={selected.id} table={selected} slideSize={slideSize} onChange={setSelected} />}

      {selected.type === 'text' && (
        <div className="pane-section">
          <h4>Content</h4>
          <textarea
            className={inspectorTextareaClass}
            rows={3}
            value={selected.content ?? ''}
            readOnly={rich}
            aria-describedby={rich ? noteId : undefined}
            onChange={e => setSelected({ ...selected, content: e.target.value })}
          />
          {rich && <p id={noteId} className="text-[12.5px] text-muted-foreground">Parts of this text have their own formatting, so its words can’t be edited yet.</p>}
        </div>
      )}

      {selected.type === 'image' && (
        <div className="pane-section">
          <h4>Picture</h4>
          <FieldRow label="FIT">
            <Seg value={fitOf(selected)} onChange={fit => setSelected({ ...selected, fit })}
              options={IMAGE_FIT_OPTIONS} />
          </FieldRow>
        </div>
      )}

      {/* Colours are labelled by meaning (U7): text is coloured by its ink
          `color`; a shape by its `fill` (a text-box fill is F-TXT-2). */}
      {selected.type === 'text' && (
        <ColorSection title="Text colour" ariaLabel="Text color" value={selected.color || INK}
          onChange={color => setType({ color })} />
      )}
      {requiresFill(selected.type) && (
        <ColorSection title="Fill" ariaLabel="Fill color" value={selected.fill}
          onChange={fill => setSelected({ ...selected, fill })} />
      )}
      {/* Gradient fill (any shape) overrides the solid fill: a toggle seeds the
          default; the two stops + angle edit it. The export approximates it with
          the midpoint blend (pptxgen has no shape gradient). */}
      {isFillableShape(selected.type) && (
      <div className="pane-section">
        <h4>Gradient</h4>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, fontFamily: 'var(--f-mono)', padding: '4px 0' }}>
          {/* Gate on presence (not isRenderableGradient): a malformed persisted
              gradient (gate-bypassing write) stays shown so the user can fix it,
              rather than toggling-on overwriting their other valid stop with the
              default. The canvas/export still paint the solid fill until it's
              renderable; the inputs below fall back so none mount as undefined. */}
          <input className={NATIVE_FIELD} type="checkbox" aria-label="Gradient" checked={!!selected.gradient}
            onChange={e => setSelected({ ...selected, gradient: e.target.checked ? DEFAULT_GRADIENT : undefined })} />
          Gradient fill
        </label>
        {selected.gradient && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '4px 0' }}>
            <input className={NATIVE_FIELD} type="color" aria-label="Gradient from" value={toHex(selected.gradient.from)}
              onChange={e => setSelected({ ...selected, gradient: { ...selected.gradient, from: e.target.value } })}
              style={{ width: 28, height: 28, padding: 0, border: '1px solid var(--line)', borderRadius: 4, background: 'none' }} />
            <input className={NATIVE_FIELD} type="color" aria-label="Gradient to" value={toHex(selected.gradient.to)}
              onChange={e => setSelected({ ...selected, gradient: { ...selected.gradient, to: e.target.value } })}
              style={{ width: 28, height: 28, padding: 0, border: '1px solid var(--line)', borderRadius: 4, background: 'none' }} />
            <label style={{ display: 'flex', alignItems: 'center', gap: 2, fontFamily: 'var(--f-mono)', fontSize: 11, color: 'var(--ink-2)' }}>
              °
              <input className={NUMBER_FIELD} type="number" aria-label="Gradient angle" value={selected.gradient.angle ?? ''}
                onChange={e => setSelected({ ...selected, gradient: { ...selected.gradient, angle: +e.target.value || 0 } })}
                style={numberField(44, 4)} />
            </label>
          </div>
        )}
      </div>
      )}
      {/* A path is stroked, not filled — its colour/width live in stroke/strokeWidth,
          so it reuses this Stroke section (box shapes show it as an optional outline). */}
      {(isStrokeableShape(selected.type) || selected.type === 'path') && (
      <div className="pane-section">
        <h4>Stroke</h4>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0' }}>
          {/* The outline needs BOTH a colour and a positive width to render, so
              setting either seeds the other: picking a colour seeds a 1px width,
              and a positive width seeds black — otherwise a single edit shows nothing. */}
          <input className={NATIVE_FIELD}
            type="color"
            aria-label="Stroke color"
            value={toHex(selected.stroke || '#000000')}
            onChange={e => setSelected({ ...selected, stroke: e.target.value, strokeWidth: selected.strokeWidth || 1 })}
            style={{ width: 28, height: 28, padding: 0, border: '1px solid var(--line)', borderRadius: 4, background: 'none' }}
          />
          <input className={NUMBER_FIELD}
            type="number"
            aria-label="Stroke width"
            min={0}
            value={selected.strokeWidth ?? 0}
            onChange={e => {
              const strokeWidth = Math.max(0, +e.target.value || 0);
              setSelected({ ...selected, strokeWidth, stroke: strokeWidth > 0 ? (selected.stroke || '#000000') : selected.stroke });
            }}
            style={numberField(56, 6)}
          />
          <span style={{ fontFamily: 'var(--f-mono)', fontSize: 12.5, color: 'var(--ink-2)' }}>px</span>
        </div>
        {/* Dash style applies wherever the outline/stroke renders; `solid` clears the field. */}
        <FieldRow label="DASH">
          <Select ariaLabel="Stroke dash" value={borderStyle(selected.strokeDash)}
            onChange={v => setSelected({ ...selected, strokeDash: v === 'solid' ? undefined : v })}
            options={STROKE_DASHES.map(d => ({ value: d, label: d[0].toUpperCase() + d.slice(1) }))} />
        </FieldRow>
      </div>
      )}
      {/* Drop shadow applies to any element (the CSS filter follows the shape). A
          toggle seeds the default; the colour/blur/offset edit the shadow object. */}
      {takesEffects(selected) && (
      <div className="pane-section">
        <h4>Shadow</h4>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, fontFamily: 'var(--f-mono)', padding: '4px 0' }}>
          <input className={NATIVE_FIELD} type="checkbox" aria-label="Shadow" checked={!!selected.shadow}
            onChange={e => setSelected({ ...selected, shadow: e.target.checked ? DEFAULT_SHADOW : undefined })} />
          Drop shadow
        </label>
        {selected.shadow && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '4px 0' }}>
            <input className={NATIVE_FIELD} type="color" aria-label="Shadow color" value={toHex(selected.shadow.color)}
              onChange={e => setSelected({ ...selected, shadow: { ...selected.shadow, color: e.target.value } })}
              style={{ width: 28, height: 28, padding: 0, border: '1px solid var(--line)', borderRadius: 4, background: 'none' }} />
            {[['blur', 'Shadow blur', 'B'], ['x', 'Shadow X', 'X'], ['y', 'Shadow Y', 'Y']].map(([k, label, ico]) => (
              <label key={k} style={{ display: 'flex', alignItems: 'center', gap: 2, fontFamily: 'var(--f-mono)', fontSize: 11, color: 'var(--ink-2)' }}>
                {ico}
                <input className={NUMBER_FIELD} type="number" aria-label={label} min={k === 'blur' ? 0 : undefined} value={selected.shadow[k]}
                  onChange={e => { const n = k === 'blur' ? Math.max(0, +e.target.value || 0) : (+e.target.value || 0); setSelected({ ...selected, shadow: { ...selected.shadow, [k]: n } }); }}
                  style={numberField(44, 4)} />
              </label>
            ))}
          </div>
        )}
      </div>
      )}
      {selected.type === 'text' && (
        <div className="pane-section">
          <h4>Type</h4>
          <FieldRow label="FAMILY">
            <Select ariaLabel="Font family" value={fam} options={famOpts}
              onChange={v => setType({ fontFamily: v })} />
          </FieldRow>
          <FieldRow label="SIZE"><InputGroup value={selected.fontSize ?? 48} onChange={v => setType({ fontSize: Math.max(1, +v || 48) })} unit="px" /></FieldRow>
          <FieldRow label="SPACING">
            <Select ariaLabel="Line spacing" value={sp} options={spOpts.map(s => ({ value: s, label: `${s}×` }))}
              onChange={v => setType({ lineSpacing: +v })} />
          </FieldRow>
          <FieldRow label="ALIGN">
            <Seg value={selected.align ?? 'left'} onChange={a => setType({ align: a })}
              options={[{ v: 'left', ico: 'align-left', title: 'Align left' }, { v: 'center', ico: 'align-center', title: 'Align center' }, { v: 'right', ico: 'align-right', title: 'Align right' }]} />
          </FieldRow>
          <FieldRow label="ANCHOR">
            <Seg value={valignOf(selected)} onChange={v => setSelected({ ...selected, valign: v })}
              options={[{ v: 'top', ico: 'align-top', title: 'Anchor top' }, { v: 'middle', ico: 'align-middle', title: 'Anchor middle' }, { v: 'bottom', ico: 'align-bottom', title: 'Anchor bottom' }]} />
          </FieldRow>
          <FieldRow label="STYLE">
            <div className={segClass}>
              {[['bold', 'Bold'], ['italic', 'Italic'], ['underline', 'Underline']].map(([k, label]) => (
                <button key={k} className={cn(segButtonClass, 'focus-ring', selected[k] && segButtonActiveClass)} aria-label={label} onClick={() => setType({ [k]: !selected[k] })}>
                  <Icon name={k} size={12} />
                </button>
              ))}
            </div>
          </FieldRow>
        </div>
      )}
    </>
  );
}
