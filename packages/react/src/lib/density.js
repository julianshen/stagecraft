/**
 * The density vocabulary, in one place.
 *
 * The stylesheet defines `compact` and `cozy`; everything else is the base scale, which is called `default`.
 * `comfortable` was the editor's prop default for a while and does not exist in CSS — it silently rendered the
 * base scale, so it is accepted as an alias for `default` and normalised here rather than left to chance.
 */
export const DENSITIES = ['default', 'compact', 'cozy'];

export function normalizeDensity(value) {
  if (value === 'comfortable') return 'default';
  return DENSITIES.includes(value) ? value : 'default';
}
