// Browser-project setup: no test command runs until Playwright sees this file's tester frame (B15).
import { beforeAll } from 'vitest';
import { commands } from 'vitest/browser';

beforeAll(() => commands.waitForTesterFrame());
