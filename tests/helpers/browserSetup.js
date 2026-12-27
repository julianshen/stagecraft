// Browser-project setup, run before every browser test file.
import { beforeAll } from 'vitest';
import { commands } from 'vitest/browser';

// No test command runs until Playwright sees this file's tester frame (B15), and no file starts with the mouse
// resting where the previous file left it (FLAKE-C6A115), or with what that file stored: the files on one page
// share its storage.
export async function startFile() {
  await commands.waitForTesterFrame();
  await commands.parkPointer();
  localStorage.clear();
}

beforeAll(startFile);
