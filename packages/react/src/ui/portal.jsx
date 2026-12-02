import React from 'react';

import { useEditorScope } from './scope.jsx';

/**
 * The scope carrier for portalled UI (dialogs, tooltips, and anything else that escapes the editor
 * root). The UI layer's utilities and tokens are scoped to `.stagecraft-editor` /
 * `.stagecraft-presentation`, so a portal that renders straight into `document.body` is unstyled — the
 * first version of the dialog proved it (it rendered as a static full-width block under the viewport).
 *
 * The wrapper re-establishes the scope of the **owning** editor, not of the first one on the page
 * (Codex's PR-6 review): the root comes from `EditorScopeProvider`, so two editors — different themes,
 * different accents — each keep their own look in their own portals. Theme and density come from the
 * root's attributes; the accent arrives as inline custom properties (`accentTokens()` sets them on the
 * same element), so those are copied across too, and any other inline token travels with them.
 *
 * Deliberately carries no legacy class hooks (`.modal`, `.modal-backdrop`): those rules bring their own
 * positioning, blur and z-index.
 */
const SCOPE_SELECTOR = '.stagecraft-editor, .stagecraft-presentation';

const inlineCustomProperties = node => {
  const style = node?.style;
  if (!style) return undefined;
  const properties = {};
  for (let i = 0; i < style.length; i += 1) {
    const name = style.item(i);
    if (name.startsWith('--')) properties[name] = style.getPropertyValue(name);
  }
  return Object.keys(properties).length ? properties : undefined;
};

// Standalone primitives (a test rendering a dialog with no editor around it) still need a scope; the
// first root on the page is the same fallback the component had before, now only a fallback.
const fallbackScopeNode = () => (typeof document === 'undefined' ? null : document.querySelector(SCOPE_SELECTOR));

export function ScopedPortal({ children }) {
  const owner = useEditorScope();
  const root = owner ?? fallbackScopeNode();
  const className = root?.classList.contains('stagecraft-presentation') ? 'stagecraft-presentation' : 'stagecraft-editor';
  return (
    <div
      className={className}
      data-theme={root?.getAttribute('data-theme') ?? undefined}
      data-density={root?.getAttribute('data-density') ?? undefined}
      style={inlineCustomProperties(root)}
    >
      {children}
    </div>
  );
}
