// A text box's formatted text (core lib/richText.js) as DrawingML paragraphs. The importer reads them back in
// pptxImport.js.
import { textParagraphs } from '@stagecraft/core/lib/richText.js';
import { INK as DEFAULT_INK, SINGLE_LINE, lineSpacingOf, opacityOf } from '@stagecraft/core/lib/elements.js';
import { alphaOf, pptxHex } from '@stagecraft/core/lib/color.js';
import { kids, node, writable, A } from './ooxml.js';
import { PT, EMU } from './units.js';

const ALGN = { left: 'l', center: 'ctr', right: 'r' };
const BASELINE = { super: 30000, sub: -25000 }; // PowerPoint's own
// PowerPoint refuses a file with a length past the format's limits: a type size of 1–4000 pt, tracking of 4000 pt either
// way, a space of 1584 pt or 132 lines, a margin of 56 in.
const within = (v, min, max) => Math.max(min, Math.min(max, v));
const hundredths = (px, min, max) => within(Math.round(PT(px) * 100), min, max);
const margin = (px) => within(EMU(px), 0, 51206400);

/** Writes a formatted text element's paragraphs in place of a text body's own. */
export function writeParagraphs(doc, txBody, el) {
  const a = (tag, attrs, children) => node(doc, A, `a:${tag}`, attrs, children);
  const { paragraphs, ...box } = el;
  const opacity = opacityOf(el);
  const color = (css) => {
    const alpha = opacity * alphaOf(css);
    return a('srgbClr', { val: pptxHex(css) }, [alpha < 1 && a('alpha', { val: Math.round(alpha * 100000) })]);
  };
  const runProps = (tag, run) => {
    const { bold, italic, underline, strike, baseline, letterSpacing, highlight, fontSize = 48, fontFamily } = { ...box, ...run };
    const typeface = writable(fontFamily || '') || 'Inter';
    return a(tag, {
      lang: 'en-US', sz: hundredths(fontSize, 100, 400000), b: bold ? 1 : null, i: italic ? 1 : null, u: underline ? 'sng' : null,
      strike: strike ? 'sngStrike' : null, baseline: BASELINE[baseline],
      // Kerning would take back part of the spacing.
      ...(letterSpacing && { spc: hundredths(letterSpacing, -400000, 400000), kern: 0 }), dirty: 0,
    }, [
      a('solidFill', {}, [color(run.color || box.color || DEFAULT_INK)]),
      highlight && a('highlight', {}, [color(highlight)]),
      ...['latin', 'ea', 'cs'].map((script) => a(script, { typeface })),
    ]);
  };
  const space = (tag, px) => px > 0 && a(tag, {}, [a('spcPts', { val: hundredths(px, 0, 158400) })]);
  const bullet = ({ kind, char = '', scheme = 'arabicPeriod', startAt }) => {
    if (kind === 'none') return a('buNone');
    return kind === 'char' ? a('buChar', { char: writable(char) || '•' }) : a('buAutoNum', { type: scheme, startAt });
  };

  const written = textParagraphs(el).map((drawn, i) => {
    const { runs, level, bullet: own } = paragraphs[i];
    const empty = runs.every((r) => !r.text);
    return a('p', {}, [
      a('pPr', { algn: ALGN[drawn.align] ?? 'l', lvl: level || null, marL: margin(drawn.left), indent: -margin(drawn.hanging) }, [
        a('lnSpc', {}, [a('spcPct', { val: within(Math.round((lineSpacingOf(drawn) / SINGLE_LINE) * 100000), 0, 13200000) })]),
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
