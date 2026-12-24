export const RULER_MIN_LABEL_SPACING_PX = 48;
export const RULER_LABEL_FONT_SIZE_PX = 10;
export const RULER_GUTTER_PX = 32;
const NICE_STEPS = [1, 2, 5, 10];

export function chooseRulerMajorStep(scale) {
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const target = RULER_MIN_LABEL_SPACING_PX / safeScale;
  const magnitude = 10 ** Math.floor(Math.log10(target));
  const normalized = target / magnitude;
  return NICE_STEPS.find(step => step >= normalized) * magnitude;
}

/** Build slide-coordinate ticks; labels remain CSS-sized in the sticky ruler. */
export function buildRulerTicks(length, scale) {
  const extent = Number.isFinite(length) ? Math.max(0, length) : 0;
  const majorStep = chooseRulerMajorStep(scale);
  const minorStep = majorStep / 5;
  const divisions = 5;
  const count = Math.floor(extent / minorStep + 1e-9);
  const ticks = [];

  for (let index = 0; index <= count; index++) {
    const value = Number((index * minorStep).toFixed(6));
    const major = index % divisions === 0;
    ticks.push({
      value,
      major,
      label: major ? String(value) : null,
    });
  }

  const last = ticks.at(-1)?.value;
  if (last !== extent) {
    ticks.push({
      value: extent,
      major: false,
      label: null,
    });
  }
  return ticks;
}
