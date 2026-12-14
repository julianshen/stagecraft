import { playwright } from '@vitest/browser-playwright';
import { fileURLToPath } from 'node:url';
import { waitForTesterFrame } from './vitest.testerFrame.js';
import { touchGesture } from './vitest.touch.js';
import { parkPointer } from './vitest.pointer.js';

// Vitest browser mode in headless Chromium via Playwright, shared by the
// workspace's `chromium` project and the on-demand spikes (spikes/*/).
// CHROMIUM_PATH points Playwright at a specific Chromium binary — for machines
// whose preinstalled browser isn't the build the lockfile's Playwright expects
// (e.g. CHROMIUM_PATH=/opt/pw-browsers/chromium in Claude Code cloud sessions).
// Every config using chromiumBrowser() lists this in its setupFiles, so no test runs in a stale tester frame or under a pointer an earlier file left.
export const CHROMIUM_SETUP = fileURLToPath(new URL('./tests/helpers/browserSetup.js', import.meta.url));

export const chromiumBrowser = ({ deviceScaleFactor = 1 } = {}) => ({
  enabled: true,
  instances: [{ browser: 'chromium' }],
  headless: true,
  screenshotFailures: false,
  // CHROMIUM_SETUP calls waitForTesterFrame and parkPointer before each test file.
  commands: { waitForTesterFrame, parkPointer, touchGesture },
  provider: playwright({
    contextOptions: { deviceScaleFactor },
    ...(process.env.CHROMIUM_PATH && { launchOptions: { executablePath: process.env.CHROMIUM_PATH } }),
  }),
});
