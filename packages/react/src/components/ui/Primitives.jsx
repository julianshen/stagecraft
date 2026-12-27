import { forwardRef, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { slideDims } from '@stagecraft/core/lib/slideDims.js';
import Icon from './Icon.jsx';
import { Button as UiButton } from '../../ui/button.jsx';
import { cn } from '../../ui/utils.js';
import SoonTag from './SoonTag.jsx';
import { tooltipLabel } from '../../lib/commands.js';
import { ControlName, ControlNames } from '../../ui/control-label.jsx';
import { Kbd } from '../../ui/kbd.jsx';
import { MenuSeparator, MenuSectionLabel } from '../../ui/menu-parts.jsx';
import { menuRowHighlightedClass, menuRowIdleClass, useRowPointer } from '../../ui/menu-parts.jsx';
import { observeResize } from '../../ui/observeResize.js';
import { useDevicePixelRatio } from '../../lib/useDevicePixelRatio.js';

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
// `active`, `is-soon`) stay on the element as structural hooks that tests and host CSS rely on;
// `iconbtn` and `is-soon` also carry `@utility` rules in `theme-inline.css` (reset/soon cursor & hover).
//
// `soon` marks a visible-but-unbuilt control (honest UI) on both buttons: inert and dimmed via
// `.is-soon`; a Button also shows the Soon pill, an IconButton (no room for it) says so in its
// tooltip and accessible name — and stays focusable (aria-disabled, not disabled) so keyboard users
// can find out.
// The variants a Button takes, as the ui/button variant each draws with. Primitives.test.jsx holds every
// `<Button variant>` in the source to these, so a name from the other Button (ui/button.jsx) cannot slip in.
export const BUTTON_VARIANTS = { ghost: 'ghost', quiet: 'ghost', outline: 'outline', primary: 'inverse', accent: 'default' };

export const Button = forwardRef(function Button({ children, variant = 'ghost', size, icon, kbd, style, className, soon = false, disabled, ...rest }, ref) {
  const cls = `btn ${variant}${size === 'lg' ? ' lg' : ''}${soon ? ' is-soon' : ''}${className ? ` ${className}` : ''}`;
  return (
    <UiButton
      variant={BUTTON_VARIANTS[variant] ?? 'ghost'}
      size={size === 'lg' ? 'md' : 'sm'}
      className={cn(cls, variant === 'quiet' && 'text-muted-foreground')}
      style={style}
      ref={ref}
      disabled={disabled || soon}
      {...rest}
    >
      {icon && <Icon name={icon} size={14} />}
      {children}
      {soon && <SoonTag/>}
      {kbd && <Kbd className="ml-1">{kbd}</Kbd>}
    </UiButton>
  );
});

export const ICON_BUTTON_ACTIVE_CLASS = 'active bg-accent-wash text-primary hover:bg-accent-wash hover:text-primary';

export const IconButton = forwardRef(function IconButton({ name, active, title, size = 14, onClick, style, className, disabled, soon = false, ...rest }, ref) {
  const label = soon ? `${title} — coming soon` : title;
  const named = useContext(ControlNames);
  return (
    <UiButton
      variant="ghost"
      size="icon"
      className={cn(
        'iconbtn',
        active && ICON_BUTTON_ACTIVE_CLASS,
        soon && 'is-soon',
        className,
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
      ref={ref}
      disabled={disabled}
      {...rest}
    >
      <Icon name={name} size={size} />
      <ControlName>{tooltipLabel(title)}</ControlName>
      {soon && named && <SoonTag/>}
    </UiButton>
  );
});

// ---------------- Field / Input ----------------
export const inputGroupClass = 'input-group';
export const segClass = 'seg';
export const segButtonClass = 'control-reset seg-btn';
export const segButtonActiveClass = 'active';

export function FieldRow({ label, children }) {
  return (
    <div className="field-row grid grid-cols-[60px_1fr] items-center gap-2 mb-1">
      <label className="text-[11px] text-secondary-foreground">{label}</label>
      {children}
    </div>
  );
}

export function InputGroup({ icoLeft, unit, value, onChange, placeholder, disabled, ariaLabel, onBlur }) {
  return (
    <div className={inputGroupClass}>
      {icoLeft && <span className="ico">{icoLeft}</span>}
      <input className="control-reset" value={value} onChange={e => onChange && onChange(e.target.value)} onBlur={onBlur} placeholder={placeholder} disabled={disabled} aria-label={ariaLabel} />
      {unit && <span className="unit">{unit}</span>}
    </div>
  );
}

// ---------------- Select ----------------
// The field dropdown (inspector, modals): a native <select> (keyboard + a11y
// for free) with the browser arrow hidden (CSS appearance: none) under our
// single chevron — these fields used to show both (U11). Settings' wider rows
// keep their own .select wrappers and hide the arrow with utilities on the <select>. `options` are values, or
// { value, label, disabled }; onChange receives the chosen value string.
export function Select({ value, onChange, options, ariaLabel, disabled, className, style }) {
  return (
    <div className={cn(inputGroupClass, 'select-field', className)} style={style}>
      <select
        className="control-reset select-field-control"
        aria-label={ariaLabel}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map((o) => {
          const { value: v, label = String(v), disabled: off } = typeof o === 'object' ? o : { value: o };
          return <option key={v} value={v} disabled={off}>{label}</option>;
        })}
      </select>
      <Icon name="chevron-down" size={11} className="chev text-[var(--ink-4)] pointer-events-none shrink-0" />
    </div>
  );
}

// ---------------- Segmented ----------------
export function Seg({ value, onChange, options, disabled = false, className, style }) {
  return (
    <div className={cn(segClass, disabled && 'is-soon', className)} style={style}>
      {options.map(o => (
        <button
          key={o.v}
          type="button"
          aria-pressed={value === o.v}
          className={cn(segButtonClass, 'focus-ring', value === o.v && segButtonActiveClass)}
          disabled={disabled}
          onClick={() => !disabled && onChange(o.v)}
          title={o.title === false ? undefined : (o.title || o.l)}
        >
          {o.ico ? <Icon name={o.ico} size={13} /> : o.l}
        </button>
      ))}
    </div>
  );
}

// ---------------- scalable slide wrapper ----------------
// `size` is the slide's (slideDims), 1920 × 1080 if not given.
export function ScaledSlide({ children, fit = 'contain', align = 'start', className = '', style, size: { w, h } = slideDims() }) {
  const ref = useRef(null);
  const innerRef = useRef(null);
  // A window moved to a screen of another density keeps its CSS size, so nothing resizes: the floor below
  // follows the ratio itself.
  const dpr = useDevicePixelRatio();
  useEffect(() => {
    function tick() {
      const el = ref.current;
      if (!el) return;
      const { width, height } = el.getBoundingClientRect();
      if (!width || !height) return;
      const sx = width / w;
      const sy = height / h;
      const s = fit === 'cover' ? Math.max(sx, sy) : Math.min(sx, sy);
      if (innerRef.current) {
        // `center` puts the scaled slide in the middle of the room it does not fill (letterboxed), as a
        // slide show does; `start` keeps it at the top left.
        const offset = (room, size) => (align === 'center' ? (room - size * s) / 2 : 0);
        innerRef.current.style.left = `${offset(width, w)}px`;
        innerRef.current.style.top = `${offset(height, h)}px`;
        innerRef.current.style.transform = `scale(${s})`;
        // What one slide pixel comes to on the screen, for content that must not get thinner than a device
        // pixel (a table's rules: Safari leaves out rules under one).
        // Rounded up: a browser lays a border out in whole pixels of its own box, rounding down.
        innerRef.current.style.setProperty('--sc-device-px', `${Math.ceil(1 / (s * dpr))}px`);
      }
    }
    tick();
    return observeResize(ref.current, tick);
  }, [fit, align, dpr, w, h]);
  return (
    <div ref={ref} className={className} style={{ ...style, position: 'relative', width: '100%', height: '100%', overflow: 'hidden' }}>
      <div ref={innerRef} data-scaled-slide="" style={{ position: 'absolute', top: 0, left: 0, width: w, height: h, '--sc-slide-h': `${h}px`, transformOrigin: 'top left' }}>
        {children}
      </div>
    </div>
  );
}

// ---------------- Context menu ----------------
// A positioned menu (the caller owns the click point), with the semantics a hand-rolled list usually
// lacks: role=menu/menuitem, an accessible name, arrow + Home/End + Enter navigation, Escape, focus moved
// in on open and returned on close. Rows use the shared menu vocabulary so the context menu hovers like
// every other menu (it used to be the only one with a solid accent fill).
//
// The active row is exposed with aria-activedescendant rather than by moving DOM focus: the container is
// what gets focus (and what owns the key handling), so a screen reader hears "Slide actions, menu" and then
// each row as it moves. That is why the rows stay tabIndex={-1} — with roving focus they would each need a
// key handler of their own for no extra information.
export function Menu({ items, style, onClose, label }) {
  const ref = useRef(null);
  const menuId = useId();
  const returnTo = useRef(null);
  const [active, setActive] = useState(() => items.findIndex(it => it && it !== '-' && !it.header));
  const actionable = items.map((it, i) => (it && it !== '-' && !it.header ? i : -1)).filter(i => i >= 0);
  const rowPointer = useRowPointer(setActive);

  useEffect(() => {
    returnTo.current = document.activeElement;
    ref.current?.focus({ preventScroll: true });
    return () => {
      const active = document.activeElement;
      const focusWasInMenu = ref.current?.contains(active);
      if (returnTo.current?.isConnected && (focusWasInMenu || !active || active === document.body || !active.isConnected)) {
        returnTo.current.focus({ preventScroll: true });
      }
    };
  }, []);

  // Keep the menu inside the viewport: the caller positions it at the pointer, which near an edge would
  // otherwise push the last rows (or the whole box) off-screen. The shift is state, not an imperative
  // style write, so a later render cannot re-apply the caller's coordinates over it; it lands before
  // paint, so there is no jump.
  const [shift, setShift] = useState(null);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const box = node.getBoundingClientRect();
    const margin = 8;
    const deltaLeft = Math.min(0, window.innerWidth - margin - box.right);
    const deltaTop = Math.min(0, window.innerHeight - margin - box.bottom);
    if (deltaLeft === 0 && deltaTop === 0) return;
    setShift({
      left: (parseFloat(node.style.left) || node.offsetLeft || 0) + deltaLeft,
      top: (parseFloat(node.style.top) || node.offsetTop || 0) + deltaTop,
    });
  }, []);

  const step = (from, delta) => {
    if (actionable.length === 0) return;
    const at = actionable.indexOf(from);
    const next = at < 0 ? (delta > 0 ? 0 : actionable.length - 1) : (at + delta + actionable.length) % actionable.length;
    setActive(actionable[next]);
  };

  const onKeyDown = event => {
    if (event.key === 'ArrowDown') { event.preventDefault(); step(active, 1); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); step(active, -1); }
    else if (event.key === 'Home') { event.preventDefault(); setActive(actionable[0] ?? -1); }
    else if (event.key === 'End') { event.preventDefault(); setActive(actionable[actionable.length - 1] ?? -1); }
    else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      const item = items[active];
      if (item && item !== '-' && !item.header) { item.onClick && item.onClick(); onClose && onClose(); }
    } else if (event.key === 'Escape') { event.preventDefault(); onClose && onClose(); }
  };

  return (
    <div
      ref={ref}
      className="ctx absolute z-50 min-w-[220px] max-w-[280px] rounded-lg border border-border bg-popover p-1.5 shadow-lg outline-none"
      role="menu"
      aria-label={label}
      aria-activedescendant={active >= 0 ? `${menuId}-${active}` : undefined}
      tabIndex={-1}
      style={{ ...style, ...(shift ?? {}) }}
      onClick={e => e.stopPropagation()}
      onKeyDown={onKeyDown}
    >
      {items.map((it, i) =>
        it === '-' ? <MenuSeparator key={i} /> :
        it.header ? <MenuSectionLabel className="pt-1.5" key={i}>{it.header}</MenuSectionLabel> :
        <div
          key={i}
          id={`${menuId}-${i}`}
          role="menuitem"
          tabIndex={-1}
          data-highlighted={i === active ? '' : undefined}
          className={`ctx-item ${i === active ? menuRowHighlightedClass : menuRowIdleClass}`}
          {...rowPointer(i)}
          onClick={() => { it.onClick && it.onClick(); onClose && onClose(); }}
        >
          {it.icon && <span className="ico shrink-0 text-muted-foreground"><Icon name={it.icon} size={13} /></span>}
          <span className="lbl flex-1">{it.label}</span>
          {it.kbd && <Kbd className="ml-3">{it.kbd}</Kbd>}
        </div>,
      )}
    </div>
  );
}
