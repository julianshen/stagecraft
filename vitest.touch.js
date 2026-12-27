// Real touch input for browser tests. A touch pointer is captured by the element it pressed, and `touch-action`
// decides whether the browser takes the gesture over; synthetic PointerEvents do neither, so a test of a finger
// drag has to go through Chromium's input pipeline. Points are client coordinates in the tester frame.
//
// A gesture is either a list of points (one finger pressed on the first, dragged through the rest and lifted;
// `end: 'cancel'` finishes it the way the browser does when it claims the gesture, with a touchcancel), or a list
// of steps for several fingers, each named by the test:
//   { down: 'a', x, y }   { move: 'a', x, y }   { up: 'a' }   { hold: ms }   { cancel: true }
// and `{ move: { a: { x, y }, b: { x, y } } }` to move several fingers in one input sample, as a hand does.
// Fingers still down after the last step are lifted. Touch emulation is left off: it is page state, and on
// Linux CI later files on the page lost hover styles.

const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const VERBS = ['down', 'move', 'up', 'hold', 'cancel'];
const verbsOf = (step) => (step == null ? [] : VERBS.filter((verb) => verb in step));
const isPoint = (step) => step != null && verbsOf(step).length === 0 && isNumber(step.x) && isNumber(step.y);

function stepsFor(gesture, end) {
  if (!gesture.some(isPoint)) {
    if (end !== 'lift') throw new TypeError('`end` belongs to a list of points; a list of steps ends itself');
    return gesture;
  }
  if (!gesture.every(isPoint)) throw new TypeError('touchGesture takes points or steps, not both');
  const [first, ...rest] = gesture;
  return [{ down: 0, ...first }, ...rest.map((point) => ({ move: 0, ...point })), end === 'cancel' ? { cancel: true } : { up: 0 }];
}

// The input events a gesture comes to, in tester-frame coordinates: `{ type, touchPoints }` or `{ hold: ms }`.
// Chromium wants every finger that is down with a touchStart or touchMove, and works out which one changed. A
// touchEnd names the fingers that lift and leaves the others down (a touchMove without a finger does not lift
// it); a touchEnd or touchCancel with no points ends them all.
export function touchEvents(gesture, { end = 'lift' } = {}) {
  if (!Array.isArray(gesture) || gesture.length === 0) throw new TypeError('touchGesture needs at least one point or step');
  const down = new Map();
  const events = [];
  let nextId = 0;
  const emit = (type, points = [...down.values()]) => events.push({ type, touchPoints: points.map((point) => ({ ...point })) });
  const place = (step) => {
    if (!isNumber(step.x) || !isNumber(step.y)) throw new TypeError('a touch step needs a finite x and y');
    return { x: step.x, y: step.y };
  };
  const live = (name) => {
    if (!down.has(name)) throw new TypeError(`touch contact ${String(name)} is not down`);
    return down.get(name);
  };
  for (const step of stepsFor(gesture, end)) {
    if (verbsOf(step).length !== 1) throw new TypeError('a touch step is exactly one of down, move, up, hold or cancel');
    if ('down' in step) {
      if (down.has(step.down)) throw new TypeError(`touch contact ${String(step.down)} is already down`);
      down.set(step.down, { id: nextId++, ...place(step) });
      emit('touchStart');
    } else if ('move' in step) {
      const moves = step.move !== null && typeof step.move === 'object' ? Object.entries(step.move) : [[step.move, step]];
      if (!moves.length) throw new TypeError('a move needs a contact');
      for (const [name, point] of moves) Object.assign(live(name), place(point ?? {}));
      emit('touchMove');
    } else if ('up' in step) {
      const lifted = live(step.up);
      down.delete(step.up);
      emit('touchEnd', down.size ? [lifted] : []);
    } else if ('hold' in step) {
      if (!isNumber(step.hold) || step.hold < 0) throw new TypeError('a hold needs a time in milliseconds');
      events.push({ hold: step.hold });
    } else if (step.cancel === true) {
      if (!down.size) throw new TypeError('there is no touch to cancel');
      down.clear();
      emit('touchCancel', []);
    } else {
      throw new TypeError('a cancel step is { cancel: true }');
    }
  }
  if (down.size) {
    down.clear();
    emit('touchEnd', []);
  }
  return events;
}

// Runs in the tester frame: the fingers it has seen go down and not yet leave. `left()` resolves when there are none.
function watchFingers() {
  const down = new Map();
  const watching = new AbortController();
  let done = () => {};
  const leave = (gone) => {
    for (const id of gone) down.delete(id);
    if (!down.size) done();
  };
  // In a frame, an element removed under its fingers is all that hears them leave, and only by touch events.
  const leaveTarget = (event) => {
    if (!event.targetTouches.length) leave([...down.keys()].filter((id) => down.get(id) === event.target));
  };
  // On the window and capturing, so a page that stops an event further in does not hide it.
  const onWindow = { capture: true, signal: watching.signal };
  window.addEventListener('pointerdown', (event) => {
    if (event.pointerType !== 'touch') return;
    down.set(event.pointerId, event.target);
    for (const type of ['touchend', 'touchcancel']) event.target.addEventListener(type, leaveTarget, { passive: true, signal: watching.signal });
  }, onWindow);
  for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, (event) => leave([event.pointerId]), onWindow);
  return {
    left: () => new Promise((resolve) => { done = resolve; leave([]); }),
    stop: () => watching.abort(),
  };
}

// Returns once the page has seen every finger leave. The browser's answer is not enough: on a loaded Linux
// machine it came up to 75 ms before the page was given a touchCancel's pointercancel.
export async function touchGesture({ page, context, frame }, gesture, options) {
  const events = touchEvents(gesture, options);
  const tester = await frame();
  const box = await (await tester.frameElement()).boundingBox();
  const width = await tester.evaluate(() => window.innerWidth);
  const scale = box.width / width;
  const toPage = ({ id, x, y }) => ({ id, x: box.x + x * scale, y: box.y + y * scale });
  const fingers = await tester.evaluateHandle(watchFingers);
  const cdp = await context.newCDPSession(page);
  let down = false;
  try {
    for (const event of events) {
      if ('hold' in event) {
        await new Promise((resolve) => { setTimeout(resolve, event.hold); });
      } else {
        await cdp.send('Input.dispatchTouchEvent', { type: event.type, touchPoints: event.touchPoints.map(toPage) });
        down = event.touchPoints.length > 0;
      }
    }
    await fingers.evaluate((watch) => watch.left());
  } finally {
    try {
      // A gesture that failed part-way must not leave a finger down for the next test; one cancel lifts them all.
      if (down) await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    } finally {
      await cdp.detach();
      await fingers.evaluate((watch) => watch.stop());
    }
  }
}
