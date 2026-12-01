import { describe, expect, it } from 'vitest';
import { imageBytesSize } from '@stagecraft/core/lib/imageSize.js';
import { openPresentation } from '@stagecraft/source';
import JSZip from 'jszip';
import { bandRaster, withExifOrientation } from '../../../../tests/helpers/imageBytes.js';
import { near, pixelAt } from '../../../../tests/helpers/pixels.js';
import { NS, buildPptx, tree } from '../../../../tests/helpers/pptxFixture.js';
import { createCanonicalImageCache } from '../canvas/imageCache.js';
import { buildCanonicalScene } from './scene.js';
import { paintCanonicalImage } from './imagePaint.js';

// The probe path the contract asks for: literal package bytes -> openPresentation -> image
// descriptor -> cache decode -> paint -> pixels. No bitmap is hand-made here; every picture is the
// one the fixture XML declares.
const xml = {
  parse: text => new DOMParser().parseFromString(text, 'text/xml'),
  serialize: document => new XMLSerializer().serializeToString(document),
};

const FRAME = { x: 914400, y: 914400, width: 3048000, height: 1714500 };
const pic = ({ rid = 'rId2', frame = FRAME, xfrmAttrs = '', fill = '<a:stretch><a:fillRect/></a:stretch>', blipKids = '', spPrExtra = '', prst = 'rect', style = '', ph = '', media = 'opaque.png', rel = '../media/opaque.png' } = {}) => ({
  xml: `<p:sld ${NS}>${tree(`<p:pic><p:nvPicPr><p:cNvPr id="2" name="Picture 1" descr="Fixture"/><p:cNvPicPr/><p:nvPr>${ph}</p:nvPr></p:nvPicPr>`
    + `<p:blipFill><a:blip r:embed="${rid}">${blipKids}</a:blip>${fill}</p:blipFill>`
    + `<p:spPr><a:xfrm${xfrmAttrs}><a:off x="${frame.x}" y="${frame.y}"/><a:ext cx="${frame.width}" cy="${frame.height}"/></a:xfrm><a:prstGeom prst="${prst}"><a:avLst/></a:prstGeom>${spPrExtra}</p:spPr>${style}</p:pic>`)}</p:sld>`,
  rels: [[rid, 'image', rel]],
  media: { [media]: null },
});

const PNG = bandRaster(160, 90, ['#1f4fd8', '#f2b705', '#e2492a']);
const PNG_CLEAR = bandRaster(160, 90, ['#1f4fd8', 'rgba(0,0,0,0)', '#e2492a']);
const JPEG = bandRaster(160, 90, ['#1f4fd8', '#f2b705', '#e2492a'], 'image/jpeg');

// The minimal fixture builder leaves the package identity out; the reader wants it (as the source
// fixtures do with the same two parts).
const PACKAGE_RELS = '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/></Relationships>';
const CONTENT_TYPES = '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/></Types>';
async function packaged(bytes) {
  const zip = await JSZip.loadAsync(bytes);
  zip.file('_rels/.rels', PACKAGE_RELS);
  zip.file('[Content_Types].xml', CONTENT_TYPES);
  return zip.generateAsync({ type: 'uint8array' });
}

async function loadPicture(spec, mediaBytes) {
  const bytes = await packaged(await buildPptx({ slides: [{ xml: spec.xml, extraRels: spec.rels }], media: { ...spec.media, [Object.keys(spec.media)[0]]: mediaBytes } }));
  const zip = await JSZip.loadAsync(bytes);
  const masterPart = 'ppt/slideMasters/slideMaster1.xml';
  const masterXml = await zip.file(masterPart).async('string');
  zip.file(masterPart, masterXml.replace(/<p:sp\b[^>]*>[\s\S]*?<\/p:sp>/g, ''));
  const cleanBytes = await zip.generateAsync({ type: 'uint8array' });
  const session = await openPresentation(cleanBytes, { format: 'pptx', xml });
  const object = session.document.slides[0].objects.find(candidate => candidate.type === 'image');
  const result = buildCanonicalScene(session.document, session.document.slides[0].id);
  const descriptor = result.status === 'ready' ? result.scene.nodes.find(node => node.id === object?.id)?.paint.image : null;
  return { session, object, descriptor, result };
}

// The resolver IMG-2 will use: bytes from the session, size from the bytes.
const resolverFor = session => async assetId => {
  const image = session.getImage(assetId);
  if (!image) return null;
  // The source pixel size, read from the bytes by core's header parser.
  const size = imageBytesSize(image.bytes);
  return { bytes: image.bytes, contentType: image.contentType, width: size?.w, height: size?.h };
};

async function paint(spec, mediaBytes, { dpr = 1, background = '#00ff00' } = {}) {
  const { session, object, descriptor } = await loadPicture(spec, mediaBytes);
  expect(descriptor, 'descriptor').toBeTruthy();
  const cache = createCanonicalImageCache();
  try {
    const { status, handles, diagnostics } = await cache.ensure([descriptor], resolverFor(session), { sessionKey: 'fixture' });
    expect({ status, diagnostics }).toEqual({ status: 'ready', diagnostics: [] });
    // Paint the picture at its frame origin, the way paintCanonicalScene places a node.
    const canvas = document.createElement('canvas');
    canvas.width = 520 * dpr; canvas.height = 420 * dpr;
    const context = canvas.getContext('2d');
    context.scale(dpr, dpr);
    context.fillStyle = background; context.fillRect(0, 0, 520, 420);
    context.save();
    context.translate(descriptor.frame.x, descriptor.frame.y);
    expect(paintCanonicalImage(context, descriptor, handles.get(descriptor.id))).toBe(true);
    context.restore();
    // Samples are frame-relative.
    const at = (x, y) => pixelAt(context, dpr, x + descriptor.frame.x, y + descriptor.frame.y);
    return { descriptor, object, at };
  } finally {
    cache.dispose();
  }
}
// The tolerances the contract asks for: PNG band interiors are exact, JPEG is lossy.
const EXACT = 1;
const JPEG_TOL = 40;
const BLUE = [31, 79, 216];
const YELLOW = [242, 183, 5];
const RED = [226, 73, 42];

describe.each([1, 2])('fixture probe at DPR %i', dpr => {
  it('paints the uncropped fixture picture from its package bytes', async () => {
    const { descriptor, at } = await paint(pic(), PNG, { dpr });
    expect(descriptor.frame).toMatchObject({ x: 96, y: 96, width: 320, height: 180 });
    expect(descriptor.orientation).toBe(1);
    expect(near(at(40, 90), BLUE, EXACT)).toBe(true);
    expect(near(at(160, 90), YELLOW, EXACT)).toBe(true);
    expect(near(at(280, 90), RED, EXACT)).toBe(true);
  });

  it('keeps a transparent fixture picture transparent', async () => {
    const { at } = await paint(pic({ media: 'clear.png', rel: '../media/clear.png' }), PNG_CLEAR, { dpr });
    expect(near(at(160, 90), [0, 255, 0], EXACT)).toBe(true);
    expect(near(at(40, 90), BLUE, EXACT)).toBe(true);
  });

  it('applies the fixture crop', async () => {
    const cropped = await paint(pic({ fill: '<a:srcRect l="10000" r="40000"/><a:stretch><a:fillRect/></a:stretch>' }), PNG, { dpr });
    expect(near(cropped.at(20, 90), BLUE, EXACT)).toBe(true);
    expect(near(cropped.at(300, 90), YELLOW, EXACT)).toBe(true);
  });

  it('mirrors a flipped fixture and carries its rotation', async () => {
    // The descriptor is read from the package, and the painter mirrors about the frame.
    const horizontal = await paint(pic({ xfrmAttrs: ' flipH="1"' }), PNG, { dpr });
    expect(horizontal.descriptor.flipH).toBe(true);
    expect(horizontal.descriptor.flipV).toBe(false);
    expect(near(horizontal.at(40, 90), RED, EXACT)).toBe(true);
    expect(near(horizontal.at(280, 90), BLUE, EXACT)).toBe(true);

    // Vertical bands cannot show a vertical flip, so this one paints horizontal bands.
    const bands = bandRaster(160, 90, ['#1f4fd8', '#f2b705', '#e2492a'], 'image/png', (context, width, height, colours) => colours.forEach((colour, index) => {
      context.fillStyle = colour;
      context.fillRect(0, Math.round((height * index) / colours.length), width, Math.ceil(height / colours.length));
    }));
    const vertical = await paint(pic({ xfrmAttrs: ' flipV="1"' }), bands, { dpr });
    expect(vertical.descriptor.flipV).toBe(true);
    expect(near(vertical.at(160, 10), RED, EXACT)).toBe(true);
    expect(near(vertical.at(160, 170), BLUE, EXACT)).toBe(true);

    const rotated = await paint(pic({ xfrmAttrs: ' rot="16200000"' }), PNG, { dpr });
    expect(rotated.descriptor.frame.rotation).toBe(270);
  });

  it('paints the JPEG fixture', async () => {
    const { descriptor, at } = await paint(pic({ media: 'photo.jpg', rel: '../media/photo.jpg' }), JPEG, { dpr });
    expect(descriptor.frame.width).toBe(320);
    expect(near(at(40, 90), BLUE, JPEG_TOL)).toBe(true);
    expect(near(at(280, 90), RED, JPEG_TOL)).toBe(true);
  });

  it('records EXIF orientation 6 and 8 and refuses rather than paints a rotated raster', async () => {
    for (const orientation of [6, 8]) {
      const spec = pic({ media: `exif${orientation}.jpg`, rel: `../media/exif${orientation}.jpg` });
      const { session, object, descriptor } = await loadPicture(spec, withExifOrientation(JPEG, orientation));
      expect(descriptor.orientation, `orientation ${orientation}`).toBe(orientation);
      expect(object.extensions.pptxImage.orientation).toBe(orientation);
      const cache = createCanonicalImageCache();
      try {
        const result = await cache.ensure([descriptor], resolverFor(session), { sessionKey: 'fixture' });
        // This Chromium applies EXIF inside createImageBitmap even with imageOrientation:'none', so the
        // engine probe reports unsupported and the picture stays on the SVG surface (contract §1).
        expect(result.status, `orientation ${orientation}`).toBe('refused');
        expect(result.handles.get(descriptor.id)).toBeUndefined();
        expect(result.diagnostics[0]).toMatchObject({ code: 'image-orientation-unsupported' });
      } finally {
        cache.dispose();
      }
    }
  });

  it('refuses every fixture PowerPoint draws differently', async () => {
    const refusals = {
      'alpha modulation': pic({ blipKids: '<a:alphaModFix amt="50000"/>' }),
      'tile fill': pic({ fill: '<a:tile sx="100000" sy="100000"/>' }),
      'svg blip': pic({ blipKids: '<a:extLst><a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}"><asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="rId2"/></a:ext></a:extLst>' }),
      'ellipse clip': pic({ prst: 'ellipse' }),
      'outline': pic({ spPrExtra: '<a:ln w="25400"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln>' }),
      'placeholder': pic({ ph: '<p:ph type="pic" idx="1"/>' }),
      'fillRect inset': pic({ fill: '<a:stretch><a:fillRect l="10000"/></a:stretch>' }),
      'shape fill': pic({ spPrExtra: '<a:solidFill><a:srgbClr val="1F4FD8"/></a:solidFill>' }),
      'style references': pic({ style: '<p:style><a:lnRef idx="2"><a:schemeClr val="accent1"/></a:lnRef></p:style>' }),
    };
    for (const [name, spec] of Object.entries(refusals)) {
      const { descriptor } = await loadPicture(spec, PNG);
      expect(descriptor, name).toBeNull();
    }
  });
});
