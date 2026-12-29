import { useState, useEffect, useMemo } from 'react';
import SlidePicture, { usePreloadedSlide } from '@stagecraft/react/components/ui/SlidePicture.jsx';
import { resolveNotes } from '@stagecraft/core/data/deck.js';
import { transitionAnim } from '../../lib/transitions.js';
import { dispatchKey } from '@stagecraft/react/lib/commands.js';
import { readGeneralSettings } from '@stagecraft/react/lib/generalSettings.js';
import LaserLayer from '../presenter/LaserLayer.jsx';
import PresenterSidePanel from '../presenter/PresenterSidePanel.jsx';
import PresenterControls from '../presenter/PresenterControls.jsx';
import { useLayoutSize } from '@stagecraft/react/ui/layoutSize.jsx';

const EMPTY_DECK = { sections: [], slides: [] };

const HINT_KEY = 'stagecraft.fullscreenHint';
const hintDismissed = () => { try { return localStorage.getItem(HINT_KEY) === 'dismissed'; } catch { return false; } };

export default function PresenterView({ deck, onExit, fullscreen = true }) {
  // Normalize once so a null or partially-populated deck can't crash the view.
  // Below the wide size there is no room for the speaker's side panel next to the slide: the slide takes the
  // screen, with Prev, Next and End under it. Notes, the next slide and the clock come back with the presenter
  // work for touch (MOBILE M5).
  const simple = useLayoutSize().size !== 'wide';
  // Where the browser cannot take the whole screen (Safari on an iPhone), say once how to get it: the app opened
  // from the Home Screen has no browser bars.
  const [hint, setHint] = useState(() => !fullscreen && !hintDismissed());
  const dismissHint = () => {
    setHint(false);
    try { localStorage.setItem(HINT_KEY, 'dismissed'); } catch { /* storage blocked: the hint comes back next time */ }
  };
  const safeDeck = deck || EMPTY_DECK;

  const flat = useMemo(() => {
    const arr = [];
    (safeDeck.sections || []).forEach(sec => (sec?.slides || []).forEach(sid => {
      const s = (safeDeck.slides || []).find(x => x.id === sid);
      if (s) arr.push({ ...s, sectionName: sec.name });
    }));
    return arr;
  }, [safeDeck]);

  // Start on the first slide — for a freshly created deck that's the cover.
  // (Previously a demo deep-link to slide 4, tuned to the sample deck.)
  const [idx, setIdx] = useState(0);
  // Elapsed seconds are derived from a start timestamp on each tick, not counted
  // per tick: browsers throttle timers in background tabs / on sleep, so a
  // counter would drift behind wall time. Reset restarts the timestamp.
  const [startedAt, setStartedAt] = useState(() => Date.now());
  const [now, setNow] = useState(startedAt);
  const elapsed = Math.max(0, Math.floor((now - startedAt) / 1000));
  const [{ presentTarget }] = useState(readGeneralSettings);
  const [laser, setLaser] = useState(false);
  const [blackout, setBlackout] = useState(false);
  // Blackout and the laser have their controls only in the full presenter. Left on when the screen turns
  // narrow, a blackout would hide the slide with nothing to touch that brings it back.
  useEffect(() => {
    if (!simple) return;
    setBlackout(false);
    setLaser(false);
  }, [simple]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    // Presenter-scope commands (lib/commands.js show.*). Combos match exactly,
    // so a bare B blacks out but chords like Ctrl+Shift+B (bookmarks bar) or
    // ⌘B pass through; show.blackout ignores key auto-repeat (noRepeat), which
    // would flicker the toggle while held.
    function onKey(e) {
      dispatchKey(e, {
        scope: 'presenter',
        act: {
          exit: onExit,
          next: () => setIdx(i => Math.min(flat.length - 1, i + 1)),
          prev: () => setIdx(i => Math.max(0, i - 1)),
          blackout: simple ? undefined : () => setBlackout(b => !b),
        },
      });
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [flat.length, onExit, simple]);

  const cur = flat[idx];
  const next = flat[idx + 1];
  // The entering slide plays its own transition (Animate panel → slide.transition).
  // Key the stage on idx ONLY when it animates, so the CSS animation replays on
  // advance to an animated slide while no-transition slides reconcile in place
  // (no needless remount of the slide's charts/SVG/elements).
  const anim = transitionAnim(cur?.transition);
  const entrance = useMemo(() => (anim ? { animation: anim } : undefined), [anim]);
  usePreloadedSlide(simple ? next : undefined, deck); // the side panel's picture of it does so already

  if (!cur) return null;

  // Authored slide notes → bundled sample notes → a default nudge (the shared
  // resolver honours an intentionally-cleared empty string as "no notes").
  const note = resolveNotes(cur, "Drive the narrative: what does the audience need to walk away believing? If you don't know, the slide isn't ready.");

  return (
    <div className={simple ? 'presenter presenter-simple' : 'presenter'}>
      <div className="presenter-main">
        {simple && hint && (
          <div className="presenter-hint" role="note">
            <span>For the whole screen on an iPhone: Share › Add to Home Screen, then open Stagecraft from there.</span>
            <button type="button" className="control-reset focus-ring" aria-label="Dismiss" onClick={dismissHint}>×</button>
          </div>
        )}
        {!simple && <div className="label">Now presenting · slide {idx + 1} of {flat.length} · {cur.sectionName}</div>}
        <div className="presenter-current">
          <SlidePicture key={anim ? idx : 'none'} plays align={simple ? 'center' : 'start'} style={entrance}
            slide={cur} deck={deck} sectionName={cur.sectionName} num={idx + 1} total={flat.length}/>
          {!simple && laser && !blackout && <LaserLayer/>}
          {!simple && blackout && <div className="presenter-blackout" aria-label="Screen blacked out — press B to resume"/>}
        </div>
      </div>

      {!simple && (
        <PresenterSidePanel
          nextSlide={next}
          notes={note}
          deck={deck}
          idx={idx}
          flatLength={flat.length}
        />
      )}

      <PresenterControls
        simple={simple}
        idx={idx}
        total={flat.length}
        elapsed={elapsed}
        target={presentTarget}
        onResetClock={() => { const t = Date.now(); setStartedAt(t); setNow(t); }}
        laser={laser}
        setLaser={setLaser}
        blackout={blackout}
        setBlackout={setBlackout}
        onPrev={() => setIdx(i => Math.max(0, i - 1))}
        onNext={() => setIdx(i => Math.min(flat.length - 1, i + 1))}
        onExit={onExit}
      />
    </div>
  );
}
