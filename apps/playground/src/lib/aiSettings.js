// Settings → AI & Co-pilot: SettingsView writes it; llmClient reads what is stored, with fallbacks of its own.
// `baseUrl` and `topP` are stored only once set.
import { createSettingsStore } from '@stagecraft/react/lib/storedSettings.js';

const isString = (v) => typeof v === 'string';
const isName = (v) => isString(v) && v !== '';
const isNumber = (v) => typeof v === 'number';

export const aiSettings = createSettingsStore(
  'stagecraft.ai',
  Object.freeze({
    provider: 'anthropic', model: 'claude-sonnet-4', temperature: 0.6, maxTokens: 4096, apiKey: '',
    baseUrl: undefined, topP: undefined,
  }),
  {
    provider: isName, model: isName, temperature: isNumber, maxTokens: isNumber, apiKey: isString,
    baseUrl: isString, topP: isNumber,
  },
);
