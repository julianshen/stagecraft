import { collectFontQueries, createFontAvailability } from '../text/fontReadiness.js';
import { resolveTextFamily } from '../vendor/officeview/drawing/text-layout.ts';
import { canvasFont } from '../canvas/paint.js';
import { layoutCanonicalTextBody } from './paint.js';
import { FONT_SANS } from '@stagecraft/core/lib/elements.js';

/** Resolve the face the canonical canvas text painter uses for one run. */
export function resolveCanonicalTextFamily(run, theme) {
  return canvasFont(resolveTextFamily(run, theme));
}

/** Unique font stacks used by the canonical painter's laid-out text body. */
export function canonicalTextBodyFontFamilies(ctx, body, width, height, theme) {
  if (!ctx || !body || !Number.isFinite(width) || !Number.isFinite(height)) return [];
  const layout = layoutCanonicalTextBody(ctx, body, width, height, theme);
  const families = new Set();
  for (const line of layout.lines) for (const segment of line.segments) {
    if (segment.style?.fontFamily) families.add(canvasFont(segment.style.fontFamily));
  }
  if (!families.size) {
    for (const paragraph of body.paragraphs ?? []) for (const run of paragraph.runs ?? []) {
      if ((run.text ?? '') === '') families.add(resolveCanonicalTextFamily({ ...run, text: 'A' }, theme));
    }
  }
  return [...families];
}

/** Resolve a local inline draft's family from the painter's script segmentation. */
export function canonicalInlineTextFontFamily(ctx, body, width, height, theme, paragraphIndex, runIndex, draft) {
  const paragraph = body?.paragraphs?.[paragraphIndex];
  const sourceRun = paragraph?.runs?.[runIndex];
  if (!ctx || !sourceRun) return null;
  const draftBody = {
    ...body,
    paragraphs: body.paragraphs.map((item, index) => index !== paragraphIndex ? item : {
      ...item,
      runs: item.runs.map((run, indexInParagraph) => indexInParagraph === runIndex ? { ...run, text: draft } : run),
    }),
  };
  const families = canonicalTextBodyFontFamilies(ctx, draftBody, width, height, theme);
  if (families.length <= 1) return families[0] ?? null;

  const primaryFamily = stack => stack?.match(/^"(?:[^"\\]|\\.)*"/)?.[0] ?? stack?.split(',')[0]?.trim();
  const slots = [
    { ...sourceRun, text: 'A' },
    { ...sourceRun, text: '漢' },
    { ...sourceRun, text: 'ع' },
  ];
  const orderedFaces = [...new Set(slots.map(run => primaryFamily(resolveCanonicalTextFamily(run, theme))).filter(Boolean))];
  return [...orderedFaces, FONT_SANS].join(', ');
}

export async function waitForCanonicalFonts(scene, { fonts = globalThis.document?.fonts, timeoutMs = 2000, fontAvailability, canvas } = {}) {
  const bodies = (scene?.nodes ?? []).flatMap(node => node.paint?.text ? [{
    body: node.paint.text.body ?? node.paint.text,
    theme: node.paint.text.theme,
    native: node.paint.native === true,
  }] : []);
  const queries = [];
  const seen = new Set();
  for (const native of [true, false]) {
    for (const [shorthand, chars] of collectFontQueries(bodies.filter(body => body.native === native))) {
      const text = [...chars].join('');
      const key = JSON.stringify([native, shorthand]);
      if (!seen.has(key)) {
        seen.add(key);
        queries.push({ shorthand, text, native });
      }
    }
  }
  if (!queries.length) return { status: 'ready' };
  if (typeof fonts?.check !== 'function' || typeof fonts?.load !== 'function') return { status: 'skipped', reason: 'fonts-unavailable' };
  let timer;
  let createdAvailability = null;
  try {
    const nativeQueries = queries.filter(query => query.native);
    const availability = nativeQueries.length
      ? fontAvailability ?? (createdAvailability = createFontAvailability({ fonts, canvas: canvas ?? globalThis.document?.createElement?.('canvas') }))
      : null;
    const missing = queries.filter(query => availability && query.native
      ? !availability.isAvailable(query.shorthand, query.text)
      : !fonts.check(query.shorthand, query.text));
    const loads = missing.map(query => Promise.resolve().then(() => fonts.load(query.shorthand, query.text)));
    const timeout = await Promise.race([
      Promise.allSettled(loads).then(() => false),
      new Promise(resolve => { timer = setTimeout(() => resolve(true), timeoutMs); }),
    ]);
    availability?.invalidate?.();
    const ready = queries.every(query => availability && query.native
      ? availability.isAvailable(query.shorthand, query.text)
      : fonts.check(query.shorthand, query.text));
    return ready ? { status: 'ready' } : { status: 'skipped', reason: timeout ? 'fonts-timeout' : 'fonts-unavailable' };
  } catch {
    return { status: 'failed', reason: 'error', message: 'Canvas font readiness failed.' };
  } finally {
    clearTimeout(timer);
    createdAvailability?.dispose?.();
  }
}
