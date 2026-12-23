import { useReducer, useEffect, useRef } from 'react';
import Icon from '@stagecraft/react/components/ui/Icon.jsx';
import { Button, inputGroupClass } from '@stagecraft/react/components/ui/Primitives.jsx';
import { useFocusShortcut } from '@stagecraft/react/hooks/useFocusShortcut.js';
import { cn } from '@stagecraft/react/ui/utils.js';
import { Input } from '@stagecraft/react/ui/input.jsx';
import { Kbd } from '@stagecraft/react/ui/kbd.jsx';
import { useLayoutSize } from '@stagecraft/react/ui/layoutSize.jsx';

function savedAgo(ts, now = Date.now()) {
  if (!ts) return '';
  const sec = Math.floor(Math.max(0, now - ts) / 1000);
  if (sec < 5) return 'just now';
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  return `${Math.floor(min / 60)}h ago`;
}

// The save badge for one sync status (from useDeckSync). 'unsupported' renders
// nothing — a static build has no /api middleware, so there is no save state to
// report (honestly absent, not an error).
function SaveBadge({ syncStatus, agoLabel, dotOnly }) {
  if (syncStatus === 'saving') return <SaveState state="sync-saving" tone="muted" label="Saving…" dotOnly={dotOnly} />;
  if (syncStatus === 'error') return <SaveState state="sync-error" tone="warning" label="Offline · unsaved changes" dotOnly={dotOnly} />;
  if (syncStatus === 'saved') return <SaveState state="sync-saved" tone="success" label={agoLabel ? `Saved · ${agoLabel}` : 'Saved'} dotOnly={dotOnly} />;
  return null;
}

// The dot is a real element rather than a ::before, so the tone is a token class and the state is
// visible to a screen reader as text.
const SAVE_TONE = {
  success: 'bg-success',
  warning: 'bg-warning',
  muted: 'bg-muted-foreground',
};
function SaveState({ state, tone, label, dotOnly }) {
  return (
    <span className={cn('saved inline-flex shrink-0 items-center gap-1.5 font-mono text-[10.5px] text-muted-foreground',
      state,
      tone === 'warning' && 'text-warning')}>
      <span className={cn('size-1.5 rounded-full', SAVE_TONE[tone])} aria-hidden="true" />
      {dotOnly ? <span className="sr-only">{label}</span> : label}
    </span>
  );
}

export default function TopBar({ view, setView, deckTitle, setModal, onPresent, syncStatus, savedAt, searchQuery, onSearchChange }) {
  const [, tick] = useReducer(n => n + 1, 0);
  const searchRef = useRef(null);
  const searchKeys = useFocusShortcut('home.search', searchRef, view === 'home');
  useEffect(() => {
    // The ago label only exists on a settled save; other states are static text.
    if (syncStatus !== 'saved' || !savedAt || view === 'home' || view === 'settings') return;
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [syncStatus, savedAt, view]);
  const agoLabel = savedAgo(savedAt);
  // On a phone the bar's controls are finger-sized; on a narrow one the view tabs and Settings show their icon
  // only (their names stay for assistive tech) and the deck name gives way first.
  const layout = useLayoutSize();
  const phone = layout.size === 'compact' || layout.short;
  const iconOnly = layout.size === 'compact';
  return (
    <div className={cn('topbar flex h-[var(--topbar-h)] shrink-0 items-center gap-2.5 border-b border-border bg-muted px-2.5',
      phone && 'gap-1 pl-[max(10px,env(safe-area-inset-left))] pr-[max(4px,env(safe-area-inset-right))]')}>
      <div className="logo flex h-full shrink-0 items-center gap-2 border-r border-border pr-2.5 font-semibold tracking-[-0.01em]">
        <div className="logo-mark relative grid size-5 place-items-center rounded-md bg-foreground font-mono text-[11px] font-semibold text-background">
          S
          <span className="absolute right-[3px] top-[3px] size-[5px] rounded-full bg-primary" aria-hidden="true" />
        </div>
        <span className={cn(iconOnly && 'hidden')}>Stagecraft</span>
      </div>

      <nav className="topbar-nav flex h-full shrink-0 items-center gap-0.5" aria-label="Views">
        {[['home', 'folder', 'Files'], ['editor', 'presentation', 'Editor'], ['sorter', 'grid', 'Sorter']].map(([id, icon, label]) => (
          <button
            key={id}
            className={cn(
              // `focus-ring-inset`: the shell clips its overflow, and an outset ring on a full-height tab was cut off
              // at the top and bottom.
              'control-reset tab -mb-px flex h-[calc(var(--topbar-h)-1px)] items-center gap-1.5 border-b border-transparent px-3 text-[12.5px] text-muted-foreground transition-colors hover:text-foreground focus-ring-inset',
              view === id && 'active border-primary font-medium text-foreground',
              iconOnly && 'min-w-11 justify-center px-2',
            )}
            aria-current={view === id ? 'page' : undefined}
            onClick={() => setView(id)}
          >
            <Icon name={icon} size={iconOnly ? 16 : 13} /><span className={cn(iconOnly && 'sr-only')}>{label}</span>
          </button>
        ))}
      </nav>

      <div className="topbar-title flex min-w-0 flex-1 items-center justify-center gap-2 text-[12.5px] text-secondary-foreground">
        {view === 'home' ? (
          <div className={cn(inputGroupClass, 'relative w-full min-w-0 max-w-80')}>
            <span className="ico pl-2" aria-hidden="true"><Icon name="search" size={12} /></span>
            <Input
              ref={searchRef}
              placeholder="Search decks and slides…"
              aria-label="Search decks and slides"
              value={searchQuery ?? ''}
              onChange={(e) => onSearchChange?.(e.target.value)}
              className="h-full flex-1 border-0 bg-transparent pl-1 pr-1 focus-visible:outline-none"
            />
            <Kbd className={cn('mr-1.5', phone && 'hidden')}>{searchKeys}</Kbd>
          </div>
        ) : view === 'settings' ? (
          <span className="text-[12.5px] font-medium text-secondary-foreground">Settings</span>
        ) : (
          <>
            <span className="doc-name min-w-0 truncate rounded-sm px-2 py-[3px] font-medium text-foreground transition-colors hover:bg-accent">{deckTitle}</span>
            <SaveBadge syncStatus={syncStatus} agoLabel={agoLabel} dotOnly={iconOnly} />
          </>
        )}
      </div>

      <div className="topbar-right flex shrink-0 items-center gap-1.5">
        <Button
          variant="ghost"
          size="sm"
          icon="settings"
          title="Settings"
          aria-label="Settings"
          aria-pressed={view === 'settings'}
          onClick={() => setView(view === 'settings' ? 'editor' : 'settings')}
          className={cn(view === 'settings' && 'active bg-accent text-primary hover:bg-accent hover:text-primary', phone && 'min-h-11 min-w-11')}
        >
          <span className={cn(iconOnly && 'sr-only')}>Settings</span>
        </Button>
      </div>
    </div>
  );
}
