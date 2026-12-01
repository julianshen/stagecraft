// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { exifJpeg, jpegBytes, pngBytes } from '../../../tests/helpers/imageBytes.js';
import { JSDOM } from 'jsdom';
import JSZip from 'jszip';
import { createEditor } from '@stagecraft/core/editor';
import { documentPlugin, presentationPlugin, validateDocument } from '@stagecraft/core/document';
import { openPresentation } from './index.js';
import { projectNativeAppearance } from './nativeAppearance.js';
import { resolvePptxColor } from './pptxColor.js';
import { isNativeAppearanceBackgroundValid, isNativeImageAppearanceValid, isNativeLayoutAppearanceValid, isNativeObjectAppearanceValid, isNativeSlideAppearanceValid, nativeAutofitEffectiveFit, nativeImageAppearanceInput, nativeObjectAppearanceInput } from '@stagecraft/core/lib/nativeAppearance.js';
import { NS, buildPptx, para, shape, textBox, tree, xfrm } from '../../../tests/helpers/pptxFixture.js';
import { resolveTextFamily } from '../../renderer/src/vendor/officeview/drawing/text-layout.ts';

const xml = {
  parse: text => new JSDOM(text, { contentType: 'text/xml' }).window.document,
  serialize: document => new document.defaultView.XMLSerializer().serializeToString(document),
};
const emptyMaster = `<p:sldMaster ${NS}>${tree('')}<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2"/><p:txStyles><p:otherStyle><a:lvl1pPr><a:defRPr sz="1800"/></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>`;
const emptyLayout = `<p:sldLayout ${NS}>${tree('')}</p:sldLayout>`;
const packageRels = '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/></Relationships>';
const contentTypes = '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/></Types>';
async function sourceReady(bytes) {
  const zip = await JSZip.loadAsync(bytes);
  zip.file('_rels/.rels', packageRels);
  zip.file('[Content_Types].xml', contentTypes);
  return zip.generateAsync({ type: 'uint8array' });
}
const theme = `<a:theme ${NS} name="T"><a:themeElements><a:clrScheme name="C">
  <a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>
  <a:dk2><a:srgbClr val="1F2937"/></a:dk2><a:lt2><a:srgbClr val="EEEEEE"/></a:lt2>
  <a:accent1><a:srgbClr val="4472C4"/></a:accent1><a:accent2><a:srgbClr val="ED7D31"/></a:accent2>
  </a:clrScheme><a:fontScheme name="F"><a:majorFont><a:latin typeface="Georgia"/><a:ea typeface="Yu Gothic"/><a:cs typeface="Tahoma"/></a:majorFont>
  <a:minorFont><a:latin typeface="Arial"/><a:ea typeface="Noto Sans JP"/><a:cs typeface="Amiri"/></a:minorFont></a:fontScheme>
  <a:fmtScheme name="Office"><a:fillStyleLst><a:solidFill><a:schemeClr val="accent1"><a:lumMod val="50000"/></a:schemeClr></a:solidFill></a:fillStyleLst>
  <a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="dk1"/></a:solidFill></a:ln></a:lnStyleLst>
  <a:effectStyleLst/><a:bgFillStyleLst><a:solidFill><a:schemeClr val="lt1"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme>
  </a:themeElements></a:theme>`;

const FONT_SLOTS = [
  { id: 'lt', tag: 'latin', field: 'fontFamily', text: 'Привет', language: 'ru-RU', script: 'Cyrl' },
  { id: 'ea', tag: 'ea', field: 'fontFamilyEastAsia', text: 'こんにちは', language: 'ja-JP', script: 'Jpan' },
  { id: 'cs', tag: 'cs', field: 'fontFamilyComplexScript', text: 'مرحبا', language: 'ar-SA', script: 'Arab' },
];
const FONT_PARITY_CASES = FONT_SLOTS.flatMap(slot => {
  const sources = ['direct-face', 'direct-alias', 'direct-major-alias', 'direct-over-inherited', 'inherited-face', 'inherited-alias', 'inherited-major-alias', 'theme', 'none'];
  if (slot.id !== 'lt') sources.push('latin-fallback');
  return sources.flatMap(source => [false, true].flatMap(populated => [false, true].map(supplemental => ({
    slot, source, populated, supplemental, themeLatin: 'Theme Latin',
  })))).concat([{ slot, source: 'none', populated: false, supplemental: false, themeLatin: '' }]);
}).concat([
  { id: 'ea', tag: 'ea', field: 'fontFamilyEastAsia', text: '漢字', language: 'ja-JP', script: 'Jpan' },
  { id: 'ea', tag: 'ea', field: 'fontFamilyEastAsia', text: '漢字', language: 'ko-KR', script: 'Hang' },
  { id: 'ea', tag: 'ea', field: 'fontFamilyEastAsia', text: '漢字', language: 'zh-TW', script: 'Hant' },
  { id: 'ea', tag: 'ea', field: 'fontFamilyEastAsia', text: '漢字', language: 'zh-HK', script: 'Hant' },
  { id: 'ea', tag: 'ea', field: 'fontFamilyEastAsia', text: '漢字', language: 'zh-MO', script: 'Hant' },
  { id: 'ea', tag: 'ea', field: 'fontFamilyEastAsia', text: '漢字', language: 'zh-Hant', script: 'Hant' },
  { id: 'ea', tag: 'ea', field: 'fontFamilyEastAsia', text: '漢字', language: 'zh-CN', script: 'Hans' },
  { id: 'ea', tag: 'ea', field: 'fontFamilyEastAsia', text: '漢字', language: undefined, script: 'Hans' },
  { id: 'lt', tag: 'latin', field: 'fontFamily', text: 'Ελληνικά', language: 'el-GR', script: 'Grek' },
].flatMap(slot => [false, true].flatMap(populated => [false, true].map(supplemental => ({
  slot, source: 'none', populated, supplemental, themeLatin: 'Theme Latin',
})))));

async function openFixture(slideXml, options = {}) {
  const bytes = await sourceReady(await buildPptx({
    theme, master: emptyMaster, layout: emptyLayout,
    slides: [{ xml: slideXml }], ...options,
  }));
  return openPresentation(bytes, { format: 'pptx', xml });
}
const nativeAutofitBox = autofit => textBox(2, 20, 20, 300, 100,
  para('Native', { rPr: ' sz="1800"', rKids: '<a:latin typeface="Arial"/>' }),
  { bodyPr: `<a:bodyPr>${autofit}</a:bodyPr>` });
async function openAutofitFixture(autofit) {
  const bytes = await sourceReady(await buildPptx({
    theme, master: emptyMaster, layout: emptyLayout,
    slides: [{ xml: `<p:sld ${NS}>${tree(nativeAutofitBox(autofit))}</p:sld>` }],
  }));
  return { bytes, session: await openPresentation(bytes, { format: 'pptx', xml }) };
}

const proof = object => object.extensions.stagecraftNativeAppearance;
const appearanceContext = (document, slide) => {
  const layout = document.layouts.find(item => item.id === slide.layoutId);
  const master = document.masters.find(item => item.id === layout?.masterId);
  return {
    document,
    slide,
    theme: document.themes[0],
    colorMap: { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2', ...master?.extensions?.pptxColorMap, ...layout?.extensions?.pptxColorMap, ...slide.extensions?.pptxColorMap },
  };
};

describe('native PPTX appearance projection', () => {
  it('refuses unprojected paragraph alignment, signed insets and body anchors', async () => {
    const variants = [
      textBox(2, 20, 20, 300, 100, para('Native', { pPr: '<a:pPr algn="dist"/>' }), { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' }),
      textBox(2, 20, 20, 300, 100, para('Native'), { bodyPr: '<a:bodyPr lIns="-91440"><a:noAutofit/></a:bodyPr>' }),
      textBox(2, 20, 20, 300, 100, para('Native'), { bodyPr: '<a:bodyPr anchor="just"><a:noAutofit/></a:bodyPr>' }),
      textBox(2, 20, 20, 300, 100, para('Native'), { bodyPr: '<a:bodyPr anchor="dist"><a:noAutofit/></a:bodyPr>' }),
    ];
    for (const objectXml of variants) {
      const session = await openFixture(`<p:sld ${NS}>${tree(objectXml)}</p:sld>`);
      try { expect(proof(session.document.slides[0].objects[0])).toBeUndefined(); }
      finally { session.dispose(); }
    }
  });

  it('resolves presentation default font aliases with the consuming slide theme', async () => {
    const box = textBox(2, 20, 20, 300, 100, '<a:p><a:r><a:rPr sz="1800"></a:rPr><a:t>Native</a:t></a:r></a:p>', { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const bytes = await sourceReady(await buildPptx({ theme, master: emptyMaster, layout: emptyLayout, slides: [{ xml: `<p:sld ${NS}>${tree(box)}</p:sld>` }] }));
    const zip = await JSZip.loadAsync(bytes);
    const secondTheme = theme.replace('<a:latin typeface="Arial"/>', '<a:latin typeface="Georgia"/>');
    zip.file('ppt/theme/theme2.xml', secondTheme);
    const presentation = await zip.file('ppt/presentation.xml').async('string');
    zip.file('ppt/presentation.xml', presentation.replace('</p:presentation>', '<p:defaultTextStyle><a:lvl1pPr><a:defRPr sz="1800"><a:latin typeface="+mn-lt"/></a:defRPr></a:lvl1pPr></p:defaultTextStyle></p:presentation>'));
    const session = await openPresentation(await zip.generateAsync({ type: 'uint8array' }), { format: 'pptx', xml });
    try {
      const document = session.document;
      const second = structuredClone(document.themes[0]);
      second.id = 'themes:ppt/theme/theme2.xml';
      second.source.part = 'ppt/theme/theme2.xml';
      second.extensions.pptxFontScheme.minor.latin = 'Georgia';
      document.themes.push(second);
      expect(document.themes[1].source.part).toBe('ppt/theme/theme2.xml');
      document.slides[0].themeId = second.id;
      expect(document.extensions.pptxDefaultTextStyle.fontFamily).toBe('+mn-lt');
      delete document.slides[0].objects[0].extensions.stagecraftNativeAppearance;
      await projectNativeAppearance(document, zip, xml);
      expect(document.slides[0].objects[0].text.paragraphs[0].runs[0].extensions.pptxAppearance.resolved.fontFamily).toBe('Georgia');
    } finally { session.dispose(); }
  });

  it('refuses partial direct lines and fixed style-reference colour overrides', async () => {
    const partial = shape(2, 'rect', 20, 20, 200, 100, '<a:ln w="19050"/>', '<p:style><a:lnRef idx="1001"/></p:style>');
    const partialSession = await openFixture(`<p:sld ${NS}>${tree(partial)}</p:sld>`);
    try { expect(proof(partialSession.document.slides[0].objects[0])).toBeUndefined(); }
    finally { partialSession.dispose(); }

    const fixedOverride = shape(2, 'rect', 20, 20, 200, 100, '', '<p:style><a:fillRef idx="1001"><a:schemeClr val="accent2"/></a:fillRef></p:style>');
    const fixedSession = await openFixture(`<p:sld ${NS}>${tree(fixedOverride)}</p:sld>`);
    try { expect(proof(fixedSession.document.slides[0].objects[0])).toBeUndefined(); }
    finally { fixedSession.dispose(); }

    const fixedLine = shape(2, 'rect', 20, 20, 200, 100, '', '<p:style><a:lnRef idx="1001"><a:schemeClr val="accent2"/></a:lnRef></p:style>');
    const lineSession = await openFixture(`<p:sld ${NS}>${tree(fixedLine)}</p:sld>`);
    try { expect(proof(lineSession.document.slides[0].objects[0])).toBeUndefined(); }
    finally { lineSession.dispose(); }

    const placeholderTheme = theme.replace(/<a:fillStyleLst>[\s\S]*?<\/a:fillStyleLst>/, '<a:fillStyleLst><a:solidFill><a:phClr/></a:solidFill></a:fillStyleLst>');
    const unresolvedPlaceholder = shape(2, 'rect', 20, 20, 200, 100, '', '<p:style><a:fillRef idx="1001"/></p:style>');
    const placeholderSession = await openFixture(`<p:sld ${NS}>${tree(unresolvedPlaceholder)}</p:sld>`, { theme: placeholderTheme });
    try { expect(proof(placeholderSession.document.slides[0].objects[0])).toBeUndefined(); }
    finally { placeholderSession.dispose(); }
  });

  it.each(FONT_PARITY_CASES)('matches renderer fonts: $slot.id/$slot.language/$slot.script/$source/component=$populated/supplemental=$supplemental', async ({ slot, source, populated, supplemental, themeLatin }) => {
    const component = populated ? `Theme ${slot.id.toUpperCase()}` : '';
    const supplementalFace = supplemental ? 'Supplemental Face' : null;
    const group = name => `<a:${name}><a:latin typeface="${themeLatin}"/><a:ea typeface="${slot.id === 'ea' ? component : 'Theme EA'}"/><a:cs typeface="${slot.id === 'cs' ? component : 'Theme CS'}"/>${supplementalFace ? `<a:font script="${slot.script}" typeface="${supplementalFace}"/>` : ''}</a:${name}>`;
    const customTheme = theme.replace(/<a:majorFont>[\s\S]*?<\/a:majorFont>/, group('majorFont'))
      .replace(/<a:minorFont>[\s\S]*?<\/a:minorFont>/, group('minorFont'));
    const inherited = source.startsWith('inherited') || source === 'direct-over-inherited';
    const direct = source.startsWith('direct') || source === 'latin-fallback';
    const aliasGroup = source.includes('major') ? 'mj' : 'mn';
    const face = source.includes('alias') ? `+${aliasGroup}-${slot.id}` : `${slot.id.toUpperCase()} Face`;
    const fontNode = source === 'latin-fallback' ? '<a:latin typeface="Latin Override"/>'
      : inherited || direct ? `<a:${slot.tag} typeface="${face}"/>` : '';
    const inheritedFontNode = source === 'direct-over-inherited' ? `<a:${slot.tag} typeface="Inherited Face"/>` : fontNode;
    const master = inherited
      ? `<p:sldMaster ${NS}>${tree('')}<p:clrMap bg1="lt1" tx1="dk1"/><p:txStyles><p:otherStyle><a:lvl1pPr><a:defRPr sz="1800">${inheritedFontNode}</a:defRPr></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>`
      : emptyMaster;
    const runXml = `<a:p><a:r><a:rPr sz="1800"${slot.language ? ` lang="${slot.language}"` : ''}>${direct ? fontNode : ''}</a:rPr><a:t>${slot.text}</a:t></a:r></a:p>`;
    const box = textBox(2, 20, 20, 300, 100, runXml, { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const bytes = await sourceReady(await buildPptx({ theme: customTheme, master, layout: emptyLayout, slides: [{ xml: `<p:sld ${NS}>${tree(box)}</p:sld>` }] }));
    const session = await openPresentation(bytes, { format: 'pptx', xml });
    try {
      const fonts = { latin: themeLatin, eastAsian: slot.id === 'ea' ? component : 'Theme EA', complexScript: slot.id === 'cs' ? component : 'Theme CS', supplemental: supplementalFace ? { [slot.script]: supplementalFace } : {} };
      const expectedRun = { text: slot.text, language: slot.language };
      if (source === 'latin-fallback') expectedRun.fontFamily = 'Latin Override';
      else if (direct || inherited) expectedRun[slot.field] = face;
      const expected = resolveTextFamily(expectedRun, { fonts: { major: fonts, minor: fonts } });
      const object = session.document.slides[0].objects[0];
      expect(proof(object), JSON.stringify({ slot, source, populated, supplemental, expected })).toBeDefined();
      expect(object.text.paragraphs[0].runs[0].extensions.pptxAppearance.resolved[slot.field], JSON.stringify({ slot, source, populated, supplemental, expected })).toBe(expected);
    } finally { session.dispose(); }
  });

  it.each([
    ['Arabic + Cyrillic', 'مرحبا Привет', ['مرحبا', 'Привет']],
    ['Han + Arabic', '漢字 مرحبا', ['漢字', 'مرحبا']],
  ])('refuses mixed scripts while checking renderer resolution per script: %s', async (_label, text, pieces) => {
    const supplemental = theme.replace('<a:latin typeface="Arial"/><a:ea typeface="Noto Sans JP"/><a:cs typeface="Amiri"/>', '<a:latin typeface="Arial"/><a:ea typeface="Noto Sans JP"/><a:cs typeface="Amiri"/><a:font script="Arab" typeface="Noto Naskh Arabic"/><a:font script="Cyrl" typeface="Noto Sans Cyrillic"/><a:font script="Hans" typeface="Noto Sans CJK"/>');
    const fonts = { latin: 'Arial', eastAsian: 'Noto Sans JP', complexScript: 'Amiri', supplemental: { Arab: 'Noto Naskh Arabic', Cyrl: 'Noto Sans Cyrillic', Hans: 'Noto Sans CJK' } };
    const expected = { 'مرحبا': 'Amiri', 'Привет': 'Arial', '漢字': 'Noto Sans JP' };
    for (const piece of pieces) expect(resolveTextFamily({ text: piece }, { fonts: { minor: fonts } })).toBe(expected[piece]);
    const box = textBox(2, 20, 20, 300, 100, `<a:p><a:r><a:rPr sz="1800"></a:rPr><a:t>${text}</a:t></a:r></a:p>`, { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const session = await openFixture(`<p:sld ${NS}>${tree(box)}</p:sld>`, { theme: supplemental });
    try { expect(proof(session.document.slides[0].objects[0])).toBeUndefined(); }
    finally { session.dispose(); }
  });

  it('refuses a major-font Han-and-digits run that the painter splits across EA and Latin slots', async () => {
    const majorFonts = { major: { latin: 'Georgia', eastAsian: 'Yu Gothic', complexScript: 'Tahoma', supplemental: {} } };
    expect(resolveTextFamily({ text: '漢', fontFamily: '+mj-lt', fontFamilyEastAsia: '+mj-ea' }, { fonts: majorFonts })).toBe('Yu Gothic');
    expect(resolveTextFamily({ text: '1', fontFamily: '+mj-lt', fontFamilyEastAsia: '+mj-ea' }, { fonts: majorFonts })).toBe('Georgia');
    const box = textBox(2, 20, 20, 300, 100,
      '<a:p><a:r><a:rPr sz="1800"><a:latin typeface="+mj-lt"/><a:ea typeface="+mj-ea"/></a:rPr><a:t>漢字123</a:t></a:r></a:p>',
      { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const session = await openFixture(`<p:sld ${NS}>${tree(box)}</p:sld>`);
    try {
      expect(proof(session.document.slides[0].objects[0])).toBeUndefined();
    } finally { session.dispose(); }
  });

  it('refuses hidden native shapes before issuing appearance proofs', async () => {
    const hidden = shape(2, 'rect', 20, 20, 200, 100, '<a:solidFill><a:srgbClr val="112233"/></a:solidFill>')
      .replace('<p:cNvPr id="2"', '<p:cNvPr hidden="1" id="2"');
    const session = await openFixture(`<p:sld ${NS}>${tree(hidden)}</p:sld>`);
    try { expect(proof(session.document.slides[0].objects[0])).toBeUndefined(); }
    finally { session.dispose(); }
  });

  it('fails closed for unresolved inherited colours and proves a valid scheme control', async () => {
    for (const [color, expected] of [
      ['<a:schemeClr val="phClr"/>', undefined],
      ['<a:schemeClr val="accent1"/>', undefined],
      ['<a:schemeClr val="tx1"/>', '#000000'],
    ]) {
      const master = `<p:sldMaster ${NS}>${tree('')}<p:clrMap bg1="lt1" tx1="dk1"/><p:txStyles><p:otherStyle><a:lvl1pPr><a:defRPr sz="1800"><a:solidFill>${color}</a:solidFill><a:latin typeface="Arial"/></a:defRPr></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>`;
      const box = textBox(2, 20, 20, 300, 100, '<a:p><a:r><a:rPr sz="1800"></a:rPr><a:t>Native</a:t></a:r></a:p>', { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
      const bytes = await sourceReady(await buildPptx({
        theme: color.includes('accent1') ? theme.replace('<a:accent1><a:srgbClr val="4472C4"/></a:accent1>', '<a:accent1/>') : theme,
        master, layout: emptyLayout, slides: [{ xml: `<p:sld ${NS}>${tree(box)}</p:sld>` }],
      }));
      const session = await openPresentation(bytes, { format: 'pptx', xml });
      try {
        const object = session.document.slides[0].objects[0];
        if (expected) expect(object.text.paragraphs[0].runs[0].extensions.pptxAppearance.resolved.color).toBe(expected);
        else expect(proof(object)).toBeUndefined();
      } finally { session.dispose(); }
    }
  });

  it('never substitutes defaults for unresolved direct, paragraph, fill, line or background colours', async () => {
    const unresolved = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
    const variants = [
      textBox(2, 20, 20, 300, 100, para('Native', { rPr: ' sz="1800"', rKids: unresolved }), { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' }),
      textBox(2, 20, 20, 300, 100, para('Native', { pPr: `<a:pPr><a:defRPr sz="1800">${unresolved}</a:defRPr></a:pPr>` }), { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' }),
      shape(2, 'rect', 20, 20, 200, 100, unresolved),
      shape(2, 'rect', 20, 20, 200, 100, `<a:ln w="9525">${unresolved}</a:ln>`),
    ];
    for (const objectXml of variants) {
      const session = await openFixture(`<p:sld ${NS}>${tree(objectXml)}</p:sld>`);
      try { expect(proof(session.document.slides[0].objects[0])).toBeUndefined(); }
      finally { session.dispose(); }
    }
    const background = await openFixture(`<p:sld ${NS}>${tree(shape(2, 'rect', 20, 20, 200, 100)).replace('<p:cSld>', `<p:cSld><p:bg><p:bgPr>${unresolved}</p:bgPr></p:bg>`)}</p:sld>`);
    try { expect(background.document.slides[0].extensions.stagecraftSlideAppearance).toBeUndefined(); }
    finally { background.dispose(); }
  });

  it('lets higher-precedence inherited colours replace either representation', async () => {
    const master = `<p:sldMaster ${NS}>${tree('')}<p:clrMap bg1="lt1" tx1="dk1"/><p:txStyles><p:otherStyle><a:defPPr><a:defRPr sz="1800"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="Arial"/></a:defRPr></a:defPPr><a:lvl1pPr><a:defRPr><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></a:defRPr></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>`;
    const box = textBox(2, 20, 20, 300, 100, '<a:p><a:r><a:rPr sz="1800"></a:rPr><a:t>Native</a:t></a:r></a:p>', { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const bytes = await sourceReady(await buildPptx({ theme, master, layout: emptyLayout, slides: [{ xml: `<p:sld ${NS}>${tree(box)}</p:sld>` }] }));
    const session = await openPresentation(bytes, { format: 'pptx', xml });
    try { expect(session.document.slides[0].objects[0].text.paragraphs[0].runs[0].extensions.pptxAppearance.resolved.color).toBe('#FF0000'); }
    finally { session.dispose(); }

    const zip = await JSZip.loadAsync(bytes);
    const presentation = await zip.file('ppt/presentation.xml').async('string');
    zip.file('ppt/presentation.xml', presentation.replace('</p:presentation>', '<p:defaultTextStyle><a:lvl1pPr><a:defRPr><a:solidFill><a:schemeClr val="tx1"/></a:solidFill></a:defRPr></a:lvl1pPr></p:defaultTextStyle></p:presentation>'));
    zip.file('ppt/slideMasters/slideMaster1.xml', master.replace('<a:defPPr><a:defRPr sz="1800"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="Arial"/></a:defRPr></a:defPPr><a:lvl1pPr><a:defRPr><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></a:defRPr></a:lvl1pPr>', '<a:lvl1pPr><a:defRPr sz="1800"><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill><a:latin typeface="Arial"/></a:defRPr></a:lvl1pPr>'));
    const merged = await openPresentation(await zip.generateAsync({ type: 'uint8array' }), { format: 'pptx', xml });
    try { expect(merged.document.slides[0].objects[0].text.paragraphs[0].runs[0].extensions.pptxAppearance.resolved.color).toBe('#FF0000'); }
    finally { merged.dispose(); }
  });

  it('resolves empty complex-script aliases with the detected supplemental script', async () => {
    const supplemental = theme.replace('<a:cs typeface="Amiri"/>', '<a:cs typeface=""/><a:font script="Arab" typeface="Noto Naskh Arabic"/>');
    const arabic = textBox(2, 20, 20, 300, 100, para('مرحبا', { rPr: ' sz="1800"', rKids: '<a:cs typeface="+mn-cs"/>' }).replace('lang="en-US"', 'lang="ar-SA"'), { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const session = await openFixture(`<p:sld ${NS}>${tree(arabic)}</p:sld>`, { theme: supplemental });
    try { expect(session.document.slides[0].objects[0].text.paragraphs[0].runs[0].extensions.pptxAppearance.resolved.fontFamilyComplexScript).toBe('Noto Naskh Arabic'); }
    finally { session.dispose(); }

    const latin = textBox(2, 20, 20, 300, 100, para('Native', { rPr: ' sz="1800"', rKids: '<a:cs typeface="+mn-cs"/>' }), { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const latinSession = await openFixture(`<p:sld ${NS}>${tree(latin)}</p:sld>`, { theme: supplemental });
    try { expect(proof(latinSession.document.slides[0].objects[0])).toBeDefined(); }
    finally { latinSession.dispose(); }
  });

  it.each(['<a:alpha val="50000"/>', '<a:lumMod val="bad"/>', '<a:lumOff val="9007199254740992"/>'])('refuses unsupported inherited colour transforms: %s', async transform => {
    const master = `<p:sldMaster ${NS}>${tree('')}<p:clrMap bg1="lt1" tx1="dk1"/><p:txStyles><p:otherStyle><a:lvl1pPr><a:defRPr sz="1800"><a:solidFill><a:schemeClr val="tx1">${transform}</a:schemeClr></a:solidFill><a:latin typeface="Arial"/></a:defRPr></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>`;
    const box = textBox(2, 20, 20, 300, 100, para('Native', { rPr: ' sz="1800"', rKids: '<a:latin typeface="Arial"/>' }), { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const bytes = await sourceReady(await buildPptx({ theme, master, layout: emptyLayout, slides: [{ xml: `<p:sld ${NS}>${tree(box)}</p:sld>` }] }));
    const session = await openPresentation(bytes, { format: 'pptx', xml });
    try { expect(proof(session.document.slides[0].objects[0])).toBeUndefined(); }
    finally { session.dispose(); }
  });

  it('refuses significant inherited defPPr and resolves supplemental EA faces', async () => {
    const defaultParagraphMaster = `<p:sldMaster ${NS}>${tree('')}<p:clrMap bg1="lt1" tx1="dk1"/><p:txStyles><p:otherStyle><a:defPPr algn="ctr"/><a:lvl1pPr><a:defRPr sz="1800"/></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>`;
    const box = textBox(2, 20, 20, 300, 100, para('Native', { rPr: ' sz="1800"', rKids: '<a:latin typeface="Arial"/>' }), { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const bytes = await sourceReady(await buildPptx({ theme, master: defaultParagraphMaster, layout: emptyLayout, slides: [{ xml: `<p:sld ${NS}>${tree(box)}</p:sld>` }] }));
    const session = await openPresentation(bytes, { format: 'pptx', xml });
    try { expect(proof(session.document.slides[0].objects[0])).toBeUndefined(); }
    finally { session.dispose(); }

    const japaneseTheme = theme.replace('<a:ea typeface="Noto Sans JP"/>', '<a:ea typeface=""/><a:font script="Jpan" typeface="Yu Gothic"/>');
    const japanese = textBox(2, 20, 20, 300, 100, para('こんにちは', { rPr: ' sz="1800"' }).replace('lang="en-US"', 'lang="ja-JP"'), { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const fontSession = await openFixture(`<p:sld ${NS}>${tree(japanese)}</p:sld>`, { theme: japaneseTheme });
    try { expect(fontSession.document.slides[0].objects[0].text.paragraphs[0].runs[0].extensions.pptxAppearance.resolved.fontFamilyEastAsia).toBe('Yu Gothic'); }
    finally { fontSession.dispose(); }
  });

  it('resolves inherited colours with slide overrides and preserves explicit CS fonts', async () => {
    const mappedMaster = `<p:sldMaster ${NS}>${tree('')}<p:clrMap bg1="lt1" tx1="dk1"/><p:txStyles><p:otherStyle><a:lvl1pPr><a:defRPr sz="1800"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="Arial"/></a:defRPr></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>`;
    const box = textBox(2, 20, 20, 300, 100, '<a:p><a:r><a:rPr sz="1800"></a:rPr><a:t>Native</a:t></a:r></a:p>', { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const slide = `<p:sld ${NS}>${tree(box)}<p:clrMapOvr><a:overrideClrMapping tx1="lt1"/></p:clrMapOvr></p:sld>`;
    const bytes = await sourceReady(await buildPptx({ theme, master: mappedMaster, layout: emptyLayout, slides: [{ xml: slide }] }));
    const session = await openPresentation(bytes, { format: 'pptx', xml });
    try { expect(session.document.slides[0].objects[0].text.paragraphs[0].runs[0].extensions.pptxAppearance.resolved.color).toBe('#FFFFFF'); }
    finally { session.dispose(); }

    const supplemental = theme.replace('<a:latin typeface="Arial"/><a:ea typeface="Noto Sans JP"/><a:cs typeface="Amiri"/>', '<a:latin typeface="Arial"/><a:ea typeface="Noto Sans JP"/><a:cs typeface="Amiri"/><a:font script="Arab" typeface="Noto Naskh Arabic"/>');
    const arabic = textBox(2, 20, 20, 300, 100, para('مرحبا', { rPr: ' sz="1800"', rKids: '<a:cs typeface="Tahoma"/>' }).replace('lang="en-US"', 'lang="ar-SA"'), { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const fontSession = await openFixture(`<p:sld ${NS}>${tree(arabic)}</p:sld>`, { theme: supplemental });
    try { expect(fontSession.document.slides[0].objects[0].text.paragraphs[0].runs[0].extensions.pptxAppearance.resolved.fontFamilyComplexScript).toBe('Tahoma'); }
    finally { fontSession.dispose(); }
  });

  it('substitutes bgRef colours into theme phClr backgrounds in the consuming context', async () => {
    const placeholderTheme = theme.replace(/<a:bgFillStyleLst>[\s\S]*?<\/a:bgFillStyleLst>/, '<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst>');
    const master = `<p:sldMaster ${NS}>${tree('').replace('<p:cSld>', '<p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg>')}<p:clrMap bg1="dk1"/></p:sldMaster>`;
    const session = await openFixture(`<p:sld ${NS}>${tree(shape(2, 'rect', 20, 20, 200, 100))}</p:sld>`, { theme: placeholderTheme, master, layout: emptyLayout });
    try {
      expect(session.document.themes[0].extensions.pptxBackgroundFillDefinitions[0]).toEqual({ kind: 'placeholder', transforms: [] });
      expect(session.document.masters[0].extensions.stagecraftLayoutSummary.background).toEqual({ kind: 'solid', color: '#000000' });
      expect(session.document.slides[0].extensions.stagecraftSlideAppearance.background).toEqual({ kind: 'solid', color: '#000000' });
    } finally { session.dispose(); }

    const mappingSlide = `<p:sld ${NS}>${tree(shape(2, 'rect', 20, 20, 200, 100))}<p:clrMapOvr><a:overrideClrMapping bg1="lt1"/></p:clrMapOvr></p:sld>`;
    const mapped = await openFixture(mappingSlide, { theme: placeholderTheme, master, layout: emptyLayout });
    try { expect(mapped.document.slides[0].extensions.stagecraftSlideAppearance.background).toEqual({ kind: 'solid', color: '#FFFFFF' }); }
    finally { mapped.dispose(); }

    const srgbMaster = `<p:sldMaster ${NS}>${tree('').replace('<p:cSld>', '<p:cSld><p:bg><p:bgRef idx="1001"><a:srgbClr val="ABCDEF"/></p:bgRef></p:bg>')}<p:clrMap bg1="dk1"/></p:sldMaster>`;
    const srgb = await openFixture(`<p:sld ${NS}>${tree(shape(2, 'rect', 20, 20, 200, 100))}</p:sld>`, { theme: placeholderTheme, master: srgbMaster, layout: emptyLayout });
    try {
      const { masters, slides } = srgb.document;
      expect(masters[0].extensions.stagecraftLayoutSummary.background).toEqual({ kind: 'solid', color: '#ABCDEF' });
      expect(slides[0].extensions.stagecraftSlideAppearance.background).toEqual({ kind: 'solid', color: '#ABCDEF' });
      expect(isNativeLayoutAppearanceValid(masters[0], srgb.document)).toBe(true);
      expect(isNativeSlideAppearanceValid(slides[0], srgb.document)).toBe(true);
    } finally { srgb.dispose(); }

    const transformedTheme = placeholderTheme.replace('<a:schemeClr val="phClr"/>', '<a:schemeClr val="phClr"><a:lumMod val="50000"/></a:schemeClr>');
    const whiteMaster = master.replace('bg1="dk1"', 'bg1="lt1"');
    const transformed = await openFixture(`<p:sld ${NS}>${tree(shape(2, 'rect', 20, 20, 200, 100))}</p:sld>`, { theme: transformedTheme, master: whiteMaster, layout: emptyLayout });
    try { expect(transformed.document.masters[0].extensions.stagecraftLayoutSummary.background).toEqual({ kind: 'solid', color: '#808080' }); }
    finally { transformed.dispose(); }

    const alphaTheme = placeholderTheme.replace('<a:schemeClr val="phClr"/>', '<a:schemeClr val="phClr"><a:alpha val="50000"/></a:schemeClr>');
    const unsupported = await openFixture(`<p:sld ${NS}>${tree(shape(2, 'rect', 20, 20, 200, 100))}</p:sld>`, { theme: alphaTheme, master, layout: emptyLayout });
    try { expect(unsupported.document.masters[0].extensions.stagecraftLayoutSummary).toBeUndefined(); }
    finally { unsupported.dispose(); }

    const noColourRef = master.replace('<a:schemeClr val="bg1"/>', '');
    const unresolved = await openFixture(`<p:sld ${NS}>${tree(shape(2, 'rect', 20, 20, 200, 100))}</p:sld>`, { theme: placeholderTheme, master: noColourRef, layout: emptyLayout });
    try { expect(unresolved.document.masters[0].extensions.stagecraftLayoutSummary).toBeUndefined(); }
    finally { unresolved.dispose(); }
  });

  const placeholderTheme = theme.replace(/<a:bgFillStyleLst>[\s\S]*?<\/a:bgFillStyleLst>/, '<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst>');
  const fixedTheme = theme.replace(/<a:bgFillStyleLst>[\s\S]*?<\/a:bgFillStyleLst>/, '<a:bgFillStyleLst><a:solidFill><a:schemeClr val="accent1"/></a:solidFill></a:bgFillStyleLst>');
  const noneTheme = theme.replace(/<a:bgFillStyleLst>[\s\S]*?<\/a:bgFillStyleLst>/, '<a:bgFillStyleLst><a:noFill/></a:bgFillStyleLst>');
  it.each([
    ['direct sRGB bgPr', theme, '<p:bg><p:bgPr><a:solidFill><a:srgbClr val="ABCDEF"/></a:solidFill></p:bgPr></p:bg>'],
    ['direct scheme bgPr', theme, '<p:bg><p:bgPr><a:solidFill><a:schemeClr val="tx1"/></a:solidFill></p:bgPr></p:bg>'],
    ['direct noFill bgPr', theme, '<p:bg><p:bgPr><a:noFill/></p:bgPr></p:bg>'],
    ['placeholder sRGB bgRef', placeholderTheme, '<p:bg><p:bgRef idx="1001"><a:srgbClr val="ABCDEF"/></p:bgRef></p:bg>'],
    ['placeholder scheme bgRef', placeholderTheme, '<p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg>'],
    ['placeholder system bgRef', placeholderTheme, '<p:bg><p:bgRef idx="1001"><a:sysClr val="windowText" lastClr="123456"/></p:bgRef></p:bg>'],
    ['fixed scheme bgRef', fixedTheme, '<p:bg><p:bgRef idx="1001"><a:srgbClr val="ABCDEF"/></p:bgRef></p:bg>'],
    ['noFill theme bgRef', noneTheme, '<p:bg><p:bgRef idx="1001"><a:srgbClr val="ABCDEF"/></p:bgRef></p:bg>'],
    ['theme bg1 fallback', theme, null],
  ])('keeps %s backgrounds valid across projected summaries', async (_name, fixtureTheme, background) => {
    const master = background ? emptyMaster.replace('<p:cSld>', `<p:cSld>${background}`) : emptyMaster;
    const session = await openFixture(`<p:sld ${NS}>${tree(shape(2, 'rect', 20, 20, 200, 100))}</p:sld>`, { theme: fixtureTheme, master, layout: emptyLayout });
    try {
      const [projectedMaster] = session.document.masters;
      const [layout] = session.document.layouts;
      const [slide] = session.document.slides;
      for (const [entity, proof] of [[projectedMaster, projectedMaster.extensions.stagecraftLayoutSummary], [layout, layout.extensions.stagecraftLayoutSummary], [slide, slide.extensions.stagecraftSlideAppearance]]) {
        expect(proof).toBeDefined();
        expect(isNativeAppearanceBackgroundValid(proof.background)).toBe(true);
        expect(entity === slide ? isNativeSlideAppearanceValid(entity, session.document) : isNativeLayoutAppearanceValid(entity, session.document)).toBe(true);
      }
    } finally { session.dispose(); }
  });

  it.each([
    ['transformed sRGB child', '<p:bg><p:bgRef idx="1001"><a:srgbClr val="ABCDEF"><a:alpha val="50000"/></a:srgbClr></p:bgRef></p:bg>', false],
    ['sRGB child with placeholder transform', '<p:bg><p:bgRef idx="1001"><a:srgbClr val="ABCDEF"/></p:bgRef></p:bg>', true],
    ['missing child', '<p:bg><p:bgRef idx="1001"/></p:bg>', false],
  ])('refuses unsupported bgRef substitution: %s', async (_name, background, transformed) => {
    const placeholderTheme = theme.replace(/<a:bgFillStyleLst>[\s\S]*?<\/a:bgFillStyleLst>/, '<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst>');
    const fixtureTheme = transformed ? placeholderTheme.replace('<a:schemeClr val="phClr"/>', '<a:schemeClr val="phClr"><a:lumMod val="50000"/></a:schemeClr>') : placeholderTheme;
    const master = emptyMaster.replace('<p:cSld>', `<p:cSld>${background}`);
    const session = await openFixture(`<p:sld ${NS}>${tree(shape(2, 'rect', 20, 20, 200, 100))}</p:sld>`, { theme: fixtureTheme, master, layout: emptyLayout });
    try {
      const [projectedMaster] = session.document.masters;
      const [layout] = session.document.layouts;
      const [slide] = session.document.slides;
      expect(projectedMaster.extensions.stagecraftLayoutSummary).toBeUndefined();
      expect(layout.extensions.stagecraftLayoutSummary).toBeUndefined();
      expect(slide.extensions.stagecraftSlideAppearance).toBeUndefined();
    } finally { session.dispose(); }
  });

  it('re-resolves overridden inherited backgrounds and maps default colours once', async () => {
    const backgroundLayout = emptyLayout.replace('<p:cSld>', '<p:cSld><p:bg><p:bgPr><a:solidFill><a:schemeClr val="tx1"/></a:solidFill></p:bgPr></p:bg>');
    const mappedMaster = `<p:sldMaster ${NS}>${tree('')}<p:clrMap bg1="lt1" tx1="dk1"/></p:sldMaster>`;
    const slide = `<p:sld ${NS}>${tree(shape(2, 'rect', 20, 20, 200, 100))}<p:clrMapOvr><a:overrideClrMapping tx1="lt1"/></p:clrMapOvr></p:sld>`;
    const backgroundSession = await openFixture(slide, { master: mappedMaster, layout: backgroundLayout });
    try {
      expect(backgroundSession.document.slides[0].extensions.pptxColorMapOverride).toBe('mapping');
      expect(backgroundSession.document.layouts[0].extensions.stagecraftLayoutSummary.background).toEqual({ kind: 'solid', color: '#000000' });
      expect(backgroundSession.document.slides[0].extensions.stagecraftSlideAppearance.background).toEqual({ kind: 'solid', color: '#FFFFFF' });
    }
    finally { backgroundSession.dispose(); }

    const chainedMaster = `<p:sldMaster ${NS}>${tree('')}<p:clrMap bg1="accent1" tx1="accent1" accent1="accent2"/></p:sldMaster>`;
    const text = textBox(2, 20, 20, 300, 100, para('Native', { rPr: ' sz="1800"', rKids: '<a:latin typeface="Arial"/>' }), { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const chained = await openFixture(`<p:sld ${NS}>${tree(text)}</p:sld>`, { master: chainedMaster });
    try {
      expect(chained.document.slides[0].objects[0].text.paragraphs[0].runs[0].extensions.pptxAppearance.resolved.color).toBe('#4472C4');
      expect(chained.document.slides[0].extensions.stagecraftSlideAppearance.background).toEqual({ kind: 'solid', color: '#4472C4' });
    } finally { chained.dispose(); }
  });

  it('inherits master backgrounds through masterClrMapping on layouts and slides', async () => {
    const master = `<p:sldMaster ${NS}>${tree('').replace('<p:cSld>', '<p:cSld><p:bg><p:bgPr><a:solidFill><a:schemeClr val="tx1"/></a:solidFill></p:bgPr></p:bg>')}<p:clrMap bg1="lt1" tx1="dk1"/></p:sldMaster>`;
    const masterMappingLayout = emptyLayout.replace('</p:sldLayout>', '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>');
    const layoutSession = await openFixture(`<p:sld ${NS}>${tree(shape(2, 'rect', 20, 20, 200, 100))}</p:sld>`, { master, layout: masterMappingLayout });
    try {
      expect(layoutSession.document.layouts[0].extensions.pptxColorMapOverride).toBe('master');
      expect(layoutSession.document.layouts[0].extensions.stagecraftLayoutSummary.background).toEqual({ kind: 'solid', color: '#000000' });
      expect(layoutSession.document.slides[0].extensions.stagecraftSlideAppearance.background).toEqual({ kind: 'solid', color: '#000000' });
    } finally { layoutSession.dispose(); }

    const masterMappingSlide = `<p:sld ${NS}>${tree(shape(2, 'rect', 20, 20, 200, 100))}<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
    const slideSession = await openFixture(masterMappingSlide, { master, layout: emptyLayout });
    try {
      expect(slideSession.document.slides[0].extensions.pptxColorMapOverride).toBe('master');
      expect(slideSession.document.slides[0].extensions.stagecraftSlideAppearance.background).toEqual({ kind: 'solid', color: '#000000' });
    } finally { slideSession.dispose(); }
  });

  it('uses the layout override for slide masterClrMapping (CLRMAP-NATIVE-codex.md)', async () => {
    const master = `<p:sldMaster ${NS}>${tree('').replace('<p:cSld>', '<p:cSld><p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill></p:bgPr></p:bg>')}<p:clrMap bg1="lt1"/></p:sldMaster>`;
    const mappingLayout = emptyLayout.replace('</p:sldLayout>', '<p:clrMapOvr><a:overrideClrMapping bg1="dk1"/></p:clrMapOvr></p:sldLayout>');
    const masterMappingSlide = `<p:sld ${NS}>${tree(shape(2, 'rect', 20, 20, 200, 100))}<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
    const session = await openFixture(masterMappingSlide, { master, layout: mappingLayout });
    try {
      const [projectedMaster] = session.document.masters;
      const [layout] = session.document.layouts;
      const [slide] = session.document.slides;
      expect(projectedMaster.extensions.stagecraftLayoutSummary.background).toEqual({ kind: 'solid', color: '#FFFFFF' });
      expect(layout.extensions.stagecraftLayoutSummary.background).toEqual({ kind: 'solid', color: '#000000' });
      expect(slide.extensions.stagecraftSlideAppearance.background).toEqual({ kind: 'solid', color: '#000000' });
      expect(isNativeLayoutAppearanceValid(layout, session.document)).toBe(true);
      expect(isNativeSlideAppearanceValid(slide, session.document)).toBe(true);
    } finally { session.dispose(); }
  });

  it('inherits literal backgrounds under mapping overrides and uses the effective bg1 fallback map', async () => {
    const literalMaster = `<p:sldMaster ${NS}>${tree('').replace('<p:cSld>', '<p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></p:bgPr></p:bg>')}<p:clrMap bg1="dk1"/></p:sldMaster>`;
    const mappingSlide = `<p:sld ${NS}>${tree(shape(2, 'rect', 20, 20, 200, 100))}<p:clrMapOvr><a:overrideClrMapping bg1="lt1"/></p:clrMapOvr></p:sld>`;
    const literal = await openFixture(mappingSlide, { master: literalMaster, layout: emptyLayout });
    try { expect(literal.document.slides[0].extensions.stagecraftSlideAppearance.background).toEqual({ kind: 'solid', color: '#FF0000' }); }
    finally { literal.dispose(); }

    const fallbackMaster = `<p:sldMaster ${NS}>${tree('')}<p:clrMap bg1="dk1"/></p:sldMaster>`;
    const fallback = await openFixture(mappingSlide, { master: fallbackMaster, layout: emptyLayout });
    try { expect(fallback.document.slides[0].extensions.stagecraftSlideAppearance.background).toEqual({ kind: 'solid', color: '#FFFFFF' }); }
    finally { fallback.dispose(); }
  });

  it('uses the last run only when end-run properties are absent', async () => {
    const box = textBox(2, 20, 20, 300, 100, '<a:p><a:r><a:rPr sz="1800"><a:latin typeface="Arial"/></a:rPr><a:t>Native</a:t></a:r></a:p>', { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const session = await openFixture(`<p:sld ${NS}>${tree(box)}</p:sld>`);
    try {
      const object = session.document.slides[0].objects[0];
      expect(proof(object).text.paragraphs[0].endRun).toEqual(object.text.paragraphs[0].runs[0].extensions.pptxAppearance.resolved);
    } finally { session.dispose(); }

    for (const end of ['<a:endParaRPr sz="bad"/>', '<a:endParaRPr sz="3600"><a:solidFill><a:srgbClr val="112233"><a:alpha val="50000"/></a:srgbClr></a:solidFill></a:endParaRPr>']) {
      const invalid = textBox(2, 20, 20, 300, 100, `<a:p><a:r><a:rPr sz="1800"><a:latin typeface="Arial"/></a:rPr><a:t>Native</a:t></a:r>${end}</a:p>`, { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
      const refused = await openFixture(`<p:sld ${NS}>${tree(invalid)}</p:sld>`);
      try { expect(proof(refused.document.slides[0].objects[0])).toBeUndefined(); }
      finally { refused.dispose(); }
    }
  });

  it('refuses style references when resolved theme style vectors are unavailable', async () => {
    const objectXml = shape(2, 'rect', 20, 20, 200, 100, '', '<p:style><a:fillRef idx="1001"/><a:lnRef idx="1001"/></p:style>');
    const bytes = await sourceReady(await buildPptx({ theme, master: emptyMaster, layout: emptyLayout, slides: [{ xml: `<p:sld ${NS}>${tree(objectXml)}</p:sld>` }] }));
    const zip = await JSZip.loadAsync(bytes);
    const session = await openPresentation(bytes, { format: 'pptx', xml });
    try {
      delete session.document.themes[0].extensions.pptxFillStyles;
      delete session.document.themes[0].extensions.pptxLineStyles;
      session.document.themes[0].source = null;
      delete session.document.slides[0].objects[0].extensions.stagecraftNativeAppearance;
      await projectNativeAppearance(session.document, zip, xml);
      expect(proof(session.document.slides[0].objects[0])).toBeUndefined();
    } finally { session.dispose(); }
  });

  it.each(['b="maybe"', 'i="maybe"'])('refuses invalid inherited boolean %s', async attribute => {
    const master = `<p:sldMaster ${NS}>${tree('')}<p:clrMap bg1="lt1" tx1="dk1"/><p:txStyles><p:otherStyle><a:lvl1pPr><a:defRPr sz="1800" ${attribute}/></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>`;
    const box = textBox(2, 20, 20, 300, 100, para('Native', { rPr: ' sz="1800"', rKids: '<a:latin typeface="Arial"/>' }), { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const bytes = await sourceReady(await buildPptx({ theme, master, layout: emptyLayout, slides: [{ xml: `<p:sld ${NS}>${tree(box)}</p:sld>` }] }));
    const session = await openPresentation(bytes, { format: 'pptx', xml });
    try { expect(proof(session.document.slides[0].objects[0])).toBeUndefined(); }
    finally { session.dispose(); }
  });

  it('covers inherited boolean/language defaults and malformed canonical mappings', async () => {
    const inheritedMaster = `<p:sldMaster ${NS}>${tree('')}<p:clrMap bg1="lt1" tx1="dk1"/><p:txStyles><p:otherStyle><a:lvl1pPr><a:defRPr sz="1800" b="true" i="false" lang="ar-SA"><a:latin typeface="Arial"/></a:defRPr></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>`;
    const supplemental = theme.replace('<a:latin typeface="Arial"/><a:ea typeface="Noto Sans JP"/><a:cs typeface="Amiri"/>', '<a:latin typeface="Arial"/><a:ea typeface="Noto Sans JP"/><a:cs typeface="Amiri"/><a:font script="Arab" typeface="Noto Naskh Arabic"/>');
    const box = textBox(2, 20, 20, 300, 100, '<a:p><a:r><a:rPr sz="1800"></a:rPr><a:t>مرحبا</a:t></a:r></a:p>', { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const bytes = await sourceReady(await buildPptx({ theme: supplemental, master: inheritedMaster, layout: emptyLayout, slides: [{ xml: `<p:sld ${NS}>${tree(box)}</p:sld>` }] }));
    const zip = await JSZip.loadAsync(bytes);
    const session = await openPresentation(bytes, { format: 'pptx', xml });
    try {
      expect(session.document.slides[0].objects[0].text.paragraphs[0].runs[0].extensions.pptxAppearance.resolved)
        .toMatchObject({ bold: true, italic: false, fontFamilyComplexScript: 'Arial' });
      const document = session.document;
      document.slides[0].objects[0].text.paragraphs.push(structuredClone(document.slides[0].objects[0].text.paragraphs[0]));
      await projectNativeAppearance(document, zip, xml);
      expect(proof(document.slides[0].objects[0])).toBeDefined();
      document.slides[0].objects[0].text.paragraphs[0].runs.push(structuredClone(document.slides[0].objects[0].text.paragraphs[0].runs[0]));
      await projectNativeAppearance(document, zip, xml);
      expect(proof(document.slides[0].objects[0])).toBeDefined();
    } finally { session.dispose(); }
  });

  it('refuses empty inherited text, unsupported presets and cyclic backgrounds', async () => {
    const noSizeMaster = `<p:sldMaster ${NS}>${tree('')}<p:clrMap bg1="lt1" tx1="dk1"/><p:txStyles><p:otherStyle><a:lvl1pPr><a:defRPr><a:latin typeface="Arial"/></a:defRPr></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>`;
    const empty = textBox(2, 20, 20, 300, 100, '<a:p/>', { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const emptyBytes = await sourceReady(await buildPptx({ theme, master: noSizeMaster, layout: emptyLayout, slides: [{ xml: `<p:sld ${NS}>${tree(empty)}</p:sld>` }] }));
    const emptySession = await openPresentation(emptyBytes, { format: 'pptx', xml });
    try { expect(proof(emptySession.document.slides[0].objects[0])).toBeUndefined(); }
    finally { emptySession.dispose(); }

    const triangle = await openFixture(`<p:sld ${NS}>${tree(shape(2, 'triangle', 20, 20, 200, 100))}</p:sld>`);
    try { expect(proof(triangle.document.slides[0].objects[0])).toBeUndefined(); }
    finally { triangle.dispose(); }

    const objectXml = shape(2, 'rect', 20, 20, 200, 100);
    const bytes = await sourceReady(await buildPptx({ theme, master: emptyMaster, layout: emptyLayout, slides: [{ xml: `<p:sld ${NS}>${tree(objectXml)}</p:sld>` }] }));
    const zip = await JSZip.loadAsync(bytes);
    const cyclic = await openPresentation(bytes, { format: 'pptx', xml });
    try {
      cyclic.document.layouts[0].masterId = cyclic.document.layouts[0].id;
      delete cyclic.document.slides[0].extensions.stagecraftSlideAppearance;
      await projectNativeAppearance(cyclic.document, zip, xml);
      expect(cyclic.document.slides[0].extensions.stagecraftSlideAppearance).toBeUndefined();
      cyclic.document.slides[0].layoutId = undefined;
      cyclic.document.slides[0].masterId = cyclic.document.masters[0].id;
      cyclic.document.masters[0].masterId = cyclic.document.masters[0].id;
      await projectNativeAppearance(cyclic.document, zip, xml);
      expect(cyclic.document.slides[0].extensions.stagecraftSlideAppearance).toBeUndefined();
    } finally { cyclic.dispose(); }
  });

  it('covers none and unavailable theme style vectors', async () => {
    const noneTheme = theme.replace(/<a:fillStyleLst>[\s\S]*?<\/a:fillStyleLst>/, '<a:fillStyleLst><a:noFill/></a:fillStyleLst>')
      .replace(/<a:bgFillStyleLst>[\s\S]*?<\/a:bgFillStyleLst>/, '<a:bgFillStyleLst><a:noFill/></a:bgFillStyleLst>');
    const styled = shape(2, 'rect', 20, 20, 200, 100, '', '<p:style><a:fillRef idx="1001"/></p:style>');
    const noneSession = await openFixture(`<p:sld ${NS}>${tree(styled).replace('<p:cSld>', '<p:cSld><p:bg><p:bgRef idx="1001"/></p:bg>')}</p:sld>`, { theme: noneTheme });
    try {
      expect(proof(noneSession.document.slides[0].objects[0]).fill).toEqual({ kind: 'none' });
      expect(noneSession.document.slides[0].extensions.stagecraftSlideAppearance.background).toEqual({ kind: 'none' });
    } finally { noneSession.dispose(); }

    const bgBytes = await sourceReady(await buildPptx({ theme, master: emptyMaster, layout: emptyLayout, slides: [{ xml: `<p:sld ${NS}>${tree(shape(2, 'rect', 20, 20, 200, 100)).replace('<p:cSld>', '<p:cSld><p:bg><p:bgRef idx="1001"/></p:bg>')}</p:sld>` }] }));
    const bgZip = await JSZip.loadAsync(bgBytes);
    const unavailable = await openPresentation(bgBytes, { format: 'pptx', xml });
    try {
      unavailable.document.themes[0].source = null;
      delete unavailable.document.slides[0].extensions.stagecraftSlideAppearance;
      await projectNativeAppearance(unavailable.document, bgZip, xml);
      expect(unavailable.document.slides[0].extensions.stagecraftSlideAppearance).toBeUndefined();
    } finally { unavailable.dispose(); }
  });

  it('parses each source part once per appearance projection pass', async () => {
    const objects = shape(2, 'rect', 20, 20, 200, 100) + shape(3, 'ellipse', 40, 40, 200, 100);
    const bytes = await sourceReady(await buildPptx({ theme, master: emptyMaster, layout: emptyLayout, slides: [{ xml: `<p:sld ${NS}>${tree(objects)}</p:sld>` }] }));
    const zip = await JSZip.loadAsync(bytes);
    const session = await openPresentation(bytes, { format: 'pptx', xml });
    try {
      for (const object of session.document.slides[0].objects) delete object.extensions.stagecraftNativeAppearance;
      let slideParses = 0;
      const countingXml = { ...xml, parse: text => { if (text.includes('<p:sld ')) slideParses++; return xml.parse(text); } };
      await projectNativeAppearance(session.document, zip, countingXml);
      expect(slideParses).toBe(1);
    } finally { session.dispose(); }
  });

  it('keeps appearance projection fail-closed when source parts or relationships are unavailable', async () => {
    await expect(projectNativeAppearance({ extensions: { sourceFormat: 'odp' } }, new JSZip(), xml)).resolves.toBeUndefined();
    const session = await openFixture(`<p:sld ${NS}>${tree(shape(2, 'rect', 20, 20, 200, 100))}</p:sld>`);
    try {
      const document = session.document;
      document.relationships = [];
      document.themes[0].source = null;
      document.masters[0].source = null;
      document.layouts[0].source = null;
      document.slides[0].source = null;
      for (const entity of [...document.masters, ...document.layouts, ...document.slides]) {
        delete entity.extensions?.stagecraftLayoutSummary;
        delete entity.extensions?.stagecraftSlideAppearance;
        delete entity.extensions?.stagecraftNativeAppearance;
      }
      await projectNativeAppearance(document, new JSZip(), xml);
      expect(document.slides[0].extensions.stagecraftSlideAppearance).toBeUndefined();

      const broken = structuredClone(document);
      broken.themes[0].source = { part: 'missing.xml' };
      broken.masters[0].source = { part: 'missing.xml' };
      broken.layouts[0].source = { part: 'missing.xml' };
      broken.slides[0].source = { part: 'missing.xml' };
      await expect(projectNativeAppearance(broken, new JSZip(), xml)).resolves.toBeUndefined();

      const missingPresentation = structuredClone(broken);
      missingPresentation.relationships = [{ type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument', target: 'missing.xml' }];
      await expect(projectNativeAppearance(missingPresentation, new JSZip(), xml)).resolves.toBeUndefined();

      const objectXml = textBox(2, 20, 20, 300, 100, para('Native', { rPr: ' sz="1800"', rKids: '<a:latin typeface="Arial"/>' }), { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
      const bytes = await sourceReady(await buildPptx({ theme, master: emptyMaster, layout: emptyLayout, slides: [{ xml: `<p:sld ${NS}>${tree(objectXml)}</p:sld>` }] }));
      const zip = await JSZip.loadAsync(bytes);
      const detached = await openPresentation(bytes, { format: 'pptx', xml });
      try {
        detached.document.slides[0].layoutId = undefined;
        detached.document.slides[0].masterId = undefined;
        delete detached.document.slides[0].extensions.stagecraftSlideAppearance;
        await projectNativeAppearance(detached.document, zip, xml);
        expect(detached.document.slides[0].extensions.stagecraftSlideAppearance).toBeUndefined();
        detached.document.slides[0].themeId = detached.document.themes[0].id;
        await projectNativeAppearance(detached.document, zip, xml);
        expect(detached.document.slides[0].extensions.stagecraftSlideAppearance).toBeDefined();
        expect(proof(detached.document.slides[0].objects[0])).toBeDefined();
        detached.document.slides[0].themeId = 'missing-theme';
        delete detached.document.slides[0].extensions.stagecraftSlideAppearance;
        delete detached.document.slides[0].objects[0].extensions.stagecraftNativeAppearance;
        await projectNativeAppearance(detached.document, zip, xml);
        expect(detached.document.slides[0].extensions.stagecraftSlideAppearance).toBeUndefined();
        expect(proof(detached.document.slides[0].objects[0])).toBeUndefined();
        detached.document.slides[0].themeId = detached.document.themes[0].id;
        detached.document.slides[0].objects[0].text.paragraphs[0].style = undefined;
        delete detached.document.slides[0].objects[0].extensions.stagecraftNativeAppearance;
        await projectNativeAppearance(detached.document, zip, xml);
        expect(proof(detached.document.slides[0].objects[0])).toBeDefined();
        detached.document.layouts[0].masterId = undefined;
        detached.document.layouts[0].themeId = detached.document.themes[0].id;
        delete detached.document.layouts[0].extensions.stagecraftLayoutSummary;
        await projectNativeAppearance(detached.document, zip, xml);
        expect(detached.document.layouts[0].extensions.stagecraftLayoutSummary).toBeDefined();
      } finally { detached.dispose(); }
    } finally { session.dispose(); }
  });

  it('covers direct colour boundaries through the source projection module', () => {
    const node = value => xml.parse(`<x xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${value}</x>`).documentElement.firstElementChild;
    expect(resolvePptxColor(node('<a:srgbClr val="#112233"/>'))).toBe('#112233');
    expect(resolvePptxColor(node('<a:sysClr val="window" lastClr="ABCDEF"/>'))).toBe('#ABCDEF');
    expect(resolvePptxColor(node('<a:schemeClr val="accent1"/>'), { accent1: '#445566' })).toBe('#445566');
    expect(resolvePptxColor(node('<a:sysClr val="window"/>'))).toBeNull();
    expect(resolvePptxColor(node('<a:unknownClr/>'))).toBeNull();
    expect(resolvePptxColor(null)).toBeNull();
    expect(resolvePptxColor(node('<a:srgbClr val="112233"><a:lumMod val="9007199254740992"/></a:srgbClr>'))).toBeNull();
    expect(resolvePptxColor(node('<a:srgbClr val="112233"><a:lumMod/></a:srgbClr>'))).toBeNull();
    expect(resolvePptxColor(node('<a:srgbClr val="bad"/>'))).toBeNull();
    expect(resolvePptxColor(node('<a:sysClr val="window" lastClr="#ABCDEF"/>'))).toBe('#ABCDEF');
    expect(resolvePptxColor(node('<a:schemeClr val="tx1"/>'), { dk1: '#112233' }, { tx1: 'dk1' })).toBe('#112233');
    expect(resolvePptxColor(node('<a:schemeClr val="missing"/>'), {}, {})).toBeNull();
    for (const value of ['FF0000', 'FFFF00', '00FF00', '00FFFF', '0000FF', 'FF00FF', '12FF34', '1234FF', 'FF1234', '8000FF']) {
      expect(resolvePptxColor(node(`<a:srgbClr val="${value}"><a:lumMod val="50000"/></a:srgbClr>`))).toMatch(/^#[0-9A-F]{6}$/);
    }
  });

  it('resolves XML boolean spellings and rejects mirrored transforms', async () => {
    for (const [bold, italic] of [['true', 'false'], ['false', 'true']]) {
      const box = textBox(2, 20, 20, 300, 100, para('Native', { rPr: ` sz="1800" b="${bold}" i="${italic}"`, rKids: '<a:latin typeface="Arial"/>' }), { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
      const session = await openFixture(`<p:sld ${NS}>${tree(box)}</p:sld>`);
      try {
        expect(session.document.slides[0].objects[0].text.paragraphs[0].runs[0].extensions.pptxAppearance.resolved)
          .toMatchObject({ bold: bold === 'true', italic: italic === 'true' });
      } finally { session.dispose(); }
    }
    for (const flip of ['true', '1', 'maybe']) {
      const mirrored = shape(2, 'rect', 20, 20, 200, 100).replace('<a:xfrm>', `<a:xfrm flipH="${flip}">`);
      const session = await openFixture(`<p:sld ${NS}>${tree(mirrored)}</p:sld>`);
      try { expect(proof(session.document.slides[0].objects[0])).toBeUndefined(); }
      finally { session.dispose(); }
    }
  });

  it('proves justified paragraphs and binds object context to inherited styles', async () => {
    const box = textBox(2, 20, 20, 300, 100, para('Native', { rPr: ' sz="1800"', rKids: '<a:latin typeface="Arial"/>', pPr: '<a:pPr algn="just"/>' }), { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const session = await openFixture(`<p:sld ${NS}>${tree(box)}</p:sld>`);
    try {
      const document = session.document;
      const object = document.slides[0].objects[0];
      expect(proof(object).text.paragraphs[0].alignment).toBe('justify');
      expect(isNativeObjectAppearanceValid(object, appearanceContext(document, document.slides[0]))).toBe(true);
      document.masters[0].extensions.pptxOtherTextStyle = { color: '#FF0000', fontSizePt: 30, fontFamily: 'Courier New' };
      expect(isNativeObjectAppearanceValid(object, appearanceContext(document, document.slides[0]))).toBe(false);
      document.masters[0].extensions.pptxOtherTextStyle = { fontSizePt: 18 };
      document.themes[0].extensions.pptxObjectDefaults = { spDef: true };
      expect(isNativeObjectAppearanceValid(object, appearanceContext(document, document.slides[0]))).toBe(false);
    } finally { session.dispose(); }
  });

  it('invalidates layout summaries when inherited theme background styles change', async () => {
    const session = await openFixture(`<p:sld ${NS}>${tree(shape(2, 'rect', 20, 20, 200, 100))}</p:sld>`);
    try {
      const document = session.document;
      expect(isNativeLayoutAppearanceValid(document.layouts[0], document)).toBe(true);
      document.themes[0].extensions.pptxBackgroundFillStyles[0].color = '#000000';
      expect(isNativeLayoutAppearanceValid(document.layouts[0], document)).toBe(false);
    } finally { session.dispose(); }
  });

  it('resolves colour-map overrides and refuses inherited attributes and compound strokes', async () => {
    const overrideSlide = `<p:sld ${NS}>${tree(shape(2, 'rect', 20, 20, 200, 100, '<a:solidFill><a:schemeClr val="tx1"/></a:solidFill>'))}<p:clrMapOvr><a:overrideClrMapping tx1="lt1"/></p:clrMapOvr></p:sld>`;
    const override = await openFixture(overrideSlide);
    try {
      expect(proof(override.document.slides[0].objects[0]).fill).toEqual({ kind: 'solid', color: '#FFFFFF' });
      expect(override.document.slides[0].extensions.stagecraftSlideAppearance.background).toEqual({ kind: 'solid', color: '#FFFFFF' });
    } finally { override.dispose(); }

    const unsupportedOverride = await openFixture(`<p:sld ${NS}>${tree(shape(2, 'rect', 20, 20, 200, 100))}<p:clrMapOvr><a:unknownMapping/></p:clrMapOvr></p:sld>`);
    try {
      expect(proof(unsupportedOverride.document.slides[0].objects[0])).toBeUndefined();
      expect(unsupportedOverride.document.slides[0].extensions.stagecraftSlideAppearance).toBeUndefined();
    } finally { unsupportedOverride.dispose(); }

    const centeredMaster = `<p:sldMaster ${NS}>${tree('')}<p:clrMap bg1="lt1" tx1="dk1"/><p:txStyles><p:otherStyle><a:lvl1pPr algn="ctr"><a:defRPr sz="1800"/></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>`;
    const box = textBox(2, 20, 20, 300, 100, para('Native', { rPr: ' sz="1800"', rKids: '<a:latin typeface="Arial"/>' }), { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const bytes = await sourceReady(await buildPptx({ theme, master: centeredMaster, layout: emptyLayout, slides: [{ xml: `<p:sld ${NS}>${tree(box)}</p:sld>` }] }));
    const centered = await openPresentation(bytes, { format: 'pptx', xml });
    try { expect(proof(centered.document.slides[0].objects[0])).toBeUndefined(); }
    finally { centered.dispose(); }

    for (const attributes of ['cmpd="dbl"', 'algn="in"']) {
      const line = `<a:ln w="9525" ${attributes}><a:solidFill><a:srgbClr val="112233"/></a:solidFill></a:ln>`;
      const session = await openFixture(`<p:sld ${NS}>${tree(shape(2, 'rect', 20, 20, 200, 100, line))}</p:sld>`);
      try { expect(proof(session.document.slides[0].objects[0])).toBeUndefined(); }
      finally { session.dispose(); }
    }
  });

  it('follows layout backgrounds and refuses unsupported inherited layouts', async () => {
    const solidLayout = emptyLayout.replace('<p:cSld>', '<p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></p:bgPr></p:bg>');
    const solid = await openFixture(`<p:sld ${NS}>${tree(shape(2, 'rect', 20, 20, 200, 100))}</p:sld>`, { layout: solidLayout });
    try { expect(solid.document.slides[0].extensions.stagecraftSlideAppearance.background).toEqual({ kind: 'solid', color: '#FF0000' }); }
    finally { solid.dispose(); }

    const gradientLayout = emptyLayout.replace('<p:cSld>', '<p:cSld><p:bg><p:bgPr><a:gradFill/></p:bgPr></p:bg>');
    const gradient = await openFixture(`<p:sld ${NS}>${tree(shape(2, 'rect', 20, 20, 200, 100))}</p:sld>`, { layout: gradientLayout });
    try { expect(gradient.document.slides[0].extensions.stagecraftSlideAppearance).toBeUndefined(); }
    finally { gradient.dispose(); }
  });

  it('validates referenced fill models and preserves direct stroke colours', async () => {
    const gradientTheme = theme.replace(/<a:fillStyleLst>[\s\S]*?<\/a:fillStyleLst>/, '<a:fillStyleLst><a:gradFill/></a:fillStyleLst>');
    const fillOverride = shape(2, 'rect', 20, 20, 200, 100, '', '<p:style><a:fillRef idx="1001"><a:schemeClr val="accent2"/></a:fillRef></p:style>');
    const gradient = await openFixture(`<p:sld ${NS}>${tree(fillOverride)}</p:sld>`, { theme: gradientTheme });
    try { expect(proof(gradient.document.slides[0].objects[0])).toBeUndefined(); }
    finally { gradient.dispose(); }

    const directLine = shape(2, 'rect', 20, 20, 200, 100, '<a:ln w="9525"><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></a:ln>', '<p:style><a:lnRef idx="1001"><a:schemeClr val="accent2"/></a:lnRef></p:style>');
    const stroke = await openFixture(`<p:sld ${NS}>${tree(directLine)}</p:sld>`);
    try { expect(proof(stroke.document.slides[0].objects[0]).stroke).toEqual({ kind: 'solid', color: '#FF0000', widthEmu: 9525 }); }
    finally { stroke.dispose(); }
  });

  it('accepts named major and minor font references', async () => {
    for (const [idx, expected] of [['major', 'Georgia'], ['minor', 'Arial']]) {
      const box = textBox(2, 20, 20, 300, 100, para('Native', { rPr: ' sz="1800"' }), { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' })
        .replace('<p:spPr>', `<p:style><a:fontRef idx="${idx}"/></p:style><p:spPr>`);
      const session = await openFixture(`<p:sld ${NS}>${tree(box)}</p:sld>`);
      try { expect(session.document.slides[0].objects[0].text.paragraphs[0].runs[0].extensions.pptxAppearance.resolved.fontFamily).toBe(expected); }
      finally { session.dispose(); }
    }
  });

  it('resolves theme style vectors with each use-site colour map', async () => {
    const mappedMaster = `<p:sldMaster ${NS}>${tree('')}<p:clrMap bg1="dk1" tx1="lt1" accent1="accent2"/><p:txStyles><p:otherStyle><a:lvl1pPr><a:defRPr sz="1800"/></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>`;
    const directTheme = theme.replace('<a:schemeClr val="accent1"><a:lumMod val="50000"/></a:schemeClr>', '<a:schemeClr val="accent1"/>')
      .replace('<a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="dk1"/></a:solidFill></a:ln></a:lnStyleLst>', '<a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill></a:ln></a:lnStyleLst>')
      .replace('<a:bgFillStyleLst><a:solidFill><a:schemeClr val="lt1"/></a:solidFill></a:bgFillStyleLst>', '<a:bgFillStyleLst><a:solidFill><a:schemeClr val="bg1"/></a:solidFill></a:bgFillStyleLst>');
    const styled = shape(2, 'rect', 20, 20, 200, 100, '', '<p:style><a:fillRef idx="1001"/><a:lnRef idx="1001"/></p:style>');
    const session = await openFixture(`<p:sld ${NS}>${tree(styled).replace('<p:cSld>', '<p:cSld><p:bg><p:bgRef idx="1001"/></p:bg>')}</p:sld>`, { master: mappedMaster, theme: directTheme });
    try {
      expect(proof(session.document.slides[0].objects[0])).toMatchObject({
        fill: { color: '#ED7D31' }, stroke: { color: '#FFFFFF' },
      });
      expect(session.document.slides[0].extensions.stagecraftSlideAppearance.background).toEqual({ kind: 'solid', color: '#000000' });
    } finally { session.dispose(); }
  });

  it('honours layout masterClrMapping for slide descendants', async () => {
    const mappedMaster = `<p:sldMaster ${NS}>${tree('')}<p:clrMap bg1="lt1" tx1="lt1"/><p:txStyles><p:otherStyle><a:lvl1pPr><a:defRPr sz="1800"/></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>`;
    const mappedLayout = `${emptyLayout.replace('</p:sldLayout>', '<p:clrMap tx1="dk1"/><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>')}`;
    const objectXml = shape(2, 'rect', 20, 20, 200, 100, '<a:solidFill><a:schemeClr val="tx1"/></a:solidFill>');
    const session = await openFixture(`<p:sld ${NS}>${tree(objectXml)}</p:sld>`, { master: mappedMaster, layout: mappedLayout });
    try { expect(proof(session.document.slides[0].objects[0]).fill).toEqual({ kind: 'solid', color: '#FFFFFF' }); }
    finally { session.dispose(); }
  });

  it('refuses non-default kerning and resolves supported supplemental fonts', async () => {
    const kerned = textBox(2, 20, 20, 300, 100, para('Native', { pPr: '<a:pPr><a:defRPr sz="1800" kern="0"/></a:pPr>' }), { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const kernSession = await openFixture(`<p:sld ${NS}>${tree(kerned)}</p:sld>`);
    try { expect(proof(kernSession.document.slides[0].objects[0])).toBeUndefined(); }
    finally { kernSession.dispose(); }

    const supplemental = theme.replace('<a:latin typeface="Arial"/><a:ea typeface="Noto Sans JP"/><a:cs typeface="Amiri"/>', '<a:latin typeface="Arial"/><a:ea typeface="Noto Sans JP"/><a:cs typeface="Amiri"/><a:font script="Arab" typeface="Noto Naskh Arabic"/><a:font script="Cyrl" typeface="Noto Sans Cyrillic"/>');
    const box = textBox(2, 20, 20, 300, 100, '<a:p><a:r><a:rPr sz="1800"></a:rPr><a:t>Native</a:t></a:r></a:p>', { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const fontSession = await openFixture(`<p:sld ${NS}>${tree(box)}</p:sld>`, { theme: supplemental });
    try { expect(proof(fontSession.document.slides[0].objects[0])).toBeDefined(); }
    finally { fontSession.dispose(); }

    const noLangArabic = textBox(2, 20, 20, 300, 100, '<a:p><a:r><a:rPr sz="1800"></a:rPr><a:t>مرحبا</a:t></a:r></a:p>', { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const noLangArabicSession = await openFixture(`<p:sld ${NS}>${tree(noLangArabic)}</p:sld>`, { theme: supplemental });
    try { expect(noLangArabicSession.document.slides[0].objects[0].text.paragraphs[0].runs[0].extensions.pptxAppearance.resolved.fontFamilyComplexScript).toBe('Amiri'); }
    finally { noLangArabicSession.dispose(); }

    const arabic = textBox(2, 20, 20, 300, 100, para('مرحبا', { rPr: ' sz="1800"' }).replace('lang="en-US"', 'lang="ar-SA"'), { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const arabicSession = await openFixture(`<p:sld ${NS}>${tree(arabic)}</p:sld>`, { theme: supplemental });
    try { expect(arabicSession.document.slides[0].objects[0].text.paragraphs[0].runs[0].extensions.pptxAppearance.resolved.fontFamilyComplexScript).toBe('Amiri'); }
    finally { arabicSession.dispose(); }

    const mismatched = textBox(2, 20, 20, 300, 100, para('مرحبا', { rPr: ' sz="1800"' }).replace('lang="en-US"', 'lang="hi-IN"'), { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const mismatchedSession = await openFixture(`<p:sld ${NS}>${tree(mismatched)}</p:sld>`, { theme: supplemental });
    try { expect(mismatchedSession.document.slides[0].objects[0].text.paragraphs[0].runs[0].extensions.pptxAppearance.resolved.fontFamilyComplexScript).toBe('Amiri'); }
    finally { mismatchedSession.dispose(); }

    const mixed = textBox(2, 20, 20, 300, 100, '<a:p><a:r><a:rPr sz="1800"></a:rPr><a:t>مرحبا नमस्ते</a:t></a:r></a:p>', { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const mixedSession = await openFixture(`<p:sld ${NS}>${tree(mixed)}</p:sld>`, { theme: supplemental });
    try { expect(proof(mixedSession.document.slides[0].objects[0])).toBeUndefined(); }
    finally { mixedSession.dispose(); }

    const cyrillic = textBox(2, 20, 20, 300, 100, '<a:p><a:r><a:rPr sz="1800"></a:rPr><a:t>Привет</a:t></a:r></a:p>', { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const cyrillicSession = await openFixture(`<p:sld ${NS}>${tree(cyrillic)}</p:sld>`, { theme: supplemental });
    try { expect(cyrillicSession.document.slides[0].objects[0].text.paragraphs[0].runs[0].extensions.pptxAppearance.resolved.fontFamily).toBe('Arial'); }
    finally { cyrillicSession.dispose(); }

    const mixedCyrillic = textBox(2, 20, 20, 300, 100, '<a:p><a:r><a:rPr sz="1800"></a:rPr><a:t>مرحبا Привет</a:t></a:r></a:p>', { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const mixedCyrillicSession = await openFixture(`<p:sld ${NS}>${tree(mixedCyrillic)}</p:sld>`, { theme: supplemental });
    try { expect(proof(mixedCyrillicSession.document.slides[0].objects[0])).toBeUndefined(); }
    finally { mixedCyrillicSession.dispose(); }

    const unknownMixed = textBox(2, 20, 20, 300, 100, '<a:p><a:r><a:rPr sz="1800"></a:rPr><a:t>Привет𐍈</a:t></a:r></a:p>', { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const unknownMixedSession = await openFixture(`<p:sld ${NS}>${tree(unknownMixed)}</p:sld>`, { theme: supplemental });
    try { expect(proof(unknownMixedSession.document.slides[0].objects[0])).toBeUndefined(); }
    finally { unknownMixedSession.dispose(); }

    const unknownOnly = textBox(2, 20, 20, 300, 100, '<a:p><a:r><a:rPr sz="1800"></a:rPr><a:t>𐍈</a:t></a:r></a:p>', { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const unknownOnlySession = await openFixture(`<p:sld ${NS}>${tree(unknownOnly)}</p:sld>`, { theme: supplemental });
    try { expect(proof(unknownOnlySession.document.slides[0].objects[0])).toBeUndefined(); }
    finally { unknownOnlySession.dispose(); }

    const emoji = textBox(2, 20, 20, 300, 100, '<a:p><a:r><a:rPr sz="1800"></a:rPr><a:t>Native😀</a:t></a:r></a:p>', { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const emojiSession = await openFixture(`<p:sld ${NS}>${tree(emoji)}</p:sld>`);
    try { expect(proof(emojiSession.document.slides[0].objects[0])).toBeUndefined(); }
    finally { emojiSession.dispose(); }

    const arabicDigits = textBox(2, 20, 20, 300, 100, '<a:p><a:r><a:rPr sz="1800"></a:rPr><a:t>١٢٣</a:t></a:r></a:p>', { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const digitsSession = await openFixture(`<p:sld ${NS}>${tree(arabicDigits)}</p:sld>`, { theme: supplemental });
    try { expect(digitsSession.document.slides[0].objects[0].text.paragraphs[0].runs[0].extensions.pptxAppearance.resolved.fontFamilyComplexScript).toBe('Amiri'); }
    finally { digitsSession.dispose(); }

    const mixedDigits = textBox(2, 20, 20, 300, 100, '<a:p><a:r><a:rPr sz="1800"></a:rPr><a:t>Native١٢٣</a:t></a:r></a:p>', { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const mixedDigitsSession = await openFixture(`<p:sld ${NS}>${tree(mixedDigits)}</p:sld>`, { theme: supplemental });
    try { expect(proof(mixedDigitsSession.document.slides[0].objects[0])).toBeUndefined(); }
    finally { mixedDigitsSession.dispose(); }

    const keycap = textBox(2, 20, 20, 300, 100, '<a:p><a:r><a:rPr sz="1800"></a:rPr><a:t>1️⃣</a:t></a:r></a:p>', { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const keycapSession = await openFixture(`<p:sld ${NS}>${tree(keycap)}</p:sld>`);
    try { expect(proof(keycapSession.document.slides[0].objects[0])).toBeUndefined(); }
    finally { keycapSession.dispose(); }

    const unknown = textBox(2, 20, 20, 300, 100, para('Native', { rPr: ' sz="1800"' }).replace('lang="en-US"', 'lang="xx-XX"'), { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const unknownSession = await openFixture(`<p:sld ${NS}>${tree(unknown)}</p:sld>`, { theme: supplemental });
    try { expect(proof(unknownSession.document.slides[0].objects[0])).toBeUndefined(); }
    finally { unknownSession.dispose(); }
  });

  it('refuses a slide proof when its own background is an unsupported gradient', async () => {
    const gradientBg = '<p:bg><p:bgPr><a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="FF0000"/></a:gs><a:gs pos="100000"><a:srgbClr val="0000FF"/></a:gs></a:gsLst></a:gradFill></p:bgPr></p:bg>';
    const session = await openFixture(`<p:sld ${NS}>${tree('').replace('<p:cSld>', `<p:cSld>${gradientBg}`)}</p:sld>`);
    try { expect(session.document.slides[0].extensions.stagecraftSlideAppearance).toBeUndefined(); }
    finally { session.dispose(); }
  });

  it('honours colour overrides on fillRef, lnRef and fontRef', async () => {
    const styled = `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Styled"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:style><a:fillRef idx="1001"><a:schemeClr val="accent2"/></a:fillRef><a:lnRef idx="1001"><a:schemeClr val="accent2"/></a:lnRef></p:style><p:spPr>${xfrm(20, 20, 200, 100)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:sp>`;
    const placeholderTheme = theme.replace(/<a:fillStyleLst>[\s\S]*?<\/a:fillStyleLst>/, '<a:fillStyleLst><a:solidFill><a:phClr/></a:solidFill></a:fillStyleLst>')
      .replace('<a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="dk1"/></a:solidFill></a:ln></a:lnStyleLst>', '<a:lnStyleLst><a:ln w="9525"><a:solidFill><a:phClr/></a:solidFill></a:ln></a:lnStyleLst>');
    const session = await openFixture(`<p:sld ${NS}>${tree(styled)}</p:sld>`, { theme: placeholderTheme });
    try {
      expect(proof(session.document.slides[0].objects[0])).toMatchObject({
        fill: { kind: 'solid', color: '#ED7D31' }, stroke: { kind: 'solid', color: '#ED7D31', widthEmu: 9525 },
      });
    } finally { session.dispose(); }

    const box = textBox(2, 20, 20, 300, 100, para('Native', { rPr: ' sz="1800"', rKids: '<a:latin typeface="Arial"/>' }), {
      bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>',
    }).replace('<p:spPr>', '<p:style><a:fontRef idx="1002"><a:schemeClr val="accent2"/></a:fontRef></p:style><p:spPr>');
    const textSession = await openFixture(`<p:sld ${NS}>${tree(box)}</p:sld>`);
    try {
      expect(textSession.document.slides[0].objects[0].text.paragraphs[0].runs[0].extensions.pptxAppearance.resolved.color).toBe('#ED7D31');
    } finally { textSession.dispose(); }
  });

  it('resolves inherited text colour and refuses unsupported point line spacing', async () => {
    const inheritedMaster = `<p:sldMaster ${NS}>${tree('')}<p:clrMap bg1="lt1" tx1="dk1"/><p:txStyles><p:otherStyle><a:lvl1pPr><a:defRPr sz="1800"><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></a:defRPr></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>`;
    const box = textBox(2, 20, 20, 300, 100, para('Native', { rPr: ' sz="1800"', rKids: '<a:latin typeface="Arial"/>' }), { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const bytes = await sourceReady(await buildPptx({ theme, master: inheritedMaster, layout: emptyLayout, slides: [{ xml: `<p:sld ${NS}>${tree(box)}</p:sld>` }] }));
    const session = await openPresentation(bytes, { format: 'pptx', xml });
    try {
      expect(proof(session.document.slides[0].objects[0])).toBeDefined();
      expect(session.document.slides[0].objects[0].text.paragraphs[0].runs[0].extensions.pptxAppearance.resolved.color).toBe('#FF0000');
    } finally { session.dispose(); }

    const pointSpacing = textBox(2, 20, 20, 300, 100, `<a:p><a:pPr><a:lnSpc><a:spcPts val="2400"/></a:lnSpc></a:pPr><a:r><a:rPr sz="1800"><a:latin typeface="Arial"/></a:rPr><a:t>Native</a:t></a:r></a:p>`, { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const spacingSession = await openFixture(`<p:sld ${NS}>${tree(pointSpacing)}</p:sld>`);
    try { expect(proof(spacingSession.document.slides[0].objects[0])).toBeUndefined(); }
    finally { spacingSession.dispose(); }
  });

  it('invalidates a slide proof when inherited artwork or theme colours change', async () => {
    const objectXml = shape(2, 'rect', 20, 20, 200, 100, '<a:solidFill><a:srgbClr val="112233"/></a:solidFill>');
    const session = await openFixture(`<p:sld ${NS}>${tree(objectXml)}</p:sld>`);
    try {
      const document = structuredClone(session.document);
      expect(isNativeSlideAppearanceValid(document.slides[0], document)).toBe(true);
      document.layouts[0].objects.push({ id: 'new-art', type: 'shape' });
      expect(isNativeSlideAppearanceValid(document.slides[0], document)).toBe(false);
      document.layouts[0].objects = [];
      document.themes[0].extensions.pptxColorScheme.lt1 = '#000000';
      expect(isNativeSlideAppearanceValid(document.slides[0], document)).toBe(false);
    } finally { session.dispose(); }
  });

  it.each([
    ['gradient fill', shape(2, 'rect', 20, 20, 200, 100, '<a:gradFill/>')],
    ['multiple fills', shape(2, 'rect', 20, 20, 200, 100, '<a:noFill/><a:solidFill><a:srgbClr val="112233"/></a:solidFill>')],
    ['unsupported stroke child', shape(2, 'rect', 20, 20, 200, 100, '<a:ln w="9525"><a:headEnd type="triangle"/></a:ln>')],
    ['dashed stroke', shape(2, 'rect', 20, 20, 200, 100, '<a:ln w="9525"><a:prstDash val="dash"/></a:ln>')],
    ['stroke without width', shape(2, 'rect', 20, 20, 200, 100, '<a:ln><a:solidFill><a:srgbClr val="112233"/></a:solidFill></a:ln>')],
    ['zero-width stroke', shape(2, 'rect', 20, 20, 200, 100, '<a:ln w="0"><a:solidFill><a:srgbClr val="112233"/></a:solidFill></a:ln>')],
    ['multiple stroke fills', shape(2, 'rect', 20, 20, 200, 100, '<a:ln w="9525"><a:solidFill><a:srgbClr val="112233"/></a:solidFill><a:noFill/></a:ln>')],
    ['invalid fill reference', shape(2, 'rect', 20, 20, 200, 100, '', '<p:style><a:fillRef idx="nope"/></p:style>')],
    ['missing fill reference index', shape(2, 'rect', 20, 20, 200, 100, '', '<p:style><a:fillRef/></p:style>')],
    ['unknown direct colour', shape(2, 'rect', 20, 20, 200, 100, '<a:solidFill><a:unknownClr/></a:solidFill>')],
    ['multiple fill overrides', shape(2, 'rect', 20, 20, 200, 100, '', '<p:style><a:fillRef idx="1001"><a:srgbClr val="112233"/><a:srgbClr val="445566"/></a:fillRef></p:style>')],
    ['unknown line override', shape(2, 'rect', 20, 20, 200, 100, '', '<p:style><a:lnRef idx="1001"><a:unknownClr/></a:lnRef></p:style>')],
    ['multiple line overrides', shape(2, 'rect', 20, 20, 200, 100, '', '<p:style><a:lnRef idx="1001"><a:srgbClr val="112233"/><a:srgbClr val="445566"/></a:lnRef></p:style>')],
    ['invalid line reference', shape(2, 'rect', 20, 20, 200, 100, '', '<p:style><a:lnRef idx="nope"/></p:style>')],
    ['non-adjustment geometry', shape(2, 'roundRect', 20, 20, 200, 100).replace('<a:avLst/>', '<a:avLst><a:gd name="x" fmla="val 1"/></a:avLst>')],
    ['malformed adjustment', shape(2, 'roundRect', 20, 20, 200, 100).replace('<a:avLst/>', '<a:avLst><a:gd name="adj" fmla="bad"/></a:avLst>')],
    ['missing adjustment formula', shape(2, 'roundRect', 20, 20, 200, 100).replace('<a:avLst/>', '<a:avLst><a:gd name="adj"/></a:avLst>')],
    ['out-of-range adjustment', shape(2, 'roundRect', 20, 20, 200, 100).replace('<a:avLst/>', '<a:avLst><a:gd name="adj" fmla="val 50001"/></a:avLst>')],
    ['rect adjustment', shape(2, 'rect', 20, 20, 200, 100).replace('<a:avLst/>', '<a:avLst><a:gd name="adj" fmla="val 1"/></a:avLst>')],
    ['shape effect', shape(2, 'rect', 20, 20, 200, 100, '<a:effectLst/>')],
    ['flipped shape', shape(2, 'rect', 20, 20, 200, 100).replace('<a:xfrm>', '<a:xfrm flipH="1">')],
    ['custom geometry', shape(2, 'rect', 20, 20, 200, 100).replace('<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>', '<a:custGeom/>')],
    ['missing geometry properties', shape(2, 'rect', 20, 20, 200, 100).replace(/<p:spPr>[\s\S]*?<\/p:spPr>/, '<p:spPr/>')],
    ['multiple geometries', shape(2, 'rect', 20, 20, 200, 100).replace('<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>', '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom>')],
    ['unsupported shape style', shape(2, 'rect', 20, 20, 200, 100, '', '<p:style><a:effectRef idx="2"/></p:style>')],
    ['text on non-rectangle', textBox(2, 20, 20, 200, 100, para('Native')).replace('prst="rect"', 'prst="ellipse"')],
    ['unsupported body property', textBox(2, 20, 20, 200, 100, para('Native'), { bodyPr: '<a:bodyPr vert="vert270"/>' })],
    ['placeholder text', textBox(2, 20, 20, 200, 100, para('Native')).replace('<p:nvPr/>', '<p:nvPr><p:ph type="body"/></p:nvPr>')],
    ['list text', textBox(2, 20, 20, 200, 100, para('Native', { pPr: '<a:lvl1pPr/>' }))],
    ['unsupported paragraph property', textBox(2, 20, 20, 200, 100, para('Native', { pPr: '<a:pPr rtl="1"/>' }))],
    ['bullet paragraph', textBox(2, 20, 20, 200, 100, para('Native', { pPr: '<a:pPr><a:buChar char="•"/></a:pPr>' }))],
    ['unsupported end property', textBox(2, 20, 20, 200, 100, para('Native')).replace('</a:p>', '<a:endParaRPr kern="1200"/></a:p>')],
    ['unsupported run property', textBox(2, 20, 20, 200, 100, para('Native', { rPr: ' sz="1800" kern="1200"', rKids: '<a:latin typeface="Arial"/>' }))],
    ['invalid run size', textBox(2, 20, 20, 200, 100, para('Native', { rPr: ' sz="bad"', rKids: '<a:latin typeface="Arial"/>' }))],
    ['unsupported paragraph default', textBox(2, 20, 20, 200, 100, para('Native', { pPr: '<a:pPr><a:defRPr><a:highlight/></a:defRPr></a:pPr>' }))],
    ['underlined paragraph default', textBox(2, 20, 20, 200, 100, para('Native', { pPr: '<a:pPr><a:defRPr u="sng"/></a:pPr>' }))],
    ['oversized font', textBox(2, 20, 20, 200, 100, para('Native', { rPr: ' sz="1800"', rKids: `<a:latin typeface="${'A'.repeat(20000)}"/>` }))],
    ['underlined run', textBox(2, 20, 20, 200, 100, para('Native', { rPr: ' sz="1800" u="sng"', rKids: '<a:latin typeface="Arial"/>' }))],
    ['invalid bold boolean', textBox(2, 20, 20, 200, 100, para('Native', { rPr: ' sz="1800" b="maybe"', rKids: '<a:latin typeface="Arial"/>' }))],
    ['invalid italic boolean', textBox(2, 20, 20, 200, 100, para('Native', { rPr: ' sz="1800" i="maybe"', rKids: '<a:latin typeface="Arial"/>' }))],
    ['unsupported run child', textBox(2, 20, 20, 200, 100, para('Native', { rPr: ' sz="1800"', rKids: '<a:latin typeface="Arial"/><a:highlight/>' }))],
    ['non-text run child', textBox(2, 20, 20, 200, 100, para('Native')).replace('<a:t>Native</a:t>', '<a:t>Native</a:t><a:fld id="1"/>')],
    ['invalid font reference', textBox(2, 20, 20, 200, 100, para('Native')).replace('<p:spPr>', '<p:style><a:fontRef idx="9999"/></p:style><p:spPr>')],
    ['multiple font overrides', textBox(2, 20, 20, 200, 100, para('Native')).replace('<p:spPr>', '<p:style><a:fontRef idx="1001"><a:srgbClr val="112233"/><a:srgbClr val="445566"/></a:fontRef></p:style><p:spPr>')],
    ['unknown font alias', textBox(2, 20, 20, 200, 100, para('Native', { rPr: ' sz="1800"', rKids: '<a:latin typeface="+unknown"/>' }))],
    ['overlong font', textBox(2, 20, 20, 200, 100, para('Native', { rPr: ' sz="1800"', rKids: `<a:latin typeface="${'A'.repeat(65)}"/>` }))],
    ['missing body properties', textBox(2, 20, 20, 200, 100, para('Native'), { bodyPr: '' })],
  ])('refuses unsupported native appearance input: %s', async (_name, objectXml) => {
    const session = await openFixture(`<p:sld ${NS}>${tree(objectXml)}</p:sld>`);
    try { expect(proof(session.document.slides[0].objects[0])).toBeUndefined(); }
    finally { session.dispose(); }
  });

  it('refuses inherited paragraph models that are not projected', async () => {
    const spacingMaster = `<p:sldMaster ${NS}>${tree('')}<p:clrMap bg1="lt1" tx1="dk1"/><p:txStyles><p:otherStyle><a:lvl1pPr><a:lnSpc><a:spcPts val="2400"/></a:lnSpc><a:defRPr sz="1800"/></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>`;
    const box = textBox(2, 20, 20, 300, 100, para('Native', { rPr: ' sz="1800"', rKids: '<a:latin typeface="Arial"/>' }), { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const bytes = await sourceReady(await buildPptx({ theme, master: spacingMaster, layout: emptyLayout, slides: [{ xml: `<p:sld ${NS}>${tree(box)}</p:sld>` }] }));
    const session = await openPresentation(bytes, { format: 'pptx', xml });
    try { expect(proof(session.document.slides[0].objects[0])).toBeUndefined(); }
    finally { session.dispose(); }
  });

  it.each([
    ['unsupported inherited attribute', '<a:defRPr baseline="1"/>'],
    ['underlined inherited run', '<a:defRPr u="sng"/>'],
    ['invalid inherited size', '<a:defRPr sz="bad"/>'],
    ['undersized inherited run', '<a:defRPr sz="99"/>'],
    ['oversized inherited run', '<a:defRPr sz="400001"/>'],
    ['empty inherited fill', '<a:defRPr><a:solidFill/></a:defRPr>'],
    ['unknown inherited colour', '<a:defRPr><a:solidFill><a:unknownClr/></a:solidFill></a:defRPr>'],
    ['unknown inherited font', '<a:defRPr><a:latin typeface="+unknown"/></a:defRPr>'],
    ['unsupported inherited child', '<a:defRPr><a:highlight/></a:defRPr>'],
  ])('refuses unsupported inherited text style: %s', async (_name, defRPr) => {
    const master = `<p:sldMaster ${NS}>${tree('')}<p:clrMap bg1="lt1" tx1="dk1"/><p:txStyles><p:otherStyle><a:lvl1pPr>${defRPr}</a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>`;
    const box = textBox(2, 20, 20, 300, 100, para('Native', { rPr: ' sz="1800"', rKids: '<a:latin typeface="Arial"/>' }), { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const bytes = await sourceReady(await buildPptx({ theme, master, layout: emptyLayout, slides: [{ xml: `<p:sld ${NS}>${tree(box)}</p:sld>` }] }));
    const session = await openPresentation(bytes, { format: 'pptx', xml });
    try { expect(proof(session.document.slides[0].objects[0])).toBeUndefined(); }
    finally { session.dispose(); }
  });

  it('resolves paragraph defaults and refuses theme object defaults', async () => {
    const defaults = '<a:pPr><a:defRPr sz="1800" b="0" i="0"><a:solidFill><a:schemeClr val="accent2"/></a:solidFill><a:latin typeface="Arial"/></a:defRPr></a:pPr>';
    const box = textBox(2, 20, 20, 300, 100, para('Native', { pPr: defaults }), { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const session = await openFixture(`<p:sld ${NS}>${tree(box)}</p:sld>`);
    try {
      expect(session.document.slides[0].objects[0].text.paragraphs[0].runs[0].extensions.pptxAppearance.resolved)
        .toMatchObject({ color: '#ED7D31', bold: false, italic: false });
    } finally { session.dispose(); }

    const defaultsTheme = theme.replace('</a:themeElements>', '</a:themeElements><a:objectDefaults><a:txDef><a:bodyPr wrap="square"/></a:txDef></a:objectDefaults>');
    const objectDefaults = await openFixture(`<p:sld ${NS}>${tree(box)}</p:sld>`, { theme: defaultsTheme });
    try {
      expect(objectDefaults.document.themes[0].extensions.pptxObjectDefaults).toEqual({ txDef: true, spDef: false });
      expect(proof(objectDefaults.document.slides[0].objects[0])).toBeUndefined();
    } finally { objectDefaults.dispose(); }
  });

  it('refuses malformed backgrounds, geometry and oversized proof inputs', async () => {
    const variants = [
      ['slide', `<p:sld ${NS}>${tree(shape(2, 'rect', 20, 20, 200, 100)).replace('<p:cSld>', '<p:cSld><p:bg/>')}</p:sld>`],
      ['slide', `<p:sld ${NS}>${tree(shape(2, 'rect', 20, 20, 200, 100)).replace('<p:cSld>', '<p:cSld><p:bg><p:bgRef idx="nope"/></p:bg>')}</p:sld>`],
      ['slide', `<p:sld ${NS}>${tree(shape(2, 'rect', 20, 20, 200, 100)).replace('<p:cSld>', '<p:cSld><p:bg><p:bgPr><a:gradFill/></p:bgPr></p:bg>')}</p:sld>`],
      ['object', `<p:sld ${NS}>${tree(shape(2, 'rect', 20, 20, 200, 100).replace('<a:avLst/>', '<a:avLst/><a:unsupported/>'))}</p:sld>`],
      ['object', `<p:sld ${NS}>${tree(shape(2, 'rect', 20, 20, 200, 100, '<a:ln w="9007199254740992"><a:solidFill><a:srgbClr val="112233"/></a:solidFill></a:ln>'))}</p:sld>`],
      ['object', `<p:sld ${NS}>${tree(shape(2, 'rect', 20, 20, 200, 100).replace('<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>', '<a:prstGeom prst="rect"><a:avLst/><a:avLst/></a:prstGeom>'))}</p:sld>`],
      ['object', `<p:sld ${NS}>${tree(shape(2, 'rect', 20, 20, 200, 100).replace('<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>', ''))}</p:sld>`],
    ];
    for (const [target, slideXml] of variants) {
      const session = await openFixture(slideXml);
      try {
        expect(target === 'slide' ? session.document.slides[0].extensions.stagecraftSlideAppearance : proof(session.document.slides[0].objects[0])).toBeUndefined();
      } finally { session.dispose(); }
    }

    const manyRuns = '<a:p>' + Array.from({ length: 200 }, (_, index) => `<a:r><a:rPr sz="1800"><a:latin typeface="Arial"/></a:rPr><a:t>x${index}</a:t></a:r>`).join('') + '</a:p>';
    const huge = textBox(2, 20, 20, 300, 100, manyRuns, { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const oversized = await openFixture(`<p:sld ${NS}>${tree(huge)}</p:sld>`);
    try { expect(proof(oversized.document.slides[0].objects[0])).toBeUndefined(); }
    finally { oversized.dispose(); }
  });

  it('proves supported none styles and empty paragraphs', async () => {
    for (const [style, tag] of [['<a:noFill/>', 'fillRef'], ['<a:ln><a:noFill/></a:ln>', 'lnRef']]) {
      const themed = tag === 'fillRef'
        ? theme.replace(/<a:fillStyleLst>[\s\S]*?<\/a:fillStyleLst>/, `<a:fillStyleLst>${style}</a:fillStyleLst>`)
        : theme.replace(/<a:lnStyleLst>[\s\S]*?<\/a:lnStyleLst>/, `<a:lnStyleLst>${style}</a:lnStyleLst>`);
      const objectXml = shape(2, 'rect', 20, 20, 200, 100, '', `<p:style><a:${tag} idx="1001"/></p:style>`);
      const session = await openFixture(`<p:sld ${NS}>${tree(objectXml)}</p:sld>`, { theme: themed });
      try { expect(proof(session.document.slides[0].objects[0])).toBeDefined(); }
      finally { session.dispose(); }
    }
    for (const paragraphs of ['<a:p/>', '<a:p><a:r><a:t>Native</a:t></a:r></a:p>']) {
      const box = textBox(2, 20, 20, 300, 100, paragraphs, { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
      const session = await openFixture(`<p:sld ${NS}>${tree(box)}</p:sld>`);
      try { expect(proof(session.document.slides[0].objects[0])).toBeDefined(); }
      finally { session.dispose(); }
    }
  });

  it.each([
    ['gradient fill style', '<a:gradFill/>', 'shape'],
    ['empty fill style', '<a:solidFill/>', 'shape'],
    ['invalid line style', '<a:ln w="9525"><a:headEnd/></a:ln>', 'line'],
    ['oversized line style', '<a:ln w="9007199254740992"><a:solidFill><a:srgbClr val="112233"/></a:solidFill></a:ln>', 'line'],
  ])('refuses unsupported theme style vectors: %s', async (_name, style, kind) => {
    const themed = kind === 'shape'
      ? theme.replace(/<a:fillStyleLst>[\s\S]*?<\/a:fillStyleLst>/, `<a:fillStyleLst>${style}</a:fillStyleLst>`)
      : theme.replace(/<a:lnStyleLst>[\s\S]*?<\/a:lnStyleLst>/, `<a:lnStyleLst>${style}</a:lnStyleLst>`);
    const objectXml = shape(2, 'rect', 20, 20, 200, 100, '', `<p:style><a:${kind === 'shape' ? 'fillRef' : 'lnRef'} idx="1001"/></p:style>`);
    const session = await openFixture(`<p:sld ${NS}>${tree(objectXml)}</p:sld>`, { theme: themed });
    try { expect(proof(session.document.slides[0].objects[0])).toBeUndefined(); }
    finally { session.dispose(); }
  });

  it('falls back to Calibri for incomplete theme fonts and handles empty inherited styles', async () => {
    const incompleteFonts = theme.replace(/<a:minorFont>[\s\S]*?<\/a:minorFont>/, '<a:minorFont/>');
    const box = textBox(2, 20, 20, 300, 100, para('Native', { rPr: ' sz="1800"' }), { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const fontSession = await openFixture(`<p:sld ${NS}>${tree(box)}</p:sld>`, { theme: incompleteFonts });
    try { expect(fontSession.document.slides[0].objects[0].text.paragraphs[0].runs[0].extensions.pptxAppearance.resolved.fontFamily).toBe('Calibri'); }
    finally { fontSession.dispose(); }

    for (const otherStyle of ['', '<a:lvl1pPr/>']) {
      const master = `<p:sldMaster ${NS}>${tree('')}<p:clrMap bg1="lt1" tx1="dk1"/><p:txStyles><p:otherStyle>${otherStyle}</p:otherStyle></p:txStyles></p:sldMaster>`;
      const bytes = await sourceReady(await buildPptx({ theme, master, layout: emptyLayout, slides: [{ xml: `<p:sld ${NS}>${tree(box)}</p:sld>` }] }));
      const session = await openPresentation(bytes, { format: 'pptx', xml });
      try { expect(proof(session.document.slides[0].objects[0])).toBeDefined(); }
      finally { session.dispose(); }
    }

    for (const tag of ['fillStyleLst', 'lnStyleLst']) {
      const noStyles = theme.replace(new RegExp(`<a:${tag}>[\\s\\S]*?</a:${tag}>`), '');
      const ref = tag === 'fillStyleLst' ? 'fillRef' : 'lnRef';
      const objectXml = shape(2, 'rect', 20, 20, 200, 100, '', `<p:style><a:${ref} idx="1001"/></p:style>`);
      const noStyleSession = await openFixture(`<p:sld ${NS}>${tree(objectXml)}</p:sld>`, { theme: noStyles });
      try { expect(proof(noStyleSession.document.slides[0].objects[0])).toBeUndefined(); }
      finally { noStyleSession.dispose(); }
    }
  });

  it('refuses manual breaks, nonzero levels, visual defaults and inherited shape appearance', async () => {
    const variants = [
      textBox(2, 20, 20, 300, 100, '<a:p><a:br/><a:r><a:rPr sz="1800"><a:latin typeface="Arial"/></a:rPr><a:t>Native</a:t></a:r></a:p>', { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' }),
      textBox(2, 20, 20, 300, 100, para('Native', { pPr: '<a:pPr lvl="1"/>' }), { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' }),
      textBox(2, 20, 20, 300, 100, para('Native', { pPr: '<a:pPr><a:defRPr baseline="30000"/></a:pPr>' }), { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' }),
      shape(2, 'rect', 20, 20, 300, 100).replace('<p:nvPr/>', '<p:nvPr><p:ph type="title"/></p:nvPr>'),
    ];
    for (const objectXml of variants) {
      const session = await openFixture(`<p:sld ${NS}>${tree(objectXml)}</p:sld>`);
      try { expect(proof(session.document.slides[0].objects[0])).toBeUndefined(); }
      finally { session.dispose(); }
    }

    const defaultsTheme = theme.replace('</a:themeElements>', '</a:themeElements><a:objectDefaults><a:spDef><a:spPr><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></a:spPr></a:spDef></a:objectDefaults>');
    const themed = await openFixture(`<p:sld ${NS}>${tree(shape(2, 'rect', 20, 20, 300, 100))}</p:sld>`, { theme: defaultsTheme });
    try { expect(proof(themed.document.slides[0].objects[0])).toBeUndefined(); }
    finally { themed.dispose(); }
  });

  it('resolves paragraph-default fonts and refuses background effects and stroke joins', async () => {
    const defaults = '<a:pPr><a:defRPr sz="1800"><a:latin typeface="Courier New"/><a:ea typeface="SimSun"/><a:cs typeface="DejaVu Sans"/></a:defRPr></a:pPr>';
    const box = textBox(2, 20, 20, 300, 100, para('Native', { pPr: defaults }), { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const session = await openFixture(`<p:sld ${NS}>${tree(box)}</p:sld>`);
    try {
      expect(session.document.slides[0].objects[0].text.paragraphs[0].runs[0].extensions.pptxAppearance.resolved)
        .toMatchObject({ fontFamily: 'Courier New', fontFamilyEastAsia: 'SimSun', fontFamilyComplexScript: 'DejaVu Sans' });
      expect(new TextEncoder().encode(nativeObjectAppearanceInput(session.document.slides[0].objects[0], appearanceContext(session.document, session.document.slides[0]))).byteLength).toBeLessThanOrEqual(16384);
    } finally { session.dispose(); }

    const effectBg = '<p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>';
    const background = await openFixture(`<p:sld ${NS}>${tree(shape(2, 'rect', 20, 20, 200, 100)).replace('<p:cSld>', `<p:cSld>${effectBg}`)}</p:sld>`);
    try { expect(background.document.slides[0].extensions.stagecraftSlideAppearance).toBeUndefined(); }
    finally { background.dispose(); }

    const joined = await openFixture(`<p:sld ${NS}>${tree(shape(2, 'rect', 20, 20, 200, 100, '<a:ln w="9525"><a:round/><a:solidFill><a:srgbClr val="112233"/></a:solidFill></a:ln>'))}</p:sld>`);
    try { expect(proof(joined.document.slides[0].objects[0])).toBeUndefined(); }
    finally { joined.dispose(); }

    const noneLineTheme = theme.replace(/<a:lnStyleLst>[\s\S]*?<\/a:lnStyleLst>/, '<a:lnStyleLst><a:ln><a:noFill/></a:ln></a:lnStyleLst>');
    const overriddenNone = shape(2, 'rect', 20, 20, 200, 100, '', '<p:style><a:lnRef idx="1001"><a:srgbClr val="112233"/></a:lnRef></p:style>');
    const noneLine = await openFixture(`<p:sld ${NS}>${tree(overriddenNone)}</p:sld>`, { theme: noneLineTheme });
    try { expect(proof(noneLine.document.slides[0].objects[0])).toBeUndefined(); }
    finally { noneLine.dispose(); }
  });

  it('refuses unresolved theme font aliases', async () => {
    const badFonts = theme.replace('<a:latin typeface="Arial"/>', '<a:latin typeface="+bogus"/>');
    const box = textBox(2, 20, 20, 300, 100, para('Native', { rPr: ' sz="1800"' }), { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const session = await openFixture(`<p:sld ${NS}>${tree(box)}</p:sld>`, { theme: badFonts });
    try { expect(proof(session.document.slides[0].objects[0])).toBeUndefined(); }
    finally { session.dispose(); }
  });

  it('refuses missing inherited sizes and theme overrides', async () => {
    const noSizeMaster = `<p:sldMaster ${NS}>${tree('')}<p:clrMap bg1="lt1" tx1="dk1"/><p:txStyles><p:otherStyle><a:lvl1pPr><a:defRPr><a:latin typeface="Arial"/></a:defRPr></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>`;
    const box = textBox(2, 20, 20, 300, 100, para('Native', { rKids: '<a:latin typeface="Arial"/>' }), { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const noSizeBytes = await sourceReady(await buildPptx({ theme, master: noSizeMaster, layout: emptyLayout, slides: [{ xml: `<p:sld ${NS}>${tree(box)}</p:sld>` }] }));
    const noSize = await openPresentation(noSizeBytes, { format: 'pptx', xml });
    try { expect(proof(noSize.document.slides[0].objects[0])).toBeUndefined(); }
    finally { noSize.dispose(); }

    const overrideBytes = await sourceReady(await buildPptx({
      theme, master: emptyMaster, layout: emptyLayout,
      slides: [{ xml: `<p:sld ${NS}>${tree(shape(2, 'rect', 20, 20, 200, 100, '<a:solidFill><a:srgbClr val="112233"/></a:solidFill>'))}</p:sld>`, extraRels: [['rIdO', 'themeOverride', '../theme/theme1.xml']] }],
    }));
    const override = await openPresentation(overrideBytes, { format: 'pptx', xml });
    try { expect(proof(override.document.slides[0].objects[0])).toBeUndefined(); }
    finally { override.dispose(); }
  });

  it('projects theme colours, empty inherited summaries, slide background, fill and stroke proofs', async () => {
    const styledShape = `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Styled"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:style><a:fillRef idx="1001"/><a:lnRef idx="1001"/></p:style><p:spPr>${xfrm(20, 20, 200, 100)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:sp>`;
    const session = await openFixture(`<p:sld ${NS}>${tree(styledShape).replace('<p:cSld>', '<p:cSld><p:bg><p:bgRef idx="1001"/></p:bg>')}</p:sld>`);
    try {
      const document = session.document;
      expect(document.themes[0].extensions.pptxColorScheme.accent1).toBe('#4472C4');
      expect(document.layouts[0].extensions.stagecraftLayoutSummary).toMatchObject({
        appearanceResolved: true, background: { kind: 'solid', color: '#FFFFFF' }, artworkCount: 0,
      });
      expect(document.masters[0].extensions.stagecraftLayoutSummary).toMatchObject({ artworkCount: 0 });
      expect(document.slides[0].extensions.stagecraftSlideAppearance).toMatchObject({
        background: { kind: 'solid', color: '#FFFFFF' }, inheritedArtworkCount: 0,
      });
      expect(isNativeSlideAppearanceValid(document.slides[0], document)).toBe(true);
      const object = document.slides[0].objects[0];
      expect(object.shape).toBe('rect');
      expect(proof(object)).toMatchObject({
        fill: { kind: 'solid', color: '#203864' },
        stroke: { kind: 'solid', color: '#000000', widthEmu: 9525 },
      });
      const context = appearanceContext(document, document.slides[0]);
      expect(new TextEncoder().encode(proof(object).input).byteLength).toBeLessThanOrEqual(16384);
      expect(proof(object).input).toBe(nativeObjectAppearanceInput(object, context));
      expect(isNativeObjectAppearanceValid(object, context)).toBe(true);
      const changed = structuredClone(document);
      changed.themes[0].extensions.pptxFillStyles[0].color = '#000000';
      expect(isNativeObjectAppearanceValid(object, appearanceContext(changed, changed.slides[0]))).toBe(false);
    } finally { session.dispose(); }
  });

  it('projects supported roundRect adjustments', async () => {
    const rounded = `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Rounded"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(20, 20, 200, 100)}<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val 25000"/></a:avLst></a:prstGeom><a:solidFill><a:srgbClr val="112233"/></a:solidFill></p:spPr></p:sp>`;
    const session = await openFixture(`<p:sld ${NS}>${tree(rounded)}</p:sld>`);
    try {
      const object = session.document.slides[0].objects[0];
      expect(object).toMatchObject({ type: 'shape', shape: 'roundRect' });
      expect(proof(object).adjust).toEqual({ adj: 25000 });
      expect(isNativeObjectAppearanceValid(object, appearanceContext(session.document, session.document.slides[0]))).toBe(true);
    } finally { session.dispose(); }
  });

  it('projects resolved theme text colour/fonts and paragraph end properties', async () => {
    const box = textBox(2, 20, 20, 300, 100,
      `<a:p><a:pPr algn="ctr"><a:defRPr sz="2000"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/></a:defRPr></a:pPr><a:r><a:rPr lang="en-US" sz="1800"><a:solidFill><a:schemeClr val="accent1"><a:lumMod val="50000"/></a:schemeClr></a:solidFill><a:latin typeface="+mn-lt"/></a:rPr><a:t>Native</a:t></a:r><a:endParaRPr lang="en-US" sz="1600"><a:latin typeface="+mn-lt"/></a:endParaRPr></a:p>`,
      { bodyPr: '<a:bodyPr wrap="square" anchor="t"><a:noAutofit/></a:bodyPr>' });
    const session = await openFixture(`<p:sld ${NS}>${tree(box)}</p:sld>`);
    try {
      const object = session.document.slides[0].objects[0];
      expect(object.text.paragraphs[0].runs[0].extensions.pptxAppearance.resolved).toEqual({
        color: '#203864', fontFamily: 'Arial', fontFamilyEastAsia: 'Noto Sans JP', fontFamilyComplexScript: 'Amiri',
        fontSizePt: 18, bold: false, italic: false,
      });
      expect(proof(object).text.paragraphs[0]).toMatchObject({
        id: object.text.paragraphs[0].id, runIds: [object.text.paragraphs[0].runs[0].id], alignment: 'center',
        endRun: { fontSizePt: 16, color: '#000000' },
      });
      expect(isNativeObjectAppearanceValid(object, appearanceContext(session.document, session.document.slides[0]))).toBe(true);
    } finally { session.dispose(); }
  });

  it.each([
    ['gradient fill', '<a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="000000"/></a:gs><a:gs pos="100000"><a:srgbClr val="FFFFFF"/></a:gs></a:gsLst></a:gradFill>'],
    ['effects', '<a:effectLst><a:outerShdw blurRad="38100" dist="25400" dir="5400000"/></a:effectLst>'],
    ['unsupported roundRect adjustment', '<a:prstGeom prst="roundRect"><a:avLst><a:gd name="other" fmla="val 1"/></a:avLst></a:prstGeom>'],
  ])('omits the object proof for %s', async (_label, extra) => {
    const objectXml = shape(2, 'rect', 20, 20, 200, 100, extra);
    const session = await openFixture(`<p:sld ${NS}>${tree(objectXml)}</p:sld>`);
    try {
      expect(proof(session.document.slides[0].objects[0])).toBeUndefined();
    } finally { session.dispose(); }
  });

  it.each([
    ['empty bodyPr', ''],
    ['whitespace-only bodyPr', ' \n\t '],
    ['whitespace around autofit', ' \n<a:normAutofit fontScale="85000" lnSpcReduction="10000"/>\t '],
    ['whitespace-only normAutofit', '<a:normAutofit fontScale="85000" lnSpcReduction="10000"> \n\t </a:normAutofit>'],
    ['whitespace-only noAutofit', '<a:noAutofit> \n\t </a:noAutofit>'],
    ['whitespace-only spAutoFit', '<a:spAutoFit> \n\t </a:spAutoFit>'],
    ['whitespace-only CDATA', '<![CDATA[ \n\t ]]>'],
  ])('preserves a valid native object proof for %s', async (_label, autofit) => {
    const { session } = await openAutofitFixture(autofit);
    try {
      const object = session.document.slides[0].objects[0];
      const context = appearanceContext(session.document, session.document.slides[0]);
      expect(proof(object)).toBeDefined();
      expect(isNativeObjectAppearanceValid(object, context)).toBe(true);
    } finally { session.dispose(); }
  });

  it.each([
    ['shrink', '<a:normAutofit fontScale="85000" lnSpcReduction="10000"/>', { fontScale: 85000, lnSpcReduction: 10000 }],
    ['resize', '<a:spAutoFit/>', null],
  ])('proves full-value native %s autofit under strict R2', async (mode, autofit, fit) => {
    const { session } = await openAutofitFixture(autofit);
    try {
      const object = session.document.slides[0].objects[0];
      const context = appearanceContext(session.document, session.document.slides[0]);
      expect(object.bodyLayout.autofit).toBe(mode);
      expect(nativeAutofitEffectiveFit(object)).toEqual(fit);
      expect(proof(object)).toBeDefined();
      expect(isNativeObjectAppearanceValid(object, context)).toBe(true);
      const input = JSON.parse(proof(object).input);
      expect(input.fitBinding).toMatch(/^[0-9a-f]{8}$/);
      expect(input.effectiveFit).toEqual(fit ?? undefined);
    } finally { session.dispose(); }
  });

  it.each([
    ['no-attribute', '<a:normAutofit/>', {}],
    ['fontScale-only', '<a:normAutofit fontScale="85000"/>', { fontScale: 85000 }],
    ['reduction-only', '<a:normAutofit lnSpcReduction="10000"/>', { lnSpcReduction: 10000 }],
  ])('opens %s normAutofit with effective defaults in its proof without materializing them', async (_label, autofit, fit) => {
    const { bytes, session } = await openAutofitFixture(autofit);
    try {
      const object = session.document.slides[0].objects[0];
      expect(object.bodyLayout.fit).toEqual(fit);
      expect(nativeAutofitEffectiveFit(object)).toEqual({
        fontScale: fit.fontScale ?? 100000,
        lnSpcReduction: fit.lnSpcReduction ?? 0,
      });
      expect(proof(object)).toBeDefined();
      const context = appearanceContext(session.document, session.document.slides[0]);
      expect(isNativeObjectAppearanceValid(object, context)).toBe(true);
      const output = await session.export(session.document);
      expect(output.dirtyParts).toEqual([]);
      expect(Buffer.from(output.bytes).equals(Buffer.from(bytes))).toBe(true);
    } finally { session.dispose(); }
  });

  it.each([
    ['unknown normAutofit attribute', '<a:normAutofit fontScale="85000" lnSpcReduction="10000" unknown="1"/>'],
    ['normAutofit child', '<a:normAutofit fontScale="85000" lnSpcReduction="10000"><a:extLst/></a:normAutofit>'],
    ['malformed scale', '<a:normAutofit fontScale="90000%" lnSpcReduction="10000"/>'],
    ['zero scale', '<a:normAutofit fontScale="0" lnSpcReduction="10000"/>'],
    ['scale above range', '<a:normAutofit fontScale="100001" lnSpcReduction="10000"/>'],
    ['unsafe scale', '<a:normAutofit fontScale="9007199254740992" lnSpcReduction="10000"/>'],
    ['fractional scale', '<a:normAutofit fontScale="85000.5" lnSpcReduction="10000"/>'],
    ['exponent scale', '<a:normAutofit fontScale="1e5" lnSpcReduction="10000"/>'],
    ['malformed reduction', '<a:normAutofit fontScale="85000" lnSpcReduction="10%"/>'],
    ['negative reduction', '<a:normAutofit fontScale="85000" lnSpcReduction="-1"/>'],
    ['reduction above range', '<a:normAutofit fontScale="85000" lnSpcReduction="100001"/>'],
    ['unsafe reduction', '<a:normAutofit fontScale="85000" lnSpcReduction="9007199254740992"/>'],
    ['fractional reduction', '<a:normAutofit fontScale="85000" lnSpcReduction="10000.5"/>'],
    ['noAutofit attribute', '<a:noAutofit unknown="1"/>'],
    ['noAutofit child', '<a:noAutofit><a:extLst/></a:noAutofit>'],
    ['spAutoFit attribute', '<a:spAutoFit unknown="1"/>'],
    ['spAutoFit child', '<a:spAutoFit><a:extLst/></a:spAutoFit>'],
    ['unknown autofit child', '<a:unknownAutofit/>'],
    ['bodyPr character data', 'garbage<a:noAutofit/>'],
    ['bodyPr CDATA', '<![CDATA[garbage]]><a:noAutofit/>'],
    ['text-only bodyPr', 'garbage'],
    ['normAutofit character data', '<a:normAutofit fontScale="85000" lnSpcReduction="10000">garbage</a:normAutofit>'],
    ['normAutofit CDATA', '<a:normAutofit fontScale="85000" lnSpcReduction="10000"><![CDATA[garbage]]></a:normAutofit>'],
    ['noAutofit character data', '<a:noAutofit>garbage</a:noAutofit>'],
    ['noAutofit CDATA', '<a:noAutofit><![CDATA[garbage]]></a:noAutofit>'],
    ['spAutoFit character data', '<a:spAutoFit>garbage</a:spAutoFit>'],
    ['spAutoFit CDATA', '<a:spAutoFit><![CDATA[garbage]]></a:spAutoFit>'],
    ['multiple autofit children', '<a:normAutofit fontScale="85000" lnSpcReduction="10000"/><a:spAutoFit/>'],
    ['repeated normAutofit child', '<a:normAutofit fontScale="85000" lnSpcReduction="10000"/><a:normAutofit/>'],
  ])('opens malformed or unknown raw autofit without a proof: %s', async (_label, autofit) => {
    const { session } = await openAutofitFixture(autofit);
    try { expect(proof(session.document.slides[0].objects[0])).toBeUndefined(); }
    finally { session.dispose(); }
  });

  it('keeps full-value native shrink export and proof-only cleanup byte-identical', async () => {
    const { bytes, session } = await openAutofitFixture('<a:normAutofit fontScale="85000" lnSpcReduction="10000"/>');
    try {
      const object = session.document.slides[0].objects[0];
      expect(proof(object)).toBeDefined();
      const cleaned = structuredClone(session.document);
      const cleanedObject = cleaned.slides[0].objects[0];
      delete cleanedObject.extensions.stagecraftNativeAppearance;
      for (const paragraph of cleanedObject.text.paragraphs) {
        delete paragraph.extensions.pptxEndRunAppearance;
        for (const run of paragraph.runs) {
          delete run.extensions.pptxAppearance.resolved;
          delete run.extensions.pptxAppearance.script;
        }
      }
      const projectedOutput = await session.export(session.document);
      expect(projectedOutput.dirtyParts).toEqual([]);
      expect(Buffer.from(projectedOutput.bytes).equals(Buffer.from(bytes))).toBe(true);
      const cleanedOutput = await session.export(cleaned);
      expect(cleanedOutput.dirtyParts).toEqual([]);
      expect(Buffer.from(cleanedOutput.bytes).equals(Buffer.from(bytes))).toBe(true);
    } finally { session.dispose(); }
  });

  it('proves full-value native autofit while still refusing list-style text', async () => {
    const autofit = nativeAutofitBox('<a:normAutofit fontScale="85000" lnSpcReduction="10000"/>');
    const listed = textBox(3, 20, 150, 300, 100, `<a:p><a:pPr><a:buChar char="•"/></a:pPr>${para('List', { rPr: ' sz="1800"', rKids: '<a:latin typeface="Arial"/>' }).replace('<a:p>', '').replace('</a:p>', '')}</a:p>`);
    const session = await openFixture(`<p:sld ${NS}>${tree(autofit + listed)}</p:sld>`);
    try {
      const [proved, refused] = session.document.slides[0].objects;
      expect(isNativeObjectAppearanceValid(proved, appearanceContext(session.document, session.document.slides[0]))).toBe(true);
      expect(proof(refused)).toBeUndefined();
    } finally { session.dispose(); }
  });

  it('ignores proof-only tampering during export and preserves native background edits after invalidation', async () => {
    const objectXml = shape(2, 'rect', 20, 20, 200, 100, '<a:solidFill><a:srgbClr val="112233"/></a:solidFill>');
    const bytes = await sourceReady(await buildPptx({ theme, master: emptyMaster, layout: emptyLayout, slides: [{ xml: `<p:sld ${NS}>${tree(objectXml)}</p:sld>` }] }));
    const session = await openPresentation(bytes, { format: 'pptx', xml });
    try {
      const tampered = structuredClone(session.document);
      delete tampered.slides[0].objects[0].extensions.stagecraftNativeAppearance;
      tampered.slides[0].extensions.stagecraftSlideAppearance.background.color = '#000000';
      const unchanged = await session.export(tampered);
      expect(unchanged.dirtyParts).toEqual([]);
      expect(Buffer.from(unchanged.bytes).equals(Buffer.from(bytes))).toBe(true);

      const noExtensions = structuredClone(session.document);
      delete noExtensions.slides[0].extensions;
      const proofOnlyDeletion = await session.export(noExtensions);
      expect(proofOnlyDeletion.dirtyParts).toEqual([]);
      expect(Buffer.from(proofOnlyDeletion.bytes).equals(Buffer.from(bytes))).toBe(true);

      const editor = createEditor({ document: session.document, validateDocument, plugins: [documentPlugin, presentationPlugin] });
      try {
        expect(editor.dispatch('presentation.setSlideProperties', {
          slideId: session.document.slides[0].id,
          properties: { background: { type: 'solid', color: '#000000' } },
        }).changed).toBe(true);
        expect(editor.getSnapshot().document.slides[0].extensions.stagecraftSlideAppearance).toBeUndefined();
        const output = await session.export(editor.getSnapshot().document);
        const reopened = await openPresentation(output.bytes, { format: 'pptx', xml });
        try { expect(reopened.document.slides[0].background).toEqual({ type: 'solid', color: '#000000' }); }
        finally { reopened.dispose(); }
      } finally { editor.dispose(); }
    } finally { session.dispose(); }
  });

  it('exports real core text and format edits from proved native runs', async () => {
    const box = textBox(2, 20, 20, 300, 100, para('Native', { rPr: ' sz="1800"', rKids: '<a:latin typeface="Arial"/>' }), { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const textSession = await openFixture(`<p:sld ${NS}>${tree(box)}</p:sld>`);
    try {
      const editor = createEditor({ document: textSession.document, validateDocument, plugins: [documentPlugin, presentationPlugin] });
      const run = textSession.document.slides[0].objects[0].text.paragraphs[0].runs[0];
      expect(proof(textSession.document.slides[0].objects[0])).toBeTruthy();
      expect(editor.dispatch('document.setRunText', { runId: run.id, text: 'مرحبا' }).changed).toBe(true);
      const output = await textSession.export(editor.getSnapshot().document);
      const reopened = await openPresentation(output.bytes, { format: 'pptx', xml });
      try { expect(reopened.document.slides[0].objects[0].text.paragraphs[0].runs[0].text).toBe('مرحبا'); }
      finally { reopened.dispose(); editor.dispose(); }
    } finally { textSession.dispose(); }

    const formatSession = await openFixture(`<p:sld ${NS}>${tree(box)}</p:sld>`);
    try {
      const editor = createEditor({ document: formatSession.document, validateDocument, plugins: [documentPlugin, presentationPlugin] });
      const run = formatSession.document.slides[0].objects[0].text.paragraphs[0].runs[0];
      expect(editor.dispatch('document.setRunFormat', { runId: run.id, format: { bold: true } }).changed).toBe(true);
      const output = await formatSession.export(editor.getSnapshot().document);
      const reopened = await openPresentation(output.bytes, { format: 'pptx', xml });
      try { expect(reopened.document.slides[0].objects[0].text.paragraphs[0].runs[0].style.b).toBe('1'); }
      finally { reopened.dispose(); editor.dispose(); }
    } finally { formatSession.dispose(); }
  });

  it('exports substantive edits when run, paragraph and object proof sidecars are removed together', async () => {
    const box = textBox(2, 20, 20, 300, 100, para('Native', { rPr: ' sz="1800"' }), { bodyPr: '<a:bodyPr><a:noAutofit/></a:bodyPr>' });
    const session = await openFixture(`<p:sld ${NS}>${tree(box)}</p:sld>`);
    try {
      const editor = createEditor({ document: session.document, validateDocument, plugins: [documentPlugin, presentationPlugin] });
      const paragraph = session.document.slides[0].objects[0].text.paragraphs[0];
      const run = paragraph.runs[0];
      editor.dispatch('document.setRunText', { runId: run.id, text: 'Edited native text' });
      let snapshot = structuredClone(editor.getSnapshot().document);
      delete snapshot.slides[0].objects[0].text.paragraphs[0].runs[0].extensions;
      let output = await session.export(snapshot);
      let reopened = await openPresentation(output.bytes, { format: 'pptx', xml });
      try { expect(reopened.document.slides[0].objects[0].text.paragraphs[0].runs[0].text).toBe('Edited native text'); }
      finally { reopened.dispose(); }

      editor.dispatch('document.setParagraphFormat', { paragraphId: paragraph.id, format: { alignment: 'center' } });
      snapshot = structuredClone(editor.getSnapshot().document);
      delete snapshot.slides[0].objects[0].text.paragraphs[0].extensions.pptxEndRunAppearance;
      output = await session.export(snapshot);
      reopened = await openPresentation(output.bytes, { format: 'pptx', xml });
      try { expect(reopened.document.slides[0].objects[0].text.paragraphs[0].style.alignment).toBe('center'); }
      finally { reopened.dispose(); }

      editor.dispatch('document.setRunText', { runId: run.id, text: 'Second native edit' });
      snapshot = structuredClone(editor.getSnapshot().document);
      delete snapshot.slides[0].objects[0].extensions.stagecraftNativeAppearance;
      output = await session.export(snapshot);
      reopened = await openPresentation(output.bytes, { format: 'pptx', xml });
      try { expect(reopened.document.slides[0].objects[0].text.paragraphs[0].runs[0].text).toBe('Second native edit'); }
      finally { reopened.dispose(); editor.dispose(); }
    } finally { session.dispose(); }
  });

  it('keeps untouched native export bytes identical after projection', async () => {
    const objectXml = shape(2, 'rect', 20, 20, 200, 100, '<a:solidFill><a:srgbClr val="112233"/></a:solidFill>');
    const bytes = await sourceReady(await buildPptx({ theme, master: emptyMaster, layout: emptyLayout, slides: [{ xml: `<p:sld ${NS}>${tree(objectXml)}</p:sld>` }] }));
    const session = await openPresentation(bytes, { format: 'pptx', xml });
    try {
      expect(proof(session.document.slides[0].objects[0])).toBeTruthy();
      const output = await session.export(session.document);
      expect(output.dirtyParts).toEqual([]);
      expect(Buffer.from(output.bytes).equals(Buffer.from(bytes))).toBe(true);
    } finally { session.dispose(); }
  });
});

describe('picture appearance projection', () => {
  const PNG = pngBytes(2, 2);
  // sniffImage wants the end-of-image marker; jpegBytes leaves it to the caller.
  const JPEG = new Uint8Array([...jpegBytes(2, 2), 0xff, 0xd9]);
  const picture = ({ id = 2, xfrm = '<a:off x="914400" y="914400"/><a:ext cx="1828800" cy="1371600"/>', xfrmAttrs = '', blipFillAttrs = '', blipAttrs = 'r:embed="rId2"', blipKids = '', fill = '<a:stretch><a:fillRect/></a:stretch>', spPrExtra = '', descr = 'A picture', prst = 'rect', extra = '' } = {}) =>
    `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="Picture ${id}" descr="${descr}"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>`
    + `<p:blipFill${blipFillAttrs}><a:blip ${blipAttrs}>${blipKids}</a:blip>${fill}</p:blipFill>`
    + `<p:spPr><a:xfrm${xfrmAttrs}>${xfrm}</a:xfrm><a:prstGeom prst="${prst}"><a:avLst/></a:prstGeom>${spPrExtra}</p:spPr>${extra}</p:pic>`;
  const pictureFixture = async (picXml, { media = { 'image1.png': PNG }, rel = [['rId2', 'image', '../media/image1.png']] } = {}) =>
    openFixture(`<p:sld ${NS}>${tree(picXml)}</p:sld>`, { media, slides: [{ xml: `<p:sld ${NS}>${tree(picXml)}</p:sld>`, extraRels: rel }] });
  const imageObject = session => session.document.slides[0].objects.find(object => object.type === 'image');

  it('projects a stretch picture with a valid image proof', async () => {
    const session = await pictureFixture(picture());
    const object = imageObject(session);
    expect(object).toBeDefined();
    expect(object.assetId).toBe('asset:rel:ppt/slides/slide1.xml:rId2');
    expect(object.image).toMatchObject({ assetId: 'asset:rel:ppt/slides/slide1.xml:rId2', alt: 'A picture' });
    expect(object.geometry).toMatchObject({ x: 914400, y: 914400, width: 1828800, height: 1371600 });
    expect(object.extensions.pptxImage).toEqual({ format: 'png', fill: 'stretch', effects: 'none', flipH: false, flipV: false, crop: { left: 0, top: 0, right: 0, bottom: 0 }, orientation: 1 });
    expect(isNativeImageAppearanceValid(object)).toBe(true);
    expect(object.extensions.stagecraftNativeAppearance.input).toBe(nativeImageAppearanceInput(object));
  });

  it('projects a noncentral crop, both flips and rotation', async () => {
    const session = await pictureFixture(picture({
      xfrmAttrs: ' rot="5400000" flipH="1" flipV="1"',
      fill: '<a:srcRect l="10000" t="20000" r="30000" b="40000"/><a:stretch><a:fillRect/></a:stretch>',
    }));
    const object = imageObject(session);
    expect(object.geometry.rotation).toBe(90);
    expect(object.extensions.pptxImage).toMatchObject({
      flipH: true, flipV: true, crop: { left: 10000, top: 20000, right: 30000, bottom: 40000 },
    });
    expect(isNativeImageAppearanceValid(object)).toBe(true);
  });

  it('allows geometry editing for flipped pictures but keeps flipped shapes non-editable', async () => {
    const flippedPicture = await pictureFixture(picture({ xfrmAttrs: ' flipH="1" flipV="1"' }));
    try {
      const object = imageObject(flippedPicture);
      expect(object.extensions.pptxImage).toMatchObject({ flipH: true, flipV: true });
      expect(object.extensions.editableGeometry).toBe(true);
    } finally { flippedPicture.dispose(); }

    const flippedShapeXml = shape(3, 'rect', 20, 20, 200, 100).replace('<a:xfrm>', '<a:xfrm flipH="1" flipV="1">');
    const flippedShape = await openFixture(`<p:sld ${NS}>${tree(flippedShapeXml)}</p:sld>`);
    try {
      const object = flippedShape.document.slides[0].objects[0];
      expect(object.type).toBe('shape');
      expect(object.extensions.editableGeometry).not.toBe(true);
    } finally { flippedShape.dispose(); }
  });

  it.each(['flipH', 'flipV'])('round-trips geometry edits for an imported %s picture without losing the flip', async flip => {
    const session = await pictureFixture(picture({ xfrmAttrs: ` ${flip}="1"` }));
    const editor = createEditor({ document: session.document, validateDocument, plugins: [documentPlugin, presentationPlugin] });
    let reopened;
    try {
      const slide = session.document.slides[0];
      const imported = imageObject(session);
      expect(imported.extensions.editableGeometry).toBe(true);
      const geometry = {
        x: imported.geometry.x + 12700,
        y: imported.geometry.y + 25400,
        width: imported.geometry.width - 25400,
        height: imported.geometry.height - 12700,
        rotation: 30,
      };
      editor.dispatch('presentation.setGeometry', { slideId: slide.id, objectId: imported.id, geometry });
      const output = await session.export(editor.getSnapshot().document);
      reopened = await openPresentation(output.bytes, { format: 'pptx', xml });
      const projected = imageObject(reopened);
      expect(projected.geometry).toEqual(geometry);
      expect(projected.extensions.pptxImage[flip]).toBe(true);
      expect(isNativeImageAppearanceValid(projected)).toBe(true);
      const archive = await JSZip.loadAsync(output.bytes);
      const slideDoc = xml.parse(await archive.file(slide.source.part).async('string'));
      const xfrmNode = slideDoc.getElementsByTagNameNS('http://schemas.openxmlformats.org/drawingml/2006/main', 'xfrm')[0];
      expect(xfrmNode.getAttribute(flip)).toBe('1');
      expect(xfrmNode.getAttribute('rot')).toBe(String(geometry.rotation * 60000));
      expect(output.dirtyParts).toEqual([slide.source.part]);
    } finally { session.dispose(); editor.dispose(); reopened?.dispose(); }
  });

  it('reads the format from the bytes and refuses a mismatched part', async () => {
    const jpegSession = await pictureFixture(picture(), { media: { 'image1.jpg': JPEG }, rel: [['rId2', 'image', '../media/image1.jpg']] });
    expect(imageObject(jpegSession).extensions.pptxImage.format).toBe('jpeg');
    expect(isNativeImageAppearanceValid(imageObject(jpegSession))).toBe(true);

    const mismatched = await pictureFixture(picture(), { media: { 'image1.png': JPEG } });
    expect(imageObject(mismatched).extensions.stagecraftNativeAppearance).toBeUndefined();
  });

  it('refuses tile fill, effects, invalid crops, linked media and non-picture formats', async () => {
    const cases = {
      'tile fill': picture({ fill: '<a:tile tx="0" ty="0" sx="100000" sy="100000"/>' }),
      'alpha modulation': picture({ blipKids: '<a:alphaModFix amt="50000"/>' }),
      'blip effects': picture({ blipKids: '<a:biLevel thresh="50000"/>' }),
      'shape effects': picture({ spPrExtra: '<a:effectLst/>' }),
      'crop out of range': picture({ fill: '<a:srcRect l="150000"/><a:stretch><a:fillRect/></a:stretch>' }),
      'crop leaves no area': picture({ fill: '<a:srcRect l="60000" r="40000"/><a:stretch><a:fillRect/></a:stretch>' }),
      'linked picture': picture({ blipAttrs: 'r:link="rId2"' }),
    };
    for (const [name, picXml] of Object.entries(cases)) {
      const session = await pictureFixture(picXml);
      const object = session.document.slides[0].objects.find(item => item.type === 'image');
      expect(object?.extensions?.stagecraftNativeAppearance ?? null, name).toBeNull();
    }
  });

  const A14 = 'http://schemas.microsoft.com/office/drawing/2010/main';
  const localDpiExt = (inner = `<a14:useLocalDpi xmlns:a14="${A14}" val="0"/>`) =>
    `<a:extLst><a:ext uri="{28A0092B-C50C-407E-A947-70E740481C1C}">${inner}</a:ext></a:extLst>`;

  it('admits exactly the useLocalDpi extension PowerPoint writes', async () => {
    const admitted = await pictureFixture(picture({ blipKids: localDpiExt() }));
    expect(isNativeImageAppearanceValid(imageObject(admitted))).toBe(true);
  });

  it('refuses every other extension, and useLocalDpi markup it cannot prove', async () => {
    const cases = {
      'svg blip': '<a:extLst><a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}"><asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="rId2"/></a:ext></a:extLst>',
      'unknown ext': '<a:extLst><a:ext uri="{11111111-2222-3333-4444-555555555555}"/></a:extLst>',
      'useLocalDpi without its value element': '<a:extLst><a:ext uri="{28A0092B-C50C-407E-A947-70E740481C1C}"/></a:extLst>',
      'useLocalDpi with two children': localDpiExt(`<a14:useLocalDpi xmlns:a14="${A14}" val="0"/><a14:useLocalDpi xmlns:a14="${A14}" val="1"/>`),
      'useLocalDpi in the wrong namespace': localDpiExt('<a:useLocalDpi val="0"/>'),
      'useLocalDpi with an unprovable value': localDpiExt(`<a14:useLocalDpi xmlns:a14="${A14}" val="maybe"/>`),
      'useLocalDpi with unexpected markup': localDpiExt(`<a14:useLocalDpi xmlns:a14="${A14}" val="0"/><a14:other xmlns:a14="${A14}"/>`),
    };
    for (const [name, kids] of Object.entries(cases)) {
      const session = await pictureFixture(picture({ blipKids: kids }));
      expect(session.document.slides[0].objects[0]?.extensions?.stagecraftNativeAppearance ?? null, name).toBeNull();
    }
  });

  it('admits only rect pictures without a visible outline', async () => {
    const cases = {
      'ellipse clip': picture({ prst: 'ellipse' }),
      'round-rect clip': picture({ prst: 'roundRect' }),
      'custom geometry': picture({ spPrExtra: '<a:custGeom><a:pathLst/></a:custGeom>' }),
      'solid outline': picture({ spPrExtra: '<a:ln w="12700"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln>' }),
      'themed outline': picture({ spPrExtra: '<a:ln w="12700"/>' }),
    };
    for (const [name, picXml] of Object.entries(cases)) {
      const session = await pictureFixture(picXml);
      expect(session.document.slides[0].objects[0]?.extensions?.stagecraftNativeAppearance ?? null, name).toBeNull();
    }
    const admitted = await pictureFixture(picture({ spPrExtra: '<a:ln><a:noFill/></a:ln>' }));
    expect(isNativeImageAppearanceValid(imageObject(admitted))).toBe(true);
  });

  it('refuses fillRect insets and unknown blipFill attributes', async () => {
    const cases = {
      'inset left': picture({ fill: '<a:stretch><a:fillRect l="10000"/></a:stretch>' }),
      'inset bottom': picture({ fill: '<a:stretch><a:fillRect b="5000"/></a:stretch>' }),
      'two fill rectangles': picture({ fill: '<a:stretch><a:fillRect/><a:fillRect/></a:stretch>' }),
    };
    for (const [name, picXml] of Object.entries(cases)) {
      const session = await pictureFixture(picXml);
      expect(session.document.slides[0].objects[0]?.extensions?.stagecraftNativeAppearance ?? null, name).toBeNull();
    }
    const allowed = await pictureFixture(`<p:pic><p:nvPicPr><p:cNvPr id="2" name="Picture 1"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>`
      + `<p:blipFill dpi="0" rotWithShape="1"><a:blip r:embed="rId2"></a:blip><a:stretch><a:fillRect/></a:stretch></p:blipFill>`
      + `<p:spPr><a:xfrm><a:off x="914400" y="914400"/><a:ext cx="1828800" cy="1371600"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`);
    expect(isNativeImageAppearanceValid(imageObject(allowed))).toBe(true);
    const unknownAttribute = await pictureFixture(`<p:pic><p:nvPicPr><p:cNvPr id="2" name="Picture 1"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>`
      + `<p:blipFill dpi="0" crop="1"><a:blip r:embed="rId2"></a:blip><a:stretch><a:fillRect/></a:stretch></p:blipFill>`
      + `<p:spPr><a:xfrm><a:off x="914400" y="914400"/><a:ext cx="1828800" cy="1371600"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`);
    expect(imageObject(unknownAttribute)?.extensions?.stagecraftNativeAppearance ?? null).toBeNull();
  });

  it('refuses p:style references and any spPr fill behind the picture', async () => {
    const styled = picture({ extra: '<p:style><a:lnRef idx="1"><a:srgbClr val="000000"/></a:lnRef></p:style>' });
    for (const [name, picXml] of Object.entries({
      'p:style fillRef': styled,
      'solid spPr fill': picture({ spPrExtra: '<a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill>' }),
      'gradient spPr fill': picture({ spPrExtra: '<a:gradFill><a:gsLst/></a:gradFill>' }),
      'picture spPr fill': picture({ spPrExtra: '<a:blipFill><a:blip r:embed="rId2"/></a:blipFill>' }),
    })) {
      const session = await pictureFixture(picXml);
      expect(session.document.slides[0].objects[0]?.extensions?.stagecraftNativeAppearance ?? null, name).toBeNull();
    }
    const noFill = await pictureFixture(picture({ spPrExtra: '<a:noFill/>' }));
    expect(isNativeImageAppearanceValid(imageObject(noFill))).toBe(true);
  });

  it('refuses an unprovable flip value and reads the relationship namespace', async () => {
    const badFlip = await pictureFixture(picture({ xfrmAttrs: ' flipH="maybe"' }));
    expect(imageObject(badFlip)?.extensions?.stagecraftNativeAppearance ?? null).toBeNull();
    const badFlipV = await pictureFixture(picture({ xfrmAttrs: ' flipV="2"' }));
    expect(imageObject(badFlipV)?.extensions?.stagecraftNativeAppearance ?? null).toBeNull();
  });

  it('records the JPEG EXIF orientation and refuses a PNG carrying an eXIf chunk', async () => {
    const jpegSession = await pictureFixture(picture(), { media: { 'image1.jpg': JPEG }, rel: [['rId2', 'image', '../media/image1.jpg']] });
    expect(imageObject(jpegSession).extensions.pptxImage).toMatchObject({ format: 'jpeg', orientation: 1 });

    const rotated = exifJpeg(6, { w: 2, h: 2 });
    const rotatedSession = await pictureFixture(picture(), { media: { 'image1.jpg': rotated }, rel: [['rId2', 'image', '../media/image1.jpg']] });
    expect(imageObject(rotatedSession).extensions.pptxImage).toMatchObject({ format: 'jpeg', orientation: 6 });

    // signature + IHDR, then that chunk's CRC, then a well-formed eXIf chunk (length, type, data, CRC)
    const eXIfPng = new Uint8Array([...PNG, 0, 0, 0, 0, 0, 0, 0, 4, 0x65, 0x58, 0x49, 0x66, 1, 2, 3, 4, 0, 0, 0, 0]);
    const pngSession = await pictureFixture(picture(), { media: { 'image1.png': eXIfPng } });
    expect(imageObject(pngSession)?.extensions?.stagecraftNativeAppearance ?? null).toBeNull();
  });

  it('admits a picture whose stretch and preset geometry omit their optional child lists', async () => {
    // PowerPoint writes <a:avLst/> and a fillRect, but both are optional in the schema: an empty
    // preset geometry carries no adjustments, and a bare stretch inherits the default fill.
    const session = await pictureFixture(picture({ fill: '<a:stretch/>', prst: 'rect' }).replace('<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>', '<a:prstGeom prst="rect"/>'));
    expect(imageObject(session)?.extensions?.stagecraftNativeAppearance ?? null).toBeTruthy();
  });

  it('reads each picture asset its own EXIF orientation', async () => {
    // Two assets with different orientations on one slide: a cache keyed by anything but the asset
    // would hand the second picture the first one's orientation. What is asserted is the value each
    // picture records — per asset here, and per placement below — not how often the bytes are read
    // (EXIF normalisation reads them too, so a call count would not isolate this cache).
    const upright = new Uint8Array([...jpegBytes(2, 2), 0xff, 0xd9]);
    const rotated = exifJpeg(6, { w: 2, h: 2 });
    const slide = picture({ id: 2, blipAttrs: 'r:embed="rId2"' }) + picture({ id: 3, blipAttrs: 'r:embed="rId3"' });
    const session = await pictureFixture(slide, {
      media: { 'image1.jpg': upright, 'image2.jpg': rotated },
      rel: [['rId2', 'image', '../media/image1.jpg'], ['rId3', 'image', '../media/image2.jpg']],
    });
    const pictures = session.document.slides[0].objects.filter(object => object.type === 'image');
    expect(pictures.map(object => object.extensions.pptxImage.orientation)).toEqual([1, 6]);
    // The same asset placed twice records the same orientation both times.
    const twice = picture({ id: 2, blipAttrs: 'r:embed="rId3"' }) + picture({ id: 3, blipAttrs: 'r:embed="rId3"', xfrm: '<a:off x="0" y="0"/><a:ext cx="1828800" cy="1371600"/>' });
    const repeated = await pictureFixture(twice, { media: { 'image2.jpg': rotated }, rel: [['rId3', 'image', '../media/image2.jpg']] });
    expect(repeated.document.slides[0].objects.filter(object => object.type === 'image').map(object => object.extensions.pptxImage.orientation)).toEqual([6, 6]);
  });

  it('refuses bytes that only sniff: a signature with junk, and a JPEG with no frame header', async () => {
    // Coordination fixture 11: the PNG signature then junk. sniffImage admits it on the signature,
    // but there is no IHDR, so the bytes carry no size and the picture cannot be painted.
    const signatureJunk = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    const pngSession = await pictureFixture(picture(), { media: { 'image1.png': signatureJunk } });
    expect(imageObject(pngSession)?.extensions?.stagecraftNativeAppearance ?? null).toBeNull();
    // The JPEG equivalent: SOI and an APP0 segment, then EOI with no SOF anywhere.
    const noFrame = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 2, 0xff, 0xd9]);
    const jpegSession = await pictureFixture(picture(), { media: { 'image1.jpg': noFrame }, rel: [['rId2', 'image', '../media/image1.jpg']] });
    expect(imageObject(jpegSession)?.extensions?.stagecraftNativeAppearance ?? null).toBeNull();
  });

  it('refuses rotWithShape="0" on a rotated picture and admits the flag on an upright one', async () => {
    // rotWithShape="0" means PowerPoint keeps the picture upright inside a rotated frame; the painter
    // rotates it with the frame, so the proof only admits it when there is no rotation to disagree on.
    const rotated = await pictureFixture(picture({ xfrmAttrs: ' rot="1620000"', blipFillAttrs: ' rotWithShape="0"' }));
    expect(imageObject(rotated)?.extensions?.stagecraftNativeAppearance ?? null).toBeNull();
    const upright = await pictureFixture(picture({ blipFillAttrs: ' rotWithShape="0"' }));
    expect(imageObject(upright)?.extensions?.stagecraftNativeAppearance ?? null).toBeTruthy();
    const rotatedDefault = await pictureFixture(picture({ xfrmAttrs: ' rot="1620000"' }));
    expect(imageObject(rotatedDefault)?.extensions?.stagecraftNativeAppearance ?? null).toBeTruthy();
  });

  it('admits rotWithShape="1" on a rotated picture, the flag PowerPoint writes by default', async () => {
    // Refusing the attribute outright on a rotation would refuse essentially every rotated native
    // picture; only the "0" value disagrees with what the painter does.
    const rotated = await pictureFixture(picture({ xfrmAttrs: ' rot="1620000"', blipFillAttrs: ' rotWithShape="1"' }));
    const pictureObject = imageObject(rotated);
    expect(pictureObject?.extensions?.stagecraftNativeAppearance ?? null).toBeTruthy();
    expect(isNativeImageAppearanceValid(pictureObject)).toBe(true);
  });

  it('refuses a picture that inherits its frame from a placeholder', async () => {
    const placeholder = `<p:pic><p:nvPicPr><p:cNvPr id="2" name="Picture 1"/><p:cNvPicPr/><p:nvPr><p:ph type="pic" idx="1"/></p:nvPr></p:nvPicPr>`
      + `<p:blipFill><a:blip r:embed="rId2"></a:blip><a:stretch><a:fillRect/></a:stretch></p:blipFill>`
      + `<p:spPr><a:xfrm><a:off x="914400" y="914400"/><a:ext cx="1828800" cy="1371600"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
    const session = await pictureFixture(placeholder);
    expect(session.document.slides[0].objects[0]?.extensions?.stagecraftNativeAppearance ?? null).toBeNull();
  });

  it('admits only pictures whose bytes the session will serve', async () => {
    // One byte over the per-image preview limit: the asset gets no preview, so no proof.
    const oversized = new Uint8Array(5 * 1024 * 1024 + 1);
    oversized.set(PNG);
    const session = await pictureFixture(picture(), { media: { 'image1.png': oversized } });
    expect(imageObject(session)?.extensions?.stagecraftNativeAppearance ?? null).toBeNull();
  });

  it('refuses a picture whose bytes are not png or jpeg', async () => {
    const svg = new Uint8Array([0x3c, 0x73, 0x76, 0x67, 0x20]); // "<svg "
    const session = await pictureFixture(picture(), { media: { 'image1.png': svg } });
    const object = imageObject(session);
    expect(object?.extensions?.stagecraftNativeAppearance ?? null).toBeNull();
  });
});
