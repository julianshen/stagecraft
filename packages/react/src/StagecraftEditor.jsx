import { useCallback, useRef, useState } from 'react';
import Editor from './components/editor/Editor.jsx';
import { SAMPLE_DECK } from '@stagecraft/core/data/deck.js';
import { useDeckHistory } from './hooks/useDeckHistory.js';
import { accentTokens } from './lib/accentTokens.js';
import { normalizeDensity } from './lib/density.js';
import { EditorScopeProvider } from './ui/scope.jsx';
import { LayoutSizeProvider, useLayoutSizeRoot } from './ui/layoutSize.jsx';

/**
 * Styled, self-contained Stagecraft slide editor wrapper.
 * Supports controlled (`deck` + `onDeckChange`) and uncontrolled (`defaultDeck`)
 * modes, scoped theme/accent/density tokens, optional AI drawer injection, and
 * focus-scoped keyboard shortcuts for safely mounting multiple editors.
 */
export function StagecraftEditor({
  deck,
  defaultDeck,
  onDeckChange,
  theme = 'light',
  accent = 'indigo',
  density = 'default',
  layoutVariant = 'default',
  onPresent,
  onOpenExport,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  keysEnabled = true,
  keyboardScope = 'focus',
  renderAIDrawer,
  slots,
  className,
  style,
}) {
  const rootRef = useRef(null);
  const layoutRoot = useLayoutSizeRoot();
  const observeRoot = layoutRoot.ref;
  const setRoot = useCallback((node) => {
    rootRef.current = node;
    observeRoot(node);
  }, [observeRoot]);
  // A callback ref: portalled UI renders into a host inside *this* root, so it inherits the theme, density
  // and accent instead of copying them (and never points at a node that has been swapped out).
  const [scopeHost, setScopeHost] = useState(null);
  const isControlled = deck !== undefined;
  const history = useDeckHistory(() =>
    isControlled ? null : JSON.parse(JSON.stringify(defaultDeck ?? SAMPLE_DECK))
  );

  const activeDeck = isControlled ? deck : history.deck;
  const handleDeckChange = isControlled ? (onDeckChange ?? (() => {})) : history.commit;

  return (
    <EditorScopeProvider host={scopeHost}>
    <LayoutSizeProvider layout={layoutRoot.layout}>
    <div
      ref={setRoot}
      tabIndex={-1}
      onPointerDownCapture={() => {
        const root = rootRef.current;
        if (root && !root.contains(document.activeElement)) root.focus({ preventScroll: true });
      }}
      className={['stagecraft-editor', className].filter(Boolean).join(' ')}
      data-theme={theme}
      data-density={normalizeDensity(density)}
      {...layoutRoot.attrs}
      style={{
        ...accentTokens(accent, theme),
        ...style,
      }}
    >
      <Editor
        deck={activeDeck}
        onDeckChange={handleDeckChange}
        accent={accent}
        layoutVariant={layoutVariant}
        density={normalizeDensity(density)}
        onPresent={onPresent}
        onOpenExport={onOpenExport}
        onUndo={isControlled ? onUndo : (onUndo ?? history.undo)}
        onRedo={isControlled ? onRedo : (onRedo ?? history.redo)}
        canUndo={isControlled ? canUndo : (canUndo ?? history.canUndo)}
        canRedo={isControlled ? canRedo : (canRedo ?? history.canRedo)}
        keysEnabled={keysEnabled}
        keyboardScope={keyboardScope}
        keyboardTargetRef={rootRef}
        renderAIDrawer={renderAIDrawer}
        slots={slots}
      />
      <div ref={setScopeHost} data-stagecraft-portal-host="" />
    </div>
    </LayoutSizeProvider>
    </EditorScopeProvider>
  );
}

export default StagecraftEditor;
