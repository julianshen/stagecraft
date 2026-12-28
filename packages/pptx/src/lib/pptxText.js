// A text box's formatted text (core lib/richText.js) as DrawingML paragraphs. The importer reads them back in
// pptxImport.js.
import { textParagraphs } from '@stagecraft/core/lib/richText.js';
import { INK as DEFAULT_INK, lineSpacingOf } from '@stagecraft/core/lib/elements.js';
import { pptxHex } from '@stagecraft/core/lib/color.js';
import { kids, node, A } from './ooxml.js';
import { PT, EMU } from './units.js';

const ALGN = { left: 'l', center: 'ctr', right: 'r' };
const BASELINE = { super: 30000, sub: -25000 }; // PowerPoint's own
const hundredths = (px) => Math.round(PT(px) * 100);
// XML 1.0 has no way to hold these, even escaped.
export const writable = (text) => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '');

/** Writes a formatted text element's paragraphs in place of a text body's own. */
export function writeParagraphs(doc, txBody, el) {
  const a = (tag, attrs, children) => node(doc, A, `a:${tag}`, attrs, children);
  const { paragraphs, ...box } = el;
  const alpha = Number.isFinite(el.opacity) && el.opacity < 100 ? Math.round(Math.max(0, el.opacity) * 1000) : null;
  const color = (hex) => a('srgbClr', { val: pptxHex(hex) }, [alpha != null && a('alpha', { val: alpha })]);
  const runProps = (tag, run) => {
    const { bold, italic, underline, strike, baseline, letterSpacing, highlight, fontSize = 48, fontFamily } = { ...box, ...run };
    const typeface = fontFamily || 'Inter';
    return a(tag, {
      lang: 'en-US', sz: hundredths(fontSize), b: bold ? 1 : null, i: italic ? 1 : null, u: underline ? 'sng' : null,
      strike: strike ? 'sngStrike' : null, baseline: BASELINE[baseline],
      // Kerning would take back part of the spacing.
      ...(letterSpacing && { spc: hundredths(letterSpacing), kern: 0 }), dirty: 0,
    }, [
      a('solidFill', {}, [color(run.color || box.color || DEFAULT_INK)]),
      highlight && a('highlight', {}, [color(highlight)]),
      ...['latin', 'ea', 'cs'].map((script) => a(script, { typeface })),
    ]);
  };
  const space = (tag, px) => px > 0 && a(tag, {}, [a('spcPts', { val: hundredths(px) })]);
  const bullet = ({ kind, char = '•', scheme = 'arabicPeriod', startAt }) => {
    if (kind === 'none') return a('buNone');
    return kind === 'char' ? a('buChar', { char }) : a('buAutoNum', { type: scheme, startAt });
  };

  const written = textParagraphs(el).map((drawn, i) => {
    const { runs, level, bullet: own } = paragraphs[i];
    const empty = runs.every((r) => !r.text);
    return a('p', {}, [
      a('pPr', { algn: ALGN[drawn.align] ?? 'l', lvl: level || null, marL: EMU(drawn.left), indent: EMU(-drawn.hanging) || 0 }, [
        a('lnSpc', {}, [a('spcPct', { val: Math.round((lineSpacingOf(drawn) / 1.2) * 100000) })]),
        space('spcBef', drawn.before), space('spcAft', drawn.after),
        // An empty paragraph said to have no bullet ends a numbered list, so one that says nothing has to stay silent.
        own ? bullet(own) : !empty && a('buNone'),
      ]),
      ...runs.flatMap((r) => writable(r.text).split(/\r\n|\r|\n/).flatMap((line, k) => [
        k > 0 && a('br', {}, [runProps('rPr', r)]),
        line && a('r', {}, [runProps('rPr', r), a('t', {}, [doc.createTextNode(line)])]),
      ])),
      runProps('endParaRPr', runs.at(-1)),
    ]);
  });
  for (const p of kids(txBody, 'p')) txBody.removeChild(p);
  for (const p of written) txBody.appendChild(p);
}
