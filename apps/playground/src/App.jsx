import { useState, useEffect, useRef } from 'react';
import { SAMPLE_DECK } from '@stagecraft/core/data/deck.js';
import { accentTokens } from '@stagecraft/react/lib/accentTokens.js';
import TopBar from './components/TopBar.jsx';

import HomeView     from './components/views/HomeView.jsx';
import { StagecraftEditor } from '@stagecraft/react';
import { EditorScopeProvider } from '@stagecraft/react/ui/scope.jsx';
import { LayoutSizeProvider, useLayoutSizeRoot } from '@stagecraft/react/ui/layoutSize.jsx';
import DefaultAIDrawer from './components/editor/drawers/DefaultAIDrawer.jsx';
import SorterView   from './components/views/SorterView.jsx';
import SettingsView from './components/views/SettingsView.jsx';
import PresenterView from './components/views/PresenterView.jsx';

import ExportModal  from './components/modals/ExportModal.jsx';
import TemplatePicker from './components/modals/TemplatePicker.jsx';
import { AiDeckModal } from './components/modals/AiDeckModal.jsx';

import TweaksPanel, { TWEAK_DEFAULTS } from './components/TweaksPanel.jsx';
import { useDeckSync } from './hooks/useDeckSync.js';
import { useDeckHistory } from '@stagecraft/react/hooks/useDeckHistory.js';
import { isTextEditingTarget } from '@stagecraft/react/lib/domEvents.js';
import { dispatchKey } from '@stagecraft/react/lib/commands.js';
import { listDecks, createDeck, openDeck, renameDeck, deleteDeck } from './lib/decksApi.js';
import { templateDeck } from '@stagecraft/core/lib/templateDeck.js';
import { importPptx } from '@stagecraft/pptx/lib/pptxImport.js';
import { useToasts } from '@stagecraft/react/hooks/useToasts.js';
import Toaster from '@stagecraft/react/components/ui/Toaster.jsx';
import { canFullscreen, enterFullscreen, exitFullscreen, fullscreenElement, isStandalone, onFullscreenChange } from './lib/fullscreen.js';

const VIEW_LABELS = { home: 'Home', editor: 'Editor', sorter: 'Sorter', settings: 'Settings' };
const VIEW_ORDER = ['home', 'editor', 'sorter', 'settings'];

function viewIdx(v) { const i = VIEW_ORDER.indexOf(v); return i >= 0 ? i + 1 : 0; }
function viewName(v) { return VIEW_LABELS[v] || 'Other'; }

export default function App({ tabOnly = false }) {
  // ---- tweaks state (persisted) ----
  const [tw, setTw] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('stagecraft.tw'));
      if (saved) return { ...TWEAK_DEFAULTS, ...saved };
    } catch {}
    return TWEAK_DEFAULTS;
  });

  useEffect(() => {
    try { localStorage.setItem('stagecraft.tw', JSON.stringify(tw)); } catch {}
  }, [tw]);

  // ---- view state ----
  const [view, setView] = useState(() => {
    try { return localStorage.getItem('stagecraft.view') || 'editor'; } catch { return 'editor'; }
  });

  useEffect(() => {
    try { localStorage.setItem('stagecraft.view', view); } catch {}
  }, [view]);

  const [modal, setModal] = useState(null);     // 'templates' | 'export' | null
  const focusEditorAfterTemplateRef = useRef(false);
  const [presenting, setPresenting] = useState(false);
  // The slide show takes the whole screen where the browser allows it, asked for during the gesture that starts
  // it. Leaving full screen the browser's own way (its Escape) ends the show, as in PowerPoint. The show owns
  // the full screen only if it asked for it: one that was already there is left alone, and a grant that arrives
  // after the show ended is given back (unless a newer show is on, which takes it).
  const show = useRef({ on: false, asked: false });
  const startPresenting = () => {
    // Already on (Present pressed again): the show keeps what it has, including the full screen it asked for.
    if (show.current.on) return;
    show.current = { on: true, asked: false };
    if (!fullscreenElement()) {
      show.current.asked = true;
      enterFullscreen().then((granted) => {
        // Granted after this show ended, and no newer show asked meanwhile: give it back.
        if (granted && !show.current.on) exitFullscreen();
      });
    }
    setPresenting(true);
  };
  // The show lets go of the full screen; true if it had asked for it.
  const endShow = () => {
    const { asked } = show.current;
    show.current = { on: false, asked: false };
    return asked;
  };
  const stopPresenting = () => {
    // The show ends first: leaving full screen is the browser's to grant.
    const asked = endShow();
    setPresenting(false);
    if (asked) exitFullscreen();
  };
  useEffect(() => {
    if (!presenting) return undefined;
    return onFullscreenChange(() => {
      if (!fullscreenElement() && show.current.asked) {
        endShow();
        setPresenting(false);
      }
    });
  }, [presenting]);
  const [searchQuery, setSearchQuery] = useState('');

  // ---- deck state (lifted from Editor so it persists across view switches) ----
  // Wrapped in undo/redo history: `commit` records an undoable edit; `reset`
  // replaces the deck without history (deck open / external adoption — you can't
  // undo across a different document).
  const { deck, commit, reset, undo, redo, canUndo, canRedo } =
    useDeckHistory(() => JSON.parse(JSON.stringify(SAMPLE_DECK)));
  const handleDeckChange = commit;

  // Two-way sync with the in-memory MCP server: push local edits and adopt
  // external (MCP/agent) edits live. Runs app-wide so it works in every view.
  // External/opened decks are adopted via `reset` (a new baseline, not undoable).
  // Returns `adoptDeck(deck, rev)` for adopting an authoritative server deck
  // (e.g. on open) without echoing it back as a fresh edit, plus the honest
  // save status (`syncStatus`/`savedAt` are ack-time, owned by the hook).
  const { adopt: adoptDeck, status: syncStatus, savedAt } = useDeckSync(deck, reset);

  // ---- deck library (multi-deck) ----
  const [decks, setDecks] = useState([]);
  const [activeDeckId, setActiveDeckId] = useState(null); // which library deck the editor is on
  // Fetch the library; keep the active-deck id in step with the server's flag.
  // Several fetches can be under way: one that answers after a later one has is out of date, and is not shown.
  const lists = useRef({ asked: 0, shown: 0 });
  const refreshDecks = async () => {
    const turn = ++lists.current.asked;
    try {
      const d = await listDecks();
      if (Array.isArray(d)) {
        if (turn > lists.current.shown) {
          lists.current.shown = turn;
          setDecks(d);
          const live = d.find((x) => x.active);
          if (live) setActiveDeckId(live.id);
        }
        return d;
      }
    } catch { /* server absent */ }
    return [];
  };
  // Clear search when leaving home view.
  useEffect(() => { if (view !== 'home') setSearchQuery(''); }, [view]);

  useEffect(() => {
    if (!focusEditorAfterTemplateRef.current) return;
    const shouldFocusEditor = view === 'editor';
    focusEditorAfterTemplateRef.current = false;
    if (!shouldFocusEditor) return;
    const frame = requestAnimationFrame(() => {
      const editorRoot = document.querySelector('.stagecraft-editor');
      const target = editorRoot?.querySelector('.leftpane .thumb[data-sid]')
        ?? editorRoot?.querySelector('.stagecraft-presentation-canvas');
      target?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [view]);

  // Refresh the library whenever Home is shown (badges/edited times stay current), and once a save has landed: the
  // last edit's may still be on its way, and a library that starts empty (a static build's, lib/tabServer.js) has its
  // deck only after the editor's opening save.
  useEffect(() => {
    if (view !== 'home') return undefined;
    refreshDecks();
    return () => { lists.current.shown = lists.current.asked; }; // what was asked for until now is no longer wanted
  }, [view, savedAt]);

  // Open a saved deck: activate it server-side, adopt its content, go to the
  // editor. Stay on Home if the request fails.
  // Resolves true once the deck is open (false = stayed on Home), so callers
  // like the import can tell a failed open from a successful one.
  const handleOpenDeck = async (id) => {
    try {
      const { deck: opened, rev } = await openDeck(id);
      if (!opened) return false;    // no content — stay on Home rather than show a stale deck
      adoptDeck(opened, rev, id);   // tag subsequent writes for this deck
      setActiveDeckId(id);
      setView('editor');
      return true;
    } catch { return false; /* server error — stay on Home */ }
  };
  // Create a blank deck (server creates + activates it), then open it.
  const handleNewDeck = async () => {
    try {
      const meta = await createDeck();
      if (meta?.id) await handleOpenDeck(meta.id);
    } catch { /* server error — stay on Home */ }
  };
  // Pick a template: create a real library deck seeded from it, then open it.
  // Close the picker only once the deck is created, so a failed pick leaves the
  // modal open to retry rather than dismissing with no feedback.
  const handlePickTemplate = async (template) => {
    try {
      const meta = await createDeck(template?.name, templateDeck(template));
      if (!meta?.id) return;          // no deck created — leave the picker open
      setModal(null);
      focusEditorAfterTemplateRef.current = true;
      const opened = await handleOpenDeck(meta.id);
      if (!opened) focusEditorAfterTemplateRef.current = false;
    } catch { /* server error — leave the picker open */ }
  };
  // Start with AI: save the generated deck to the library and open it. A failure
  // throws back to the dialog, which stays open and shows it.
  // A retry of the same generated deck never creates a duplicate: after an open
  // failure it reopens the deck already saved, and a save whose response was
  // lost re-sends the same idempotency key so the server replays it.
  const aiDeckSaves = useRef(new WeakMap()); // generated deck → { requestId, id? }
  const handleCreateAiDeck = async (generated) => {
    let save = aiDeckSaves.current.get(generated);
    if (!save) {
      save = { requestId: `ai-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}` };
      aiDeckSaves.current.set(generated, save);
    }
    if (!save.id) {
      const meta = await createDeck(generated.title, generated, undefined, { requestId: save.requestId });
      if (!meta?.id) throw new Error('The deck library did not accept the new deck.');
      save.id = meta.id;
    }
    const { id } = save;
    if (!(await handleOpenDeck(id))) {
      await refreshDecks(); // list the saved deck (and move LIVE to it) even though it didn't open
      throw new Error('The deck was saved to your library but could not be opened.');
    }
    setModal(null);
  };
  // Import a PowerPoint file: parse it client-side, save it as a new library
  // deck, open it, and say what was (and couldn't be) brought across. App-level
  // toasts so the notice survives the switch from Home to the editor.
  const { toasts, notify, dismiss } = useToasts();
  const handleImportPptx = async (file) => {
    try {
      const { deck: imported, warnings } = await importPptx(await file.arrayBuffer(), { fileName: file.name });
      const meta = await createDeck(imported.title, imported);
      if (!meta?.id) throw new Error('The deck library did not accept the import.');
      if (!(await handleOpenDeck(meta.id))) throw new Error('The deck was saved to your library but could not be opened.');
      // One toast for the result + every warning: the toast stack is capped, so
      // separate warnings could evict the result (or each other).
      const n = imported.slides.length;
      const done = `Imported ${n} slide${n === 1 ? '' : 's'} from ${file.name}.`;
      notify(warnings.length ? `${done} Not everything came across: ${warnings.join(' ')}` : done,
        { tone: warnings.length ? 'warn' : 'info' });
    } catch (err) {
      notify(`Couldn't import ${file.name}: ${err?.message || 'unknown error'}`, { tone: 'error' });
    }
  };
  const handleRenameDeck = async (id, name) => {
    try { await renameDeck(id, name); await refreshDecks(); } catch { /* ignore */ }
  };
  // Delete a deck; if it was the one the editor is on, adopt the deck the server
  // promoted to active so the editor doesn't linger on the deleted (ghost) deck.
  const handleDeleteDeck = async (id) => {
    try {
      await deleteDeck(id);
      const list = await refreshDecks();
      if (id === activeDeckId) {
        // The server promoted a survivor to active; adopt its content so the
        // editor isn't left on the deleted deck. Stay on Home — don't navigate.
        const promoted = list.find((d) => d.active) || list[0];
        if (promoted) {
          const { deck: opened, rev } = await openDeck(promoted.id);
          if (opened) adoptDeck(opened, rev, promoted.id);
          setActiveDeckId(promoted.id);
        } else {
          // No decks remain: reset the editor to a fresh deck and clear the write
          // tag (forId=null) so the next edit seeds a brand-new deck rather than
          // being dropped as a stale write against the deleted one.
          setActiveDeckId(null);
          adoptDeck(JSON.parse(JSON.stringify(SAMPLE_DECK)), 0, null);
        }
      }
    } catch { /* ignore */ }
  };

  // ---- apply theme + density + accent ----
  useEffect(() => {
    document.documentElement.setAttribute('data-theme',   tw.theme);
    document.documentElement.setAttribute('data-density', tw.density);
    for (const [property, value] of Object.entries(accentTokens(tw.accent, tw.theme))) {
      document.documentElement.style.setProperty(property, value);
    }
  }, [tw]);

  // ---- keyboard shortcuts ----
  useEffect(() => {
    function onKey(e) {
      if (e.key === 'Escape') { setModal(null); stopPresenting(); }
      // App-scope commands (lib/commands.js): present, undo, redo. While editing
      // text, undo/redo defer to the browser's native text undo (their `when`),
      // but still fire on non-text controls like dropdowns/checkboxes, which
      // have no native undo of their own.
      dispatchKey(e, {
        scope: 'app',
        textEditing: isTextEditingTarget(e.target),
        // No presenting over a modal: it would unmount it (losing its choices).
        act: { present: modal ? undefined : startPresenting, undo, redo },
      });
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo, modal]);

  // The app shell is an editor root too, so its dialogs and tooltips must carry *its* theme, density and
  // accent (they are set inline here, not only on the document element).
  // Callback refs, not `useRef` + a `[]`-deps effect: the presenting branch renders a *different* root, so a
  // one-shot effect left the portal host pointing at a detached node — every shell dialog opened after
  // Present→exit portalled into nothing while Radix still blocked the page.
  const [shellHost, setShellHost] = useState(null);
  // The shell's size class is measured on this root too, and published on it for the CSS.
  const layoutRoot = useLayoutSizeRoot();
  const editorScope = {
    ref: layoutRoot.ref,
    ...layoutRoot.attrs,
    className: 'app stagecraft-editor',
    'data-theme': tw.theme,
    'data-density': tw.density,
    style: accentTokens(tw.accent, tw.theme),
  };
  if (presenting) {
    return (
      <EditorScopeProvider host={shellHost}>
        <LayoutSizeProvider layout={layoutRoot.layout}>
        <div {...editorScope}>
          <PresenterView deck={deck} onExit={stopPresenting} fullscreen={canFullscreen() || isStandalone()} />
          <div ref={setShellHost} data-stagecraft-portal-host="" />
        </div>
        </LayoutSizeProvider>
      </EditorScopeProvider>
    );
  }

  return (
    <EditorScopeProvider host={shellHost}>
    <LayoutSizeProvider layout={layoutRoot.layout}>
    <div {...editorScope} data-screen-label={`${String(viewIdx(view)).padStart(2, '0')} ${viewName(view)}`}>
      <TopBar
        view={view}
        setView={setView}
        deckTitle={deck?.title || 'Untitled deck'}
        setModal={setModal}
        onPresent={startPresenting}
        syncStatus={syncStatus}
        savedAt={savedAt}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
      />

      {/* ---- views ---- */}
      {view === 'home' && (
        <HomeView
          decks={decks}
          tabOnly={tabOnly}
          onOpenDeck={handleOpenDeck}
          onNewDeck={handleNewDeck}
          onRenameDeck={handleRenameDeck}
          onDeleteDeck={handleDeleteDeck}
          onOpenTemplates={() => setModal('templates')}
          onStartWithAI={() => setModal('ai-deck')}
          onImportPptx={handleImportPptx}
          searchQuery={searchQuery}
        />
      )}

      {view === 'editor' && (
        <StagecraftEditor
          deck={deck}
          keysEnabled={!modal}
          keyboardScope="window"
          onDeckChange={handleDeckChange}
          theme={tw.theme}
          accent={tw.accent}
          layoutVariant={tw.layout}
          density={tw.density}
          onPresent={startPresenting}
          onOpenExport={() => setModal('export')}
          onUndo={undo}
          onRedo={redo}
          canUndo={canUndo}
          canRedo={canRedo}
          renderAIDrawer={(aiProps) => <DefaultAIDrawer {...aiProps} />}
        />
      )}

      {view === 'sorter' && (
        <SorterView deck={deck} onDeckChange={handleDeckChange} onBack={() => setView('editor')} onOpenSlide={() => setView('editor')}/>
      )}

      {view === 'settings' && (
        <SettingsView tw={tw} setTw={setTw}/>
      )}

      {/* ---- modals ---- */}
      {modal === 'templates' && (
        <TemplatePicker
          onClose={() => setModal(null)}
          onPick={handlePickTemplate}
        />
      )}

      {modal === 'ai-deck' && (
        <AiDeckModal onClose={() => setModal(null)} onCreate={handleCreateAiDeck}/>
      )}

      {modal === 'export' && (
        <ExportModal onClose={() => setModal(null)} deck={deck}/>
      )}

      {/* ---- tweaks panel (activated via postMessage) ---- */}
      <TweaksPanel state={tw} setState={setTw}/>
      <Toaster toasts={toasts} onDismiss={dismiss}/>
      <div ref={setShellHost} data-stagecraft-portal-host="" />
    </div>
    </LayoutSizeProvider>
    </EditorScopeProvider>
  );
}
