// A desktop-sized page for a browser test file. The harness page is a phone's size (414 × 896), and an editor
// takes its layout from the room it is given, so a file about the desktop layout asks for a desktop.
import { afterAll, beforeAll } from 'vitest';
import { page } from 'vitest/browser';

export const DESKTOP_PAGE = { width: 1440, height: 900 };

// The page at a given size for the tests of one block, then back to what the harness had.
export function usePageSize(width, height) {
  const harness = { width: window.innerWidth, height: window.innerHeight };
  beforeAll(async () => { await page.viewport(width, height); });
  afterAll(async () => { await page.viewport(harness.width, harness.height); });
}

export function useDesktopPage() {
  usePageSize(DESKTOP_PAGE.width, DESKTOP_PAGE.height);
}
