// Vitest's Playwright provider finds the tester iframe by name (`page.frame('vitest-iframe')`) before each
// keyboard, click or other frame command. When a page moves on to the next test file, Playwright's frame list
// can still hold the previous file's frame, which is detaching, while the new frame has not been named yet.
// The next file's first command then evaluates in the dead frame: "Frame was detached" (inventory B15).
// This command, run before each browser test file, returns once the only live tester frame is the current file's.
// It assumes isolated files (Vitest's default), where each file's frame URL carries its own iframeId.
export function waitForTesterFrame({ page, testPath }, { timeout = 10_000 } = {}) {
  const marker = `iframeId=${encodeURIComponent(testPath)}`;
  const testers = () => page.frames().filter(frame => frame.name() === 'vitest-iframe' && !frame.isDetached());
  return new Promise((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      page.off('framenavigated', check);
      page.off('framedetached', check);
    };
    const check = () => {
      const frames = testers();
      if (frames.length === 1 && frames[0].url().includes(marker)) {
        stop();
        resolve();
      }
    };
    const timer = setTimeout(() => {
      stop();
      reject(new Error(`The tester frame for ${testPath} did not become the only live one; tester frames: ${JSON.stringify(testers().map(frame => frame.url()))}`));
    }, timeout);
    page.on('framenavigated', check);
    page.on('framedetached', check);
    check();
  });
}
