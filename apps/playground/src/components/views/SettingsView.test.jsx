import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SettingsView from './SettingsView.jsx';
import { callLLM, LLMError } from '../../lib/llmClient.js';
import { LOCAL_DEFAULT_BASE } from '../../lib/aiProviders.js';
import { stubLocalStorage } from '../../../../../tests/helpers/localStorage.js';
import { otherTabSaves } from '../../../../../tests/helpers/otherTab.js';

// Stub only the network-bound call; keep the real LLMError/describeLLMError so
// these tests assert the actual user-facing copy.
vi.mock('../../lib/llmClient.js', async (importOriginal) => ({
  ...(await importOriginal()),
  callLLM: vi.fn(),
}));

const store = stubLocalStorage();

const tw = { theme: 'light', accent: 'indigo', density: 'default', layout: 'default' };
const renderSettings = () => render(<SettingsView tw={tw} setTw={vi.fn()} />);

beforeEach(() => { callLLM.mockReset(); });

describe('AI settings — Base URL persistence', () => {
  it('persists an edited Base URL for the keyless Local provider', () => {
    renderSettings();
    fireEvent.click(screen.getByText('Local'));
    // Unset state shows the effective default as a placeholder, not a value.
    const input = screen.getByPlaceholderText(LOCAL_DEFAULT_BASE);
    fireEvent.change(input, { target: { value: 'http://lmstudio:1234/v1' } });
    expect(JSON.parse(store.get('stagecraft.ai'))['baseUrl.local']).toBe('http://lmstudio:1234/v1');
  });

  it('shows the stored Base URL instead of the default', () => {
    store.set('stagecraft.ai', JSON.stringify({ provider: 'local', model: 'llama-3.3-70b', baseUrl: 'http://lmstudio:1234/v1' }));
    renderSettings();
    expect(screen.getByDisplayValue('http://lmstudio:1234/v1')).toBeInTheDocument();
  });

  it('clearing (or blanking) the field removes the stored baseUrl entirely', () => {
    store.set('stagecraft.ai', JSON.stringify({ provider: 'local', model: 'llama-3.3-70b', baseUrl: 'http://lmstudio:1234/v1' }));
    renderSettings();
    fireEvent.change(screen.getByDisplayValue('http://lmstudio:1234/v1'), { target: { value: '   ' } });
    expect(JSON.parse(store.get('stagecraft.ai'))).not.toHaveProperty(['baseUrl.local']);
  });

  it('offers the Base URL field for the Custom provider too (it needs a key AND an endpoint)', () => {
    renderSettings();
    fireEvent.click(screen.getByText('Custom'));
    expect(screen.getByText('Base URL')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('sk-…')).toBeInTheDocument();
  });

  it('Reset to defaults clears the stored baseUrl', () => {
    store.set('stagecraft.ai', JSON.stringify({ provider: 'local', model: 'llama-3.3-70b', baseUrl: 'http://lmstudio:1234/v1' }));
    renderSettings();
    fireEvent.click(screen.getByText('Reset to defaults'));
    expect(store.get('stagecraft.ai')).not.toContain('lmstudio');
  });
});

describe('AI settings — a key for each provider', () => {
  const keyInput = () => screen.getByPlaceholderText('sk-…');

  it('shows and saves the key of the provider picked, and keeps the others', () => {
    renderSettings();
    fireEvent.click(screen.getByText('OpenAI'));
    fireEvent.change(keyInput(), { target: { value: 'sk-openai' } });
    fireEvent.click(screen.getByText('Custom'));
    expect(keyInput()).toHaveValue('');
    fireEvent.change(keyInput(), { target: { value: 'sk-custom' } });
    fireEvent.click(screen.getByText('OpenAI'));
    expect(keyInput()).toHaveValue('sk-openai');
    expect(JSON.parse(store.get('stagecraft.ai'))).toMatchObject({ 'apiKey.openai': 'sk-openai', 'apiKey.custom': 'sk-custom' });
  });

  it('says where each provider\'s requests go', () => {
    renderSettings();
    for (const [name, host] of [['Google', 'generativelanguage.googleapis.com'], ['OpenRouter', 'openrouter.ai'], ['Local', 'localhost:11434'], ['Custom', 'your-endpoint']]) {
      fireEvent.click(screen.getByText(name));
      expect(screen.getByText(`Endpoint · ${host}`)).toBeInTheDocument();
    }
  });

  it('saves an OpenRouter model by the name OpenRouter knows it by', () => {
    renderSettings();
    fireEvent.click(screen.getByText('OpenRouter'));
    expect(JSON.parse(store.get('stagecraft.ai')).model).toBe('anthropic/claude-sonnet-4.6');
    fireEvent.click(screen.getByText('openai/gpt-4o', { selector: '.model-row *' }));
    expect(JSON.parse(store.get('stagecraft.ai')).model).toBe('openai/gpt-4o');
  });

  it('does not take an address typed for Local as the Custom one', () => {
    renderSettings();
    fireEvent.click(screen.getByText('Local'));
    fireEvent.change(screen.getByPlaceholderText(LOCAL_DEFAULT_BASE), { target: { value: 'http://box/v1' } });
    fireEvent.click(screen.getByText('Custom'));
    expect(screen.getByPlaceholderText('https://your-endpoint/v1')).toHaveValue('');
  });

  it('shows the key an earlier version saved for the provider in use only', () => {
    store.set('stagecraft.ai', JSON.stringify({ provider: 'openai', model: 'gpt-4o', apiKey: 'sk-old' }));
    renderSettings();
    expect(keyInput()).toHaveValue('sk-old');
    fireEvent.click(screen.getByText('Custom'));
    expect(keyInput()).toHaveValue('');
  });
});

describe('AI settings — Test connection', () => {
  it('routes the test through callLLM and shows Connected', async () => {
    store.set('stagecraft.ai', JSON.stringify({ provider: 'anthropic', model: 'claude-sonnet-4', apiKey: 'sk-x' }));
    callLLM.mockResolvedValue('pong');
    renderSettings();
    fireEvent.click(screen.getByText('Test connection'));
    expect(await screen.findByText('Connected')).toBeInTheDocument();
    expect(callLLM).toHaveBeenCalledWith(
      [{ role: 'user', content: 'ping' }],
      { maxTokens: 10, temperature: 0 },
    );
  });

  it('shows the classified reason when the test fails', async () => {
    callLLM.mockRejectedValue(new LLMError('unconfigured', 'No API key configured'));
    renderSettings();
    fireEvent.click(screen.getByText('Test connection'));
    expect(await screen.findByText('Failed')).toBeInTheDocument();
    expect(await screen.findByText(/add one in Settings/)).toBeInTheDocument();
  });

  it('offers Test connection for the keyless Local provider too', async () => {
    callLLM.mockResolvedValue('pong');
    renderSettings();
    fireEvent.click(screen.getByText('Local'));
    fireEvent.click(screen.getByText('Test connection'));
    expect(await screen.findByText('Connected')).toBeInTheDocument();
  });

  it('clears the previous test result when switching provider', async () => {
    callLLM.mockRejectedValue(new LLMError('auth', 'bad key'));
    renderSettings();
    fireEvent.click(screen.getByText('Test connection'));
    expect(await screen.findByText('Failed')).toBeInTheDocument();
    expect(screen.getByText(/rejected your API key/)).toBeInTheDocument();
    fireEvent.click(screen.getByText('OpenAI'));
    expect(screen.queryByText('Failed')).toBeNull();
    expect(screen.queryByText(/rejected your API key/)).toBeNull();
  });

  it('editing a setting invalidates the previous test result', async () => {
    callLLM.mockRejectedValue(new LLMError('auth', 'bad key'));
    renderSettings();
    fireEvent.click(screen.getByText('Test connection'));
    expect(await screen.findByText('Failed')).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText('sk-…'), { target: { value: 'sk-fixed' } });
    expect(screen.queryByText('Failed')).toBeNull(); // result no longer describes the new config
    expect(screen.queryByText(/rejected your API key/)).toBeNull();
  });

  it('discards an in-flight result that lands after a provider switch', async () => {
    let reject;
    callLLM.mockReturnValue(new Promise((_, r) => { reject = r; }));
    renderSettings();
    fireEvent.click(screen.getByText('Test connection'));
    fireEvent.click(screen.getByText('OpenAI')); // switch while the test is in flight
    await act(async () => { reject(new LLMError('auth', 'bad key')); }); // settle + flush React
    expect(screen.queryByText('Failed')).toBeNull(); // stale verdict not applied to the new provider
    expect(screen.getByText('Test connection')).toBeInTheDocument();
  });

  it('ignores clicks while a test is in flight', async () => {
    let resolve;
    callLLM.mockReturnValue(new Promise((r) => { resolve = r; }));
    renderSettings();
    fireEvent.click(screen.getByText('Test connection'));
    const testingButton = screen.getByText('Testing…');
    expect(testingButton.querySelector('svg').style.animation).toBe('stagecraft-spin .65s linear infinite');
    fireEvent.click(testingButton);
    expect(callLLM).toHaveBeenCalledTimes(1);
    resolve('pong');
    expect(await screen.findByText('Connected')).toBeInTheDocument();
  });
});

describe('settings open in two tabs', () => {
  const saved = (key) => JSON.parse(store.get(key));

  it('AI: a change here keeps the other tab\'s, and shows it', () => {
    renderSettings();
    otherTabSaves(store, 'stagecraft.ai', { 'apiKey.anthropic': 'sk-other' });
    expect(screen.getByDisplayValue('sk-other')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Claude Opus 4', { selector: '.model-row *' }));
    expect(saved('stagecraft.ai')).toMatchObject({ 'apiKey.anthropic': 'sk-other', model: 'claude-opus-4' });
  });

  // A key must never reach an address it was not shown with: the two are saved together.
  const mine = { provider: 'custom', model: 'custom-model', 'baseUrl.custom': 'https://mine/v1', 'apiKey.custom': 'sk-mine' };
  const theirs = { 'baseUrl.custom': 'https://elsewhere/v1', 'apiKey.custom': 'sk-other', 'apiKey.openai': 'sk-openai', temperature: 0.2 };
  it.each([
    ['a key', 'sk-mine', { 'apiKey.custom': 'sk-new' }],
    ['an address', 'https://mine/v1', { 'baseUrl.custom': 'https://new/v1' }],
  ])('AI: %s is saved with the rest of the connection shown here, not one another tab has set up since', (_, shown, change) => {
    store.set('stagecraft.ai', JSON.stringify(mine));
    renderSettings();
    otherTabSaves(store, 'stagecraft.ai', { ...theirs, provider: 'anthropic', model: 'claude-sonnet-4' }, { told: false });
    fireEvent.change(screen.getByDisplayValue(shown), { target: { value: Object.values(change)[0] } });
    // The other providers' keys are none of this connection's: the other tab's stay.
    expect(saved('stagecraft.ai')).toMatchObject({ ...mine, ...change, 'apiKey.openai': 'sk-openai', temperature: 0.2 });
  });

  it.each([
    ['a model', () => screen.getByText('your-model-id', { selector: '.model-row *' }), {}],
    ['a provider', () => screen.getByText('OpenAI'), { provider: 'openai', model: 'gpt-4o' }],
  ])('AI: picking %s leaves every key and address the other tab has saved', (_, target, change) => {
    store.set('stagecraft.ai', JSON.stringify(mine));
    renderSettings();
    otherTabSaves(store, 'stagecraft.ai', { ...theirs, provider: 'anthropic', model: 'claude-sonnet-4' }, { told: false });
    fireEvent.click(target());
    expect(saved('stagecraft.ai')).toMatchObject({ ...theirs, provider: 'custom', model: 'custom-model', ...change });
  });

  it('AI: the other tab\'s change retires a connection test\'s result', async () => {
    callLLM.mockResolvedValue('pong');
    renderSettings();
    fireEvent.click(screen.getByText('Test connection'));
    expect(await screen.findByText('Connected')).toBeInTheDocument();
    otherTabSaves(store, 'stagecraft.ai', { 'apiKey.anthropic': 'sk-other' });
    expect(screen.queryByText('Connected')).toBeNull();
  });

  it('General: the switches follow the other tab, and a change here keeps its own', () => {
    renderSettings();
    fireEvent.click(screen.getByText('General'));
    otherTabSaves(store, 'stagecraft.general', { snapToGrid: false });
    expect(screen.getByRole('switch', { name: 'Snap to grid' })).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(screen.getByRole('switch', { name: 'Show rulers' }));
    expect(saved('stagecraft.general')).toMatchObject({ snapToGrid: false, showRulers: false });
  });

  it('Export: a change here keeps the other tab\'s', () => {
    renderSettings();
    fireEvent.click(screen.getByText('Export defaults'));
    otherTabSaves(store, 'stagecraft.export', { format: 'pdf' });
    expect(screen.getByLabelText('Default format')).toHaveValue('pdf');
    fireEvent.click(screen.getByRole('switch', { name: 'Speaker notes' }));
    expect(saved('stagecraft.export')).toEqual({ format: 'pdf', includeNotes: false });
  });
});

describe('settings interactions', () => {
  it('Reset to defaults snaps the sliders back too (no UI/storage divergence)', () => {
    const { container } = renderSettings();
    const ranges = container.querySelectorAll('input[type="range"]');
    fireEvent.change(ranges[0], { target: { value: '0.9' } });  // temperature
    fireEvent.change(ranges[1], { target: { value: '0.5' } });  // top-p
    fireEvent.change(ranges[2], { target: { value: '1024' } }); // max tokens
    fireEvent.click(screen.getByText('Reset to defaults'));
    expect(ranges[0].value).toBe('0.6');
    expect(ranges[1].value).toBe('1');
    expect(ranges[2].value).toBe('4096');
    expect(JSON.parse(store.get('stagecraft.ai'))).toMatchObject({ temperature: 0.6, maxTokens: 4096 });
  });

  it('flags the Temperature slider as overridden while Top-p is set', () => {
    const { container } = renderSettings();
    const ranges = container.querySelectorAll('input[type="range"]');
    fireEvent.change(ranges[1], { target: { value: '0.5' } }); // set top-p
    expect(screen.getByText(/Overridden by Top-p/i)).toBeInTheDocument();
    fireEvent.change(ranges[1], { target: { value: '1' } });   // back to unset
    expect(screen.queryByText(/Overridden by Top-p/i)).toBeNull();
  });

  it('renders exactly one Test connection button for the Custom provider (key + Base URL rows)', () => {
    renderSettings();
    fireEvent.click(screen.getByText('Custom'));
    expect(screen.getAllByRole('button', { name: /Test connection/ })).toHaveLength(1);
  });

  it('exercises the AI section controls (model, sliders, routing, reset, key)', () => {
    const { container } = renderSettings();
    fireEvent.click(container.querySelector('.input-group .iconbtn')); // show/hide key
    fireEvent.change(screen.getByPlaceholderText('sk-…'), { target: { value: 'sk-test' } });
    expect(JSON.parse(store.get('stagecraft.ai'))['apiKey.anthropic']).toBe('sk-test');
    fireEvent.click(within(container.querySelector('.model-list')).getByText('Claude Opus 4'));
    expect(JSON.parse(store.get('stagecraft.ai')).model).toBe('claude-opus-4');
    const ranges = container.querySelectorAll('input[type="range"]');
    fireEvent.change(ranges[0], { target: { value: '0.1' } }); // temperature
    expect(screen.getByText('Precise')).toBeInTheDocument();
    fireEvent.change(ranges[0], { target: { value: '0.9' } });
    expect(screen.getByText('Creative')).toBeInTheDocument();
    fireEvent.change(ranges[1], { target: { value: '0.5' } }); // top-p
    expect(JSON.parse(store.get('stagecraft.ai')).topP).toBe(0.5);
    // Sliding back to 1.0 (≡ full nucleus ≡ unset) removes the key, so the
    // proxy stops sending top_p alongside temperature.
    fireEvent.change(ranges[1], { target: { value: '1' } });
    expect(JSON.parse(store.get('stagecraft.ai'))).not.toHaveProperty('topP');
    fireEvent.change(ranges[1], { target: { value: '0.5' } }); // back for the reset test below
    fireEvent.change(ranges[2], { target: { value: '1024' } }); // max tokens
    expect(JSON.parse(store.get('stagecraft.ai')).maxTokens).toBe(1024);
    const routing = container.querySelectorAll('.routing-select select')[0];
    fireEvent.change(routing, { target: { value: 'gpt-4o' } });
    expect(routing.value).toBe('gpt-4o');
    fireEvent.click(screen.getByText('Log prompts locally')); // privacy toggle
    fireEvent.click(screen.getByText('Reset to defaults'));
    expect(JSON.parse(store.get('stagecraft.ai')).provider).toBe('anthropic');
    expect(JSON.parse(store.get('stagecraft.ai'))['apiKey.anthropic']).toBe('');
    expect(JSON.parse(store.get('stagecraft.ai'))).not.toHaveProperty('topP'); // the 0.5 set above is wiped
  });

  it('appearance controls call setTw for every axis', () => {
    const setTw = vi.fn();
    render(<SettingsView tw={tw} setTw={setTw} />);
    fireEvent.click(screen.getByText('Appearance'));
    fireEvent.click(screen.getByText('Dark'));
    fireEvent.click(screen.getByTitle('Emerald'));
    fireEvent.click(screen.getByText('Cozy'));
    fireEvent.click(screen.getByText('Floating'));
    // Each names its own axis alone, so it can't undo what another tab chose for the rest.
    expect(setTw.mock.calls).toEqual([[{ theme: 'dark' }], [{ accent: 'emerald' }], [{ density: 'cozy' }], [{ layout: 'floating' }]]);
  });

  it('persists the export defaults the dialog actually uses', () => {
    renderSettings();
    fireEvent.click(screen.getByText('Export defaults'));
    fireEvent.change(screen.getByLabelText('Default format'), { target: { value: 'pdf' } });
    expect(JSON.parse(store.get('stagecraft.export')).format).toBe('pdf');
    fireEvent.click(screen.getByText('Speaker notes').closest('.toggle-row'));
    expect(JSON.parse(store.get('stagecraft.export')).includeNotes).toBe(false);
  });

  it('marks the export defaults the dialog cannot honor as Soon', () => {
    renderSettings();
    fireEvent.click(screen.getByText('Export defaults'));
    for (const title of ['Live data snapshot', 'Slide numbers']) {
      expect(screen.getByText(title).closest('.toggle-row')).toHaveAttribute('aria-disabled', 'true');
    }
    expect(screen.getByText('Quality').closest('.set-row').querySelector('.soon-tag')).toBeTruthy();
    const keynote = screen.getByRole('option', { name: /Keynote/ });
    expect(keynote).toBeDisabled();
  });
});

describe('General section honesty (Task 4)', () => {
  function openGeneral() {
    fireEvent.click(screen.getByText('General'));
  }

  // AC-4.1: the four inert controls (Autosave, slide size, Language, Spell
  // check) render disabled, each with a Soon/Always-on affordance.
  it('AC-4.1: inert controls are disabled with a Soon affordance', () => {
    renderSettings();
    openGeneral();

    // Four affordance pills total: three pending controls announced "Coming
    // soon" plus Autosave's "Always on" (a live behavior — its accessible name
    // is its own text, NOT "Coming soon").
    const soonTags = screen.getAllByLabelText('Coming soon');
    expect(soonTags).toHaveLength(3);
    const alwaysOn = screen.getByText('Always on'); // Autosave reads "already handled"
    expect(alwaysOn).toHaveClass('soon-tag');
    expect(alwaysOn).not.toHaveAttribute('aria-label');

    // Slide-size Seg buttons carry a real disabled attribute.
    for (const label of ['16:9', '4:3', '1:1']) {
      expect(screen.getByRole('button', { name: label })).toBeDisabled();
    }

    // Language select is truly disabled.
    expect(screen.getByRole('combobox')).toBeDisabled();

    // Inert toggle rows expose aria-disabled on the interactive row…
    expect(screen.getByText('Autosave').closest('.toggle-row')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText('Spell check').closest('.toggle-row')).toHaveAttribute('aria-disabled', 'true');
    // …while the Task-5 toggles stay enabled.
    expect(screen.getByText('Snap to grid').closest('.toggle-row')).not.toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText('Show rulers').closest('.toggle-row')).not.toHaveAttribute('aria-disabled', 'true');
  });

  // AC-4.2: a disabled control accepts no change and never writes
  // localStorage['stagecraft.general'].
  it('AC-4.2: interacting with each disabled control writes nothing to localStorage', () => {
    renderSettings();
    openGeneral();

    const autosaveRow = screen.getByText('Autosave').closest('.toggle-row');
    const autosaveSwitch = autosaveRow.querySelector('.switch');
    expect(autosaveSwitch.classList.contains('on')).toBe(true); // always on

    fireEvent.click(autosaveRow);
    fireEvent.click(screen.getByText('Spell check').closest('.toggle-row'));
    fireEvent.click(screen.getByRole('button', { name: '4:3' }));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'fr-FR' } });

    expect(autosaveSwitch.classList.contains('on')).toBe(true); // did not flip
    expect(store.has('stagecraft.general')).toBe(false);        // nothing persisted
  });

  // AC-4.2 (persisted shape): only the keys something reads survive — the
  // live toggles keep persisting, legacy inert keys are not resurrected.
  it('AC-4.2: persisted shape contains only the live keys', () => {
    store.set('stagecraft.general', JSON.stringify({
      slideSize: '4:3', language: 'fr-FR', autosave: false, spellCheck: false,
      snapToGrid: true, showRulers: true,
    }));
    renderSettings();
    openGeneral();

    fireEvent.click(screen.getByText('Snap to grid').closest('.toggle-row'));

    const persisted = JSON.parse(store.get('stagecraft.general'));
    expect(Object.keys(persisted).sort()).toEqual(['presentTarget', 'showRulers', 'snapToGrid']);
    expect(persisted.snapToGrid).toBe(false);
    expect(persisted.showRulers).toBe(true);
  });

  it('has no switch for how slides are drawn', () => {
    renderSettings();
    openGeneral();
    expect(screen.queryByRole('switch', { name: /canvas/i })).toBeNull();
  });

  it('persists showRulers back to true when toggled twice', () => {
    renderSettings();
    openGeneral();
    const row = screen.getByText('Show rulers').closest('.toggle-row');
    fireEvent.click(row);
    expect(JSON.parse(store.get('stagecraft.general')).showRulers).toBe(false);
    fireEvent.click(row);
    expect(JSON.parse(store.get('stagecraft.general')).showRulers).toBe(true);
  });

  it('loads snapToGrid:false from localStorage on mount', () => {
    store.set('stagecraft.general', JSON.stringify({ snapToGrid: false, showRulers: true }));
    renderSettings();
    openGeneral();
    const snapSwitch = screen.getByText('Snap to grid').closest('.toggle-row').querySelector('.switch');
    expect(snapSwitch.classList.contains('on')).toBe(false);
  });

  it('persists the presenter talk target in minutes; empty means none', () => {
    renderSettings();
    openGeneral();
    const input = screen.getByLabelText('Talk target (minutes)');
    expect(input).toHaveValue(null);
    fireEvent.change(input, { target: { value: '25' } });
    expect(JSON.parse(store.get('stagecraft.general')).presentTarget).toBe(25);
    fireEvent.change(input, { target: { value: '' } });
    expect(JSON.parse(store.get('stagecraft.general')).presentTarget).toBe(0);
  });

  it('clamps an out-of-range talk target into whole minutes', () => {
    renderSettings();
    openGeneral();
    const input = screen.getByLabelText('Talk target (minutes)');
    fireEvent.change(input, { target: { value: '12.7' } });
    expect(JSON.parse(store.get('stagecraft.general')).presentTarget).toBe(12);
    fireEvent.change(input, { target: { value: '99999' } });
    expect(JSON.parse(store.get('stagecraft.general')).presentTarget).toBe(600);
    fireEvent.change(input, { target: { value: '-3' } });
    expect(JSON.parse(store.get('stagecraft.general')).presentTarget).toBe(0);
  });

  it('leaves defaults intact for keys absent from the stored object', () => {
    store.set('stagecraft.general', JSON.stringify({ showRulers: false }));
    renderSettings();
    openGeneral();
    const snapSwitch = screen.getByText('Snap to grid').closest('.toggle-row').querySelector('.switch');
    expect(snapSwitch.classList.contains('on')).toBe(true);
  });
});

describe('navigation smoke', () => {
  it('renders every settings section', () => {
    renderSettings();
    fireEvent.click(screen.getByText('General'));
    expect(screen.getByText('Default slide size')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Appearance'));
    expect(screen.getByText('Accent color')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Export defaults'));
    expect(screen.getByText('Default format')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Shortcuts'));
    expect(screen.getByText('Keyboard shortcuts')).toBeInTheDocument();
    fireEvent.click(screen.getByText('AI & Co-pilot'));
    expect(screen.getByText('Task routing')).toBeInTheDocument();
  });
});

describe('SettingsView — shortcuts page', () => {
  it('lists the registry\'s bound shortcuts (platform-formatted) and no unbound ones', () => {
    render(<SettingsView tw={{ theme: 'light', accent: 'indigo', density: 'regular', layout: 'default' }} setTw={vi.fn()} />);
    fireEvent.click(screen.getByText('Shortcuts'));
    const row = (name) => screen.getByText(name).parentElement.querySelector('.kbd').textContent;
    expect(row('Bring to front')).toBe('Ctrl+Shift+↑');
    expect(row('Present')).toBe('Ctrl+Enter');
    expect(row('New slide')).toBe('Ctrl+M');
    expect(screen.queryByText('Slide sorter')).toBeNull(); // ⌘2 was never bound
    expect(screen.queryByText('⌘ /')).toBeNull();
  });
});

describe('assistive technology and keyboard (B4)', () => {
  it('exposes each toggle row as a named, described switch that Space toggles', async () => {
    const user = userEvent.setup();
    renderSettings();
    fireEvent.click(screen.getByText('General'));
    const snap = screen.getByRole('switch', { name: 'Snap to grid' });
    expect(snap).toHaveAttribute('aria-checked', 'true');
    expect(snap).toHaveAccessibleDescription('8px grid with smart guides.');
    snap.focus();
    expect(snap).toHaveFocus();
    await user.keyboard(' ');
    expect(snap).toHaveAttribute('aria-checked', 'false');
    expect(JSON.parse(store.get('stagecraft.general')).snapToGrid).toBe(false);
  });

  it('keeps an unavailable switch focusable and announced as disabled, and it does not flip', () => {
    renderSettings();
    fireEvent.click(screen.getByText('General'));
    const spell = screen.getByRole('switch', { name: 'Spell check' });
    expect(spell).toHaveAttribute('aria-disabled', 'true');
    // The status tag says why it is unavailable, so it is read with the switch.
    expect(spell).toHaveAccessibleDescription('Soon Underline misspellings while typing.');
    expect(screen.getByRole('switch', { name: 'Autosave' }))
      .toHaveAccessibleDescription('Always on Changes save continuously — always on.');
    expect(spell).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(spell);
    expect(spell).toHaveAttribute('aria-checked', 'false');
  });

  it('announces the selected provider, model and settings section, not only by colour', () => {
    renderSettings();
    const ai = screen.getByRole('button', { name: 'AI & Co-pilot' });
    expect(ai).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: 'General' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('button', { name: /^Anthropic/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /^OpenAI/ })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: /^Claude Sonnet 4/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /^Claude Opus 4/ })).toHaveAttribute('aria-pressed', 'false');
  });
});
