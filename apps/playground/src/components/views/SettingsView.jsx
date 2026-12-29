import { useState, useEffect, useId, useRef } from 'react';
import Icon from '@stagecraft/react/components/ui/Icon.jsx';
import SoonTag from '@stagecraft/react/components/ui/SoonTag.jsx';
import { Button, Seg, FieldRow, inputGroupClass } from '@stagecraft/react/components/ui/Primitives.jsx';
import { ACCENTS } from '@stagecraft/core/data/deck.js';
import { callLLM, describeLLMError, LOCAL_DEFAULT_BASE } from '../../lib/llmClient.js';
import { shortcutGroups, formatKeys, commandById } from '@stagecraft/react/lib/commands.js';
import { generalSettings, MAX_PRESENT_TARGET, toTargetMinutes } from '@stagecraft/react/lib/generalSettings.js';
import { exportSettings } from '../../lib/exportSettings.js';
import { Kbd } from '@stagecraft/react/ui/kbd.jsx';
import { useLayoutSize } from '@stagecraft/react/ui/layoutSize.jsx';
import { cn } from '@stagecraft/react/ui/utils.js';

// ---- provider + model catalog ----
const PROVIDERS = [
  { id: 'anthropic',  name: 'Anthropic',  mark: 'A',   hint: 'Claude family',                      endpoint: 'api.anthropic.com',                  needsKey: true },
  { id: 'openai',     name: 'OpenAI',     mark: 'O',   hint: 'GPT family',                         endpoint: 'api.openai.com',                     needsKey: true },
  { id: 'google',     name: 'Google',     mark: 'G',   hint: 'Gemini family',                      endpoint: 'generativelanguage.googleapis.com',  needsKey: true },
  { id: 'openrouter', name: 'OpenRouter', mark: 'OR',  hint: '400+ models, one key',               endpoint: 'openrouter.ai/api/v1',               needsKey: true },
  { id: 'local',      name: 'Local',      mark: '·',   hint: 'Ollama / LM Studio',                 endpoint: new URL(LOCAL_DEFAULT_BASE).host,     needsKey: false, hasBaseUrl: true },
  { id: 'custom',     name: 'Custom',     mark: '{}',  hint: 'OpenAI / Anthropic-compatible',      endpoint: 'your-endpoint',                      needsKey: true, hasBaseUrl: true, custom: true },
];

const MODELS = {
  anthropic: [
    { id: 'claude-opus-4',    name: 'Claude Opus 4',   ctx: '200K', tier: 'Frontier', speed: 2, cost: '$$$' },
    { id: 'claude-sonnet-4',  name: 'Claude Sonnet 4', ctx: '200K', tier: 'Balanced', speed: 4, cost: '$$' },
    { id: 'claude-haiku-3.5', name: 'Claude Haiku 3.5',ctx: '200K', tier: 'Fast',     speed: 5, cost: '$' },
  ],
  openai: [
    { id: 'gpt-4o',   name: 'GPT-4o',   ctx: '128K', tier: 'Balanced', speed: 4, cost: '$$' },
    { id: 'gpt-4.1',  name: 'GPT-4.1',  ctx: '1M',   tier: 'Frontier', speed: 3, cost: '$$$' },
    { id: 'o3-mini',  name: 'o3-mini',  ctx: '200K', tier: 'Reasoning',speed: 3, cost: '$$' },
  ],
  google: [
    { id: 'gemini-2.5-pro',   name: 'Gemini 2.5 Pro',   ctx: '1M', tier: 'Frontier', speed: 3, cost: '$$$' },
    { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash', ctx: '1M', tier: 'Fast',     speed: 5, cost: '$' },
  ],
  openrouter: [
    { id: 'or-claude-sonnet-4', name: 'anthropic/claude-sonnet-4', ctx: '200K', tier: 'Balanced', speed: 4, cost: '$$' },
    { id: 'or-gpt-4o',          name: 'openai/gpt-4o',             ctx: '128K', tier: 'Balanced', speed: 4, cost: '$$' },
    { id: 'or-llama-3.3',       name: 'meta/llama-3.3-70b',        ctx: '128K', tier: 'Open',     speed: 4, cost: '$' },
  ],
  local: [
    { id: 'llama-3.3-70b', name: 'Llama 3.3 70B', ctx: '128K', tier: 'Local', speed: 3, cost: 'free' },
    { id: 'qwen-2.5-32b',  name: 'Qwen 2.5 32B',  ctx: '32K',  tier: 'Local', speed: 4, cost: 'free' },
  ],
  custom: [
    { id: 'custom-model', name: 'your-model-id', ctx: '—', tier: 'Custom', speed: 3, cost: '—' },
  ],
};

const SETTINGS_NAV = [
  { id: 'general',    label: 'General',        icon: 'settings' },
  { id: 'appearance', label: 'Appearance',     icon: 'palette' },
  { id: 'ai',         label: 'AI & Co-pilot',  icon: 'ai' },
  { id: 'export',     label: 'Export defaults',icon: 'download' },
  { id: 'shortcuts',  label: 'Shortcuts',      icon: 'key' },
];

// ---- reusable settings primitives ----
const SCROLL_CLS = 'max-w-[760px] mx-auto px-10 pt-9 pb-20';
const DASHED_DIVIDER_CLS = 'border-0 border-t border-dashed border-border first:border-t-0';
const RANGE_CLS = 'control-reset focus-ring range appearance-none [-webkit-appearance:none] w-full h-1 rounded-[2px] bg-secondary range-thumb';
// A connection field is 280 px on a wide screen and shares the row with its action on a narrow one.
const CONNECTION_FIELD_CLS = 'w-[280px] max-w-full min-w-0 shrink';
// Its small monospaced text is set inline, which beats every rule; on a phone and on a touch screen the size is
// left to the shell's 16 px rule for fields, below which Safari zooms the page on focus.
const connectionFieldStyleFor = (touch) => (touch ? { fontFamily: 'var(--f-mono)' } : { fontFamily: 'var(--f-mono)', fontSize: 11.5 });
const coarsePointer = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)').matches);
const SELECT_CLS = 'select relative inline-flex items-center rounded-md border px-2 text-[12.5px] text-foreground';
const SELECT_CONTROL_CLS = 'control-reset appearance-none [-webkit-appearance:none] text-[12.5px] text-foreground cursor-pointer focus-ring';
const PARAM_HEAD_CLS = 'flex items-center justify-between text-[12.5px] font-medium mb-2';
const PARAM_HINT_CLS = 'text-[11px] text-muted-foreground mt-1.5 font-mono';

function SettingsHeader({ title, sub }) {
  return (
    <div className="mb-7">
      <h1 className="text-[22px] font-semibold tracking-[-0.02em] m-0 mb-1.5">{title}</h1>
      <p className="text-[13px] text-muted-foreground m-0 leading-[1.5] max-w-[560px]">{sub}</p>
    </div>
  );
}

function Section({ label, desc, children }) {
  return (
    <section className="grid grid-cols-1 py-[22px] border-0 border-t border-border">
      <div className="mb-4">
        <h3 className="text-[13px] font-semibold m-0 mb-[3px] tracking-[-0.01em]">{label}</h3>
        {desc && <p className="text-[12.5px] text-muted-foreground m-0 leading-[1.45] max-w-[560px]">{desc}</p>}
      </div>
      <div>{children}</div>
    </section>
  );
}

// A narrow screen stacks the control under its label: side by side, a 280 px field pushes past the edge.
function SetRow({ title, sub, children }) {
  const narrow = useLayoutSize().size === 'compact';
  return (
    <div className={cn('set-row flex py-2.5', DASHED_DIVIDER_CLS, narrow ? 'flex-col items-stretch gap-2' : 'items-center justify-between gap-6')}>
      <div>
        <div className="text-[12.5px] font-medium">{title}</div>
        {sub && <div className="text-[11.5px] text-muted-foreground mt-0.5">{sub}</div>}
      </div>
      <div className={cn(narrow && 'min-w-0')}>{children}</div>
    </div>
  );
}

function ParamSlider({ label, value, min, max, step, onChange, hint, format = v => Number(v).toFixed(2) }) {
  return (
    <div>
      <div className={PARAM_HEAD_CLS}>
        <span>{label}</span>
        <span className="font-mono text-[11.5px] text-primary">{format(value)}</span>
      </div>
      <input type="range" min={min} max={max} step={step} value={value} onChange={e => onChange(+e.target.value)} className={RANGE_CLS}/>
      <div className={PARAM_HINT_CLS}>{hint}</div>
    </div>
  );
}

function ToggleRow({ title, sub, on, onChange, disabled = false, tag = null }) {
  const [v, setV] = useState(!!on);
  const id = useId();
  const toggle = () => { if (disabled) return; const next = !v; setV(next); onChange?.(next); };
  // The whole row is the switch; it stays focusable when unavailable so it is announced, not skipped.
  return (
    <button
      type="button"
      role="switch"
      aria-checked={v}
      aria-labelledby={`${id}-title`}
      aria-describedby={tag ? `${id}-tag ${id}-sub` : `${id}-sub`}
      aria-disabled={disabled || undefined}
      className={`control-reset toggle-row focus-ring${disabled ? ' is-soon' : ''} flex w-full items-center justify-between py-[11px] gap-5 text-left ${disabled ? 'cursor-default' : 'cursor-pointer'} ${DASHED_DIVIDER_CLS}`}
      onClick={toggle}
    >
      <span className="block">
        <span className="block text-[12.5px] font-medium"><span id={`${id}-title`}>{title}</span>{tag && <span id={`${id}-tag`}>{tag}</span>}</span>
        <span id={`${id}-sub`} className="block text-[11.5px] text-muted-foreground mt-0.5">{sub}</span>
      </span>
      <span aria-hidden="true" className={`switch${v ? ' on bg-primary' : ' bg-input'} block w-9 h-[21px] rounded-[11px] relative shrink-0 transition-[background-color] duration-150`}>
        <span className={`knob${v ? ' left-[17px]' : ' left-0.5'} block absolute top-0.5 w-[17px] h-[17px] rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,0.2)] transition-[left] duration-150`}/>
      </span>
    </button>
  );
}

// ---- AI settings section ----
function AISettings() {
  // Load from localStorage on mount
  const [settings, setSettings] = useState(() => {
    try {
      const raw = localStorage.getItem('stagecraft.ai');
      if (raw) return JSON.parse(raw);
    } catch {}
    return { provider: 'anthropic', model: 'claude-sonnet-4', temperature: 0.6, maxTokens: 4096, apiKey: '' };
  });

  const [keyShown, setKeyShown] = useState(false);
  // Connection test: phase idle | testing | ok | error (+ classified copy).
  // Any settings edit bumps `testSeq`, both resetting the visible result and
  // discarding a still-in-flight test that no longer describes the config.
  const [test, setTest] = useState({ phase: 'idle' });
  const testSeq = useRef(0);
  // The tuning knobs render straight from the saved settings — no mirror
  // state to drift from storage (e.g. on Reset).
  const temp = settings.temperature ?? 0.6;
  const maxTok = settings.maxTokens ?? 4096;
  const topP = settings.topP ?? 1.0;

  const [routing, setRouting] = useState({
    generate: 'claude-opus-4',
    rewrite:  'claude-sonnet-4',
    notes:    'claude-haiku-3.5',
    data:     'claude-sonnet-4',
  });

  const provider = settings.provider || 'anthropic';
  const model    = settings.model    || 'claude-sonnet-4';

  const prov    = PROVIDERS.find(p => p.id === provider);
  const models  = MODELS[provider] || [];
  const curModel = models.find(m => m.id === model) || models[0];

  function save(patch) {
    const next = { ...settings, ...patch };
    setSettings(next);
    try { localStorage.setItem('stagecraft.ai', JSON.stringify(next)); } catch {}
    // The config changed — a previous (or in-flight) test no longer describes it.
    testSeq.current += 1;
    setTest({ phase: 'idle' });
  }

  function pickProvider(id) {
    const first = (MODELS[id] || [])[0];
    save({ provider: id, model: first ? first.id : '' });
  }

  async function testConn() {
    const seq = ++testSeq.current;
    setTest({ phase: 'testing' });
    try {
      // Everything but the test-specific tuning comes from the saved settings
      // (kept current by save()), same as every other callLLM caller; a
      // failure throws a classified LLMError so the panel can say *why*.
      await callLLM([{ role: 'user', content: 'ping' }], { maxTokens: 10, temperature: 0 });
      if (seq === testSeq.current) setTest({ phase: 'ok' });
    } catch (err) {
      if (seq === testSeq.current) setTest({ phase: 'error', error: describeLLMError(err) });
    }
  }

  const allModels = Object.entries(MODELS).flatMap(([pid, list]) =>
    list.map(m => ({ ...m, providerName: PROVIDERS.find(p => p.id === pid)?.name || pid })));

  const layout = useLayoutSize();
  const connectionFieldStyle = connectionFieldStyleFor(layout.size === 'compact' || layout.short || coarsePointer());
  const testButton = (
    <button className="control-reset focus-ring" onClick={testConn} disabled={test.phase === 'testing'} style={{ height: 30 }}>
      {test.phase === 'testing' ? <><Icon name="refresh" size={12} style={{ animation: 'stagecraft-spin .65s linear infinite' }}/> Testing…</>
       : test.phase === 'ok'    ? <span style={{ color: 'var(--success)', display: 'inline-flex', alignItems: 'center', gap: 6 }}><Icon name="check" size={12}/> Connected</span>
       : test.phase === 'error' ? <span style={{ color: 'var(--warn)', display: 'inline-flex', alignItems: 'center', gap: 6 }}><Icon name="x" size={12}/> Failed</span>
       : 'Test connection'}
    </button>
  );

  return (
    <div className={SCROLL_CLS}>
      <SettingsHeader
        title="AI & Co-pilot"
        sub="Connect a language-model provider and choose which models power slide generation, rewriting and speaker notes."
      />

      <Section label="Provider" desc="Where Co-pilot requests are sent. Bring your own key — requests go directly to the provider.">
        <div className="provider-grid grid grid-cols-3 gap-2">
          {PROVIDERS.map(p => {
            const active = provider === p.id;
            return (
              <button
                key={p.id}
                aria-pressed={active}
                className={`control-reset provider-card focus-ring-inset flex items-center gap-2.5 p-3 border rounded-lg text-left relative chrome-transition ${active ? 'active border-primary bg-accent-wash' : 'border-border bg-card hover:border-input'}`}
                onClick={() => pickProvider(p.id)}
              >
                <div aria-hidden="true" className={`w-[34px] h-[34px] shrink-0 rounded-lg grid place-items-center font-mono text-[14px] font-semibold ${active ? 'bg-primary text-primary-foreground' : 'bg-foreground text-background'}`}>{p.mark}</div>
                <div>
                  <div className="text-[12.5px] font-semibold">{p.name}</div>
                  <div className="text-[11px] text-muted-foreground mt-px">{p.hint}</div>
                </div>
                {active && <div className="absolute top-[8px] right-[8px] size-[16px] rounded-[50%] bg-primary text-primary-foreground grid place-items-center"><Icon name="check" size={12}/></div>}
              </button>
            );
          })}
        </div>
      </Section>

      <Section label="Connection" desc={`Endpoint · ${prov?.endpoint}`}>
        {prov?.needsKey && (
          <SetRow title="API key" sub="Stored locally in your browser, never sent to Stagecraft servers.">
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <div className={cn(inputGroupClass, CONNECTION_FIELD_CLS)}>
                <span className="ico"><Icon name="key" size={12}/></span>
                <input
                  className="control-reset"
                  type={keyShown ? 'text' : 'password'}
                  style={connectionFieldStyle}
                  value={settings.apiKey || ''}
                  placeholder="sk-…"
                  onChange={e => save({ apiKey: e.target.value })}
                />
                <button className="control-reset iconbtn focus-ring" style={{ width: 20, height: 20 }} onClick={() => setKeyShown(v => !v)}>
                  <Icon name={keyShown ? 'eye-off' : 'eye'} size={12}/>
                </button>
              </div>
              {testButton}
            </div>
          </SetRow>
        )}
        {prov?.hasBaseUrl && (
          <SetRow title="Base URL" sub={prov?.needsKey ? 'OpenAI-compatible endpoint for your gateway.' : 'Point at a local Ollama or LM Studio server.'}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <div className={cn(inputGroupClass, CONNECTION_FIELD_CLS)}>
                <span className="ico"><Icon name="link" size={12}/></span>
                <input
                  className="control-reset"
                  value={settings.baseUrl ?? ''}
                  style={connectionFieldStyle}
                  placeholder={provider === 'local' ? LOCAL_DEFAULT_BASE : 'https://your-endpoint/v1'}
                  onChange={e => save({ baseUrl: e.target.value.trim() || undefined })}
                />
              </div>
              {/* Keyed providers (Custom) already have the button on the key row. */}
              {!prov?.needsKey && testButton}
            </div>
          </SetRow>
        )}
        {/* Always mounted so the role="status" live region announces changes. */}
        <div role="status" style={{ padding: test.error ? '8px 0 0' : 0, fontSize: 12.5, color: 'var(--warn)' }}>{test.error || ''}</div>
      </Section>

      <Section label="Default model" desc="Used unless a task below overrides it.">
        <div className="model-list border border-border rounded-lg overflow-hidden">
          {models.map(m => {
            const active = model === m.id;
            return (
              <button
                key={m.id}
                aria-pressed={active}
                className={`model-row control-reset focus-ring-inset grid grid-cols-[18px_1fr_auto_auto_auto_auto] items-center gap-3.5 w-full px-3.5 py-[11px] border-b border-border last:border-b-0 text-left ${active ? 'bg-accent-wash' : 'bg-card hover:bg-muted'}`}
                onClick={() => save({ model: m.id })}
              >
                <div className={`w-[15px] h-[15px] rounded-full border-[1.5px] relative ${active ? 'border-primary' : 'border-input'}`}>
                  {active && <span className="absolute inset-[3px] rounded-full bg-primary"/>}
                </div>
                <div className="text-[12.5px] font-[550]">{m.name}</div>
                <span className="font-mono text-[10px] px-[7px] py-0.5 rounded-sm bg-secondary text-secondary-foreground tracking-[0.03em]">{m.tier}</span>
                <span className="font-mono text-[11px] text-muted-foreground">{m.ctx} ctx</span>
                <span className="flex gap-0.5 items-center" title="Relative speed">
                  {Array.from({ length: 5 }).map((_, i) => <span key={i} className={`w-1 h-2.5 rounded-[1px] ${i < m.speed ? 'bg-primary' : 'bg-input'}`}/>)}
                </span>
                <span className="font-mono text-[11px] text-muted-foreground min-w-7 text-right">{m.cost}</span>
              </button>
            );
          })}
        </div>
      </Section>

      <Section label="Generation parameters" desc={`Tuning for ${curModel?.name || 'the selected model'}.`}>
        <div className="param-grid grid grid-cols-2 gap-x-6 gap-y-[18px]">
          <ParamSlider label="Temperature" value={temp} min={0} max={1} step={0.05} onChange={v => save({ temperature: v })}
            hint={topP !== 1 ? 'Overridden by Top-p' : temp <= 0.3 ? 'Precise' : temp >= 0.8 ? 'Creative' : 'Balanced'}/>
          <ParamSlider label="Top-p" value={topP} min={0} max={1} step={0.05} onChange={v => save({ topP: v === 1 ? undefined : v })} hint="Nucleus"/>
          <ParamSlider label="Max tokens" value={maxTok} min={512} max={16384} step={512} onChange={v => save({ maxTokens: v })}
            hint="Per response ceiling" format={v => v}/>
          <div>
            <div className={PARAM_HEAD_CLS}><span>Streaming</span></div>
            <Seg value="on" onChange={() => {}} options={[{ v: 'on', l: 'On' }, { v: 'off', l: 'Off' }]}/>
            <div className={PARAM_HINT_CLS}>Token-by-token rendering</div>
          </div>
        </div>
      </Section>

      <Section label="Task routing" desc="Send each Co-pilot job to the model that fits it best.">
        <div className="flex flex-col gap-1.5">
          {[
            { id: 'generate', icon: 'magic',     t: 'Generate slides',   d: 'Full deck & layout synthesis' },
            { id: 'rewrite',  icon: 'text',      t: 'Rewrite & shorten', d: 'Tighten copy, adjust tone' },
            { id: 'notes',    icon: 'document',  t: 'Speaker notes',     d: 'Per-slide talk track' },
            { id: 'data',     icon: 'chart-bar', t: 'Data → chart',      d: 'Turn a dataset into a visual' },
          ].map(task => (
            <div key={task.id} className="task-row grid grid-cols-[36px_1fr_220px] items-center gap-3 px-3 py-2.5 border border-border rounded-md bg-card">
              <div className="w-9 h-9 rounded-lg bg-secondary text-secondary-foreground grid place-items-center"><Icon name={task.icon} size={14}/></div>
              <div>
                <div className="text-[12.5px] font-[550]">{task.t}</div>
                <div className="text-[11.5px] text-muted-foreground mt-px">{task.d}</div>
              </div>
              <div className={`${SELECT_CLS} routing-select justify-between h-[var(--ctrl-h-lg)] border-input bg-background`}>
                <select className={`${SELECT_CONTROL_CLS} w-full pr-1`} value={routing[task.id]} onChange={e => setRouting({ ...routing, [task.id]: e.target.value })}>
                  {allModels.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
                <Icon name="chevron-down" size={11} className="chev"/>
              </div>
            </div>
          ))}
        </div>
      </Section>

      <Section label="Privacy & safety" desc="Controls applied before any text leaves your machine.">
        <ToggleRow title="Exclude my data from training" sub="Send the no-retention header where supported." on/>
        <ToggleRow title="Redact emails & numbers in prompts" sub="Mask PII patterns before sending." on/>
        <ToggleRow title="Require confirmation for full-deck generation" sub="Co-pilot asks before replacing more than 3 slides."/>
        <ToggleRow title="Log prompts locally" sub="Keep a 30-day history for debugging." on/>
      </Section>

      <div className="flex items-center gap-2 mt-7 pt-[18px] border-t border-border">
        <span className="font-mono text-[11px] text-muted-foreground">Changes save automatically</span>
        <div style={{ flex: 1 }}/>
        <Button variant="ghost" onClick={() => save({ provider: 'anthropic', model: 'claude-sonnet-4', temperature: 0.6, maxTokens: 4096, apiKey: '', baseUrl: undefined, topP: undefined })}>Reset to defaults</Button>
        <Button variant="accent" icon="check">Saved</Button>
      </div>
    </div>
  );
}

// ---- appearance settings ----
function AppearanceSettings({ tw, setTw }) {
  return (
    <div className={SCROLL_CLS}>
      <SettingsHeader title="Appearance" sub="Tune the look of the editor. These mirror the in-canvas Tweaks panel."/>
      <Section label="Theme">
        <Seg value={tw.theme} onChange={v => setTw({ ...tw, theme: v })} options={[{ v: 'light', l: 'Light' }, { v: 'dark', l: 'Dark' }]}/>
      </Section>
      <Section label="Accent color">
        <div style={{ display: 'flex', gap: 10 }}>
          {Object.entries(ACCENTS).map(([k, v]) => {
            const selected = tw.accent === k;
            return (
              <button
                className="control-reset focus-ring"
                key={k}
                aria-pressed={selected}
                onClick={() => setTw({ ...tw, accent: k })}
                title={v.name}
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: '50%',
                  background: `oklch(0.62 ${v.chroma} ${v.hue})`,
                  border: selected ? '2px solid var(--ink)' : '1px solid var(--line)',
                  boxShadow: selected ? 'inset 0 0 0 2px var(--bg)' : 'none',
                }}
              />
            );
          })}
        </div>
      </Section>
      <Section label="Density">
        <Seg value={tw.density} onChange={v => setTw({ ...tw, density: v })} options={[{ v: 'compact', l: 'Compact' }, { v: 'default', l: 'Default' }, { v: 'cozy', l: 'Cozy' }]}/>
      </Section>
      <Section label="Editor layout">
        <Seg value={tw.layout} onChange={v => setTw({ ...tw, layout: v })} options={[{ v: 'default', l: '3-column' }, { v: 'left-only', l: '2-column' }, { v: 'floating', l: 'Floating' }]}/>
      </Section>
    </div>
  );
}

// ---- general settings ----
// Only keys something actually reads are persisted (the two toggles by the
// canvas, the talk target by the presenter); the storage key, defaults, and reader are single-sourced
// in lib/generalSettings.js so this writer and the canvas readers agree. Slide
// size / language / autosave / spell check are deliberately inert-and-disabled
// below — no state, no storage.
function GeneralSettings() {
  // readGeneralSettings picks only the live keys, so legacy inert values are
  // dropped, not carried.
  const [settings, setSettings] = useState(generalSettings.read);

  function save(patch) {
    const next = { ...settings, ...patch };
    setSettings(next);
    generalSettings.write(next);
  }

  return (
    <div className={SCROLL_CLS}>
      <SettingsHeader title="General" sub="Deck defaults and editing behavior."/>
      <Section label="Defaults">
        <SetRow title={<>Default slide size <SoonTag/></>}>
          <Seg value="16:9" disabled onChange={() => {}} options={[{ v: '16:9', l: '16:9' }, { v: '4:3', l: '4:3' }, { v: '1:1', l: '1:1' }]}/>
        </SetRow>
        <SetRow title={<>Language <SoonTag/></>}>
          <div className={`${SELECT_CLS} is-soon h-[var(--sc-control-h)] border-input`}>
            <select className={`${SELECT_CONTROL_CLS} pr-1`} value="en-US" disabled onChange={() => {}}>
              <option value="en-US">en-US</option>
              <option value="en-GB">en-GB</option>
              <option value="fr-FR">fr-FR</option>
              <option value="de-DE">de-DE</option>
              <option value="ja-JP">ja-JP</option>
            </select>
            <Icon name="chevron-down" size={11} className="chev"/>
          </div>
        </SetRow>
      </Section>
      <Section label="Editing">
        <ToggleRow title="Autosave" sub="Changes save continuously — always on." on disabled tag={<SoonTag label="Always on"/>}/>
        <ToggleRow title="Snap to grid" sub="8px grid with smart guides." on={settings.snapToGrid} onChange={v => save({ snapToGrid: v })}/>
        <ToggleRow title="Show rulers" sub="Pixel rulers on the canvas edges." on={settings.showRulers} onChange={v => save({ showRulers: v })}/>
        <ToggleRow title="Canvas renderer" sub="Draw thumbnails, the sorter, the slide show and PDF exports on canvas, and show each deck on its Home card. Turn off to use HTML instead." on={settings.drawOnCanvas} onChange={v => save({ drawOnCanvas: v })}/>
        <ToggleRow title="Canvas editor" sub="Edit the slide on canvas. Turn off to use HTML instead." on={settings.editOnCanvas} onChange={v => save({ editOnCanvas: v })}/>
        <ToggleRow title="Spell check" sub="Underline misspellings while typing." disabled tag={<SoonTag/>}/>
      </Section>
      <Section label="Presenting">
        <SetRow title="Talk target" sub="Shown next to the presenter clock, which turns amber once it's passed. Leave empty for none.">
          <div className={inputGroupClass} style={{ width: 120 }}>
            <input
              className="control-reset"
              type="number" min={0} max={MAX_PRESENT_TARGET} step={1}
              aria-label="Talk target (minutes)"
              placeholder="None"
              value={settings.presentTarget || ''}
              onChange={e => save({ presentTarget: toTargetMinutes(e.target.value) })}
            />
            <span style={{ fontSize: 11, color: 'var(--ink-3)' }}>min</span>
          </div>
        </SetRow>
      </Section>
    </div>
  );
}

// ---- export settings ----
// Persists only what the export dialog honors (lib/exportSettings.js): the
// default format among the ones it can produce, and speaker notes. The rest is
// visible-but-Soon.
function ExportSettings() {
  const [settings, setSettings] = useState(exportSettings.read);
  function save(patch) {
    const next = { ...settings, ...patch };
    setSettings(next);
    exportSettings.write(next);
  }
  return (
    <div className={SCROLL_CLS}>
      <SettingsHeader title="Export defaults" sub="Preselected options in the export dialog."/>
      <Section label="Format">
        <SetRow title="Default format">
          <div className={`${SELECT_CLS} h-[var(--sc-control-h)] border-input`}>
            <select className={`${SELECT_CONTROL_CLS} pr-1`} aria-label="Default format" value={settings.format} onChange={e => save({ format: e.target.value })}>
              <option value="pptx">PowerPoint (.pptx)</option>
              <option value="pdf">PDF</option>
              <option value="key" disabled>Keynote (.key) — soon</option>
              <option value="png" disabled>PNG sequence — soon</option>
            </select>
            <Icon name="chevron-down" size={11} className="chev"/>
          </div>
        </SetRow>
        <SetRow title={<>Quality <SoonTag/></>}>
          <Seg value="high" disabled onChange={() => {}} options={[{ v: 'std', l: 'Standard' }, { v: 'high', l: 'High' }, { v: 'max', l: 'Max' }]}/>
        </SetRow>
      </Section>
      <Section label="Include">
        <ToggleRow title="Speaker notes" sub="Attach notes to each slide (PowerPoint)." on={settings.includeNotes} onChange={v => save({ includeNotes: v })}/>
        <ToggleRow title="Live data snapshot" sub="Freeze bound tables at export time." disabled tag={<SoonTag/>}/>
        <ToggleRow title="Slide numbers" sub="Burn page numbers into the footer." disabled tag={<SoonTag/>}/>
      </Section>
    </div>
  );
}

// ---- shortcuts ----
// Generated from the command registry (lib/commands.js), so it lists exactly
// the shortcuts that are bound — in this platform's notation.
function ShortcutSettings() {
  const groups = shortcutGroups();
  return (
    <div className={SCROLL_CLS}>
      <SettingsHeader title="Keyboard shortcuts" sub={`Every bound shortcut. Commands also live in the right-click menus and the command palette (${formatKeys(commandById('view.palette'))}).`}/>
      {groups.map(grp => (
        <Section key={grp.g} label={grp.g}>
          <div className="shortcut-grid grid grid-cols-2 gap-x-7 gap-y-0.5">
            {grp.rows.map(([n, k]) => (
              <div key={n} className="shortcut-row flex items-center justify-between py-2 text-[12.5px] border-0 border-b border-dashed border-border"><span>{n}</span><Kbd>{k}</Kbd></div>
            ))}
          </div>
        </Section>
      ))}
    </div>
  );
}

// ---- main export ----
export default function SettingsView({ tw, setTw }) {
  const [section, setSection] = useState('ai');
  // A phone's nav items are finger-sized; a narrow screen puts them in a row above the section, which then
  // takes the whole width, its two-column grids stacked.
  const layout = useLayoutSize();
  const phone = layout.size === 'compact' || layout.short;
  const narrow = layout.size === 'compact';
  return (
    <div className={cn('settings grid h-full min-h-0 bg-background', narrow ? 'grid-cols-1 grid-rows-[auto_minmax(0,1fr)]' : 'grid-cols-[232px_1fr]')}>
      <aside className={cn('settings-nav bg-muted flex gap-0.5', narrow
        ? 'flex-row items-center overflow-x-auto border-b border-border px-2 py-1 pl-[max(8px,env(safe-area-inset-left))]'
        : 'flex-col border-r border-border px-2.5 py-3.5')}>
        <div className={cn('font-mono text-[10.5px] tracking-[0.1em] uppercase text-muted-foreground px-2.5 pt-1 pb-2.5', narrow && 'hidden')}>Settings</div>
        {SETTINGS_NAV.map(n => {
          const active = section === n.id;
          return (
            <button
              key={n.id}
              aria-current={active ? 'page' : undefined}
              className={`control-reset settings-nav-item focus-ring-inset flex items-center gap-2.5 px-2.5 py-[7px] rounded-md text-[12.5px] text-left ${phone ? 'min-h-11 shrink-0 whitespace-nowrap ' : ''}${active ? 'active bg-accent-wash text-primary font-medium' : 'text-secondary-foreground hover:bg-accent hover:text-foreground'}`}
              onClick={() => setSection(n.id)}
            >
              <Icon name={n.icon} size={14}/> <span>{n.label}</span>
            </button>
          );
        })}
        <div className={cn(narrow && 'hidden')} style={{ flex: 1 }}/>
        <div className={cn('p-2.5 text-muted-foreground border-t border-border', narrow && 'hidden')}>
          <span className="font-mono text-[10px]">Stagecraft 2.4.0</span>
        </div>
      </aside>
      <main className={cn('overflow-y-auto min-h-0', narrow && [
        '[&>div]:px-4 [&>div]:pt-5 [&>div]:pb-[max(40px,env(safe-area-inset-bottom))]',
        '[&_.provider-grid]:grid-cols-1 [&_.param-grid]:grid-cols-1 [&_.shortcut-grid]:grid-cols-1',
        '[&_.task-row]:grid-cols-[36px_minmax(0,1fr)] [&_.task-row>:last-child]:col-span-2',
        '[&_.model-row]:grid-cols-[18px_minmax(0,1fr)_auto] [&_.model-row>:nth-child(n+4)]:hidden',
      ])}>
        {section === 'ai'         && <AISettings/>}
        {section === 'appearance' && <AppearanceSettings tw={tw} setTw={setTw}/>}
        {section === 'general'    && <GeneralSettings/>}
        {section === 'export'     && <ExportSettings/>}
        {section === 'shortcuts'  && <ShortcutSettings/>}
      </main>
    </div>
  );
}
