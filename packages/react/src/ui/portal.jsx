import React from 'react';
import { createPortal } from 'react-dom';

import { useEditorScope } from './scope.jsx';

/**
 * Renders portalled UI into the owning editor's **portal host** — a real element inside the editor root — so
 * the tokens, theme and density are inherited rather than copied. See `scope.jsx` for why copying failed.
 *
 * Standalone primitives (a test rendering a dialog with no editor around it) fall back to `document.body` with
 * the scope class re-established, which is the one case that still needs the wrapper.
 *
 * The constraint this buys: a host inside the root means the panel is positioned against that root's
 * containing block. An embedder that puts a `transform`, `filter` or `will-change` on an ancestor of the
 * editor makes that ancestor the containing block for `fixed` children, so a dialog can be clipped or
 * mis-placed. Documented rather than worked around — the alternative (a body-level host) loses the inherited
 * tokens, which is the reason this exists. Follow-up: FU-UI-PORTAL-EMBED.
 */
const SCOPE_SELECTOR = '.stagecraft-editor, .stagecraft-presentation';

// `forwardRef` because Radix's portal renders its child through `Slot`, which passes a ref: a plain function
// component made React warn "Function components cannot be given refs" on every dialog open.
export const ScopedPortal = React.forwardRef(function ScopedPortal({ children }, ref) {
  const scope = useEditorScope();
  if (scope?.host) return createPortal(children, scope.host);

  const root = typeof document === 'undefined' ? null : document.querySelector(SCOPE_SELECTOR);
  const className = root?.classList.contains('stagecraft-presentation') ? 'stagecraft-presentation' : 'stagecraft-editor';
  return (
    <div
      ref={ref}
      className={className}
      data-theme={root?.getAttribute('data-theme') ?? undefined}
      data-density={root?.getAttribute('data-density') ?? undefined}
    >
      {children}
    </div>
  );
});
