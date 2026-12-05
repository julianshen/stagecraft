import { forwardRef, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { Button as UiButton } from '../../ui/button.jsx';
import { cn } from '../../ui/utils.js';
import SoonTag from './SoonTag.jsx';
import { Kbd } from '../../ui/kbd.jsx';
import { MenuSeparator, MenuSectionLabel } from '../../ui/menu-parts.jsx';
import { menuRowClass, menuRowHighlightedClass } from '../../ui/menu-parts.jsx';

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

export const Button = forwardRef(function Button({ children, variant = 'ghost', size, icon, kbd, style, className, soon = false, disabled, ...rest }, ref) {
  const cls = `btn ${variant}${size === 'lg' ? ' lg' : ''}${soon ? ' is-soon' : ''}${className ? ` ${className}` : ''}`;
  return (
    <UiButton
      variant={UI_VARIANT[variant] ?? 'ghost'}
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

export const IconButton = forwardRef(function IconButton({ name, active, title, size = 14, onClick, style, disabled, soon = false, ...rest }, ref) {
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
      ref={ref}
      disabled={disabled}
      {...rest}
    >
      <Icon name={name} size={size} />
    </UiButton>
  );
});

// ---------------- Field / Input ----------------
export const inputGroupClass = [
  'input-group flex items-center h-[var(--ctrl-h)] rounded-md bg-background border border-border px-1.5 gap-1',
  'focus-within:border-primary focus-within:bg-card focus-within:outline-2 focus-within:outline-solid focus-within:outline-primary focus-within:outline-offset-1',
  '[&_.ico]:text-[var(--ink-4)] [&_.ico]:text-[11px] [&_.ico]:[line-height:normal] [&_.ico]:font-mono',
  '[&_input]:flex-1 [&_input]:h-full [&_input]:text-[12px] [&_input]:[line-height:normal] [&_input]:font-mono [&_input]:min-w-0 [&_input]:w-full [&_input:focus-visible]:outline-none!',
  '[&_.unit]:text-[var(--ink-4)] [&_.unit]:font-mono [&_.unit]:text-[10.5px] [&_.unit]:[line-height:normal]',
].join(' ');

export const segClass = 'seg flex bg-background border border-border rounded-md p-px h-[var(--ctrl-h)]';
export const segButtonClass = 'flex-1 grid place-items-center p-0 text-[var(--ink-3)] rounded-sm [font-family:inherit] text-[12px] [line-height:normal] cursor-pointer bg-transparent border-0 focus-ring';
export const segButtonActiveClass = 'active bg-card text-foreground shadow-xs';

export function FieldRow({ label, children }) {
  return (
    <div className="field-row grid grid-cols-[60px_1fr] items-center gap-2 mb-1">
      <label className="text-[11px] [line-height:normal] text-secondary-foreground">{label}</label>
      {children}
    </div>
  );
}

export function InputGroup({ icoLeft, unit, value, onChange, placeholder, disabled, ariaLabel, onBlur }) {
  return (
    <div className={inputGroupClass}>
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
// keep their own .select wrappers and hide the arrow with utilities on the <select>. `options` are values, or
// { value, label, disabled }; onChange receives the chosen value string.
export function Select({ value, onChange, options, ariaLabel, disabled, className, style }) {
  return (
    <div className={cn(inputGroupClass, 'select-field', className)} style={style}>
      <select
        className="select-field-control appearance-none [-webkit-appearance:none] bg-transparent border-0 [font-family:inherit] text-[12px] [line-height:normal] text-foreground cursor-pointer flex-1 min-w-0 h-full disabled:cursor-default focus:outline-none"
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
export function Seg({ value, onChange, options, disabled = false }) {
  return (
    <div className={cn(segClass, disabled && 'is-soon')}>
      {options.map(o => (
        <button
          key={o.v}
          className={cn(segButtonClass, value === o.v && segButtonActiveClass)}
          disabled={disabled}
          onClick={() => !disabled && onChange(o.v)}
          title={o.title || o.l}
        >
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
          className={`ctx-item ${i === active ? menuRowHighlightedClass : menuRowClass()}`}
          onMouseEnter={() => setActive(i)}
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
