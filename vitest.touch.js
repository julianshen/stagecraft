// Real touch input for browser tests. A touch pointer is captured by the element it pressed, and `touch-action`
// decides whether the browser takes the gesture over; synthetic PointerEvents do neither, so a test of a finger
// drag has to go through Chromium's input pipeline. Points are client coordinates in the tester frame.
// `end: 'cancel'` finishes the gesture the way the browser does when it claims it, with a touchcancel.
export async function touchGesture({ page, context, frame }, points, { end = 'lift' } = {}) {
  if (!Array.isArray(points) || points.length === 0) throw new TypeError('touchGesture needs at least one point');
  const tester = await frame();
  const box = await (await tester.frameElement()).boundingBox();
  const width = await tester.evaluate(() => window.innerWidth);
  const scale = box.width / width;
  const toPage = ({ x, y }) => ({ x: box.x + x * scale, y: box.y + y * scale });
  const cdp = await context.newCDPSession(page);
  let down = false;
  try {
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    const [first, ...rest] = points.map(toPage);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [first] });
    down = true;
    for (const point of rest) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point] });
    await cdp.send('Input.dispatchTouchEvent', { type: end === 'cancel' ? 'touchCancel' : 'touchEnd', touchPoints: [] });
    down = false;
  } finally {
    try {
      // A gesture that failed part-way must not leave a finger down for the next test.
      if (down) await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    } finally {
      await cdp.detach();
    }
  }
}
