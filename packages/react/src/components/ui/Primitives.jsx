import { useEffect, useRef } from 'react';
import Icon from './Icon.jsx';
import { Button as UiButton } from '../../ui/button.jsx';
import { cn } from '../../ui/utils.js';
import SoonTag from './SoonTag.jsx';

// ---------------- Avatar ----------------
export function Avatar({ name, color, size = 22, initials }) {
  const i = initials || (name ? name.split(' ').map(x => x[0]).slice(0, 2).join('').toUpperCase() : '?');
  return (
    <div className="avatar" style={{ background: color, width: size, height: size, fontSize: size * 0.42 }}>
      {i}
    </div>
  );
}

// ---------------- Button / IconButton ----------------
// Both delegate to the vendored shadcn Button (packages/react/src/ui/button.jsx): one button system
// for every surface, styled from tokens. The legacy class names (`btn`, `iconbtn`, the variant name,
// `active`, `is-soon`) stay on the element — they are structural hooks that tests and host CSS rely on
// — but they no longer carry any styling of their own.
//
// `soon` marks a visible-but-unbuilt control (honest UI) on both buttons: inert and dimmed via
// `.is-soon`; a Button also shows the Soon pill, an IconButton (no room for it) says so in its
// tooltip and accessible name — and stays focusable (aria-disabled, not disabled) so keyboard users
// can find out.
const UI_VARIANT = { ghost: 'ghost', quiet: 'ghost', outline: 'outline', primary: 'inverse', accent: 'default' };

export function Button({ children, variant = 'ghost', size, icon, kbd, style, className, soon = false, disabled, ...rest }) {
  const cls = `btn ${variant}${size === 'lg' ? ' lg' : ''}${soon ? ' is-soon' : ''}${className ? ` ${className}` : ''}`;
  return (
    <UiButton
      variant={UI_VARIANT[variant] ?? 'ghost'}
      size={size === 'lg' ? 'md' : 'sm'}
      className={cn(cls, variant === 'quiet' && 'text-muted-foreground')}
      style={style}
      disabled={disabled || soon}
      {...rest}
    >
      {icon && <Icon name={icon} size={14} />}
      {children}
      {soon && <SoonTag/>}
      {kbd && <span className="kbd">{kbd}</span>}
    </UiButton>
  );
}

export function IconButton({ name, active, title, size = 14, onClick, style, disabled, soon = false }) {
  const label = soon ? `${title} — coming soon` : title;
  return (
    <UiButton
      variant="ghost"
      size="icon"
      className={cn(
        'iconbtn',
        active && 'active bg-accent-wash text-primary hover:bg-accent-wash hover:text-primary',
        soon && 'is-soon',
      )}
      onClick={soon ? undefined : onClick}
      title={label}
      aria-label={label}
      // `active` is a tri-state: undefined means "not a toggle at all" (no attribute), true/false are
      // real states. `active || undefined` collapsed false into absent, so every unpressed toolbar tool
      // read as a plain button to assistive tech.
      aria-pressed={active === undefined ? undefined : active}
      aria-disabled={soon || undefined}
      style={style}
      disabled={disabled}
    >
      <Icon name={name} size={size} />
    </UiButton>
  );
}

// ---------------- Field / Input ----------------
export function FieldRow({ label, children }) {
  return (
    <div className="field-row">
      <label>{label}</label>
      {children}
    </div>
  );
}

export function InputGroup({ icoLeft, unit, value, onChange, placeholder, disabled, ariaLabel, onBlur }) {
  return (
    <div className="input-group">
      {icoLeft && <span className="ico">{icoLeft}</span>}
      <input value={value} onChange={e => onChange && onChange(e.target.value)} onBlur={onBlur} placeholder={placeholder} disabled={disabled} aria-label={ariaLabel} />
      {unit && <span className="unit">{unit}</span>}
    </div>
  );
}

// ---------------- Select ----------------
// The field dropdown (inspector, modals): a native <select> (keyboard + a11y
// for free) with the browser arrow hidden (CSS appearance: none) under our
// single chevron — these fields used to show both (U11). Settings' wider rows
// keep their own .select wrappers but share the same arrow-hiding rule. `options` are values, or
// { value, label, disabled }; onChange receives the chosen value string.
export function Select({ value, onChange, options, ariaLabel, disabled, className, style }) {
  return (
    <div className={`input-group select-field${className ? ` ${className}` : ''}`} style={style}>
      <select className="select-field-control" aria-label={ariaLabel} value={value} disabled={disabled}
        onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => {
          const { value: v, label = String(v), disabled: off } = typeof o === 'object' ? o : { value: o };
          return <option key={v} value={v} disabled={off}>{label}</option>;
        })}
      </select>
      <Icon name="chevron-down" size={11} className="chev" />
    </div>
  );
}

// ---------------- Segmented ----------------
export function Seg({ value, onChange, options, disabled = false }) {
  return (
    <div className={`seg${disabled ? ' is-soon' : ''}`}>
      {options.map(o => (
        <button key={o.v} className={value === o.v ? 'active' : ''} disabled={disabled} onClick={() => !disabled && onChange(o.v)} title={o.title || o.l}>
          {o.ico ? <Icon name={o.ico} size={13} /> : o.l}
        </button>
      ))}
    </div>
  );
}

// ---------------- scalable slide wrapper ----------------
export function ScaledSlide({ children, fit = 'contain', className = '', style }) {
  const ref = useRef(null);
  const innerRef = useRef(null);
  useEffect(() => {
    function tick() {
      const el = ref.current;
      if (!el) return;
      const { width, height } = el.getBoundingClientRect();
      if (!width || !height) return;
      const sx = width / 1920;
      const sy = height / 1080;
      const s = fit === 'cover' ? Math.max(sx, sy) : Math.min(sx, sy);
      if (innerRef.current) {
        innerRef.current.style.transform = `scale(${s})`;
      }
    }
    tick();
    const ro = new ResizeObserver(tick);
    if (ref.current) ro.observe(ref.current);
    return () => ro.disconnect();
  }, [fit]);
  return (
    <div ref={ref} className={className} style={{ ...style, position: 'relative', width: '100%', height: '100%', overflow: 'hidden' }}>
      <div ref={innerRef} style={{ position: 'absolute', top: 0, left: 0, width: 1920, height: 1080, transformOrigin: 'top left' }}>
        {children}
      </div>
    </div>
  );
}

// ---------------- Tooltip-ish title menu ----------------
export function Menu({ items, style, onClose }) {
  return (
    <div className="ctx" style={style} onClick={e => e.stopPropagation()}>
      {items.map((it, i) =>
        it === '-' ? <div className="ctx-sep" key={i} /> :
        it.header ? <div className="ctx-head" key={i}>{it.header}</div> :
        <div key={i} className="ctx-item" onClick={() => { it.onClick && it.onClick(); onClose && onClose(); }}>
          {it.icon && <span className="ico"><Icon name={it.icon} size={13} /></span>}
          <span className="lbl">{it.label}</span>
          {it.kbd && <span className="kbd">{it.kbd}</span>}
        </div>
      )}
    </div>
  );
}
