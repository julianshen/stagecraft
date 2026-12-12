// @vitest-environment node
import { EventEmitter } from 'node:events';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { describe, expect, it, vi } from 'vitest';
import { waitForTesterFrame } from './vitest.testerFrame.js';
import { CHROMIUM_SETUP } from './vitest.browser.js';

const TEST = '/repo/tests/ui-home-geometry.browser.test.jsx';
const PREVIOUS = '/repo/packages/renderer/src/text/measureShrinkFits.paint.test.js';
const url = file => `http://localhost:1/?sessionId=s&iframeId=${encodeURIComponent(file)}`;

function fakePage(frames) {
  const page = new EventEmitter();
  page.frames = () => frames;
  return page;
}
const frame = (name, file, detached = false) => ({
  name: () => name, url: () => url(file), isDetached: () => detached,
});

describe('waitForTesterFrame', () => {
  it('resolves at once when the only live tester frame is the current file\'s', async () => {
    const page = fakePage([frame('', 'main'), frame('vitest-iframe', TEST)]);
    await expect(waitForTesterFrame({ page, testPath: TEST })).resolves.toBeUndefined();
    expect(page.listenerCount('framedetached') + page.listenerCount('framenavigated')).toBe(0);
  });

  it('does not take a frame whose file path merely starts with the current one', async () => {
    const page = fakePage([frame('vitest-iframe', `${TEST}x`)]);
    await expect(waitForTesterFrame({ page, testPath: TEST }, { timeout: 20 })).rejects.toThrow(/did not become/);
  });

  it('gives up well inside Vitest\'s 10 s hook timeout, so its own message is the one reported', async () => {
    vi.useFakeTimers();
    try {
      const page = fakePage([frame('vitest-iframe', PREVIOUS)]);
      const waiting = waitForTesterFrame({ page, testPath: TEST });
      const outcome = waiting.then(() => 'resolved', error => error.message);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(await outcome).toMatch(/did not become/);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps waiting through a named frame that has no URL yet', async () => {
    const page = fakePage([{ name: () => 'vitest-iframe', url: () => '', isDetached: () => false }]);
    await expect(waitForTesterFrame({ page, testPath: TEST }, { timeout: 20 })).rejects.toThrow(/did not become/);
  });

  it('resolves at once for a non-isolated project, whose single tester frame no file owns', async () => {
    const page = fakePage([frame('vitest-iframe', '__vitest_all__')]);
    await expect(waitForTesterFrame({ page, testPath: TEST, project: { config: { isolate: false } } }, { timeout: 20 }))
      .resolves.toBeUndefined();
  });

  it('waits while Playwright still lists the previous file\'s frame and the new one is unnamed', async () => {
    const stale = frame('vitest-iframe', PREVIOUS);
    const live = frame('', TEST);
    const page = fakePage([stale, live]);
    let settled = false;
    const waiting = waitForTesterFrame({ page, testPath: TEST }).then(() => { settled = true; });
    await Promise.resolve();
    expect(settled).toBe(false);

    stale.isDetached = () => true;
    page.emit('framedetached', stale);
    await Promise.resolve();
    expect(settled).toBe(false);

    live.name = () => 'vitest-iframe';
    page.emit('framenavigated', live);
    await waiting;
    expect(settled).toBe(true);
    expect(page.listenerCount('framedetached') + page.listenerCount('framenavigated')).toBe(0);
  });

  it('fails with the frames it saw when the current file\'s frame never becomes the only one', async () => {
    const page = fakePage([frame('vitest-iframe', PREVIOUS)]);
    await expect(waitForTesterFrame({ page, testPath: TEST }, { timeout: 20 }))
      .rejects.toThrow(/ui-home-geometry\.browser\.test\.jsx.*measureShrinkFits/s);
    expect(page.listenerCount('framedetached') + page.listenerCount('framenavigated')).toBe(0);
  });
});

describe('browser configs', () => {
  it('every browser test config in the repo lists the tester-frame setup in its setupFiles', async () => {
    const configs = execFileSync('git', ['ls-files', '*vitest.config.js'], { encoding: 'utf8' }).split('\n').filter(Boolean);
    const browserTests = [];
    for (const file of configs) {
      const { default: config } = await import(pathToFileURL(path.resolve(file)).href);
      for (const test of [config.test, ...(config.test?.projects ?? []).map(project => project.test)]) {
        if (test?.browser?.enabled) browserTests.push([file, test.setupFiles ?? []]);
      }
    }
    expect(browserTests.length).toBeGreaterThanOrEqual(4);
    expect(browserTests.filter(([, setupFiles]) => !setupFiles.includes(CHROMIUM_SETUP)).map(([file]) => file)).toEqual([]);
  });
});
