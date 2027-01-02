// Settings → AI & Co-pilot: SettingsView writes it; llmClient reads what is stored, with fallbacks of its own.
// Addresses and `topP` are stored only once set.
import { createSettingsStore } from '@stagecraft/react/lib/storedSettings.js';
import { PROVIDERS } from './aiProviders.js';

// Each provider has a key of its own, and each that can be pointed at an address has its own address, in a field of
// their own: a request carries only its own provider's key, and only the address entered with it. (Where a request
// without an address goes is up to the proxy, src/server/api.js.)
const KEYED = PROVIDERS.filter((p) => p.needsKey).map((p) => p.id);
const ADDRESSED = PROVIDERS.filter((p) => p.hasBaseUrl).map((p) => p.id);
/** The setting that holds a provider's key; undefined for one that takes none. */
export const keyField = (provider) => (KEYED.includes(provider) ? `apiKey.${provider}` : undefined);
/** The setting that holds a provider's address; undefined for one whose address is fixed. */
export const baseUrlField = (provider) => (ADDRESSED.includes(provider) ? `baseUrl.${provider}` : undefined);

const DEFAULT_PROVIDER = 'anthropic';
const each = (providers, field, value) => Object.fromEntries(providers.map((p) => [field(p), value]));

// Models an earlier version saved by a name of its own, which OpenRouter doesn't know; it no longer has Sonnet 4.
const RENAMED_MODELS = {
  'or-claude-sonnet-4': 'anthropic/claude-sonnet-4.6',
  'or-gpt-4o': 'openai/gpt-4o',
  'or-llama-3.3': 'meta-llama/llama-3.3-70b-instruct',
};

/**
 * Settings as an earlier version stored them, with one `apiKey` and one `baseUrl` for all providers. The key goes to
 * the provider it was saved with (to none, if that takes no key: whose it is can't be told); the address, to both
 * providers that used it.
 */
export function upgradeAISettings({ apiKey, baseUrl, ...settings }) {
  const field = keyField(settings.provider || DEFAULT_PROVIDER);
  return {
    ...(baseUrl && each(ADDRESSED, baseUrlField, baseUrl)),
    ...(apiKey && field && { [field]: apiKey }),
    ...settings,
    ...(Object.hasOwn(RENAMED_MODELS, settings.model) && { model: RENAMED_MODELS[settings.model] }),
  };
}

const isString = (v) => typeof v === 'string';
const isName = (v) => isString(v) && v !== '';
const isNumber = (v) => typeof v === 'number';

export const aiSettings = createSettingsStore(
  'stagecraft.ai',
  Object.freeze({
    provider: DEFAULT_PROVIDER, model: 'claude-sonnet-4', temperature: 0.6, maxTokens: 4096, topP: undefined,
    ...each(KEYED, keyField, ''), ...each(ADDRESSED, baseUrlField, undefined),
  }),
  {
    provider: isName, model: isName, temperature: isNumber, maxTokens: isNumber, topP: isNumber,
    ...each(KEYED, keyField, isString), ...each(ADDRESSED, baseUrlField, isString),
  },
  upgradeAISettings,
);
