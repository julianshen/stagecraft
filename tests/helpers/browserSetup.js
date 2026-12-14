// Browser-project setup, run before every browser test file.
import { beforeAll } from 'vitest';
import { commands } from 'vitest/browser';

// No test command runs until Playwright sees this file's tester frame (B15).
export async function startFile() {
  await commands.waitForTesterFrame();
}

beforeAll(startFile);
