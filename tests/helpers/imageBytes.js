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
