import React from 'react';
import { createPortal } from 'react-dom';

import { useEditorScope } from './scope.jsx';

/**
 * Renders portalled UI into the owning editor's **portal host** — a real element inside the editor root — so
 * the tokens, theme and density are inherited rather than copied. See `scope.jsx` for why copying failed.
 *
 * Standalone primitives (a test rendering a dialog with no editor around it) fall back to `document.body` with
 * the scope class re-established, which is the one case that still needs the wrapper.
 */
const SCOPE_SELECTOR = '.stagecraft-editor, .stagecraft-presentation';

export function ScopedPortal({ children }) {
  const scope = useEditorScope();
  if (scope?.host) return createPortal(children, scope.host);

  const root = typeof document === 'undefined' ? null : document.querySelector(SCOPE_SELECTOR);
  const className = root?.classList.contains('stagecraft-presentation') ? 'stagecraft-presentation' : 'stagecraft-editor';
  return (
    <div
      className={className}
      data-theme={root?.getAttribute('data-theme') ?? undefined}
      data-density={root?.getAttribute('data-density') ?? undefined}
    >
      {children}
    </div>
  );
}
