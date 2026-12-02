import React, { createContext, useContext } from 'react';

/**
 * The owning editor's root element, for UI that renders outside it.
 *
 * Portalled surfaces (dialogs, tooltips) land in `document.body`, so they cannot walk up the DOM to find
 * the editor they belong to — and a global `document.querySelector('.stagecraft-editor')` picks the first
 * editor on the page, which is the wrong one as soon as two are mounted (a source editor beside a deck, a
 * presentation beside its editor). Each root therefore publishes itself here, and the portal reads it.
 */
const EditorScopeContext = createContext(null);

export const EditorScopeProvider = ({ node, children }) => (
  <EditorScopeContext.Provider value={node}>{children}</EditorScopeContext.Provider>
);

export const useEditorScope = () => useContext(EditorScopeContext);
