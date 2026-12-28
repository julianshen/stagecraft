import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import pptxgen from 'pptxgenjs';
import { patchSlideXml, postProcess, planFor, objectNameOf, slideObjectNames } from './pptxPost.js';
import { linAngle } from '@stagecraft/core/lib/elements.js';
import { importPptx } from './pptxImport.js';
import { writePptx } from '../index.js';
import { NS, tree } from '../../../../tests/helpers/pptxFixture.js';

const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const P = 'http://schemas.openxmlformats.org/presentationml/2006/main';

// A pptxgenjs-shaped shape: named, with an xfrm and a solid fill (optionally translucent).
const sp = (id, name, { x = 0, y = 0, w = 100, h = 100, fill = 'FF0000', alpha } = {}) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>`
  + `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>`
  + `<a:solidFill><a:srgbClr val="${fill}">${alpha != null ? `<a:alpha val="${alpha}"/>` : ''}</a:srgbClr></a:solidFill>`
  + `<a:ln><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln></p:spPr></p:sp>`;
const pic = (id, name, { x = 0, y = 0, w = 100, h = 100 } = {}) =>
  `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="${name}" descr=""/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill/>`
  + `<p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm></p:spPr></p:pic>`;
const slide = (inner) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld ${NS}>${tree(inner)}</p:sld>`;
const parse = (xml) => new DOMParser().parseFromString(xml, 'application/xml');
const byName = (doc, name) => [...doc.getElementsByTagNameNS(P, 'cNvPr')].find((n) => n.getAttribute('name') === name);
const spTree = (doc) => doc.getElementsByTagNameNS(P, 'spTree')[0];
const childNames = (node) => [...node.children].filter((c) => c.localName !== 'nvGrpSpPr' && c.localName !== 'grpSpPr')
  .map((c) => c.getElementsByTagNameNS(P, 'cNvPr')[0].getAttribute('name'));

describe('linAngle (CSS linear-gradient angle → DrawingML a:lin ang)', () => {
  it('maps CSS (0° = up, clockwise) to DrawingML (0° = rightward, clockwise) in 60000ths', () => {
    expect(linAngle(90)).toBe(0);              // to right
    expect(linAngle(180)).toBe(90 * 60000);    // to bottom
    expect(linAngle(0)).toBe(270 * 60000);     // to top
    expect(linAngle(-45)).toBe(225 * 60000);   // normalised into [0, 360)
    expect(linAngle(450)).toBe(0);
  });

  it('is a whole number (a:lin ang is an xsd:int), whatever angle the deck holds', () => {
    expect(linAngle(7.77)).toBe(Math.round((7.77 + 270) * 60000));
    expect(Number.isInteger(linAngle(1 / 3))).toBe(true);
  });
});

describe('planFor (a slide\'s post-processing plan, read from its elements)', () => {
  it('collects valid shape gradients (pptx hex) and group memberships in z-order', () => {
    const slide = { id: 's', elements: [
      { id: 'g', type: 'rect', gradient: { from: '#112233', to: '#aabbcc', angle: 45 } },
      { id: 'a', type: 'rect', groupId: 'G' },
      { id: 'pic', type: 'image', groupId: 'G' },
      { id: 'b', type: 'ellipse', groupId: 'G' },
      { id: 'solo', type: 'rect', groupId: 'H' },
    ] };
    expect(planFor(slide)).toEqual({
      gradients: { g: { from: '112233', to: 'AABBCC', angle: 45 } },
      groups: [['a', 'pic', 'b'], ['solo']], // the patcher skips names it can't find and one-member groups
      texts: {},
    });
  });

  it('skips malformed gradients, gradients on non-shapes, id-less elements and junk', () => {
    expect(planFor({ elements: [
      { id: 'bad', type: 'rect', gradient: { from: 'red', to: '#000000', angle: 0 } },
      { id: 't', type: 'text', gradient: { from: '#000000', to: '#ffffff', angle: 0 } },
      { type: 'rect', gradient: { from: '#000000', to: '#ffffff', angle: 0 }, groupId: 'G' },
      null,
    ] })).toEqual({ gradients: {}, groups: [], texts: {} });
    expect(planFor({})).toEqual({ gradients: {}, groups: [], texts: {} });
  });

  it('keys any id as a plain name — even "__proto__" gets its own gradient entry', () => {
    const plan = planFor({ elements: [{ id: '__proto__', type: 'rect', gradient: { from: '#000000', to: '#ffffff', angle: 90 } }] });
    expect(Object.keys(plan.gradients)).toEqual(['__proto__']);
  });

  it('keeps an element whose id is the empty string (a valid id) under its own name', () => {
    const plan = planFor({ elements: [
      { id: '', type: 'rect', gradient: { from: '#000000', to: '#ffffff', angle: 90 }, groupId: 'G' },
      { id: 'b', type: 'rect', groupId: 'G' },
    ] });
    expect(Object.keys(plan.gradients)).toEqual(['%']);
    expect(plan.groups).toEqual([['%', 'b']]);
  });
});

describe('objectNameOf (the XML-safe name an element exports under)', () => {
  it('disambiguates only duplicate ids and never collides with a real encoded id', () => {
    const used = new Set();
    expect(objectNameOf('dup', used)).toBe('dup');
    expect(objectNameOf('dup', used)).toBe('dup (2)');
    expect(objectNameOf('dup (2)', used)).toBe('dup%20(2)');
    expect(objectNameOf('dup', used)).toBe('dup (3)');
  });

  it('keeps XML-safe one-to-one encoding for unique ids', () => {
    expect(objectNameOf('a\ud800', new Set())).toBe('a%uD800');
    expect(objectNameOf('\udc00b', new Set())).toBe('%uDC00b');
    expect(objectNameOf('a\ud800', new Set())).not.toBe(objectNameOf('a\ud801', new Set()));
    expect(objectNameOf('😀', new Set())).toBe(encodeURIComponent('😀')); // a proper pair still percent-encodes as UTF-8
    expect(objectNameOf("it's", new Set())).toBe('it%27s');
    expect(objectNameOf('', new Set())).toBe('%'); // non-empty (pptxgenjs ignores an empty name), and no other id encodes to a bare %
  });
});

describe('patchSlideXml — gradients', () => {
  it('replaces a named shape\'s solid fill with a two-stop linear gradFill', () => {
    const out = parse(patchSlideXml(slide(sp(2, 'el-a') + sp(3, 'el-b')), { gradients: { 'el-a': { from: '112233', to: 'AABBCC', angle: 180 } } }));
    const spPr = byName(out, 'el-a').closest('sp').getElementsByTagNameNS(P, 'spPr')[0];
    const grad = [...spPr.children].find((c) => c.localName === 'gradFill');
    expect(grad).toBeTruthy();
    expect([...spPr.children].some((c) => c.localName === 'solidFill')).toBe(false); // the outline's solidFill (inside a:ln) is untouched
    expect(spPr.getElementsByTagNameNS(A, 'ln')[0].getElementsByTagNameNS(A, 'solidFill')).toHaveLength(1);
    const stops = [...grad.getElementsByTagNameNS(A, 'gs')];
    expect(stops.map((g) => g.getAttribute('pos'))).toEqual(['0', '100000']);
    expect(stops.map((g) => g.getElementsByTagNameNS(A, 'srgbClr')[0].getAttribute('val'))).toEqual(['112233', 'AABBCC']);
    expect(grad.getElementsByTagNameNS(A, 'lin')[0].getAttribute('ang')).toBe(String(90 * 60000));
    // the other shape keeps its solid fill
    const other = byName(out, 'el-b').closest('sp').getElementsByTagNameNS(P, 'spPr')[0];
    expect([...other.children].some((c) => c.localName === 'solidFill')).toBe(true);
  });

  it('keeps the shape\'s transparency on both stops', () => {
    const out = parse(patchSlideXml(slide(sp(2, 'el-a', { alpha: 40000 })), { gradients: { 'el-a': { from: '112233', to: 'AABBCC', angle: 90 } } }));
    const alphas = [...out.getElementsByTagNameNS(A, 'gs')].map((g) => g.getElementsByTagNameNS(A, 'alpha')[0]?.getAttribute('val'));
    expect(alphas).toEqual(['40000', '40000']);
  });

  it('leaves a shape without a solid fill (e.g. noFill) alone, and works without an XML declaration', () => {
    const noFill = `<p:sld ${NS}>${tree(sp(2, 'el-a').replace('<a:solidFill><a:srgbClr val="FF0000"></a:srgbClr></a:solidFill><a:ln>', '<a:noFill/><a:ln>'))}</p:sld>`;
    const out = patchSlideXml(noFill, { gradients: { 'el-a': { from: '000000', to: 'FFFFFF', angle: 0 } } });
    expect(out.startsWith('<p:sld')).toBe(true);
    expect(out).not.toContain('gradFill');
    expect(out).toContain('<a:noFill/>');
  });

  it('keeps the XML declaration and ignores names it cannot find', () => {
    const src = slide(sp(2, 'el-a'));
    const out = patchSlideXml(src, { gradients: { missing: { from: '000000', to: 'FFFFFF', angle: 0 } } });
    expect(out.startsWith('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>')).toBe(true);
    expect(out).toContain('<a:solidFill><a:srgbClr val="FF0000"/>');
  });
});

describe('patchSlideXml — groups', () => {
  it('wraps a group\'s members in a p:grpSp with an identity child frame spanning them', () => {
    const xml = slide(sp(2, 'a', { x: 100, y: 200, w: 300, h: 50 }) + pic(3, 'b', { x: 250, y: 100, w: 100, h: 400 }) + sp(4, 'c'));
    const out = parse(patchSlideXml(xml, { groups: [['a', 'b']] }));
    const grp = spTree(out).getElementsByTagNameNS(P, 'grpSp')[0];
    expect(childNames(grp)).toEqual(['a', 'b']);
    const top = [...spTree(out).children].filter((c) => c.localName === 'sp' || c.localName === 'grpSp');
    expect(top.map((c) => c.localName)).toEqual(['grpSp', 'sp']); // c stays above the group
    const xf = grp.getElementsByTagNameNS(P, 'grpSpPr')[0].getElementsByTagNameNS(A, 'xfrm')[0];
    const val = (tag, a) => xf.getElementsByTagNameNS(A, tag)[0].getAttribute(a);
    // bounding box: x 100..400, y 100..500
    expect([val('off', 'x'), val('off', 'y'), val('ext', 'cx'), val('ext', 'cy')]).toEqual(['100', '100', '300', '400']);
    expect([val('chOff', 'x'), val('chOff', 'y'), val('chExt', 'cx'), val('chExt', 'cy')]).toEqual(['100', '100', '300', '400']);
  });

  it('gives the group a fresh, unique shape id', () => {
    const out = parse(patchSlideXml(slide(sp(2, 'a') + sp(7, 'b') + sp(3, 'c') + sp(4, 'd')), { groups: [['a', 'b'], ['c', 'd']] }));
    const ids = [...out.getElementsByTagNameNS(P, 'cNvPr')].map((n) => n.getAttribute('id'));
    expect(new Set(ids).size).toBe(ids.length);
    const groupIds = [...out.getElementsByTagNameNS(P, 'grpSp')].map((g) => Number(g.getElementsByTagNameNS(P, 'cNvPr')[0].getAttribute('id')));
    expect(groupIds.every((id) => id > 7)).toBe(true);
  });

  it('leaves members ungrouped when another object sits between them, so the stacking stays as drawn', () => {
    // a (group) · x · b (group): a PowerPoint group is contiguous, and gathering
    // the members would lift a over x. The look wins over the group.
    const out = parse(patchSlideXml(slide(sp(2, 'a') + sp(3, 'x') + sp(4, 'b')), { groups: [['a', 'b']] }));
    expect(out.getElementsByTagNameNS(P, 'grpSp')).toHaveLength(0);
    expect(childNames(spTree(out))).toEqual(['a', 'x', 'b']);
  });

  it('frames rotated members by their turned bounds', () => {
    // a 400×40 bar turned 90° about its centre (200, 20) spans x 180..220, y -180..220
    const bar = sp(2, 'bar', { w: 400, h: 40 }).replace('<a:xfrm>', '<a:xfrm rot="5400000">');
    const out = parse(patchSlideXml(slide(bar + sp(3, 'dot', { x: 300, y: 0, w: 10, h: 10 })), { groups: [['bar', 'dot']] }));
    const xf = out.getElementsByTagNameNS(P, 'grpSp')[0].getElementsByTagNameNS(P, 'grpSpPr')[0].getElementsByTagNameNS(A, 'xfrm')[0];
    const val = (tag, a) => Number(xf.getElementsByTagNameNS(A, tag)[0].getAttribute(a));
    expect([val('off', 'x'), val('off', 'y'), val('ext', 'cx'), val('ext', 'cy')]).toEqual([180, -180, 130, 400]);
  });

  it('reads each member\'s own frame: a nested group\'s grpSpPr, a graphic frame\'s p:xfrm', () => {
    const inner = `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="5" name="inner"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>`
      + `<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="50" cy="50"/><a:chOff x="0" y="0"/><a:chExt cx="50" cy="50"/></a:xfrm></p:grpSpPr>${sp(6, 'deep', { x: 900, y: 900 })}</p:grpSp>`;
    const frame = `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="7" name="tbl"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>`
      + '<p:xfrm><a:off x="100" y="100"/><a:ext cx="100" cy="200"/></p:xfrm><a:graphic/></p:graphicFrame>';
    const out = parse(patchSlideXml(slide(inner + frame), { groups: [['inner', 'tbl']] }));
    const xf = [...spTree(out).children].find((c) => c.localName === 'grpSp' && c.getElementsByTagNameNS(P, 'cNvPr')[0].getAttribute('name').startsWith('Group'))
      .getElementsByTagNameNS(P, 'grpSpPr')[0].getElementsByTagNameNS(A, 'xfrm')[0];
    const val = (tag, a) => xf.getElementsByTagNameNS(A, tag)[0].getAttribute(a);
    // 0..200 × 0..300: the nested group's own 50×50 frame (not its child at 900) + the frame's box
    expect([val('off', 'x'), val('off', 'y'), val('ext', 'cx'), val('ext', 'cy')]).toEqual(['0', '0', '200', '300']);
  });

  it('leaves a group alone unless at least two members are found', () => {
    const src = slide(sp(2, 'a') + sp(3, 'b'));
    expect(parse(patchSlideXml(src, { groups: [['a', 'missing']] })).getElementsByTagNameNS(P, 'grpSp')).toHaveLength(0);
  });
});

describe('postProcess', () => {
  it('returns the input untouched when no slide has work', async () => {
    const buf = new ArrayBuffer(4);
    expect(await postProcess(buf, [{ gradients: {}, groups: [] }, { gradients: {}, groups: [] }])).toBe(buf);
  });

  it('skips a plan whose slide part is missing instead of failing the export', async () => {
    const zip = new JSZip();
    zip.file('ppt/slides/slide1.xml', slide(sp(2, 'a')));
    const buf = await zip.generateAsync({ type: 'arraybuffer' });
    const work = { gradients: { a: { from: '000000', to: 'FFFFFF', angle: 90 } }, groups: [] };
    const out = await JSZip.loadAsync(await postProcess(buf, [work, work])); // there is no slide2.xml
    expect(await out.file('ppt/slides/slide1.xml').async('string')).toContain('<a:gradFill');
    expect(out.file('ppt/slides/slide2.xml')).toBeNull();
  });

  it('patches only the slides with work, by slide order', async () => {
    const zip = new JSZip();
    zip.file('ppt/slides/slide1.xml', slide(sp(2, 'a')));
    zip.file('ppt/slides/slide2.xml', slide(sp(2, 'a')));
    const buf = await zip.generateAsync({ type: 'arraybuffer' });
    const out = await JSZip.loadAsync(await postProcess(buf, [{ gradients: {}, groups: [] }, { gradients: { a: { from: '000000', to: 'FFFFFF', angle: 90 } }, groups: [] }]));
    expect(await out.file('ppt/slides/slide1.xml').async('string')).not.toContain('gradFill');
    expect(await out.file('ppt/slides/slide2.xml').async('string')).toContain('<a:gradFill');
  });

  it('finds every kind of element by its object name, even ids with XML characters (pptxgenjs double-escapes a text name)', async () => {
    const id = `a"b&c<d>'`;
    const pptx = new pptxgen();
    const s = pptx.addSlide();
    s.addText('T', { x: 1, y: 1, w: 1, h: 1, objectName: objectNameOf(`${id}t`) });
    s.addShape(pptx.ShapeType.rect, { x: 3, y: 1, w: 1, h: 1, fill: { color: '00FF00' }, objectName: objectNameOf(`${id}r`) });
    const raw = await pptx.write({ outputType: 'arraybuffer' });
    const plan = planFor({ elements: [{ id: `${id}t`, type: 'text', groupId: 'G' }, { id: `${id}r`, type: 'rect', groupId: 'G' }] });
    const out = await JSZip.loadAsync(await postProcess(raw, [plan]));
    const grp = parse(await out.file('ppt/slides/slide1.xml').async('string')).getElementsByTagNameNS(P, 'grpSp')[0];
    expect(grp).toBeTruthy(); // both members found by name → grouped
    expect(objectNameOf(id)).toMatch(/^[A-Za-z0-9%._~*()!-]+$/); // nothing XML would escape
    expect(objectNameOf('el-1')).toBe('el-1'); // plain ids pass through
  });

  it('keeps real pptxgenjs gradients and groups when duplicate ids sit beside template text', async () => {
    const deck = { title: 'Names', sections: [{ id: 's', name: 'S', slides: ['one'] }], slides: [{ id: 'one', layout: 'text', title: 'Template title', body: 'Template body', elements: [
      { id: 'Text 3', type: 'rect', x: 300, y: 300, w: 100, h: 100, fill: '#112233', gradient: { from: '#112233', to: '#aabbcc', angle: 45 } },
      { id: 'Text 3', type: 'rect', x: 500, y: 300, w: 100, h: 100, fill: '#112233', groupId: 'G' },
      { id: 'group-b', type: 'ellipse', x: 650, y: 300, w: 100, h: 100, fill: '#112233', groupId: 'G' },
      { id: 'unique-id', type: 'rect', x: 800, y: 300, w: 100, h: 100, fill: '#112233' },
    ] }] };
    const bytes = await writePptx(deck);
    const objectNames = slideObjectNames(deck.slides[0]);
    const plan = planFor(deck.slides[0], objectNames);
    expect(Object.keys(plan.gradients)).toEqual([objectNames.get(0)]);
    expect(plan.groups[0]).toEqual([objectNames.get(1), objectNames.get(2)]);
    const zip = await JSZip.loadAsync(bytes);
    const doc = parse(await zip.file('ppt/slides/slide1.xml').async('string'));
    const names = [...doc.getElementsByTagNameNS(P, 'cNvPr')].map(n => n.getAttribute('name'));
    expect(new Set(names).size).toBe(names.length);
    expect(names).toContain('Text%203');
    expect(names).toContain('Text%203 (2)');
    expect(names).toContain('unique-id');
    expect(names).toEqual(expect.arrayContaining([...objectNames.values()]));
    expect(doc.getElementsByTagNameNS(A, 'gradFill')).toHaveLength(1);
    const group = doc.getElementsByTagNameNS(P, 'grpSp')[0];
    expect(group).toBeTruthy();
    expect(childNames(group)).toEqual(['Text%203 (2)', 'group-b']);
    const imported = await importPptx(bytes);
    expect(imported.deck.slides[0].elements.some(el => el.gradient)).toBe(true);
    expect(imported.deck.slides[0].elements.filter(el => el.groupId)).toHaveLength(2);
  });

  it('keeps name indices aligned when the element array contains null entries', async () => {
    const deck = { title: 'Sparse names', sections: [{ id: 's', name: 'S', slides: ['one'] }], slides: [{ id: 'one', layout: 'blank', elements: [
      null,
      { id: 'a', type: 'rect', x: 300, y: 300, w: 100, h: 100, fill: '#112233', gradient: { from: '#112233', to: '#aabbcc', angle: 45 } },
      { id: 'a', type: 'rect', x: 500, y: 300, w: 100, h: 100, fill: '#112233', groupId: 'G' },
      { id: 'b', type: 'ellipse', x: 650, y: 300, w: 100, h: 100, fill: '#112233', groupId: 'G' },
    ] }] };
    const bytes = await writePptx(deck);
    const objectNames = slideObjectNames(deck.slides[0]);
    expect([...objectNames.keys()]).toEqual([1, 2, 3]);
    const doc = parse(await (await JSZip.loadAsync(bytes)).file('ppt/slides/slide1.xml').async('string'));
    expect(byName(doc, 'a').closest('sp')).toBe(doc.getElementsByTagNameNS(P, 'sp')[0]);
    expect(byName(doc, 'a').closest('sp').getElementsByTagNameNS(A, 'gradFill')).toHaveLength(1);
    expect(byName(doc, 'a (2)').closest('sp').getElementsByTagNameNS(A, 'gradFill')).toHaveLength(0);
    const group = doc.getElementsByTagNameNS(P, 'grpSp')[0];
    expect(group).toBeTruthy();
    expect(childNames(group)).toEqual(['a (2)', 'b']);
  });

  it('round-trips through PowerPoint XML: real pptxgenjs output → patched → re-imported with its gradient, group and flip', async () => {
    const pptx = new pptxgen();
    pptx.layout = 'LAYOUT_16x9';
    const s = pptx.addSlide();
    s.addShape(pptx.ShapeType.rect, { x: 1, y: 1, w: 2, h: 1, fill: { color: '808080' }, objectName: 'grad' });
    s.addShape(pptx.ShapeType.rect, { x: 4, y: 1, w: 1, h: 1, fill: { color: '00FF00' }, objectName: 'g1', flipH: true });
    s.addShape(pptx.ShapeType.ellipse, { x: 5, y: 2, w: 1, h: 1, fill: { color: '0000FF' }, objectName: 'g2' });
    const raw = await pptx.write({ outputType: 'arraybuffer' });
    const patched = await postProcess(raw, [{ gradients: { grad: { from: '112233', to: 'AABBCC', angle: 180 } }, groups: [['g1', 'g2']] }]);
    const { deck } = await importPptx(patched);
    const els = deck.slides[0].elements;
    const g = els.find((e) => e.gradient);
    expect(g.gradient).toMatchObject({ from: '#112233', to: '#AABBCC', angle: 180 });
    const grouped = els.filter((e) => e.groupId);
    expect(grouped).toHaveLength(2);
    expect(grouped[0].groupId).toBe(grouped[1].groupId);
    expect(grouped.map((e) => !!e.flipH)).toEqual([true, false]); // a flip survives inside the group
  });
});
