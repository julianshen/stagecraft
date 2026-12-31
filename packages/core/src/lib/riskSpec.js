// The risk severities and their colours: a traffic-light ramp, red (high) / amber (med) / green (low), the
// universally-read risk-matrix convention. In hex (no '#'), of oklch(0.55 0.2 25), oklch(0.65 0.15 75) and
// oklch(0.62 0.15 150). `fallback` colours an unknown severity.

export const SEVERITIES = Object.freeze(['high', 'med', 'low']);

export const SEVERITY_HEX = Object.freeze({
  high: 'CC272E',
  med: 'C37F00',
  low: '2E9E52',
  fallback: 'AAAAAA',
});
