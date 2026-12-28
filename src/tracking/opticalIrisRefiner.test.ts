import assert from 'node:assert/strict';
import test from 'node:test';
import { refineIrisInEyePatch } from './opticalIrisRefiner.ts';

function createSyntheticEyePatch(opts: {
  width: number;
  height: number;
  scleraLum: number;
  irisLum: number;
  irisX: number;
  irisY: number;
  irisRadius: number;
  glint?: { x: number; y: number; lum: number };
  eyelashAboveY?: number;
  upperLidY?: number;
  lowerLidY?: number;
}) {
  const { width, height, scleraLum, irisLum, irisX, irisY, irisRadius } = opts;
  const rgba = new Uint8ClampedArray(width * height * 4);
  const upperY = new Float32Array(width);
  const lowerY = new Float32Array(width);
  const uVal = opts.upperLidY ?? 8;
  const lVal = opts.lowerLidY ?? 24;
  upperY.fill(uVal);
  lowerY.fill(lVal);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let lum = scleraLum;
      // Dark upper eyelash band above upper eyelid margin
      if (opts.eyelashAboveY !== undefined && y <= opts.eyelashAboveY) {
        lum = 20;
      } else {
        // Anti-aliased circular dark iris disk
        const d = Math.hypot(x - irisX, y - irisY);
        const alpha = Math.max(0, Math.min(1, irisRadius + 0.5 - d));
        lum = scleraLum * (1 - alpha) + irisLum * alpha;
      }
      // 2x2 corneal specular reflection glint
      if (
        opts.glint &&
        x >= opts.glint.x &&
        x <= opts.glint.x + 1 &&
        y >= opts.glint.y &&
        y <= opts.glint.y + 1
      ) {
        lum = opts.glint.lum;
      }
      const p = (y * width + x) * 4;
      const v = Math.round(Math.max(0, Math.min(255, lum)));
      rgba[p] = v;
      rgba[p + 1] = v;
      rgba[p + 2] = v;
      rgba[p + 3] = 255;
    }
  }

  return { rgba, upperY, lowerY };
}

test('refineIrisInEyePatch recovers sub-pixel iris center despite corneal glint and upper eyelashes', () => {
  const width = 64;
  const height = 32;
  const trueX = 34.4;
  const trueY = 15.6;
  const { rgba, upperY, lowerY } = createSyntheticEyePatch({
    width,
    height,
    scleraLum: 215,
    irisLum: 38,
    irisX: trueX,
    irisY: trueY,
    irisRadius: 9,
    glint: { x: 33, y: 14, lum: 250 },
    eyelashAboveY: 8,
    upperLidY: 8,
    lowerLidY: 25,
  });

  const res = refineIrisInEyePatch({
    rgba,
    width,
    height,
    initX: 32,
    initY: 17,
    radiusPx: 9,
    upperY,
    lowerY,
    xLeft: 10,
    xRight: 54,
  });

  assert.ok(Number.isFinite(res.x) && Number.isFinite(res.y));
  assert.ok(Math.abs(res.x - trueX) < 0.35, `Expected x near ${trueX}, got ${res.x}`);
  assert.ok(Math.abs(res.y - trueY) < 0.35, `Expected y near ${trueY}, got ${res.y}`);
  assert.ok(res.confidence > 0.5, `Expected high confidence > 0.5, got ${res.confidence}`);
});

test('refineIrisInEyePatch rejects low-contrast uniform and narrow-aperture patches cleanly', () => {
  const width = 64;
  const height = 32;
  const flat = createSyntheticEyePatch({
    width,
    height,
    scleraLum: 140,
    irisLum: 138,
    irisX: 34,
    irisY: 16,
    irisRadius: 9,
    upperLidY: 8,
    lowerLidY: 24,
  });

  const flatRes = refineIrisInEyePatch({
    rgba: flat.rgba,
    width,
    height,
    initX: 32,
    initY: 16,
    radiusPx: 9,
    upperY: flat.upperY,
    lowerY: flat.lowerY,
    xLeft: 10,
    xRight: 54,
  });

  assert.equal(flatRes.confidence, 0);
  assert.equal(flatRes.x, 32);
  assert.equal(flatRes.y, 16);

  const narrow = createSyntheticEyePatch({
    width,
    height,
    scleraLum: 215,
    irisLum: 38,
    irisX: 34,
    irisY: 16,
    irisRadius: 9,
    upperLidY: 14,
    lowerLidY: 17, // aperture = 3 px (< 4.5 px guard)
  });

  const narrowRes = refineIrisInEyePatch({
    rgba: narrow.rgba,
    width,
    height,
    initX: 32,
    initY: 16,
    radiusPx: 9,
    upperY: narrow.upperY,
    lowerY: narrow.lowerY,
    xLeft: 10,
    xRight: 54,
  });

  assert.equal(narrowRes.confidence, 0);
  assert.equal(narrowRes.x, 32);
  assert.equal(narrowRes.y, 16);
});
