import { describe, it, expect } from 'vitest';
import {
  isParagraphs, isRichText, toPlain, normalizeParagraphs, withParagraphs, setBoxStyle, textParagraphs, paragraphsOf, withTextEdits,
  insertText, deleteRange, splitParagraph, applyRunStyle, setParagraphProps, toggleBullets, shiftLevel, bulletLabels, retypeText, fieldParagraphs, positionAt, rangeStyle, styleRange, styleAll, styleOfAll
} from './richText.js';

const run = (text, style = {}) => ({ text, ...style });
const p = (runs, props = {}) => ({ ...props, runs: (Array.isArray(runs) ? runs : [runs]).map((r) => (typeof r === 'string' ? run(r) : r)) });
const at = (paragraph, offset) => ({ p: paragraph, o: offset });
const range = (p1, o1, p2, o2) => ({ start: at(p1, o1), end: at(p2, o2) });
const B = { bold: true };

describe('isParagraphs', () => {
  it('takes paragraphs of runs with any of the known properties', () => {
    expect(isParagraphs([p('a')])).toBe(true);
    expect(isParagraphs([
      p([run('a', { bold: true, italic: false, underline: true, strike: true, color: '#ff0000', highlight: '#ffff00', fontSize: 20, fontFamily: 'Georgia', letterSpacing: -1, baseline: 'super' })],
        { align: 'center', level: 2, bullet: { kind: 'char', char: '–' }, indent: 40, hanging: 20, spaceBefore: 0, spaceAfter: 12, lineSpacing: 1.5 }),
      p('b', { bullet: { kind: 'number', scheme: 'romanLcPeriod', startAt: 3 } }),
      p('c', { bullet: { kind: 'none' } }),
    ])).toBe(true);
  });

  it.each([
    ['not an array', 'text'],
    ['no paragraphs', []],
    ['a paragraph that is not an object', ['a']],
    ['a paragraph with no runs', [{ runs: [] }]],
    ['no runs field', [{}]],
    ['a run with no text', [{ runs: [{}] }]],
    ['a run that is a string', [{ runs: ['a'] }]],
    ['an unknown run property', [p(run('a', { blink: true }))]],
    ['an inherited name as a property', [p(run('a', { constructor: true }))]],
    ['a colour that is not a hex', [p(run('a', { color: 'red' }))]],
    ['a size of 0', [p(run('a', { fontSize: 0 }))]],
    ['an unknown baseline', [p(run('a', { baseline: 'top' }))]],
    ['an unknown paragraph property', [p('a', { tabs: 1 })]],
    ['a level past 8', [p('a', { level: 9 })]],
    ['a fraction of a level', [p('a', { level: 1.5 })]],
    ['an unknown alignment', [p('a', { align: 'justify' })]],
    ['a negative space', [p('a', { spaceBefore: -1 })]],
    ['an unknown bullet', [p('a', { bullet: { kind: 'picture' } })]],
    ['a bullet that is a string', [p('a', { bullet: '•' })]],
    ['an empty bullet character', [p('a', { bullet: { kind: 'char', char: '' } })]],
    ['an unknown number scheme', [p('a', { bullet: { kind: 'number', scheme: 'toString' } })]],
    ['a number that starts at 0', [p('a', { bullet: { kind: 'number', startAt: 0 } })]],
    ['an unknown bullet property', [p('a', { bullet: { kind: 'char', size: 2 } })]],
  ])('refuses %s', (_, value) => expect(isParagraphs(value)).toBe(false));
});

describe('isRichText', () => {
  it('is a text box with paragraphs that can be read', () => {
    expect(isRichText({ type: 'text', content: 'a', paragraphs: [p(run('a', B))] })).toBe(true);
    expect(isRichText({ type: 'text', content: 'a' })).toBe(false);
    expect(isRichText({ type: 'text', content: 'a', paragraphs: [{}] })).toBe(false);
    expect(isRichText({ type: 'rect', paragraphs: [p('a')] })).toBe(false);
    expect(isRichText(null)).toBe(false);
  });
});

describe('toPlain and normalizeParagraphs', () => {
  it('joins paragraphs with line breaks', () => expect(toPlain([p(['a', run('b', B)]), p(''), p('c')])).toBe('ab\n\nc'));

  it('merges neighbours of one style, whatever the order of their properties, and drops empty runs', () => {
    expect(normalizeParagraphs([p([run('a', { bold: true, italic: true }), run('b', { italic: true, bold: true }), run('', { color: '#ff0000' }), 'c'])]))
      .toEqual([p([run('ab', { bold: true, italic: true }), 'c'])]);
  });

  it('keeps one empty run, with its style, in an empty paragraph', () => {
    expect(normalizeParagraphs([p([run('', B), ''])])).toEqual([p(run('', B))]);
  });

  it('gives back the same array when nothing changes', () => {
    const value = [p(['a', run('b', B)]), p('')];
    expect(normalizeParagraphs(value)).toBe(value);
  });
});

describe('withParagraphs', () => {
  const box = { id: 't', type: 'text', content: 'old', color: '#000000' };
  it('stores the paragraphs and the words they hold', () => {
    const paragraphs = [p([run('a', B), 'b'])];
    expect(withParagraphs(box, paragraphs)).toEqual({ ...box, content: 'ab', paragraphs });
  });
  it('leaves a plain text box when nothing is formatted', () => {
    expect(withParagraphs({ ...box, paragraphs: [p(run('a', B))] }, [p(['a', 'b']), p('c')])).toEqual({ ...box, content: 'ab\nc' });
  });
});

describe('setBoxStyle', () => {
  const box = { id: 't', type: 'text', content: 'ab', color: '#000000' };
  it('sets a plain box as before', () => expect(setBoxStyle(box, { bold: true })).toEqual({ ...box, bold: true }));
  it('sets the whole of a rich box: no run keeps its own value for that property', () => {
    const rich = { ...box, paragraphs: [p([run('a', { bold: false, italic: true }), 'b'])] };
    expect(setBoxStyle(rich, { bold: true })).toEqual({ ...box, bold: true, paragraphs: [p([run('a', { italic: true }), 'b'])] });
  });
  it('sets every paragraph, and is plain again when that was the only formatting', () => {
    const rich = { ...box, paragraphs: [p('ab', { align: 'center' })] };
    expect(setBoxStyle(rich, { align: 'right' })).toEqual({ ...box, align: 'right' });
  });
});

describe('editing', () => {
  const ab = [p(['ab', run('CD', B)]), p('ef')];

  it('inserts text in the style before the caret, and says where the caret goes', () => {
    expect(insertText(ab, at(0, 4), 'X')).toEqual({ paragraphs: [p(['ab', run('CDX', B)]), p('ef')], at: at(0, 5) });
    expect(insertText(ab, at(0, 2), 'X')).toEqual({ paragraphs: [p(['abX', run('CD', B)]), p('ef')], at: at(0, 3) });
    expect(insertText([p([run('CD', B), 'x'])], at(0, 0), 'X').paragraphs).toEqual([p([run('XCD', B), 'x'])]);
    expect(insertText([p(run('', B))], at(0, 0), 'X').paragraphs).toEqual([p(run('X', B))]);
  });
  it('inserts text in a style of its own', () => {
    expect(insertText([p('ab')], at(0, 1), 'X', { italic: true }).paragraphs).toEqual([p(['a', run('X', { italic: true }), 'b'])]);
  });
  it('starts a paragraph at each line break of pasted text, whichever kind', () => {
    expect(insertText([p('ab', { level: 1 })], at(0, 1), 'x\r\ny\nz\rw')).toEqual({
      paragraphs: [p('ax', { level: 1 }), p('y', { level: 1 }), p('z', { level: 1 }), p('wb', { level: 1 })], at: at(3, 1),
    });
  });
  it('splits a paragraph, keeping its properties and the style at the caret on both sides', () => {
    expect(splitParagraph([p(run('ab', B), { align: 'center' })], at(0, 2)))
      .toEqual({ paragraphs: [p(run('ab', B), { align: 'center' }), p(run('', B), { align: 'center' })], at: at(1, 0) });
    expect(splitParagraph([p(run('ab', B))], at(0, 0)).paragraphs).toEqual([p(run('', B)), p(run('ab', B))]);
  });
  it('deletes a range, joining the paragraphs at its ends', () => {
    expect(deleteRange(ab, range(0, 1, 0, 3))).toEqual({ paragraphs: [p(['a', run('D', B)]), p('ef')], at: at(0, 1) });
    expect(deleteRange(ab, range(0, 3, 1, 1))).toEqual({ paragraphs: [p(['ab', run('C', B), 'f'])], at: at(0, 3) });
    expect(deleteRange([p('a', { align: 'right' }), p('b')], range(0, 1, 1, 0)).paragraphs).toEqual([p('ab', { align: 'right' })]);
  });
  it('leaves a paragraph its own properties when what goes is all before it', () => {
    const item = p('Item', { bullet: { kind: 'char' }, align: 'right' });
    expect(deleteRange([p(''), item], range(0, 0, 1, 0)).paragraphs).toEqual([item]);
    expect(deleteRange([p('Head', { align: 'center' }), item], range(0, 0, 1, 2)).paragraphs).toEqual([{ ...item, runs: [run('em')] }]);
    expect(deleteRange([p('Head', { align: 'center' }), item], range(0, 0, 1, 4)).paragraphs).toEqual([p('', { align: 'center' })]);
  });
  it('keeps the style of the words deleted when none are left', () => {
    expect(deleteRange([p(run('ab', B))], range(0, 0, 0, 2)).paragraphs).toEqual([p(run('', B))]);
  });
  it('takes a range from either end, and positions past the text as its end', () => {
    expect(deleteRange(ab, range(0, 3, 0, 1))).toEqual(deleteRange(ab, range(0, 1, 0, 3)));
    expect(insertText([p('ab')], at(5, 9), 'X')).toEqual({ paragraphs: [p('abX')], at: at(0, 3) });
    expect(insertText([p('ab')], at(-1, 1), 'X').at).toEqual(at(0, 1));
  });
  it('styles a range, across runs and paragraphs', () => {
    expect(applyRunStyle(ab, range(0, 1, 1, 1), { color: '#ff0000' })).toEqual([
      p(['a', run('b', { color: '#ff0000' }), run('CD', { bold: true, color: '#ff0000' })]),
      p([run('e', { color: '#ff0000' }), 'f']),
    ]);
  });
  it('takes a property off with undefined', () => {
    expect(applyRunStyle(ab, range(0, 0, 0, 4), { bold: undefined })).toEqual([p('abCD'), p('ef')]);
  });
  it('styles an empty paragraph inside the range, and nothing for a caret', () => {
    expect(applyRunStyle([p('a'), p(''), p('b')], range(0, 1, 2, 0), B)).toEqual([p('a'), p(run('', B)), p('b')]);
    expect(applyRunStyle(ab, range(0, 1, 0, 1), B)).toBe(ab);
  });
  it('sets and clears the properties of the paragraphs a range touches', () => {
    const three = [p('a'), p('b'), p('c')];
    const set = setParagraphProps(three, range(0, 1, 1, 0), { align: 'center' });
    expect(set).toEqual([p('a', { align: 'center' }), p('b', { align: 'center' }), p('c')]);
    expect(setParagraphProps(set, range(0, 0, 2, 0), { align: undefined })).toEqual(three);
  });
  it('turns bullets on for all, or off when all have them', () => {
    const on = toggleBullets([p('a', { bullet: { kind: 'char' } }), p('b')], range(0, 0, 1, 0));
    expect(on).toEqual([p('a', { bullet: { kind: 'char' } }), p('b', { bullet: { kind: 'char' } })]);
    expect(toggleBullets(on, range(0, 0, 1, 0))).toEqual([p('a'), p('b')]);
    expect(toggleBullets(on, range(0, 0, 0, 0), { kind: 'number' })[0]).toEqual(p('a', { bullet: { kind: 'number' } }));
  });
  it('moves paragraphs in and out by a level, between 0 and 8', () => {
    expect(shiftLevel([p('a'), p('b', { level: 8 })], range(0, 0, 1, 0), 1)).toEqual([p('a', { level: 1 }), p('b', { level: 8 })]);
    expect(shiftLevel([p('a'), p('b', { level: 1 })], range(0, 0, 1, 0), -1)).toEqual([p('a'), p('b')]);
  });
});

describe('bulletLabels', () => {
  it.each([
    ['arabicPlain', '4'], ['arabicPeriod', '4.'], ['arabicParenBoth', '(4)'], ['alphaLcParenBoth', '(d)'], ['alphaUcParenR', 'D)'],
    ['romanLcParenR', 'iv)'], ['romanUcParenBoth', '(IV)'],
  ])('counts in PowerPoint\'s %s', (scheme, label) => {
    expect(bulletLabels([p('a', { bullet: { kind: 'number', scheme, startAt: 4 } })])).toEqual([label]);
  });

  const number = (props = {}, level) => ({ bullet: { kind: 'number', ...props }, ...(level && { level }) });
  it('gives the character, or the usual one', () => {
    expect(bulletLabels([p('a', { bullet: { kind: 'char' } }), p('b', { bullet: { kind: 'char', char: '–' } }), p('c'), p('d', { bullet: { kind: 'none' } })])).toEqual(['•', '–', null, null]);
  });
  it('counts on, past deeper levels, and starts again after a break in the list', () => {
    expect(bulletLabels([p('a', number()), p('b', number({}, 1)), p('c', number({}, 1)), p('d', number()), p('e', number({}, 1)), p('f'), p('g', number())]))
      .toEqual(['1.', '1.', '2.', '2.', '1.', null, '1.']);
  });
  it('starts where it is told, and again when the scheme changes', () => {
    expect(bulletLabels([p('a', number({ startAt: 4 })), p('b', number({ startAt: 4 })), p('c', number({ scheme: 'alphaLcParenR' }))])).toEqual(['4.', '5.', 'a)']);
  });
  it('gives an empty paragraph no label and no number', () => {
    expect(bulletLabels([p('a', number()), p('', number()), p('b', number())])).toEqual(['1.', null, '2.']);
  });
  it.each([
    ['arabicParenR', 12, '12)'], ['alphaLcPeriod', 27, 'aa.'], ['alphaUcPeriod', 26, 'Z.'], ['alphaUcParenR', 2, 'B)'],
    ['romanLcPeriod', 4, 'iv.'], ['romanUcPeriod', 1949, 'MCMXLIX.'],
  ])('writes %s', (scheme, startAt, label) => expect(bulletLabels([p('a', number({ scheme, startAt }))])).toEqual([label]));
});

describe('textParagraphs', () => {
  const box = { type: 'text', fontSize: 40, color: '#111111', bold: true, weight: 800, align: 'right', lineSpacing: 1.5 };
  it('gives plain text as a paragraph a line, in the box\'s type', () => {
    expect(textParagraphs({ ...box, content: 'a\n\nb' })).toMatchObject([{ runs: [{ text: 'a', fontSize: 40, bold: true }], align: 'right', left: 0, label: null }, { runs: [{ text: '' }] }, { runs: [{ text: 'b' }] }]);
  });

  it('gives each run its own style over the box\'s, and each paragraph its own over the box\'s', () => {
    const [first, second] = textParagraphs({ ...box, paragraphs: [p(['a', run('b', { bold: false, fontSize: 20 })]), p('c', { align: 'left', lineSpacing: 1 })] });
    expect(first).toMatchObject({ align: 'right', lineSpacing: 1.5, left: 0, hanging: 0, before: 0, after: 0, label: null });
    expect(first.runs).toMatchObject([
      { text: 'a', fontSize: 40, bold: true, weight: 800, color: '#111111' },
      { text: 'b', fontSize: 20, bold: false, color: '#111111' },
    ]);
    expect(second).toMatchObject({ align: 'left', lineSpacing: 1 });
  });

  it('indents by level, and makes room for a bullet as wide as the type asks', () => {
    const [plain, bullet, number, own] = textParagraphs({ ...box, paragraphs: [
      p('a', { level: 1 }), p('b', { level: 1, bullet: { kind: 'char' } }), p('c', { bullet: { kind: 'number' } }),
      p('d', { bullet: { kind: 'char' }, indent: 100, hanging: 30 }),
    ] });
    expect(plain).toMatchObject({ left: 60, hanging: 0 });
    expect(bullet).toMatchObject({ left: 100, hanging: 40, label: '•' });
    expect(number).toMatchObject({ left: 72, hanging: 72, label: '1.' });
    expect(own).toMatchObject({ left: 100, hanging: 30 });
  });

  it('starts the first line of an unbulleted paragraph its hanging indent before the others', () => {
    const [bulleted, plain] = textParagraphs({ ...box, paragraphs: [p('a', { bullet: { kind: 'char' }, hanging: 30 }), p('b', { indent: 50, hanging: 30 })] });
    expect(bulleted).toMatchObject({ left: 30, firstLine: 0 });
    expect(plain).toMatchObject({ left: 50, firstLine: -30, label: null });
  });

  it('leaves out the space above the first paragraph and below the last, as PowerPoint does', () => {
    const spaced = { spaceBefore: 10, spaceAfter: 20 };
    const all = textParagraphs({ ...box, paragraphs: [p('a', spaced), p('b', spaced), p('c', spaced)] });
    expect(all.map(({ before, after }) => [before, after])).toEqual([[0, 20], [10, 20], [10, 0]]);
  });
});

describe('paragraphsOf', () => {
  it('is a box\'s paragraphs, or its plain lines as one run each', () => {
    const paragraphs = [p(run('a', B))];
    expect(paragraphsOf({ type: 'text', content: 'a', paragraphs })).toBe(paragraphs);
    expect(paragraphsOf({ type: 'text', content: 'a\nb', paragraphs: [{}] })).toEqual([p('a'), p('b')]);
    expect(paragraphsOf({ type: 'text' })).toEqual([p('')]);
  });
});

describe('withTextEdits', () => {
  const paragraphs = [p(run('old', B))];
  const slide = { id: 's', elements: [{ id: 't', type: 'text', content: 'old', paragraphs }, { id: 'u', type: 'text', content: 'plain' }] };
  const patch = (...elements) => ({ title: 'T', elements });
  it('takes new words written to content alone: the formatting of the old words goes', () => {
    expect(withTextEdits([slide], patch({ id: 't', type: 'text', content: 'new', paragraphs: structuredClone(paragraphs) }))).toEqual(patch({ id: 't', type: 'text', content: 'new' }));
  });
  it('does so for an element sent back without its id', () => {
    expect(withTextEdits([slide], patch({ type: 'text', content: 'new', paragraphs }))).toEqual(patch({ type: 'text', content: 'new' }));
  });
  it('leaves an element whose paragraphs were changed, whose words were not, or that is new', () => {
    const changed = patch({ id: 't', type: 'text', content: 'old', paragraphs: [p(run('new', B))] }, { id: 'u', type: 'text', content: 'x' }, { id: 'n', type: 'text', content: 'y', paragraphs: [p(run('other', B))] });
    expect(withTextEdits([slide], changed)).toBe(changed);
    const same = patch(slide.elements[0]);
    expect(withTextEdits([slide], same)).toBe(same);
    const derived = patch({ id: 't', type: 'text', paragraphs }); // no content given: none was written
    expect(withTextEdits([slide], derived)).toBe(derived);
  });
  it('keeps paragraphs changed to words that another element has', () => {
    const other = [p(run('new', B))];
    const el = (id, words, own) => ({ id, type: 'text', content: words, paragraphs: own });
    const slides = [{ id: 's', elements: [el('t', 'old', paragraphs), el('u', 'new', other)] }, { id: 'copy', elements: [el('t', 'new', other)] }];
    for (const [change, id] of [[patch(el('t', 'old', other)), 's'], [{ ...patch(el('t', 'old', other)), id: 's' }], [patch(el(undefined, 'old', other))], [patch(el('t', 'old', other))]]) {
      expect(withTextEdits(slides, change, id)).toBe(change);
    }
    // Words written to `content` that another element has are taken too.
    expect(withTextEdits(slides, patch(el('t', 'new', paragraphs)), 's').elements[0]).not.toHaveProperty('paragraphs');
  });
  it('passes on what has no elements to compare', () => {
    for (const value of [null, { title: 'T' }, { elements: 'x' }, patch(null)]) expect(withTextEdits([slide], value)).toBe(value);
    const first = patch(slide.elements[0]);
    expect(withTextEdits(undefined, first)).toBe(first);
    expect(withTextEdits([{ id: 's' }, null], first)).toBe(first);
  });
});

describe('the room for a bullet', () => {
  it('is inside the box, whatever indent the paragraph asks for', () => {
    const of = (props) => textParagraphs({ type: 'text', fontSize: 40, content: 'a', paragraphs: [{ ...p('a'), ...props }] })[0];
    expect(of({ bullet: { kind: 'char' }, indent: 0 })).toMatchObject({ left: 40, hanging: 40 });
    expect(of({ bullet: { kind: 'number' }, indent: 100 })).toMatchObject({ left: 100, hanging: 72 });
    expect(of({ indent: 10, hanging: 30 })).toMatchObject({ left: 30, firstLine: -30 });
  });
});

it('restarts a numbered list after a blank paragraph that is not one of it', () => {
  const number = { bullet: { kind: 'number' } };
  for (const kind of ['none', 'char']) expect(bulletLabels([p('a', number), p('', { bullet: { kind } }), p('b', number)])).toEqual(['1.', null, '1.']);
  expect(bulletLabels([p('a', number), p('', number), p('', {}), p('b', number)])).toEqual(['1.', null, null, '2.']);
});
it('draws a paragraph of any number of runs', () => {
  const runs = Array.from({ length: 200000 }, (_, i) => run('a', { bold: i % 2 === 0 }));
  expect(textParagraphs({ type: 'text', fontSize: 40, content: 'a'.repeat(200000), paragraphs: [{ runs }] })[0].size).toBe(40);
});

describe('retypeText', () => {
  it('reads each line break of plain text as one, however it is written', () => {
    const el = { type: 'text', content: 'a\r\nb\rc\nd' };
    expect(toPlain(paragraphsOf(el))).toBe('a\nb\nc\nd');
    expect(toPlain(fieldParagraphs(el))).toBe('a\nb\nc\nd');
    expect(toPlain(fieldParagraphs({ type: 'text', paragraphs: [p('a\r\nb', { align: 'right' })] }))).toBe('a\nb');
  });
  const B = { bold: true }, I = { italic: true };
  const mixed = [{ runs: [{ text: 'one ' }, { text: 'two', ...B }, { text: ' three' }], align: 'center' }, { runs: [{ text: 'four', ...I }], level: 1 }];
  // `|` in the new words is where the field's caret is after the edit.
  const retype = (paragraphs, marked) => retypeText(paragraphs, marked.replace('|', ''), marked.indexOf('|'));

  it.each([
    ['typing takes the style of the text before it', 'one two!| three\nfour', [{ text: 'one ' }, { text: 'two!', ...B }, { text: ' three' }]],
    ['a letter like its neighbour goes where it was typed', 'one t|two three\nfour', [{ text: 'one t' }, { text: 'two', ...B }, { text: ' three' }]],
    ['deleting part of a run keeps the rest', 'one t|o three\nfour', [{ text: 'one ' }, { text: 'to', ...B }, { text: ' three' }]],
    ['what replaces a text has the style of its first character', 'one 2| three\nfour', [{ text: 'one ' }, { text: '2', ...B }, { text: ' three' }]],
    ['a word changed away from the caret leaves the words between alone', 'One two three\nfour|', [{ text: 'One ' }, { text: 'two', ...B }, { text: ' three' }]],
  ])('%s', (_, marked, runs) => {
    expect(retype(mixed, marked)).toEqual([{ ...mixed[0], runs }, mixed[1]]);
  });

  it('starts a paragraph like the one it was in at a line break, and joins them again', () => {
    const split = retype(mixed, 'one two\n| three\nfour');
    expect(split).toEqual([{ align: 'center', runs: mixed[0].runs.slice(0, 2) }, { align: 'center', runs: [{ text: ' three' }] }, mixed[1]]);
    expect(retype(split, 'one two| three\nfour')).toEqual(mixed);
  });

  it('keeps the style of a text that is all deleted for what is typed next', () => {
    const empty = retype([{ runs: [{ text: 'two', ...B }] }], '|');
    expect(retype(empty, 'x|')).toEqual([{ runs: [{ text: 'x', ...B }] }]);
  });

  it('works out a break inside a run and one between paragraphs alike', () => {
    const broken = [{ runs: [{ text: 'a\nb', ...B }] }, { runs: [{ text: 'c' }] }];
    expect(retype(broken, 'a\nb\ncd|')).toEqual([broken[0], { runs: [{ text: 'cd' }] }]);
    expect(retype(broken, 'a\nbx|\nc')).toEqual([{ runs: [{ text: 'a\nbx', ...B }] }, broken[1]]);
  });

  it('never cuts an emoji in two', () => {
    const faces = [{ runs: [{ text: '\u{1F600}', ...B }, { text: '\u{1F601}' }] }];
    expect(retype(faces, '\u{1F600}\u{1F602}|')).toEqual([{ runs: [{ text: '\u{1F600}', ...B }, { text: '\u{1F602}' }] }]);
  });

  it('gives back the same paragraphs for the same words, and takes the caret for the end without one', () => {
    expect(retypeText(mixed, toPlain(mixed), 3)).toBe(mixed);
    expect(retypeText(mixed, `${toPlain(mixed)}!`)[1].runs).toEqual([{ text: 'four!', ...I }]);
  });
});

describe('formatting part of a text', () => {
  const box = { type: 'text', color: '#111111' };
  const one = [{ runs: [{ text: 'ab' }, { text: 'cd', bold: true, fontSize: 60 }] }, { runs: [{ text: 'ef' }] }];
  const over = (from, to) => ({ start: positionAt(one, from), end: positionAt(one, to) });

  it('finds the positions of offsets in the plain words', () => {
    expect([positionAt(one, 4), positionAt(one, 5), positionAt(one, 7)]).toEqual([{ p: 0, o: 4 }, { p: 1, o: 0 }, { p: 1, o: 2 }]);
  });
  it('takes a colour for the same however it is written', () => {
    const el = { type: 'text', color: '#FF0000' }, two = [{ runs: [{ text: 'a' }, { text: 'b', color: '#f00' }, { text: 'c', color: '#00f' }] }];
    const at = (from, to) => ({ start: positionAt(two, from), end: positionAt(two, to) });
    expect(rangeStyle(el, two, at(0, 2)).color).toBe('#FF0000');
    expect(rangeStyle(el, two, at(0, 3)).color).toBeUndefined();
    expect(styleRange(el, two, at(0, 3), () => ({ color: '#ff0000' }))).toEqual([{ runs: [{ text: 'abc' }] }]);
  });
  it('tells what a range has in common, with the box\'s own type and the usual one under it', () => {
    expect(rangeStyle(box, one, over(2, 4))).toEqual({ bold: true, italic: false, underline: false, fontSize: 60, color: '#111111' });
    expect(rangeStyle(box, one, over(0, 4))).toEqual({ bold: undefined, italic: false, underline: false, fontSize: undefined, color: '#111111' });
    expect(rangeStyle({ ...box, bold: true }, one, over(0, 7)).bold).toBe(true);
  });
  it('tells what would be typed at a caret, and over a line break alone', () => {
    expect(rangeStyle(box, one, over(4, 4))).toMatchObject({ bold: true, fontSize: 60 });
    expect(rangeStyle(box, one, over(2, 2))).toMatchObject({ bold: false, fontSize: 48 });
    expect(rangeStyle({ type: 'text' }, one, over(2, 2)).color).toBe('#15171C');
    expect(rangeStyle(box, one, over(4, 5))).toMatchObject({ bold: true, fontSize: 60 });
  });
  it('tells what all of it has in common', () => {
    expect(styleOfAll(box, one)).toEqual(rangeStyle(box, one, over(0, 7)));
    expect(styleOfAll(box, [{ runs: [{ text: '', italic: true }] }])).toMatchObject({ italic: true, bold: false });
  });
  it('formats a range, and leaves off what the box has already', () => {
    const bold = styleRange(box, one, over(1, 7), () => ({ bold: true }));
    expect(bold).toEqual([{ runs: [{ text: 'a' }, { text: 'b', bold: true }, { text: 'cd', bold: true, fontSize: 60 }] }, { runs: [{ text: 'ef', bold: true }] }]);
    expect(styleRange(box, bold, over(1, 2), () => ({ bold: false }))[0].runs[0]).toEqual({ text: 'ab' });
    expect(styleRange({ ...box, bold: true }, one, over(0, 1), () => ({ bold: false }))[0].runs[0]).toEqual({ text: 'a', bold: false });
  });
  it('formats all of it, a text with no words yet too', () => {
    expect(styleAll(box, one, () => ({ bold: true }))).toEqual(styleRange(box, one, over(0, 7), () => ({ bold: true })));
    const empty = styleAll(box, [{ runs: [{ text: '', italic: true }] }], ({ fontSize }) => ({ underline: true, fontSize: fontSize + 2, color: box.color }));
    expect(empty).toEqual([{ runs: [{ text: '', italic: true, underline: true, fontSize: 50 }] }]);
  });
  it('changes each run from its own', () => {
    const larger = styleRange(box, one, over(0, 4), ({ fontSize }) => ({ fontSize: fontSize + 2 }));
    expect(larger[0].runs.map((r) => r.fontSize)).toEqual([50, 62]);
    expect(styleRange(box, larger, over(0, 4), ({ fontSize }) => ({ fontSize: fontSize - 2 }))).toEqual(one);
  });
});
