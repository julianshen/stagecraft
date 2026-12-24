import Icon from '@stagecraft/react/components/ui/Icon.jsx';
import { Button } from '@stagecraft/react/components/ui/Primitives.jsx';
import { Separator } from '@stagecraft/react/ui/separator.jsx';
import { cn } from '@stagecraft/react/ui/utils.js';
import { useLayoutSize } from '@stagecraft/react/ui/layoutSize.jsx';

// The sorter's toolbar, on the same layout vocabulary as the editor's: groups of controls separated by
// a hairline, the mode switch as a segmented control on tokens. This was the last consumer of the shared
// `.toolbar` / `.group` / `.spacer` block in main.css, so that block leaves with this change.
export default function SorterToolbar({ mode, setMode, onBack, onAddSection, onRearrange, rearranging, rearrangeError }) {
  // Below the wide size the row is longer than the screen: it scrolls sideways, as the editor's does, and a
  // phone's controls are finger-sized.
  const layout = useLayoutSize();
  const phone = layout.size === 'compact' || layout.short;
  return (
    <div className={cn('toolbar flex h-[var(--toolbar-h)] shrink-0 items-center gap-1.5 border-b border-border bg-background px-2',
      layout.size !== 'wide' && 'overflow-x-auto [&>*]:shrink-0',
      phone && 'h-12 [&_button]:min-h-11')}>
      <div className="group flex items-center gap-0.5">
        <Button variant="ghost" icon="chevron-left" onClick={onBack}>Editor</Button>
      </div>
      <Separator orientation="vertical" className="mx-0.5 h-4"/>
      <div className="group flex items-center gap-0.5">
        <div role="group" aria-label="Sorter view" className="mode-switch inline-flex h-[var(--sc-control-h)] items-center gap-0.5 rounded-md bg-muted p-0.5">
          {[['grid', 'Grid'], ['outline', 'Outline']].map(([id, label]) => (
            <button
              key={id}
              className={cn(
                'control-reset mode-opt flex h-full flex-row items-center gap-1.5 whitespace-nowrap rounded-sm px-2.5 text-[12.5px] leading-none transition-colors focus-ring-inset',
                mode === id ? 'active bg-popover font-medium text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
              )}
              aria-pressed={mode === id}
              onClick={() => setMode(id)}
            >
              <Icon name={id} size={12}/> {label}
            </button>
          ))}
        </div>
      </div>
      <Separator orientation="vertical" className="mx-0.5 h-4"/>
      <div className="group flex items-center gap-0.5">
        <Button variant="ghost" icon="filter" soon>All sections</Button>
        <Button variant="ghost" icon="sort" soon>By order</Button>
      </div>
      <div className="spacer flex-1"/>
      <div className="group flex items-center gap-1">
        {onAddSection && <Button variant="ghost" icon="plus" onClick={onAddSection}>New section</Button>}
        {onRearrange && (
          <Button variant="ghost" icon="ai" onClick={onRearrange} disabled={rearranging}>
            {rearranging ? 'Rearranging…' : 'Rearrange with AI'}
          </Button>
        )}
        {onRearrange && rearrangeError && (
          <span role="status" className="ml-2 text-[12.5px] text-warning">{rearrangeError}</span>
        )}
      </div>
    </div>
  );
}
