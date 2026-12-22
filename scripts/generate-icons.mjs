import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const outDir = path.resolve(process.cwd(), 'public');
fs.mkdirSync(outDir, { recursive: true });

// CRC32 helper for PNG chunks
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, pixels) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 4);
    raw[rowStart] = 0; // filter none
    for (let x = 0; x < width; x++) {
      const src = (y * width + x) * 4;
      const dst = rowStart + 1 + x * 4;
      raw[dst] = pixels[src];
      raw[dst + 1] = pixels[src + 1];
      raw[dst + 2] = pixels[src + 2];
      raw[dst + 3] = pixels[src + 3];
    }
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// Signed distance helpers for crisp anti-aliased DevOS mark
function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function mix(a, b, t) {
  return a + (b - a) * t;
}

function distToSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = clamp((pax * bax + pay * bay) / (bax * bax + bay * bay), 0, 1);
  const dx = pax - bax * h;
  const dy = pay - bay * h;
  return Math.hypot(dx, dy);
}

function sdRoundRect(px, py, cx, cy, hw, hh, r) {
  const dx = Math.abs(px - cx) - hw + r;
  const dy = Math.abs(py - cy) - hh + r;
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
}

function sdDOutline(px, py) {
  // Normalized coordinate space: 0..512
  const segTop = distToSegment(px, py, 174, 154, 260, 154);
  const segBot = distToSegment(px, py, 174, 358, 260, 358);
  const segLeft = distToSegment(px, py, 174, 154, 174, 358);
  // Right semicircle arc centered at (260, 256) with radius 102
  const dx = px - 260;
  const dy = py - 256;
  const arcDist = dx >= 0 ? Math.abs(Math.hypot(dx, dy) - 102) : Math.min(Math.hypot(dx, dy - 102), Math.hypot(dx, dy + 102));
  return Math.min(segTop, segBot, segLeft, arcDist);
}

function renderDevOSIcon(size, maskable = false) {
  const pixels = new Uint8Array(size * size * 4);
  const scale = maskable ? 0.68 : 0.92;
  const bgR = 11, bgG = 13, bgB = 17; // #0B0D11
  const fgR = 230, fgG = 234, fgB = 242; // #E6EAF2
  const acR = 59, acG = 130, acB = 246; // #3B82F6
  const brR = 30, brG = 36, brB = 48; // #1E2430

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Map pixel to 0..512 space
      const sx = ((x + 0.5) / size) * 512;
      const sy = ((y + 0.5) / size) * 512;

      // Background rounded square (or full bleed for maskable)
      let r = bgR, g = bgG, b = bgB, a = 255;

      // Subtle radial slate lift in center for depth
      const cd = Math.hypot(sx - 256, sy - 210) / 360;
      const lift = clamp(1 - cd, 0, 1) * 14;
      r = Math.round(bgR + lift * 0.7);
      g = Math.round(bgG + lift * 0.85);
      b = Math.round(bgB + lift * 1.2);

      if (!maskable) {
        const cardDist = sdRoundRect(sx, sy, 256, 256, 244, 244, 96);
        const alpha = clamp(0.5 - cardDist * (size / 512), 0, 1);
        a = Math.round(alpha * 255);
        const borderDist = Math.abs(cardDist + 10);
        const borderAlpha = clamp(1.5 - borderDist * 0.45, 0, 1);
        r = Math.round(mix(r, brR, borderAlpha));
        g = Math.round(mix(g, brG, borderAlpha));
        b = Math.round(mix(b, brB, borderAlpha));
      }

      // Scale logo coordinates into center
      const lx = (sx - 256) / scale + 256;
      const ly = (sy - 256) / scale + 256;

      // Main white "D" glyph outline
      const dDist = sdDOutline(lx, ly) - 18;
      const dAlpha = clamp(0.5 - dDist * (size / 512) * 0.9, 0, 1);
      r = Math.round(mix(r, fgR, dAlpha));
      g = Math.round(mix(g, fgG, dAlpha));
      b = Math.round(mix(b, fgB, dAlpha));

      // Blue horizontal terminal bar + chevron inside D
      const barDist = distToSegment(lx, ly, 174, 256, 242, 256) - 16;
      const chevTop = distToSegment(lx, ly, 272, 224, 304, 256) - 13;
      const chevBot = distToSegment(lx, ly, 272, 288, 304, 256) - 13;
      const acDist = Math.min(barDist, chevTop, chevBot);
      const acAlpha = clamp(0.5 - acDist * (size / 512) * 0.9, 0, 1);
      r = Math.round(mix(r, acR, acAlpha));
      g = Math.round(mix(g, acG, acAlpha));
      b = Math.round(mix(b, acB, acAlpha));

      const idx = (y * size + x) * 4;
      pixels[idx] = r;
      pixels[idx + 1] = g;
      pixels[idx + 2] = b;
      pixels[idx + 3] = a;
    }
  }
  return encodePNG(size, size, pixels);
}

fs.writeFileSync(path.join(outDir, 'pwa-192x192.png'), renderDevOSIcon(192, false));
fs.writeFileSync(path.join(outDir, 'pwa-512x512.png'), renderDevOSIcon(512, false));
fs.writeFileSync(path.join(outDir, 'pwa-maskable-512x512.png'), renderDevOSIcon(512, true));
fs.writeFileSync(path.join(outDir, 'apple-touch-icon.png'), renderDevOSIcon(180, true));

console.log('Generated DevOS PNG PWA icons in /public');
