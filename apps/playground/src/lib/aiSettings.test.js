import { describe, it, expect } from 'vitest';
import { stubLocalStorage } from '../../../../tests/helpers/localStorage.js';
import { aiSettings, baseUrlField, keyField } from './aiSettings.js';

const store = stubLocalStorage();
const read = (stored) => {
  store.set('stagecraft.ai', JSON.stringify(stored));
  return aiSettings.read();
};

describe('AI settings store', () => {
  it('has a key for each provider that takes one, and an address for those that can be pointed somewhere', () => {
    expect(['anthropic', 'openai', 'google', 'openrouter', 'custom'].map(keyField))
      .toEqual(['apiKey.anthropic', 'apiKey.openai', 'apiKey.google', 'apiKey.openrouter', 'apiKey.custom']);
    expect(keyField('local')).toBeUndefined();
    expect(['local', 'custom'].map(baseUrlField)).toEqual(['baseUrl.local', 'baseUrl.custom']);
    expect(baseUrlField('openai')).toBeUndefined();
  });

  it('gives the one key saved by an earlier version to the provider it was saved with, and to no other', () => {
    const settings = read({ provider: 'openai', model: 'gpt-4o', apiKey: 'sk-old' });
    expect(settings).toMatchObject({ provider: 'openai', model: 'gpt-4o', 'apiKey.openai': 'sk-old', 'apiKey.custom': '', 'apiKey.anthropic': '' });
    expect(settings).not.toHaveProperty('apiKey');
  });

  it('takes an earlier version\'s key saved without a provider as the default provider\'s', () => {
    expect(read({ apiKey: 'sk-old' })).toMatchObject({ provider: 'anthropic', 'apiKey.anthropic': 'sk-old' });
  });

  it('gives an earlier version\'s key to no provider when the one saved with it takes none', () => {
    expect(Object.values(read({ provider: 'local', apiKey: 'sk-old' }))).not.toContain('sk-old');
  });

  it('keeps an earlier version\'s address for both of the providers that shared it', () => {
    expect(read({ provider: 'openai', baseUrl: 'http://box/v1' })).toMatchObject({ 'baseUrl.local': 'http://box/v1', 'baseUrl.custom': 'http://box/v1' });
  });

  it.each([
    ['or-claude-sonnet-4', 'anthropic/claude-sonnet-4.6'],
    ['or-gpt-4o', 'openai/gpt-4o'],
    ['or-llama-3.3', 'meta-llama/llama-3.3-70b-instruct'],
    ['gpt-4o', 'gpt-4o'],
  ])('reads the model %s, as an earlier version saved it, as %s', (stored, model) => {
    expect(read({ provider: 'openrouter', model: stored }).model).toBe(model);
  });

  it('prefers what is saved for a provider to what an earlier version left', () => {
    expect(read({ provider: 'custom', apiKey: 'old', baseUrl: 'http://old/v1', 'apiKey.custom': 'new', 'baseUrl.custom': 'http://new/v1' }))
      .toMatchObject({ 'apiKey.custom': 'new', 'baseUrl.custom': 'http://new/v1' });
  });
});
