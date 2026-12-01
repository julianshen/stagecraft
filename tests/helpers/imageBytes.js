const ascii = value => [...value].map(char => char.charCodeAt(0));
const be16 = value => [(value >> 8) & 255, value & 255];
const be32 = value => [(value >>> 24) & 255, (value >> 16) & 255, (value >> 8) & 255, value & 255];

export function pngBytes(width, height) {
  return new Uint8Array([
    137, 80, 78, 71, 13, 10, 26, 10,
    ...be32(13), ...ascii('IHDR'), ...be32(width), ...be32(height),
    8, 6, 0, 0, 0,
  ]);
}

export function jpegBytes(width, height, sof = 0xc0) {
  return new Uint8Array([
    0xff, 0xd8, 0xff, 0xe0, ...be16(6), 1, 2, 3, 4,
    0xff, sof, ...be16(11), 8, ...be16(height), ...be16(width), 1, 1, 0x11, 0,
  ]);
}

export function exifJpeg(orientation, {
  bigEndian = false,
  lead = [],
  tag = 0x0112,
  type = 3,
  count = 1,
  w = 40,
  h = 30,
} = {}) {
  const u16 = value => (bigEndian ? [value >> 8, value & 255] : [value & 255, value >> 8]);
  const u32 = value => (bigEndian ? [0, 0, value >> 8, value & 255] : [value & 255, value >> 8, 0, 0]);
  const tiff = [
    ...ascii(bigEndian ? 'MM' : 'II'), ...u16(42), ...u32(8),
    ...u16(1), ...u16(tag), ...u16(type), ...u32(count), ...u16(orientation), 0, 0, ...u32(0),
  ];
  const app1 = [...ascii('Exif'), 0, 0, ...tiff];
  const length = app1.length + 2;
  const sof = [0xff, 0xc0, 0, 11, 8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0];
  return new Uint8Array([0xff, 0xd8, ...lead, 0xff, 0xe1, length >> 8, length & 255, ...app1, ...sof, 0xff, 0xd9]);
}

const verticalBands = (context, width, height, bands) => bands.forEach((colour, index) => {
  context.fillStyle = colour;
  context.fillRect(Math.round((width * index) / bands.length), 0, Math.ceil(width / bands.length), height);
});

/**
 * A banded raster of the given size, encoded by the browser's canvas — so this only runs in the
 * `chromium` project. The bands are flat colour, which makes their interiors exact after a scaled
 * draw; only the seams resample.
 */
export function bandRaster(width, height, bands, type = 'image/png', paint = verticalBands) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  paint(context, width, height, bands);
  const url = canvas.toDataURL(type, 0.95);
  return Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), character => character.charCodeAt(0));
}

/** The same bytes with an EXIF orientation tag spliced in right after the JPEG SOI marker. */
export function withExifOrientation(bytes, orientation) {
  const tiff = [0x4d, 0x4d, 0x00, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0];
  const payload = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  return Uint8Array.from([...bytes.subarray(0, 2), 0xff, 0xe1, 0, payload.length + 2, ...payload, ...bytes.subarray(2)]);
}
