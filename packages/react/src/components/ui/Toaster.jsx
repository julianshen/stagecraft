import Icon from './Icon.jsx';

const toneBorder = {
  __proto__: null,
  error: 'border-l-destructive',
  success: 'border-l-success',
  warn: 'border-l-warning',
};

// Presentational toast stack. State lives in useToasts(); this just renders the
// queue as a polite live region (so screen readers announce new toasts) with a
// dismiss button per row. The runtime tone class is a host hook, and the map sets the stripe.
export default function Toaster({ toasts = [], onDismiss }) {
  if (!toasts.length) return null;
  return (
    <div className="toaster pointer-events-none fixed right-5 bottom-5 z-1000 flex max-w-[min(360px,calc(100vw-40px))] flex-col gap-2" role="status" aria-live="polite" aria-atomic="false">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.tone || 'info'} pointer-events-auto box-border flex items-start gap-2.5 rounded-md border border-border border-l-3 bg-muted px-3 py-2.5 text-[13px] leading-[1.4] text-foreground shadow-md ${toneBorder[t.tone] ?? 'border-l-primary'}`}>
          <span className="toast-msg min-w-0 flex-1">{t.message}</span>
          <button type="button" className="control-reset -mt-0.5 -mr-1 grid size-5 flex-none cursor-pointer place-items-center rounded-sm border-0 bg-transparent p-0 text-muted-foreground hover:bg-accent hover:text-foreground focus-ring" aria-label="Dismiss" onClick={() => onDismiss?.(t.id)}>
            <Icon name="x" />
          </button>
        </div>
      ))}
    </div>
  );
}
