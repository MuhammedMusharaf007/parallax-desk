import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');
const outPath = path.join(projectRoot, 'public', 'icon.png');

const SIZE = 256;

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j += 1) {
      const mask = -(crc & 1);
      crc = (crc >>> 1) ^ (0xedb88320 & mask);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function clamp(v, lo = 0, hi = 1) {
  return Math.max(lo, Math.min(hi, v));
}

function blend(dst, r, g, b, a) {
  const alpha = clamp(a);
  dst[0] = dst[0] * (1 - alpha) + r * alpha;
  dst[1] = dst[1] * (1 - alpha) + g * alpha;
  dst[2] = dst[2] * (1 - alpha) + b * alpha;
  dst[3] = clamp(dst[3] + alpha * (1 - dst[3]));
}

function roundedRectDist(px, py, cx, cy, hw, hh, radius) {
  const qx = Math.abs(px - cx) - hw + radius;
  const qy = Math.abs(py - cy) - hh + radius;
  const out = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inside = Math.min(Math.max(qx, qy), 0);
  return out + inside - radius;
}

function buildPng() {
  const raw = Buffer.alloc((SIZE * 4 + 1) * SIZE);
  const cx = SIZE / 2;
  const cy = SIZE / 2;

  for (let y = 0; y < SIZE; y += 1) {
    const rowOffset = y * (SIZE * 4 + 1);
    raw[rowOffset] = 0; // filter byte: None
    for (let x = 0; x < SIZE; x += 1) {
      const px = x + 0.5;
      const py = y + 0.5;
      const color = [0, 0, 0, 0];

      // Outer rounded square silhouette
      const outer = roundedRectDist(px, py, cx, cy, 114, 114, 48);
      if (outer < 1.5) {
        const outerCov = clamp(1 - outer / 1.5);
        const grad = (py - 14) / 228;
        const baseR = 24 - grad * 8;
        const baseG = 25 - grad * 8;
        const baseB = 29 - grad * 7;
        blend(color, baseR, baseG, baseB, outerCov);

        // Subtle recessed warm light wash from top
        const topGlow = Math.exp(-Math.pow((py - 46) / 68, 2)) * Math.exp(-Math.pow((px - cx) / 100, 2));
        blend(color, 212, 186, 148, topGlow * 0.16 * outerCov);

        // Outer hairline border
        const borderBand = 1 - clamp(Math.abs(outer + 1.5) / 1.4);
        blend(color, 240, 232, 220, borderBand * 0.24 * outerCov);

        // Recessed depth frames representing an off-axis architectural window
        const frames = [
          { hw: 76, hh: 58, r: 10, thickness: 2.2, col: [201, 156, 88], alpha: 0.92, ox: 0, oy: 0 },
          { hw: 56, hh: 43, r: 8, thickness: 1.7, col: [232, 224, 210], alpha: 0.58, ox: 5, oy: 2 },
          { hw: 38, hh: 29, r: 6, thickness: 1.4, col: [141, 168, 190], alpha: 0.45, ox: 10, oy: 4 },
        ];
        for (const f of frames) {
          const d = roundedRectDist(px, py, cx + f.ox, cy + f.oy, f.hw, f.hh, f.r);
          const stroke = clamp(1 - (Math.abs(d) - f.thickness * 0.5) / 1.25);
          if (stroke > 0) {
            blend(color, f.col[0], f.col[1], f.col[2], stroke * f.alpha * outerCov);
          }
        }

        // Focal eye/aperture brass core
        const eyeDist = Math.hypot(px - (cx + 14), py - (cy + 5));
        const dotCov = clamp(1 - (eyeDist - 7.5) / 1.3);
        blend(color, 212, 169, 106, dotCov * outerCov);

        // Inner highlight
        const glintDist = Math.hypot(px - (cx + 11.5), py - (cy + 2.5));
        const glintCov = clamp(1 - (glintDist - 2.2) / 1.0);
        blend(color, 250, 240, 224, glintCov * 0.72 * outerCov);
      }

      const off = rowOffset + 1 + x * 4;
      raw[off] = Math.round(clamp(color[0], 0, 255));
      raw[off + 1] = Math.round(clamp(color[1], 0, 255));
      raw[off + 2] = Math.round(clamp(color[2], 0, 255));
      raw[off + 3] = Math.round(clamp(color[3] * 255, 0, 255));
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(SIZE, 0);
  ihdr.writeUInt32BE(SIZE, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const idat = zlib.deflateSync(raw, { level: 9 });
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, buildPng());
console.log(`[generate-icon] Generated ${outPath} (${SIZE}x${SIZE})`);
