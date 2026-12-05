import { useState, useEffect, useRef } from 'react';
import { Button, IconButton } from '@stagecraft/react/components/ui/Primitives.jsx';
import { cn } from '@stagecraft/react/ui/utils.js';
import { draftOutline, buildDeck } from '../../lib/aiDeck.js';
import { describeLLMError } from '../../lib/llmClient.js';
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@stagecraft/react/ui/dialog.jsx';

// "Start with AI": describe a topic → review the drafted outline (drop slides
// you don't want) → generate the slides with live progress → `onCreate(deck)`,
// which saves and opens it. Errors keep the dialog open on the step that failed,
// and nothing already paid for is thrown away: a generation failure resumes
// after the slides that succeeded, a save failure retries only the save.
export function AiDeckModal({ onClose, onCreate }) {
  const [step, setStep] = useState('topic'); // 'topic' | 'drafting' | 'outline' | 'building'
  const [topic, setTopic] = useState('');
  const [outline, setOutline] = useState(null);
  const [partial, setPartial] = useState([]);  // slides generated before a failure
  const [built, setBuilt] = useState(null);    // the finished deck, if only the save failed
  const [done, setDone] = useState(0);
  const [error, setError] = useState(null);

  // A request that settles after the dialog is gone (closed by the app, a view
  // switch) must not create a deck the user no longer expects.
  const alive = useRef(true);
  // Re-armed in setup: StrictMode's dev double mount runs cleanup then setup again.
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  // App closes any modal on Escape (window listener). Past the topic step that
  // would discard a drafted outline or abandon an in-flight build, so swallow
  // Escape here first (capture phase) — the explicit Cancel / × still close.
  const guarded = step !== 'topic';
  useEffect(() => {
    if (!guarded) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') e.stopImmediatePropagation(); };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [guarded]);

  async function draft() {
    setStep('drafting');
    setError(null);
    try {
      const drafted = await draftOutline(topic);
      if (!alive.current) return;
      setOutline(drafted);
      setStep('outline');
    } catch (err) {
      if (!alive.current) return;
      setError(describeLLMError(err));
      setStep('topic');
    }
  }

  async function save(deck) {
    if (!alive.current) return;
    try {
      await onCreate(deck);
    } catch (err) {
      if (!alive.current) return;
      setBuilt(deck);
      setError(err?.message || 'Couldn’t save the deck — try again.');
      setStep('outline');
    }
  }

  async function generate() {
    setStep('building');
    setDone(partial.length);
    setError(null);
    let deck;
    try {
      deck = await buildDeck(outline, { onProgress: (n) => setDone(n), done: partial });
    } catch (err) {
      if (!alive.current) return;
      setPartial(err?.partial || partial);
      setError(describeLLMError(err));
      setStep('outline');
      return;
    }
    await save(deck);
  }

  function retrySave() {
    setStep('building');
    setError(null);
    save(built);
  }

  // Back to the topic discards the outline and anything generated from it.
  function back() {
    setStep('topic');
    setError(null);
    setPartial([]);
    setBuilt(null);
  }

  const remove = (i) => setOutline((o) => ({ ...o, slides: o.slides.filter((_, j) => j !== i) }));
  const count = outline?.slides.length || 0;
  const locked = step === 'drafting' || step === 'building'; // a request is in flight
  const editingTopic = step === 'topic' || step === 'drafting';
  // Once slides exist the outline is frozen, so a resume stays aligned with it.
  const editable = step === 'outline' && !partial.length && !built;

  // Only the topic step closes on a backdrop click — a stray click must not
  // discard a drafted outline or generated slides (Cancel / × still close).
  return (
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      {/* The *implicit* dismissal channels (backdrop click, Escape) must not discard a drafted outline or
          generated slides — they are guarded on their own props below. The explicit ones (×, Cancel) route
          through onOpenChange and must always work, or a stray overlay would trap the editor. */}
      <DialogContent
        size="md"
        aria-label="Start with AI"
        aria-describedby={undefined}
        /* One contract while a request is in flight: Cancel is disabled, so the × is too — otherwise the
           dialog closed but the request kept running and its result landed on a closed modal. */
        closeDisabled={locked}
        onInteractOutside={event => { if (step !== 'topic') event.preventDefault(); }}
        onEscapeKeyDown={event => { if (step !== 'topic') event.preventDefault(); }}
      >
        <DialogHeader>
          <DialogTitle>Start with AI</DialogTitle>
        </DialogHeader>
        <DialogBody>
          {editingTopic && (
            <textarea
              aria-label="Deck topic"
              className="w-full resize-y rounded-md border border-border bg-background px-[12px] py-[10px] text-foreground [font:inherit] focus-ring"
              style={{ fontSize: 13 }}
              autoFocus
              rows={4}
              placeholder="Make a deck about… e.g. “Q3 results for the leadership team: revenue, churn, and next quarter's bets”"
              value={topic}
              readOnly={locked}
              onChange={(e) => setTopic(e.target.value)}
            />
          )}
          {!editingTopic && (
            <>
              <h4 className="m-0 mb-[10px] text-[15px]">{outline.title}</h4>
              <ol className="m-0 grid gap-[6px] pl-[20px]">
                {outline.slides.map((s, i) => (
                  <li key={`${i}-${s.title}`} className="flex items-baseline gap-[8px] text-[12.5px]">
                    <span className="min-w-[56px] font-mono text-[10px] text-muted-foreground uppercase">{s.layout}</span>
                    <span className="font-medium">{s.title}</span>
                    {s.brief && <span className="flex-1 text-muted-foreground">{s.brief}</span>}
                    {editable && count > 1 && (
                      <IconButton name="x" size={11} style={{ marginLeft: 'auto' }} title={`Remove ${s.title}`} onClick={() => remove(i)}/>
                    )}
                  </li>
                ))}
              </ol>
            </>
          )}
        </DialogBody>
        <DialogFooter>
          <span className={cn('flex-1 font-mono text-[12px]', error ? 'text-destructive-text' : 'text-muted-foreground')} role={error ? 'alert' : 'status'}>
            {error || (step === 'building' ? (done >= count ? 'Saving…' : `Generating slide ${done + 1} of ${count}…`) : '')}
          </span>
          {editingTopic && (
            <>
              <Button variant="ghost" onClick={onClose} disabled={locked}>Cancel</Button>
              <Button variant="accent" icon="ai" onClick={draft} disabled={locked || !topic.trim()}>
                {locked ? 'Drafting…' : 'Draft outline'}
              </Button>
            </>
          )}
          {step === 'outline' && (
            <>
              <Button variant="ghost" onClick={back}>Back</Button>
              {built
                ? <Button variant="accent" onClick={retrySave}>Retry save</Button>
                : (
                  <Button variant="accent" icon="ai" onClick={generate}>
                    {partial.length
                      ? `Resume (${partial.length} of ${count} done)`
                      : `Generate ${count} ${count === 1 ? 'slide' : 'slides'}`}
                  </Button>
                )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
