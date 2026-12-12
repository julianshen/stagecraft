import { defineConfig } from 'vitest/config';
import { CHROMIUM_SETUP, chromiumBrowser } from '../../vitest.browser.js';

// The K1 perf check, run on demand in headless Chromium (never in CI):
//   npx vitest run --config spikes/k1/vitest.config.js
//   K0_DPR=2 npx vitest run --config spikes/k1/vitest.config.js   # retina
export default defineConfig({
  optimizeDeps: { entries: ['spikes/k1/*.test.js'] },
  test: {
    include: ['spikes/k1/*.test.js'],
    setupFiles: [CHROMIUM_SETUP],
    browser: chromiumBrowser({ deviceScaleFactor: Number(process.env.K0_DPR ?? 1) }),
  },
});
