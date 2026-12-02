import React, { createContext, useContext } from 'react';

/**
 * The owning editor's root **and** a portal host inside it.
 *
 * Portalled surfaces (dialogs, tooltips, popovers) must carry the owning editor's tokens, and two approaches
 * fail: copying the root's classes/attributes/inline properties snapshots a stale scope (a detached node after
 * a view toggle, a theme change while a dialog is open), and a global `querySelector` picks the first editor on
 * the page. Rendering into a host *inside* the root inherits everything by construction, live.
 */
const EditorScopeContext = createContext(null);

export const EditorScopeProvider = ({ node, host, children }) => (
  <EditorScopeContext.Provider value={{ node, host }}>{children}</EditorScopeContext.Provider>
);

export const useEditorScope = () => useContext(EditorScopeContext);
