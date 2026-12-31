// Formatted text (F-TXT-3) in and out of PowerPoint: runs, paragraphs and bullets, not the words alone.
import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import { importPptx } from './pptxImport.js';
import { writePptx } from '../index.js';
import { isValidElement } from '@stagecraft/core/lib/deckUtils.js';
import { buildPptx, slideXml, textBox, para, PX, DEFAULT_MASTER } from '../../../../tests/helpers/pptxFixture.js';

const run = (text, rPr = '', kids = '') => `<a:r><a:rPr${rPr}>${kids}</a:rPr><a:t>${text}</a:t></a:r>`;
const p = (runs, pPr = '') => `<a:p>${pPr}${runs}</a:p>`;
const fill = (hex) => `<a:solidFill><a:srgbClr val="${hex}"/></a:solidFill>`;
async function read(body, opts, options) {
  const { deck, warnings } = await importPptx(await buildPptx({ slides: [{ xml: slideXml(textBox(2, 0, 0, 800, 400, body, options)) }], ...opts }), { fileName: 'x.pptx' });
  const [el] = deck.slides[0].elements;
  expect(isValidElement(el)).toBe(true);
  return { el, warnings };
}

const BOX = { id: 't', type: 'text', x: 0, y: 0, w: 960, h: 400, fontSize: 48, color: '#112233', fontFamily: 'Inter', align: 'left', valign: 'top' };
const deckOf = (...elements) => ({ title: 'D', theme: 'indigo', sections: [{ id: 's', name: 'S', slides: ['a'] }], slides: [{ id: 'a', layout: 'blank', title: 'A', elements }] });
const rich = (paragraphs, extra) => ({ ...BOX, ...extra, content: paragraphs.map((q) => q.runs.map((r) => r.text).join('')).join('\n'), paragraphs });
const write = (...elements) => writePptx(deckOf(...elements));
async function xmlOf(...elements) {
  const zip = await JSZip.loadAsync(await write(...elements));
  return new DOMParser().parseFromString(await zip.file('ppt/slides/slide1.xml').async('string'), 'application/xml');
}
const all = (node, tag) => [...node.getElementsByTagName(tag)];
const paragraphsIn = async (...elements) => all(await xmlOf(...elements), 'a:p');

describe('importing formatted text', () => {
  it('keeps the runs that differ from the first one, which gives the box its style', async () => {
    const { el } = await read(p(run('Plain ', ' sz="2400"') + run('bold', ' sz="2400" b="1"') + run(' red', ' sz="1200" i="1" u="sng"', fill('FF0000') + '<a:latin typeface="Georgia"/>')));
    expect(el).toMatchObject({ content: 'Plain bold red', fontSize: 48 });
    expect(el.bold).toBeUndefined();
    expect(el.paragraphs).toEqual([{ runs: [
      { text: 'Plain ' }, { text: 'bold', bold: true },
      { text: ' red', fontSize: 24, italic: true, underline: true, color: '#FF0000', fontFamily: 'Georgia' },
    ] }]);
  });

  it('says so where a run lacks what the box has', async () => {
    const { el } = await read(p(run('All', ' b="1" spc="300"', '<a:latin typeface="Georgia"/>') + run(' not')));
    expect(el).toMatchObject({ bold: true, letterSpacing: 6, fontFamily: 'Georgia' });
    expect(el.paragraphs[0].runs[1]).toEqual({ text: ' not', bold: false, letterSpacing: 0, fontFamily: 'Inter' });
  });

  it('fades the whole box with its first run, and says so where the others are not as faint', async () => {
    const half = '<a:solidFill><a:srgbClr val="000000"><a:alpha val="50000"/></a:srgbClr></a:solidFill>';
    const mixed = await read(p(run('a', '', half) + run('b', '', fill('FF0000'))));
    expect(mixed.el.opacity).toBe(50);
    expect(mixed.warnings.join()).toMatch(/Text transparency was approximated/);
    const alike = await read(p(run('a', '', half) + run(' ', '', fill('FF0000')) + run('b', ' b="1"', half)));
    expect(alike.el.opacity).toBe(50);
    expect(alike.warnings.join()).not.toMatch(/transparency/); // a space shows nothing of it
    for (const [rPr, kids] of [[' u="sng"', ''], [' strike="sngStrike"', ''], ['', '<a:highlight><a:srgbClr val="FFFF00"/></a:highlight>']]) {
      const ruled = await read(p(run(' ', rPr, fill('FF0000') + kids) + run('a', '', half)));
      expect(ruled.el.opacity).toBe(50); // the first words' own
      expect(ruled.warnings.join(), rPr || kids).toMatch(/Text transparency was approximated/);
    }
  });

  it('reads strike, highlight, superscript and subscript', async () => {
    const { el } = await read(p(run('a') + run('b', ' strike="sngStrike"') + run('c', '', '<a:highlight><a:srgbClr val="FFFF00"/></a:highlight>') + run('2', ' baseline="30000"') + run('n', ' baseline="-25000"') + run('z', ' strike="noStrike" baseline="0"')));
    expect(el.paragraphs[0].runs).toEqual([
      { text: 'a' }, { text: 'b', strike: true }, { text: 'c', highlight: '#FFFF00' }, { text: '2', baseline: 'super' }, { text: 'n', baseline: 'sub' }, { text: 'z' },
    ]);
  });

  it('inherits a highlight, a strike and a superscript from the list style', async () => {
    const mark = (hex) => `<a:highlight><a:srgbClr val="${hex}"/></a:highlight>`;
    const { el } = await read(`<a:lstStyle><a:lvl1pPr><a:defRPr strike="sngStrike" baseline="30000">${mark('FFFF00')}</a:defRPr></a:lvl1pPr></a:lstStyle>`
      + p(run('a') + run('b', '', mark('00FF00'))));
    expect(el.paragraphs[0].runs).toEqual([
      { text: 'a', strike: true, baseline: 'super', highlight: '#FFFF00' }, { text: 'b', strike: true, baseline: 'super', highlight: '#00FF00' },
    ]);
  });

  it('stays plain where its runs and paragraphs are all alike', async () => {
    const { el } = await read(p(run('One ', ' lang="en-US" b="1"') + run('word', ' lang="de-DE" b="1"'), '<a:pPr marL="0" indent="0"><a:spcBef><a:spcPts val="1000"/></a:spcBef><a:buNone/></a:pPr>'));
    expect(el).toMatchObject({ content: 'One word', bold: true });
    expect(el).not.toHaveProperty('paragraphs');
  });

  it('keeps bullets and numbers as what they are, with their level, indent and hanging', async () => {
    const at = (marL, indent, bu, lvl = 0) => `<a:pPr lvl="${lvl}" marL="${marL * PX}" indent="${indent * PX}">${bu}</a:pPr>`;
    const { el } = await read(p(run('Top'), at(50, -50, '<a:buChar char="–"/>'))
      + p(run('In'), at(100, -40, '<a:buAutoNum type="romanLcParenR" startAt="3"/>', 1))
      + p(run('Text'), at(30, 0, '<a:buNone/>')));
    expect(el.content).toBe('Top\nIn\nText');
    expect(el.paragraphs).toEqual([
      { bullet: { kind: 'char', char: '–' }, indent: 50, hanging: 50, runs: [{ text: 'Top' }] },
      { level: 1, bullet: { kind: 'number', scheme: 'romanLcParenR', startAt: 3 }, indent: 100, hanging: 40, runs: [{ text: 'In' }] },
      { indent: 30, runs: [{ text: 'Text' }] },
    ]);
  });

  it('reads a bullet of a symbol font as the character it looks like', async () => {
    const bu = (font, char) => p(run('A'), `<a:pPr>${font && `<a:buFont typeface="${font}"/>`}<a:buChar char="${char}"/></a:pPr>`);
    const { el } = await read(bu('Wingdings', '§') + bu('Wingdings', 'ü') + bu('Symbol', '\uf0b7') + bu('Wingdings', '!') + bu('Arial', '§') + bu('', '\uf0b7'));
    expect(el.paragraphs.map((q) => q.bullet.char)).toEqual(['▪', '✓', '•', '•', '§', '•']);
  });

  it('takes a number scheme it does not know, or a start out of range, as 1.', async () => {
    const { el } = await read(p(run('A'), '<a:pPr><a:buAutoNum type="thaiAlphaPeriod" startAt="0"/></a:pPr>'));
    expect(el.paragraphs[0].bullet).toEqual({ kind: 'number', scheme: 'arabicPeriod' });
  });

  it('inherits bullets and indents from the master by level', async () => {
    const master = DEFAULT_MASTER.replace('<a:lvl2pPr>', `<a:lvl2pPr marL="${120 * PX}" indent="${-40 * PX}">`);
    const body = `<p:sp><p:nvSpPr><p:cNvPr id="3" name="B"/><p:cNvSpPr/><p:nvPr><p:ph idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/>${para('Top')}${para('Nested', { pPr: '<a:pPr lvl="1"/>' })}</p:txBody></p:sp>`;
    const { deck } = await importPptx(await buildPptx({ slides: [{ xml: slideXml(body) }], master }), { fileName: 'x.pptx' });
    expect(deck.slides[0].elements[0].paragraphs).toEqual([
      { bullet: { kind: 'char', char: '•' }, runs: [{ text: 'Top' }] },
      { level: 1, bullet: { kind: 'char', char: '–' }, indent: 120, hanging: 40, runs: [{ text: 'Nested', fontSize: 48, fontFamily: 'Inter' }] },
    ]);
  });

  it('reads a paragraph\'s own alignment, line spacing and space around it', async () => {
    const { el } = await read(p(run('A', ' sz="2000"'), '<a:pPr algn="ctr"><a:lnSpc><a:spcPct val="150000"/></a:lnSpc><a:spcAft><a:spcPts val="600"/></a:spcAft></a:pPr>')
      + p(run('B', ' sz="2000"'), '<a:pPr algn="r"><a:spcBef><a:spcPct val="50000"/></a:spcBef></a:pPr>'));
    expect(el).toMatchObject({ align: 'center', lineSpacing: 1.8 });
    expect(el.paragraphs).toEqual([
      { spaceAfter: 12, runs: [{ text: 'A' }] },
      { align: 'right', lineSpacing: 1.2, spaceBefore: 24, runs: [{ text: 'B' }] },
    ]);
  });

  it('keeps a line break inside its paragraph, and the size of a blank one', async () => {
    const { el } = await read(p(`<a:br/>${run('One')}<a:br/>${run('Two')}`, '<a:pPr><a:buChar char="•"/></a:pPr>') + '<a:p><a:endParaRPr sz="800"/></a:p>' + p(run('End')));
    expect(el.content).toBe('\nOne\nTwo\n\nEnd');
    expect(el.paragraphs).toEqual([
      { bullet: { kind: 'char', char: '•' }, runs: [{ text: '\nOne\nTwo' }] }, { runs: [{ text: '', fontSize: 16 }] }, { runs: [{ text: 'End' }] },
    ]);
  });

  it('keeps the size of a blank line made with line breaks', async () => {
    const br = (sz) => `<a:br><a:rPr sz="${sz}"/></a:br>`;
    const { el } = await read(p(run('A', ' sz="2400"') + br(800) + br(800) + run('B', ' sz="2400"')));
    expect(el.paragraphs).toEqual([{ runs: [{ text: 'A\n' }, { text: '\n', fontSize: 16 }, { text: 'B' }] }]);
    // Elsewhere a break has nothing to show for its own style.
    expect((await read(p(run('A', ' sz="2400"') + br(800) + run('B', ' sz="2400"')))).el.paragraphs).toBeUndefined();
  });

  it.each([
    ['a size past any number', p(run('a') + run('b', ' sz="1e309"'))],
    ['line spacing too small to keep', p(run('a')) + p(run('b'), '<a:pPr><a:lnSpc><a:spcPct val="1"/></a:lnSpc></a:pPr>')],
  ])('keeps a text with %s', async (_, body) => {
    expect((await read(body)).el.content.replace('\n', '')).toBe('ab');
  });

  it('scales every run by the box\'s autofit', async () => {
    const { el } = await read(p(run('A', ' sz="4000"') + run('b', ' sz="2000"')), {}, { bodyPr: '<a:bodyPr><a:normAutofit fontScale="50000"/></a:bodyPr>' });
    expect(el.fontSize).toBe(40);
    expect(el.paragraphs[0].runs[1].fontSize).toBe(20);
  });

  it('takes a malformed level as a whole one', async () => {
    const { el } = await read(p(run('A')) + p(run('B'), '<a:pPr lvl="1.5"/>') + p(run('C'), '<a:pPr lvl="40"/>'));
    expect(el.paragraphs.map((q) => q.level)).toEqual([undefined, 1, 8]);
  });

  it('says that a first-line indent was left out', async () => {
    const { warnings } = await read(p(run('A'), `<a:pPr indent="${40 * PX}"/>`));
    expect(warnings.join(' ')).toMatch(/first-line indents/i);
  });
});

describe('exporting formatted text', () => {
  it('writes each run in its own style, over the box\'s', async () => {
    const [q] = await paragraphsIn(rich([{ runs: [
      { text: 'One ' }, { text: 'bold', bold: true, fontSize: 24, color: '#FF0000', fontFamily: 'Georgia' },
      { text: 'x', italic: true, underline: true, strike: true, highlight: '#FFFF00', baseline: 'super', letterSpacing: 8 }, { text: 'y', baseline: 'sub' },
    ] }]));
    const runs = all(q, 'a:r'), props = runs.map((r) => all(r, 'a:rPr')[0]);
    expect(runs.map((r) => r.textContent)).toEqual(['One ', 'bold', 'x', 'y']);
    const attrs = (n) => Object.fromEntries([...n.attributes].filter((a) => a.name !== 'lang' && a.name !== 'dirty').map((a) => [a.name, a.value]));
    expect(props.map(attrs)).toEqual([
      { sz: '1800' }, { sz: '900', b: '1' },
      { sz: '1800', i: '1', u: 'sng', strike: 'sngStrike', baseline: '30000', spc: '300', kern: '0' }, { sz: '1800', baseline: '-25000' },
    ]);
    expect(props.map((n) => all(n, 'a:srgbClr')[0].getAttribute('val'))).toEqual(['112233', 'FF0000', '112233', '112233']);
    expect(props.map((n) => all(n, 'a:latin')[0].getAttribute('typeface'))).toEqual(['Inter', 'Georgia', 'Inter', 'Inter']);
    // The order PowerPoint asks for.
    expect([...props[2].children].map((n) => n.localName)).toEqual(['solidFill', 'highlight', 'latin', 'ea', 'cs']);
  });

  it('writes the paragraph\'s bullet, level, indents, spacing and alignment', async () => {
    const [a, b, c] = await paragraphsIn(rich([
      { bullet: { kind: 'char', char: '–' }, indent: 96, hanging: 48, align: 'right', lineSpacing: 1.8, runs: [{ text: 'A' }] },
      { level: 1, bullet: { kind: 'number', scheme: 'alphaLcParenR', startAt: 2 }, spaceBefore: 16, spaceAfter: 8, runs: [{ text: 'B' }] },
      { runs: [{ text: 'C' }] },
    ]));
    const [pa, pb, pc] = [a, b, c].map((q) => all(q, 'a:pPr')[0]);
    expect([pa.getAttribute('marL'), pa.getAttribute('indent'), pa.getAttribute('algn')]).toEqual(['457200', '-228600', 'r']);
    expect(all(pa, 'a:buChar')[0].getAttribute('char')).toBe('–');
    expect(all(pa, 'a:spcPct')[0].getAttribute('val')).toBe('150000');
    expect(pb.getAttribute('lvl')).toBe('1');
    expect(all(pb, 'a:buAutoNum')[0].getAttribute('type')).toBe('alphaLcParenR');
    expect(all(pb, 'a:buAutoNum')[0].getAttribute('startAt')).toBe('2');
    expect(all(pb, 'a:spcPts').map((n) => n.getAttribute('val'))).toEqual(['600', '300']);
    expect([...pb.children].map((n) => n.localName)).toEqual(['lnSpc', 'spcBef', 'spcAft', 'buAutoNum']);
    expect([pc.getAttribute('marL'), pc.getAttribute('indent')]).toEqual(['0', '0']);
    expect(all(pc, 'a:buNone')).toHaveLength(1);
  });

  it('fades every colour in it with the element', async () => {
    const doc = await xmlOf(rich([{ runs: [{ text: 'a', highlight: '#00FF00' }] }], { opacity: 40 }));
    expect(all(all(doc, 'a:r')[0], 'a:alpha').map((n) => n.getAttribute('val'))).toEqual(['40000', '40000']);
  });

  it('writes the transparency of the box\'s colour, for the runs without one of their own', async () => {
    const doc = await xmlOf(rich([{ runs: [{ text: 'a' }, { text: 'b', color: '#ff0000' }] }], { color: 'rgba(0, 0, 0, 0.5)', opacity: 40 }));
    expect(all(doc, 'a:r').map((r) => [all(r, 'a:srgbClr')[0].getAttribute('val'), all(r, 'a:alpha')[0].getAttribute('val')])).toEqual([['000000', '20000'], ['FF0000', '40000']]);
  });

  it('leaves the box around it, and plain text beside it, as they were', async () => {
    const doc = await xmlOf(rich([{ runs: [{ text: 'a', bold: true }] }]), { ...BOX, id: 'u', content: 'x\ny' });
    const [one, two] = all(doc, 'p:txBody');
    expect(all(one, 'a:bodyPr')[0].getAttribute('anchor')).toBe('t');
    expect([...one.children].map((n) => n.localName)).toEqual(['bodyPr', 'lstStyle', 'p']);
    expect(all(two, 'a:p')).toHaveLength(2);
  });

  it('leaves out characters that XML cannot hold', async () => {
    const text = 'a\u0001 & <b>';
    const qs = await paragraphsIn(rich([{ runs: [{ text, bold: true }] }]), { ...BOX, id: 'u', content: text });
    expect(qs.map((q) => q.textContent)).toEqual(['a & <b>', 'a & <b>']);
  });

  it('writes no attribute PowerPoint would refuse', async () => {
    const [q, r] = await paragraphsIn(rich([
      { bullet: { kind: 'char', char: '\u0001' }, indent: 1e9, hanging: 1e9, runs: [{ text: 'a', fontSize: 1, fontFamily: 'A\u0001b', letterSpacing: 1e6 }] },
      { spaceBefore: 1e6, runs: [{ text: 'b', fontSize: 1e5 }] },
    ]));
    const value = (n, tag, name) => all(n, tag)[0].getAttribute(name);
    expect([value(q, 'a:rPr', 'sz'), value(q, 'a:rPr', 'spc'), value(q, 'a:latin', 'typeface'), value(q, 'a:buChar', 'char')]).toEqual(['100', '400000', 'Ab', '•']);
    expect([value(q, 'a:pPr', 'marL'), value(q, 'a:pPr', 'indent')]).toEqual(['51206400', '-51206400']);
    expect([value(r, 'a:rPr', 'sz'), value(r, 'a:spcPts', 'val')]).toEqual(['400000', '158400']);
  });
});

describe('formatted text, out and back', () => {
  it('writes line spacing past any number as the most PowerPoint takes', async () => {
    const [first] = await paragraphsIn(rich([{ lineSpacing: 1e308, runs: [{ text: 'a', bold: true }] }]));
    expect(all(first, 'a:spcPct')[0].getAttribute('val')).toBe('13200000');
  });

  it('comes back as it was', async () => {
    const paragraphs = [
      { runs: [{ text: 'The box\'s own style' }] },
      { align: 'center', lineSpacing: 1.8, spaceAfter: 16, runs: [{ text: 'One ' }, { text: 'bold', bold: true }, { text: ' word\nand a line' }] },
      { bullet: { kind: 'number', scheme: 'arabicPeriod' }, indent: 80, hanging: 80, runs: [{ text: 'First' }] },
      { bullet: { kind: 'number', scheme: 'arabicPeriod' }, indent: 80, hanging: 80, runs: [{ text: 'Second' }] },
      { level: 1, bullet: { kind: 'char', char: '–' }, indent: 160, hanging: 40, runs: [{ text: 'Under it', fontSize: 32 }] },
      { runs: [{ text: '', fontSize: 16 }] },
      { bullet: { kind: 'number', scheme: 'romanUcParenBoth', startAt: 4 }, indent: 80, hanging: 80, spaceBefore: 8, runs: [{ text: 'H' }, { text: '2', baseline: 'sub' }, { text: 'O', color: '#CC0000', highlight: '#FFFF00' }] },
      { hanging: 40, indent: 40, runs: [{ text: 'End', strike: true, letterSpacing: 4 }] },
    ];
    const el = rich(paragraphs);
    const { deck } = await importPptx(await write(el), { fileName: 'x.pptx' });
    expect(deck.slides[0].elements[0]).toMatchObject({ content: el.content, paragraphs });
  });

  it('counts a numbered list on past a blank paragraph', async () => {
    const number = { bullet: { kind: 'number' } };
    const qs = await paragraphsIn(rich([{ ...number, runs: [{ text: 'a' }] }, { runs: [{ text: '' }] }, { bullet: { kind: 'none' }, runs: [{ text: '' }] }, { ...number, runs: [{ text: 'b' }] }]));
    expect(qs.map((q) => all(q, 'a:buNone').length)).toEqual([0, 0, 1, 0]);
  });
});
