export const RULER_MIN_LABEL_SPACING_PX = 48;
export const RULER_LABEL_FONT_SIZE_PX = 9;
export const RULER_GUTTER_PX = 32;
const NICE_STEPS = [1, 2, 5];

function niceCeiling(value) {
  const exponent = Math.floor(Math.log10(value));
  const magnitude = 10 ** exponent;
  const normalized = value / magnitude;
  const step = NICE_STEPS.find(candidate => candidate >= normalized);
  return (step ?? 1) * (step ? magnitude : magnitude * 10);
}

export function chooseRulerMajorStep(scale, minSpacingPx = RULER_MIN_LABEL_SPACING_PX) {
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const safeSpacing = Number.isFinite(minSpacingPx) && minSpacingPx > 0
    ? minSpacingPx
    : RULER_MIN_LABEL_SPACING_PX;
  return niceCeiling(safeSpacing / safeScale);
}

/** Build slide-coordinate ticks; labels remain CSS-sized after the track is scaled. */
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
    const major = Math.abs(extent / majorStep - Math.round(extent / majorStep)) < 1e-9;
    ticks.push({
      value: extent,
      major,
      label: major ? String(extent) : null,
    });
  }
  return ticks;
}
