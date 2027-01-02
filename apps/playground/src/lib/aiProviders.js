// The AI providers: what Settings shows of each, and what each needs. Plain data, with no imports: the server proxy
// (src/server/api.js) loads it at Vite config time.

// Where the keyless "Local" provider (Ollama / LM Studio) points by default —
// displayed by the Settings Base URL field and applied by the /api/llm proxy
// when a local request arrives without a baseUrl. Single-sourced here so what
// the user sees and where the request goes can't drift apart.
export const LOCAL_DEFAULT_BASE = 'http://localhost:11434/v1';

// `apiBase`: where its requests go, as shown in Settings and used by the proxy; one without it (Custom) gets none until
// it is given an address. `needsKey`: takes an API key; `hasBaseUrl`: can be pointed at an address. Each has its own
// (lib/aiSettings.js). All but Anthropic are reached through the OpenAI-compatible API at their address.
export const PROVIDERS = [
  { id: 'anthropic',  name: 'Anthropic',  mark: 'A',   hint: 'Claude family',                 apiBase: 'https://api.anthropic.com/v1', needsKey: true },
  { id: 'openai',     name: 'OpenAI',     mark: 'O',   hint: 'GPT family',                    apiBase: 'https://api.openai.com/v1',    needsKey: true },
  { id: 'google',     name: 'Google',     mark: 'G',   hint: 'Gemini family',                 apiBase: 'https://generativelanguage.googleapis.com/v1beta/openai', needsKey: true },
  { id: 'openrouter', name: 'OpenRouter', mark: 'OR',  hint: '400+ models, one key',          apiBase: 'https://openrouter.ai/api/v1', needsKey: true },
  { id: 'local',      name: 'Local',      mark: '·',   hint: 'Ollama / LM Studio',            apiBase: LOCAL_DEFAULT_BASE,             needsKey: false, hasBaseUrl: true },
  { id: 'custom',     name: 'Custom',     mark: '{}',  hint: 'OpenAI / Anthropic-compatible', needsKey: true, hasBaseUrl: true },
];
