// An editor fits its slide to the room after the first paint, and the hit areas follow a moment later: a test
// that presses at a measured point waits for both, or it presses where something was about to move from.
import { waitFor } from '@testing-library/react';

// The box `measure()` returns, once two reads in a row agree.
export async function settledRect(measure) {
  let last;
  await waitFor(() => {
    const now = JSON.stringify(measure());
    const same = now === last;
    last = now;
    expect(same).toBe(true);
  });
  return measure();
}

// `point()` once the element under it is the one `hits` accepts.
export async function pressablePoint(point, hits) {
  let at;
  await waitFor(() => {
    at = point();
    expect(hits(document.elementFromPoint(at.x, at.y))).toBe(true);
  });
  return at;
}
