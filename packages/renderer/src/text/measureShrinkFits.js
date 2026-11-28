import { autofitHintEligibility } from '@stagecraft/core/lib/resizeGeometry.js';
import { canvasFont } from '../canvas/paint.js';
import { fontsReady, waitForBodyFonts } from './fontReadiness.js';
import { canonicalTextBody, themeForSlide } from './canonicalTextBody.js';
import { layoutTextBody } from '../vendor/officeview/drawing/text-layout.ts';
import { createTextBodyMeasurer } from '../vendor/officeview/drawing/text-paint.ts';

// PowerPoint Mac 16.115 samples reached a 25000 floor. Policy remains version-specific,
// not a claim that this search duplicates PowerPoint's layout algorithm.
export const SHRINK_FIT_POLICY = Object.freeze({
  fontScales: Object.freeze([100000, 92500, 85000, 77500, 70000, 62500, 55000, 47500, 40000, 32500, 25000]),
  lineReductions: Object.freeze([0, 10000, 20000]),
  heightMargin: 0.97,
});

const NATIVE_SHRINK_SCALING = Object.freeze({ snapFontSize: true, minimumSnappedFontSizePt: 1, lineSpacingReduction: 'subtractive' });
const NATIVE_UNSCALED_SHRINK_SCALING = Object.freeze({ snapFontSize: false, lineSpacingReduction: 'subtractive' });

function nativeShrinkLineSpacingSupported(value, sourceValue) {
  if (!Number.isFinite(value) || value <= 0) return false;
  if (sourceValue === undefined || sourceValue === 1) return true;
  const percent = Math.round(value * 100000);
  return percent === 80000 || (percent >= 110000 && percent <= 150000);
}

/**
 * The native PowerPoint shrink model shared by export search and canvas display: whole-point snap below 100% with a
 * 1 pt floor and subtractive lnSpcReduction. Returns null when any paragraph's effective spacing falls outside
 * the measured window (omitted/100% source: any positive value; otherwise exactly 80% or 110-150%), or when
 * point-based paragraph spacing is nonzero / line spacing is not percentage-based.
 */
export function nativeShrinkDisplayBody(body, fit) {
  if (!body || !Array.isArray(body.paragraphs) || body.paragraphs.some(paragraph =>
    (paragraph.lineSpacing && (paragraph.lineSpacing.kind !== 'percent' || !Number.isFinite(paragraph.lineSpacing.value)))
    || (paragraph.spaceBefore && paragraph.spaceBefore.value !== 0)
    || (paragraph.spaceAfter && paragraph.spaceAfter.value !== 0))) return null;
  const scaling = fit?.fontScale < 100000 ? NATIVE_SHRINK_SCALING : NATIVE_UNSCALED_SHRINK_SCALING;
  const scaled = scaledTextBody(body, fit, scaling);
  return scaled.paragraphs.every((paragraph, index) =>
    nativeShrinkLineSpacingSupported(paragraph.lineSpacing.value, body.paragraphs[index].lineSpacing?.value)) ? scaled : null;
}

/** Explicit candidate scaling; native display can opt into PowerPoint's whole-point floor and subtractive line reduction. Never enable officeview's additional automatic shrink pass. */
export function scaledTextBody(body, { fontScale, lnSpcReduction }, {
  snapFontSize = false, minimumSnappedFontSizePt = 0, lineSpacingReduction = 'multiplicative',
} = {}) {
  if (lineSpacingReduction !== 'multiplicative' && lineSpacingReduction !== 'subtractive') {
    throw new RangeError('Unsupported lineSpacingReduction mode.');
  }
  const scale = fontScale / 100000, reduction = lnSpcReduction / 100000;
  const snapDenominator = 100000 * 100; // fontScale × canonical font-size hundredths
  const scaledSize = size => {
    const value = size * scale;
    if (!snapFontSize) return value;
    const numerator = Math.round(size * 100) * fontScale;
    return Math.max(minimumSnappedFontSizePt, Math.floor((numerator * 2 + snapDenominator) / (2 * snapDenominator)));
  };
  const style = run => ({ ...run, fontSizePt: scaledSize(run.fontSizePt) });
  const reducedSpacing = base => (lineSpacingReduction === 'subtractive' ? base - reduction : base * (1 - reduction));
  return { ...body, paragraphs: body.paragraphs.map(p => ({ ...p, runs: p.runs.map(style), endProperties: style(p.endProperties),
    lineSpacing: { kind: 'percent', value: reducedSpacing(p.lineSpacing?.value ?? 1) },
    ...(p.spaceBefore ? { spaceBefore: { ...p.spaceBefore, value: p.spaceBefore.value * scale } } : {}),
    ...(p.spaceAfter ? { spaceAfter: { ...p.spaceAfter, value: p.spaceAfter.value * scale } } : {}),
  })) };
}
function hasNestedShrink(object) {
  const pending = [...(object.children ?? [])];
  while (pending.length) {
    const child = pending.pop();
    if (child.bodyLayout?.autofit === 'shrink') return true;
    for (const descendant of child.children ?? []) pending.push(descendant);
  }
  return false;
}
export function shrinkBodies(document, { baseline } = {}) {
  const bodies = [], reasons = {};
  const originals = new Map();
  const visit = objects => { for (const object of objects ?? []) { originals.set(object.id, object); visit(object.children); } };
  for (const owner of [...(baseline?.slides ?? []), ...(baseline?.layouts ?? []), ...(baseline?.masters ?? [])]) visit(owner.objects);
  const skip = reason => { reasons[reason] = (reasons[reason] ?? 0) + 1; };
  let reason = 'no-shrink', candidates = 0;
  for (const slide of document.slides ?? []) {
    const theme = themeForSlide(document, slide);
    for (const object of slide.objects ?? []) {
      if (hasNestedShrink(object)) reason = 'unsupported-metrics';
      if (object.bodyLayout?.autofit !== 'shrink') continue;
      candidates++;
      const eligibility = autofitHintEligibility(object, originals.get(object.id));
      if (eligibility) { reason = eligibility; skip(eligibility); continue; }
      const a = canonicalTextBody(object, theme);
      if (!a) { reason = 'unsupported-metrics'; skip(reason); }
      else if (a.body.paragraphs.some(p => p.runs.some(r => r.text.trim()))) bodies.push({ object, ...a });
      else { if (reason !== 'unsupported-metrics') reason = 'empty-text'; skip('empty-text'); }
    }
  }
  return { bodies, reason, candidates, reasons };
}

/** Load only the captured snapshot's measurable shrink fonts; failure is an optional-fit fallback. */
export async function waitForShrinkFonts(document, { fonts = globalThis.document?.fonts, timeoutMs = 2000, baseline } = {}) {
  if (!fonts?.load || !fonts?.check) return {status:'skipped',reason:'fonts-unavailable'};
  try {
    const {bodies,reason,reasons}=shrinkBodies(document,{baseline});
    if(!bodies.length)return {status:'skipped',reason,count:0,reasons};
    return await waitForBodyFonts(bodies,{fonts,timeoutMs});
  } catch { return {status:'failed',reason:'error',message:'Font readiness failed.'}; }
}

/** Synchronous browser measurement. Host must finish font loading before calling. */
export function measureShrinkFits(document, { fonts = globalThis.document?.fonts, canvas, baseline } = {}) {
  const skipped = (reason, candidates = 0, reasons = {}) => ({
    fit: new Map(), status: 'skipped', reason, count: 0,
    stats: { candidates, measured: 0, skipped: candidates, failed: 0 },
    reasons: Object.keys(reasons).length ? reasons : { [reason]: candidates },
  });
  try {
    const fits = new Map();
    if (document.extensions?.sourceFormat === 'odp') return skipped('not-pptx');
    if (typeof fonts?.check !== 'function') return skipped('fonts-unavailable');
    const { bodies, reason, candidates, reasons } = shrinkBodies(document, { baseline });
    if (!bodies.length) return skipped(reason, candidates, reasons);
    const ctx = (canvas ?? globalThis.document?.createElement('canvas'))?.getContext('2d');
    if (!ctx) {
      reasons['canvas-unavailable'] = (reasons['canvas-unavailable'] ?? 0) + bodies.length;
      return skipped('canvas-unavailable', candidates, reasons);
    }
    const measure = createTextBodyMeasurer(ctx, canvasFont), checked = new Set();
    let emptyReason = reason === 'unsupported-metrics' ? reason : 'already-fits';
    for (const a of bodies) {
      const { object, theme } = a;
      if (!fontsReady(a.body, theme, fonts, checked)) {
        reasons['fonts-unavailable'] = (reasons['fonts-unavailable'] ?? 0) + bodies.length;
        return skipped('fonts-unavailable', candidates, reasons);
      }
      const height = body => layoutTextBody(body, a.width, a.height, measure, theme).height;
      const initialHeight = height(a.body);
      if (initialHeight <= a.availableHeight) { reasons['already-fits'] = (reasons['already-fits'] ?? 0) + 1; continue; }
      let selected;
      search: for (const fontScale of SHRINK_FIT_POLICY.fontScales) for (const lnSpcReduction of SHRINK_FIT_POLICY.lineReductions) {
        const candidate = { fontScale, lnSpcReduction };
        const displayed = nativeShrinkDisplayBody(a.body, candidate);
        if (!displayed) continue;
        selected = candidate;
        // Stored attributes stay at the searched values; fit is judged on the native display layout
        // (PowerPoint applies the snap only below 100%).
        if (height(displayed) <= a.availableHeight * SHRINK_FIT_POLICY.heightMargin) break search;
      }
      if (!selected) {
        emptyReason = 'unsupported-metrics';
        reasons['unsupported-metrics'] = (reasons['unsupported-metrics'] ?? 0) + 1;
        continue;
      }
      fits.set(object.id, selected);
    }
    const stats = { candidates, measured: fits.size, skipped: candidates - fits.size, failed: 0 };
    return fits.size
      ? { fit: fits, status: 'measured', count: fits.size, stats, reasons }
      : skipped(emptyReason, candidates, reasons);
  } catch {
    return { fit: new Map(), status: 'failed', reason: 'error', message: 'Shrink measurement failed.', count: 0,
      stats: { candidates: 0, measured: 0, skipped: 0, failed: 0 }, reasons: {} };
  }
}
