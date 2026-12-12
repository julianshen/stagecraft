// Vitest's Playwright provider finds the tester iframe by name (`page.frame('vitest-iframe')`) before each
// keyboard, click or other frame command. When a page moves on to the next test file, Playwright's frame list
// can still hold the previous file's frame, which is detaching, while the new frame has not been named yet.
// The next file's first command then evaluates in the dead frame: "Frame was detached" (inventory B15).
// This command, run before each browser test file, returns once the only live tester frame is the current file's.
// Isolated files (Vitest's default) each get a frame whose URL names the file; a non-isolated project shares one
// frame across files, so there is no hand-over to wait for. The timeout stays well inside Vitest's 10 s hook
// timeout so that this message, with the frames it saw, is the one reported.
export function waitForTesterFrame({ page, testPath, project }, { timeout = 5_000 } = {}) {
  if (project?.config?.isolate === false) return Promise.resolve();
  const owner = frame => (frame.url() ? new URL(frame.url()).searchParams.get('iframeId') : null);
  const testers = () => page.frames().filter(frame => frame.name() === 'vitest-iframe' && !frame.isDetached());
  return new Promise((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      page.off('framenavigated', check);
      page.off('framedetached', check);
    };
    const check = () => {
      const frames = testers();
      if (frames.length === 1 && owner(frames[0]) === testPath) {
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
