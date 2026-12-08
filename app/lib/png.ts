import { deflateSync } from 'node:zlib';
import { qrMatrix } from './qr';

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
const crc32 = (buf: Buffer) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type: string, data: Buffer) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};

// QR code as an 8-bit grayscale PNG (black on white) with a 4-module quiet zone
export function qrPng(text: string, scale = 10): Buffer {
  const m = qrMatrix(text);
  const n = m.length + 8;
  const px = n * scale;
  const raw = Buffer.alloc((px + 1) * px, 255); // filter byte 0 + white pixels
  for (let y = 0; y < px; y++) {
    raw[y * (px + 1)] = 0;
    const my = Math.floor(y / scale) - 4;
    if (my < 0 || my >= m.length) continue;
    for (let x = 0; x < px; x++) {
      const mx = Math.floor(x / scale) - 4;
      if (mx >= 0 && mx < m.length && m[my][mx]) raw[y * (px + 1) + 1 + x] = 0;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(px, 0); ihdr.writeUInt32BE(px, 4);
  ihdr[8] = 8; ihdr[9] = 0; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0; // 8-bit grayscale
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}
