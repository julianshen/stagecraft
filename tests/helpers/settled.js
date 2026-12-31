// An editor fits its slide to the room after the first paint: a test that presses at a measured point waits for that,
// or it presses where something was about to move from (slideStage.js's pressableOn waits for what is there too).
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
