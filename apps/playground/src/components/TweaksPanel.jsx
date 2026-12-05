import { useState, useEffect } from 'react';
import Icon from '@stagecraft/react/components/ui/Icon.jsx';
import { IconButton, segClass, segButtonClass, segButtonActiveClass } from '@stagecraft/react/components/ui/Primitives.jsx';
import { cn } from '@stagecraft/react/ui/utils.js';
import { ACCENTS } from '@stagecraft/core/data/deck.js';

const TWEAK_ROW = 'flex items-center justify-between border-0 border-b border-dashed border-border py-1.5 last:border-b-0';

export const TWEAK_DEFAULTS = {
  theme:   'light',
  accent:  'indigo',
  layout:  'default',
  density: 'default',
};

export default function TweaksPanel({ state, setState }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    function onMsg(e) {
      if (!e.data || typeof e.data !== 'object') return;
      if (e.data.type === '__activate_edit_mode')   setOpen(true);
      if (e.data.type === '__deactivate_edit_mode') setOpen(false);
    }
    window.addEventListener('message', onMsg);
    try { window.parent.postMessage({ type: '__edit_mode_available' }, '*'); } catch {}
    return () => window.removeEventListener('message', onMsg);
  }, []);

  function update(patch) {
    const next = { ...state, ...patch };
    setState(next);
    try { window.parent.postMessage({ type: '__edit_mode_set_keys', edits: patch }, '*'); } catch {}
  }

  if (!open) return null;

  return (
    <div className="fixed right-4 bottom-4 z-500 box-border w-65 rounded-lg border border-border bg-card p-3 text-[12px] shadow-lg">
      <h5 className="m-0 mb-2.5 flex items-center justify-between font-mono text-[10.5px] font-medium tracking-[0.08em] text-muted-foreground uppercase">
        Tweaks
        <IconButton name="x" onClick={() => setOpen(false)}/>
      </h5>
      <div className={TWEAK_ROW}>
        <span className="text-muted-foreground">Theme</span>
        <div className={segClass} style={{ width: 110 }}>
          <button className={cn(segButtonClass, state.theme === 'light' && segButtonActiveClass)} onClick={() => update({ theme: 'light' })}>
            <Icon name="sun" size={12}/>
          </button>
          <button className={cn(segButtonClass, state.theme === 'dark' && segButtonActiveClass)} onClick={() => update({ theme: 'dark' })}>
            <Icon name="moon" size={12}/>
          </button>
        </div>
      </div>
      <div className={TWEAK_ROW}>
        <span className="text-muted-foreground">Accent</span>
        <div className="flex gap-1.5">
          {Object.entries(ACCENTS).map(([k, v]) => (
            <div
              key={k}
              className={cn(
                'box-border size-4.5 cursor-pointer rounded-full border-[1.5px] border-muted outline-solid',
                state.accent === k ? 'outline-[1.5px] outline-offset-1 outline-foreground' : 'outline-1 outline-border',
              )}
              style={{ background: `oklch(0.62 ${v.chroma} ${v.hue})` }}
              title={v.name}
              onClick={() => update({ accent: k })}
            />
          ))}
        </div>
      </div>
      <div className={TWEAK_ROW}>
        <span className="text-muted-foreground">Layout</span>
        <div className={segClass} style={{ width: 160 }}>
          <button className={cn(segButtonClass, state.layout === 'default'   && segButtonActiveClass)} onClick={() => update({ layout: 'default' })}   title="Thumbs + inspector">3-col</button>
          <button className={cn(segButtonClass, state.layout === 'left-only' && segButtonActiveClass)} onClick={() => update({ layout: 'left-only' })} title="Hide inspector">2-col</button>
          <button className={cn(segButtonClass, state.layout === 'floating'  && segButtonActiveClass)} onClick={() => update({ layout: 'floating' })}  title="Floating">Float</button>
        </div>
      </div>
      <div className={TWEAK_ROW}>
        <span className="text-muted-foreground">Density</span>
        <div className={segClass} style={{ width: 160 }}>
          <button className={cn(segButtonClass, state.density === 'compact' && segButtonActiveClass)} onClick={() => update({ density: 'compact' })}>XS</button>
          <button className={cn(segButtonClass, state.density === 'default' && segButtonActiveClass)} onClick={() => update({ density: 'default' })}>M</button>
          <button className={cn(segButtonClass, state.density === 'cozy'    && segButtonActiveClass)} onClick={() => update({ density: 'cozy' })}>L</button>
        </div>
      </div>
    </div>
  );
}
