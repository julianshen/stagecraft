import Icon from './Icon.jsx';

const toneBorder = new Map([
  ['error', 'border-l-destructive'],
  ['success', 'border-l-success'],
  ['warn', 'border-l-warning'],
  ['info', 'border-l-primary'],
]);

// Presentational toast stack. State lives in useToasts(); this just renders the
// queue as a polite live region (so screen readers announce new toasts) with a
// dismiss button per row. `tone` drives only the styling class.
export default function Toaster({ toasts = [], onDismiss }) {
  if (!toasts.length) return null;
  return (
    <div className="toaster pointer-events-none fixed right-[20px] bottom-[20px] z-[1000] flex max-w-[min(360px,calc(100vw-40px))] flex-col gap-[8px]" role="status" aria-live="polite" aria-atomic="false">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.tone || 'info'} pointer-events-auto flex items-start gap-[10px] rounded-md border border-border border-l-[3px] bg-muted px-[12px] py-[10px] text-[13px] leading-[1.4] text-foreground shadow-md ${toneBorder.get(t.tone) ?? 'border-l-primary'}`}>
          <span className="toast-msg min-w-0 flex-1">{t.message}</span>
          <button type="button" className="toast-x -mt-[2px] -mr-[4px] grid size-[20px] flex-none cursor-pointer place-items-center rounded-sm border-0 bg-transparent p-0 text-muted-foreground [font:inherit] hover:bg-accent hover:text-foreground focus-ring" aria-label="Dismiss" onClick={() => onDismiss?.(t.id)}>
            <Icon name="x" />
          </button>
        </div>
      ))}
    </div>
  );
}
