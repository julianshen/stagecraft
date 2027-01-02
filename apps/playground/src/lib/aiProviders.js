// The AI providers: what Settings shows of each, and what each needs. Plain data, with no imports: the server proxy
// (src/server/api.js) loads it at Vite config time.

// Where the keyless "Local" provider (Ollama / LM Studio) points by default —
// displayed by the Settings Base URL field and applied by the /api/llm proxy
// when a local request arrives without a baseUrl. Single-sourced here so what
// the user sees and where the request goes can't drift apart.
export const LOCAL_DEFAULT_BASE = 'http://localhost:11434/v1';

// `needsKey`: takes an API key; `hasBaseUrl`: can be pointed at an address. Each has its own (lib/aiSettings.js).
export const PROVIDERS = [
  { id: 'anthropic',  name: 'Anthropic',  mark: 'A',   hint: 'Claude family',                      endpoint: 'api.anthropic.com',                  needsKey: true },
  { id: 'openai',     name: 'OpenAI',     mark: 'O',   hint: 'GPT family',                         endpoint: 'api.openai.com',                     needsKey: true },
  { id: 'google',     name: 'Google',     mark: 'G',   hint: 'Gemini family',                      endpoint: 'generativelanguage.googleapis.com',  needsKey: true },
  { id: 'openrouter', name: 'OpenRouter', mark: 'OR',  hint: '400+ models, one key',               endpoint: 'openrouter.ai/api/v1',               needsKey: true },
  { id: 'local',      name: 'Local',      mark: '·',   hint: 'Ollama / LM Studio',                 endpoint: new URL(LOCAL_DEFAULT_BASE).host,     needsKey: false, hasBaseUrl: true },
  { id: 'custom',     name: 'Custom',     mark: '{}',  hint: 'OpenAI / Anthropic-compatible',      endpoint: 'your-endpoint',                      needsKey: true, hasBaseUrl: true },
];
