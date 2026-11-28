import { canvasFont } from '../canvas/paint.js';
import { it, expect } from 'vitest';
import { measureShrinkFits, SHRINK_FIT_POLICY, nativeShrinkDisplayBody, scaledTextBody } from './measureShrinkFits.js';
import { canonicalTextBody } from './canonicalTextBody.js';
import { layoutTextBody } from '../vendor/officeview/drawing/text-layout.ts';
import { createTextBodyMeasurer } from '../vendor/officeview/drawing/text-paint.ts';
const pt = n => n * 12700;
const make = (text = 'This is a long paragraph that should shrink to fit its small frame. '.repeat(4)) => ({ id: 'box', type: 'text', geometry: { width: pt(210), height: pt(75) }, bodyLayout: { autofit: 'shrink', insets: { left: pt(12), right: pt(9), top: pt(6), bottom: pt(3) } }, text: { paragraphs: [{ runs: [{ text, style: { typeface: 'Arial', sz: '1800' } }] }] } });
const doc = o => ({ slides: [{ objects: [o] }] });
it('chooses the first fitting explicit candidate using the same adapter and real canvas layout', async () => {
  await document.fonts.ready;
  const o = make(), input = doc(o), original = structuredClone(input);
  const result = measureShrinkFits(input, { fonts: document.fonts }).fit;
  expect(result.size).toBe(1);
  const a = canonicalTextBody(o), measure = createTextBodyMeasurer(document.createElement('canvas').getContext('2d'), canvasFont);
  const candidates = SHRINK_FIT_POLICY.fontScales.flatMap(fontScale => SHRINK_FIT_POLICY.lineReductions.map(lnSpcReduction => ({ fontScale, lnSpcReduction })));
  const chosen = candidates.findIndex(c => JSON.stringify(c) === JSON.stringify(result.get('box')));
  expect(chosen).toBeGreaterThan(0);
  for (const [i, candidate] of candidates.entries()) {
    const body = nativeShrinkDisplayBody(a.body, candidate);
    if (!body) continue;
    expect(body.autofit).toBeUndefined();
    const height = layoutTextBody(body, a.width, a.height, measure).height;
    if (i < chosen) expect(height).toBeGreaterThan(a.availableHeight * .97);
    if (i === chosen) { expect(height).toBeLessThanOrEqual(a.availableHeight * .97); break; }
  }
  expect(input).toEqual(original);
});

it('keeps fractional sizes at 100% and snaps only below 100%', () => {
  const body = canonicalTextBody(make('M')).body;
  body.paragraphs[0].runs[0].fontSizePt = 10.5;
  body.paragraphs[0].endProperties.fontSizePt = 10.5;
  const fullScale = nativeShrinkDisplayBody(body, { fontScale: 100000, lnSpcReduction: 0 });
  const belowFullScale = nativeShrinkDisplayBody(body, { fontScale: 90000, lnSpcReduction: 0 });
  expect(fullScale.paragraphs[0].runs[0].fontSizePt).toBe(10.5);
  expect(fullScale.paragraphs[0].endProperties.fontSizePt).toBe(10.5);
  expect(belowFullScale.paragraphs[0].runs[0].fontSizePt).toBe(9);
  expect(belowFullScale.paragraphs[0].endProperties.fontSizePt).toBe(9);
});

it('keeps an already-fitting fractional run unsnapped in the export model at 100%', async () => {
  await document.fonts.ready;
  const object = make('M');
  object.text.paragraphs[0].runs[0].style.sz = '1050';
  const result = measureShrinkFits(doc(object), { fonts: document.fonts });
  expect(result).toMatchObject({ status: 'skipped', reason: 'already-fits', count: 0 });
  expect(result.fit.size).toBe(0);
  const adapted = canonicalTextBody(object);
  const displayed = nativeShrinkDisplayBody(adapted.body, { fontScale: 100000, lnSpcReduction: 0 });
  expect(displayed.paragraphs[0].runs[0].fontSizePt).toBe(10.5);
  const measure = createTextBodyMeasurer(document.createElement('canvas').getContext('2d'), canvasFont);
  expect(layoutTextBody(displayed, adapted.width, adapted.height, measure).height).toBeLessThanOrEqual(adapted.availableHeight);
});

it.each([
  ['line spacing kind', body => { body.paragraphs[0].lineSpacing = { kind: 'points', value: 18 }; }],
  ['space before', body => { body.paragraphs[0].spaceBefore = { value: 1 }; }],
  ['space after', body => { body.paragraphs[0].spaceAfter = { value: 1 }; }],
])('refuses native display metrics with unsupported %s', (_name, mutate) => {
  const body = canonicalTextBody(make()).body;
  mutate(body);
  expect(nativeShrinkDisplayBody(body, { fontScale: 90000, lnSpcReduction: 0 })).toBeNull();
});
it('does not export a fit when paragraph metrics are outside the native display model', async () => {
  await document.fonts.ready;
  const object = make();
  object.text.paragraphs[0].style = { spaceBefore: 1 };
  expect(measureShrinkFits(doc(object), { fonts: document.fonts })).toMatchObject({
    status: 'skipped', reason: 'unsupported-metrics', count: 0,
  });
});
it('returns no entry for already-fitting and empty text, and checks only the required fonts while unrelated fonts load', () => {
  expect(measureShrinkFits(doc(make('Short')), { fonts: document.fonts }).fit.size).toBe(0);
  expect(measureShrinkFits(doc(make('')), { fonts: document.fonts }).fit.size).toBe(0);
  expect(measureShrinkFits(doc(make()), { fonts: { status: 'loading', check: () => true } }).fit.size).toBe(1);
  expect(measureShrinkFits(doc(make()), { fonts: { status: 'loaded', check: () => false } }).fit.size).toBe(0);
});
it('measures multi-run text, respects insets and treats nowrap as height-only', () => {
  const o = make();
  o.text.paragraphs[0].runs.push({ text: 'More text', style: { typeface: 'Arial', sz: '2400', b: '1', i: '1' } });
  expect(measureShrinkFits(doc(o), { fonts: document.fonts }).fit.has('box')).toBe(true);
  o.bodyLayout.wrap = 'none';
  expect(measureShrinkFits(doc(o), { fonts: document.fonts }).fit.size).toBe(0);
  o.bodyLayout.insets.bottom = pt(57);
  expect(measureShrinkFits(doc(o), { fonts: document.fonts }).fit.has('box')).toBe(true);
});
it('emits the floor when nothing fits and skips resize or unsupported metrics', () => {
  const o = make('A\n'.repeat(500));
  expect(measureShrinkFits(doc(o), { fonts: document.fonts }).fit.get('box')).toEqual({ fontScale: SHRINK_FIT_POLICY.fontScales.at(-1), lnSpcReduction: SHRINK_FIT_POLICY.lineReductions.at(-1) });
  o.bodyLayout.autofit = 'resize'; expect(measureShrinkFits(doc(o), { fonts: document.fonts }).fit.size).toBe(0);
  o.bodyLayout.autofit = 'shrink'; delete o.text.paragraphs[0].runs[0].style.typeface;
  expect(measureShrinkFits(doc(o), { fonts: document.fonts }).fit.size).toBe(0);
});
it('measures inherited theme fonts and tokens without mutating them', () => {
  const o = make(); delete o.text.paragraphs[0].runs[0].style.typeface;
  const d = doc(o); d.slides[0].layoutId = 'l'; d.layouts = [{ id: 'l', masterId: 'm' }]; d.masters = [{ id: 'm', themeId: 't' }]; d.themes = [{ id: 't', extensions: { pptxFontScheme: { minor: { latin: 'Arial', supplemental: {} } } } }];
  expect(measureShrinkFits(d, { fonts: document.fonts }).fit.has('box')).toBe(true);
  o.text.paragraphs[0].runs[0].style.typeface = '+mn-lt';
  expect(measureShrinkFits(d, { fonts: document.fonts }).fit.has('box')).toBe(true);
  expect(o.text.paragraphs[0].runs[0].style.typeface).toBe('+mn-lt');
});
it('measures with the requested font rather than a doubly quoted fallback', () => {
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
  measureShrinkFits(doc(make()), { fonts: document.fonts, canvas }).fit;
  expect(ctx.font).toContain('Arial');
  expect(ctx.font).not.toContain('\\"Arial\\"');
});
it('normalizes readiness and canvas availability failures without changing the document', () => {
  const d = doc(make());
  expect(measureShrinkFits(d, { fonts: {}, canvas: {} }).fit.size).toBe(0);
  expect(measureShrinkFits(d, { fonts: document.fonts, canvas: { getContext: () => null } }).fit.size).toBe(0);
  expect(measureShrinkFits({ ...d, extensions: { sourceFormat: 'odp' } }, { fonts: document.fonts }).fit.size).toBe(0);
});
it('uses the PR4 text, frame and inherited minor font for a non-empty fit', () => {
  const o = make('Long text sample with several words for wrapping. Second sentence with enough text to exceed a short frame.');
  delete o.text.paragraphs[0].runs[0].style.typeface;
  const d = doc(o); d.slides[0].layoutId='l';d.layouts=[{id:'l',masterId:'m'}];d.masters=[{id:'m',themeId:'t'}];d.themes=[{id:'t',extensions:{pptxFontScheme:{minor:{latin:'Calibri',supplemental:{}}}}}];
  const fit=measureShrinkFits(d,{fonts:document.fonts}).fit.get('box');
  expect(SHRINK_FIT_POLICY.fontScales).toContain(fit.fontScale);
  expect(fit.fontScale).toBeLessThan(100000);
});
it('keeps export shrink measurement fractional by default', () => {
  const body = canonicalTextBody(make()).body;
  const scaled = scaledTextBody(body, { fontScale: 62500, lnSpcReduction: 0 });
  expect(scaled.paragraphs[0].runs[0].fontSizePt).toBeCloseTo(11.25, 12);
  expect(scaled.paragraphs[0].endProperties.fontSizePt).toBeCloseTo(11.25, 12);
});

it('snaps native shrink faces to the nearest whole point, including ties and end properties', () => {
  for (const [size, fontScale, expected] of [[28, 85000, 24], [28, 62500, 18], [18, 75000, 14], [18, 85000, 15], [45, 70000, 32], [85, 70000, 60]]) {
    const body = canonicalTextBody(make()).body;
    body.paragraphs[0].runs[0].fontSizePt = size;
    body.paragraphs[0].endProperties.fontSizePt = size;
    const scaled = scaledTextBody(body, { fontScale, lnSpcReduction: 0 }, { snapFontSize: true });
    expect(scaled.paragraphs[0].runs[0].fontSizePt).toBe(expected);
    expect(scaled.paragraphs[0].endProperties.fontSizePt).toBe(expected);
  }
});

it('floors snapped native sizes at one point and offers subtractive reduction without changing the export default', () => {
  const body = canonicalTextBody(make()).body;
  body.paragraphs[0].runs[0].fontSizePt = 8;
  body.paragraphs[0].endProperties.fontSizePt = 8;
  const fontFloor = scaledTextBody(body, { fontScale: 6000, lnSpcReduction: 0 }, {
    snapFontSize: true, minimumSnappedFontSizePt: 1,
  });
  const exportFont = scaledTextBody(body, { fontScale: 6000, lnSpcReduction: 0 });
  expect(fontFloor.paragraphs[0].runs[0].fontSizePt).toBe(1);
  expect(fontFloor.paragraphs[0].endProperties.fontSizePt).toBe(1);
  expect(exportFont.paragraphs[0].runs[0].fontSizePt).toBeCloseTo(0.48, 12);

  body.paragraphs[0].lineSpacing = { kind: 'percent', value: 1.5 };
  const exportModel = scaledTextBody(body, { fontScale: 62500, lnSpcReduction: 20000 });
  const nativeDisplay = scaledTextBody(body, { fontScale: 62500, lnSpcReduction: 20000 }, {
    lineSpacingReduction: 'subtractive',
  });
  expect(exportModel.paragraphs[0].lineSpacing.value).toBeCloseTo(1.2, 12);
  expect(nativeDisplay.paragraphs[0].lineSpacing.value).toBeCloseTo(1.3, 12);
});

it('rejects unsupported native line-spacing reduction modes', () => {
  const body = canonicalTextBody(make()).body;
  expect(() => scaledTextBody(body, { fontScale: 62500, lnSpcReduction: 20000 }, {
    lineSpacingReduction: 'additive',
  })).toThrow(/lineSpacingReduction/);
});

it('scales point spacing and font sizes while preserving the authored insets and indents', () => {
  const o = make(); o.text.paragraphs[0].style = { spaceBefore: 10, spaceAfter: 20, lineSpacing: 150, indentStart: pt(5) };
  const body = canonicalTextBody(o).body, scaled = scaledTextBody(body, { fontScale: 50000, lnSpcReduction: 20000 });
  expect(scaled.paragraphs[0]).toMatchObject({ runs: [{ fontSizePt: 9 }], spaceBefore: { value: 5 }, spaceAfter: { value: 10 }, marginLeftEmu: pt(5) });
  expect(scaled.paragraphs[0].lineSpacing.value).toBeCloseTo(1.2);
  expect(scaled.insetLeftEmu).toBe(pt(12)); expect(body.paragraphs[0].runs[0].fontSizePt).toBe(18);
});
it('treats a rejected font query as unavailable metrics', () => {
  expect(measureShrinkFits(doc(make()), { fonts: { status: 'loaded', check: () => { throw new DOMException('Invalid font', 'SyntaxError'); } } }).fit.size).toBe(0);
});
it('skips authored ellipse text before it has native eligibility metadata', () => {
  const ellipse = { ...make(), type: 'shape', shape: 'ellipse' };
  expect(measureShrinkFits(doc(ellipse), { fonts: document.fonts }).fit.size).toBe(0);
  expect(measureShrinkFits(doc({ ...ellipse, shape: 'rect' }), { fonts: document.fonts }).fit.has('box')).toBe(true);
});

it('skips untouched native shrink boxes and measures only native text edits', () => {
  const object = make();
  object.source = { format: 'pptx', part: 'ppt/slides/slide1.xml', path: [0] };
  const input = doc(object), baseline = structuredClone(input);
  const unchanged = measureShrinkFits(input, { fonts: document.fonts, baseline });
  expect(unchanged).toMatchObject({ status: 'skipped', reason: 'unchanged-native', count: 0, reasons: { 'unchanged-native': 1 } });
  expect(unchanged.fit.size).toBe(0);
  object.text.paragraphs[0].runs[0].text += ' Edited';
  const changed = measureShrinkFits(input, { fonts: document.fonts, baseline });
  expect(changed.status).toBe('measured');
  expect(changed.fit.has('box')).toBe(true);
});

it('reports empty result reasons for valid, absent, empty and unsupported text',()=>{
  expect(measureShrinkFits(doc(make('Short')),{fonts:document.fonts})).toMatchObject({status:'skipped',reason:'already-fits',count:0});
  expect(measureShrinkFits(doc({...make(),bodyLayout:{autofit:'none'}}),{fonts:document.fonts})).toMatchObject({status:'skipped',reason:'no-shrink',count:0});
  expect(measureShrinkFits(doc(make('')),{fonts:document.fonts})).toMatchObject({status:'skipped',reason:'empty-text',count:0});
  expect(measureShrinkFits(doc({...make(),type:'shape',shape:'ellipse'}),{fonts:document.fonts})).toMatchObject({status:'skipped',reason:'unsupported-metrics',count:0});
});

it('skips out-of-window candidates and measures with the first fitting in-window candidate', async () => {
  await document.fonts.ready;
  const object = make('A long line that needs its line spacing reduced. '.repeat(7));
  object.text.paragraphs[0].style = { lineSpacing: 120 };
  // The old multiplicative search chooses 32.5% / 20%. PowerPoint's subtractive
  // display makes that candidate 100%, outside this non-default source window.
  object.geometry.height = 59 * 9525;
  const result = measureShrinkFits(doc(object), { fonts: document.fonts });
  expect(result.status).toBe('measured');
  const fit = result.fit.get('box');
  expect(fit).not.toEqual({ fontScale: 32500, lnSpcReduction: 20000 });
  const canonical = canonicalTextBody(object).body;
  const displayed = nativeShrinkDisplayBody(canonical, fit);
  expect(displayed).not.toBeNull();
  const measure = createTextBodyMeasurer(document.createElement('canvas').getContext('2d'), canvasFont);
  const chosen = SHRINK_FIT_POLICY.fontScales.flatMap(fontScale => SHRINK_FIT_POLICY.lineReductions.map(lnSpcReduction => ({ fontScale, lnSpcReduction })))
    .findIndex(candidate => JSON.stringify(candidate) === JSON.stringify(fit));
  const adapted = canonicalTextBody(object);
  for (const [index, candidate] of SHRINK_FIT_POLICY.fontScales.flatMap(fontScale => SHRINK_FIT_POLICY.lineReductions.map(lnSpcReduction => ({ fontScale, lnSpcReduction }))).entries()) {
    if (index >= chosen) break;
    const earlierDisplay = nativeShrinkDisplayBody(adapted.body, candidate);
    if (!earlierDisplay) continue;
    expect(layoutTextBody(earlierDisplay, adapted.width, adapted.height, measure).height).toBeGreaterThan(adapted.availableHeight * .97);
  }
  // The chosen 120% source with no reduction stays inside the supported window.
  expect(displayed.paragraphs[0].lineSpacing.value).toBeGreaterThan(1.099);
  expect(displayed.paragraphs[0].lineSpacing.value).toBeLessThan(1.501);
  expect(layoutTextBody(displayed, adapted.width, adapted.height, measure).height).toBeLessThanOrEqual(adapted.availableHeight * .97);
});

it('reports unsupported metrics when every candidate is outside the spacing window', async () => {
  await document.fonts.ready;
  const object = make('Text with an unsupported source spacing. '.repeat(7));
  object.text.paragraphs[0].style = { lineSpacing: 60 };
  expect(measureShrinkFits(doc(object), { fonts: document.fonts })).toMatchObject({
    status: 'skipped', reason: 'unsupported-metrics', count: 0,
  });
});
