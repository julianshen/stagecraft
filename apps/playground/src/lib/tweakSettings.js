// The app's look: Settings → Appearance and the Tweaks panel write it; the App shell and the source workspace read it.
import { ACCENTS } from '@stagecraft/core/data/deck.js';
import { DENSITIES } from '@stagecraft/react/lib/density.js';
import { createSettingsStore } from '@stagecraft/react/lib/storedSettings.js';

const oneOf = (...values) => (v) => values.includes(v);

export const tweakSettings = createSettingsStore(
  'stagecraft.tw',
  Object.freeze({ theme: 'light', accent: 'indigo', layout: 'default', density: 'default' }),
  {
    theme: oneOf('light', 'dark'),
    accent: oneOf(...Object.keys(ACCENTS)),
    layout: oneOf('default', 'left-only', 'floating'),
    density: oneOf(...DENSITIES),
  },
);

export const TWEAK_DEFAULTS = tweakSettings.defaults;
