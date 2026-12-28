import { clamp } from '../math/offAxisProjection.ts';
import type { LandmarkLike } from './headPoseEstimator.ts';

export interface OpticalEyePatchResult {
  x: number;
  y: number;
  confidence: number;
  contrast: number;
}

export interface OpticalEyePoint {
  x: number;
  y: number;
  confidence: number;
}

export interface OpticalIrisPair {
  right: OpticalEyePoint | null;
  left: OpticalEyePoint | null;
}

export interface EyePatchInput {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  initX: number;
  initY: number;
  radiusPx: number;
  upperY: Float32Array;
  lowerY: Float32Array;
  xLeft: number;
  xRight: number;
}

const PATCH_W = 64;
const PATCH_H = 32;
const TARGET_EYE_SPAN_PX = 44;

const GLINT_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [-2, 0],
  [2, 0],
  [0, -2],
  [0, 2],
  [-2, -2],
  [2, -2],
  [-2, 2],
  [2, 2],
];

// Surround sclera angles skipping top eyelid/eyelash arc
const SURROUND_ANGLES_RAD: ReadonlyArray<number> = [
  145, 162.5, 180, 197.5, 215,
  -35, -17.5, 0, 17.5, 35,
  65, 81.67, 98.33, 115,
].map((deg) => (deg * Math.PI) / 180);

// Limbus boundary gradient angles skipping top eyelid/eyelash arc
const LIMBUS_ANGLES_RAD: ReadonlyArray<number> = [
  150, 170, 190, 210,
  -30, -10, 10, 30,
  65, 81.67, 98.33, 115,
].map((deg) => (deg * Math.PI) / 180);

const INNER_RING_6_RAD: ReadonlyArray<number> = [0, 1, 2, 3, 4, 5].map(
  (i) => (i / 6) * Math.PI * 2
);

const INNER_RING_8_RAD: ReadonlyArray<number> = [0, 1, 2, 3, 4, 5, 6, 7].map(
  (i) => (i / 8) * Math.PI * 2
);

const RIGHT_EYE_SPEC = {
  cornerA: 33,
  cornerB: 133,
  irisCenter: 468,
  horizA: 469,
  horizB: 471,
  upperLid: [33, 246, 161, 160, 159, 158, 157, 173, 133] as const,
  lowerLid: [33, 7, 163, 144, 145, 153, 154, 155, 133] as const,
};

const LEFT_EYE_SPEC = {
  cornerA: 362,
  cornerB: 263,
  irisCenter: 473,
  horizA: 474,
  horizB: 476,
  upperLid: [362, 398, 384, 385, 386, 387, 388, 466, 263] as const,
  lowerLid: [362, 382, 381, 380, 374, 373, 390, 249, 263] as const,
};

/**
 * Pure, Node-testable sub-pixel optical iris refiner operating on a roll-aligned RGBA eye crop.
 * Uses red-weighted sclera contrast, upper-eyelash masking, corneal glint erasure,
 * masked dark-disk + sclera-surround + limbus-edge scoring, and parabolic sub-pixel fitting.
 */
export function refineIrisInEyePatch(input: EyePatchInput): OpticalEyePatchResult {
  const { rgba, width, height, initX, initY, radiusPx, upperY, lowerY, xLeft, xRight } = input;
  const fallback: OpticalEyePatchResult = { x: initX, y: initY, confidence: 0, contrast: 0 };

  if (
    width < 16 ||
    height < 12 ||
    !Number.isFinite(initX) ||
    !Number.isFinite(initY) ||
    !Number.isFinite(radiusPx) ||
    radiusPx < 3.5 ||
    rgba.length < width * height * 4 ||
    upperY.length < width ||
    lowerY.length < width
  ) {
    return fallback;
  }

  const initCol = clamp(Math.round(initX), 0, width - 1);
  if (lowerY[initCol] - upperY[initCol] < 4.5) {
    return fallback;
  }

  const total = width * height;
  const lum = new Float32Array(total);
  const valid = new Uint8Array(total);

  for (let y = 0; y < height; y += 1) {
    const rowOff = y * width;
    for (let x = 0; x < width; x += 1) {
      const idx = rowOff + x;
      const p = idx * 4;
      // Red-weighted luminance maximizes dark-iris vs pink-sclera contrast
      lum[idx] = 0.72 * rgba[p] + 0.28 * rgba[p + 1];
      if (
        x >= xLeft + 1.5 &&
        x <= xRight - 1.5 &&
        y >= upperY[x] + 1.5 &&
        y <= lowerY[x] - 0.75
      ) {
        valid[idx] = 1;
      }
    }
  }

  // Corneal glint erasure: replace bright isolated specular reflections inside dark iris
  const cleanLum = new Float32Array(lum);
  for (let y = 2; y < height - 2; y += 1) {
    const rowOff = y * width;
    for (let x = 2; x < width - 2; x += 1) {
      const idx = rowOff + x;
      if (!valid[idx]) continue;
      const centerVal = lum[idx];
      let darkCount = 0;
      let darkSum = 0;
      for (let k = 0; k < GLINT_OFFSETS.length; k += 1) {
        const [ox, oy] = GLINT_OFFSETS[k];
        const nbVal = lum[(y + oy) * width + (x + ox)];
        if (nbVal < centerVal - 35) {
          darkCount += 1;
          darkSum += nbVal;
        }
      }
      if (darkCount >= 6) {
        cleanLum[idx] = darkSum / darkCount;
      }
    }
  }

  const sampleClean = (fx: number, fy: number): number | null => {
    const nx = Math.round(fx);
    const ny = Math.round(fy);
    if (nx < 0 || nx >= width || ny < 0 || ny >= height) return null;
    if (!valid[ny * width + nx]) return null;
    const cx = clamp(fx, 0, width - 1);
    const cy = clamp(fy, 0, height - 1);
    const x0 = Math.floor(cx);
    const y0 = Math.floor(cy);
    const x1 = Math.min(width - 1, x0 + 1);
    const y1 = Math.min(height - 1, y0 + 1);
    const tx = cx - x0;
    const ty = cy - y0;
    const v00 = cleanLum[y0 * width + x0];
    const v10 = cleanLum[y0 * width + x1];
    const v01 = cleanLum[y1 * width + x0];
    const v11 = cleanLum[y1 * width + x1];
    const top = v00 + (v10 - v00) * tx;
    const bot = v01 + (v11 - v01) * tx;
    return top + (bot - top) * ty;
  };

  const maxShiftX = clamp(Math.round(radiusPx * 0.5), 2, 6);
  const maxShiftY = clamp(Math.round(radiusPx * 0.35), 2, 4);
  const gridW = maxShiftX * 2 + 1;
  const gridH = maxShiftY * 2 + 1;
  const scores = new Float32Array(gridW * gridH);
  const contrasts = new Float32Array(gridW * gridH);
  scores.fill(Number.NEGATIVE_INFINITY);

  const baseCx = Math.round(initX);
  const baseCy = Math.round(initY);
  const invR2 = 1 / (radiusPx * radiusPx);

  let bestScore = Number.NEGATIVE_INFINITY;
  let bestContrast = 0;
  let bestGx = maxShiftX;
  let bestGy = maxShiftY;
  let bestX = baseCx;
  let bestY = baseCy;

  for (let gy = 0; gy < gridH; gy += 1) {
    const dy = gy - maxShiftY;
    const cy = baseCy + dy;
    if (cy < 1 || cy >= height - 1) continue;

    for (let gx = 0; gx < gridW; gx += 1) {
      const dx = gx - maxShiftX;
      const cx = baseCx + dx;
      if (cx < 1 || cx >= width - 1) continue;

      // 1. Interior dark-iris mean
      let inSum = 0;
      let inWeight = 0;
      let inCount = 0;
      const cVal = sampleClean(cx, cy);
      if (cVal !== null) {
        inSum += cVal * 2;
        inWeight += 2;
        inCount += 1;
      }
      const rInner1 = radiusPx * 0.4;
      for (let i = 0; i < INNER_RING_6_RAD.length; i += 1) {
        const a = INNER_RING_6_RAD[i];
        const v = sampleClean(cx + Math.cos(a) * rInner1, cy + Math.sin(a) * rInner1);
        if (v !== null) {
          inSum += v;
          inWeight += 1;
          inCount += 1;
        }
      }
      const rInner2 = radiusPx * 0.72;
      for (let i = 0; i < INNER_RING_8_RAD.length; i += 1) {
        const a = INNER_RING_8_RAD[i];
        const v = sampleClean(cx + Math.cos(a) * rInner2, cy + Math.sin(a) * rInner2);
        if (v !== null) {
          inSum += v;
          inWeight += 1;
          inCount += 1;
        }
      }
      if (inCount < 4) continue;

      // 2. Surround sclera mean (skipping upper eyelid/eyelash arc)
      let outSum = 0;
      let outCount = 0;
      const rOut1 = radiusPx * 1.22;
      const rOut2 = radiusPx * 1.45;
      for (let i = 0; i < SURROUND_ANGLES_RAD.length; i += 1) {
        const a = SURROUND_ANGLES_RAD[i];
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const v1 = sampleClean(cx + ca * rOut1, cy + sa * rOut1);
        if (v1 !== null) {
          outSum += v1;
          outCount += 1;
        }
        const v2 = sampleClean(cx + ca * rOut2, cy + sa * rOut2);
        if (v2 !== null) {
          outSum += v2;
          outCount += 1;
        }
      }
      if (outCount < 4) continue;

      // 3. Radial limbus edge gradient
      let gradSum = 0;
      let gradCount = 0;
      const rGradOut = radiusPx * 1.18;
      const rGradIn = radiusPx * 0.78;
      for (let i = 0; i < LIMBUS_ANGLES_RAD.length; i += 1) {
        const a = LIMBUS_ANGLES_RAD[i];
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const vOut = sampleClean(cx + ca * rGradOut, cy + sa * rGradOut);
        const vIn = sampleClean(cx + ca * rGradIn, cy + sa * rGradIn);
        if (vOut !== null && vIn !== null) {
          gradSum += vOut - vIn;
          gradCount += 1;
        }
      }
      const gradMean = gradCount > 0 ? gradSum / gradCount : 0;

      const meanIn = inSum / inWeight;
      const meanOut = outSum / outCount;
      const contrast = meanOut - meanIn;
      const priorPenalty = 2.2 * ((cx - initX) ** 2 + (cy - initY) ** 2) * invR2;
      const score = 0.55 * contrast + 0.45 * gradMean - priorPenalty;

      const gIdx = gy * gridW + gx;
      scores[gIdx] = score;
      contrasts[gIdx] = contrast;
      if (score > bestScore) {
        bestScore = score;
        bestContrast = contrast;
        bestGx = gx;
        bestGy = gy;
        bestX = cx;
        bestY = cy;
      }
    }
  }

  if (!Number.isFinite(bestScore) || bestContrast <= 14) {
    return { x: initX, y: initY, confidence: 0, contrast: Math.max(0, bestContrast) };
  }

  // Parabolic sub-pixel interpolation around best integer peak
  let subDx = 0;
  if (bestGx > 0 && bestGx < gridW - 1) {
    const sL = scores[bestGy * gridW + (bestGx - 1)];
    const sR = scores[bestGy * gridW + (bestGx + 1)];
    const denom = sL + sR - 2 * bestScore;
    if (Number.isFinite(sL) && Number.isFinite(sR) && denom < -1e-4) {
      subDx = clamp((0.5 * (sL - sR)) / denom, -0.5, 0.5);
    }
  }

  let subDy = 0;
  if (bestGy > 0 && bestGy < gridH - 1) {
    const sU = scores[(bestGy - 1) * gridW + bestGx];
    const sD = scores[(bestGy + 1) * gridW + bestGx];
    const denom = sU + sD - 2 * bestScore;
    if (Number.isFinite(sU) && Number.isFinite(sD) && denom < -1e-4) {
      subDy = clamp((0.5 * (sU - sD)) / denom, -0.5, 0.5);
    }
  }

  // Measure sharpness relative to valid border scores
  let borderSum = 0;
  let borderCount = 0;
  for (let gy = 0; gy < gridH; gy += 1) {
    for (let gx = 0; gx < gridW; gx += 1) {
      if (gx !== 0 && gx !== gridW - 1 && gy !== 0 && gy !== gridH - 1) continue;
      const s = scores[gy * gridW + gx];
      if (Number.isFinite(s)) {
        borderSum += s;
        borderCount += 1;
      }
    }
  }
  const meanBorderScore = borderCount > 0 ? borderSum / borderCount : bestScore;
  const peakSharpness = Math.max(0, bestScore - meanBorderScore);
  const confidence =
    clamp((bestContrast - 14) / 48, 0, 1) * clamp(peakSharpness / 8, 0, 1);

  if (confidence <= 0.02) {
    return { x: initX, y: initY, confidence: 0, contrast: Math.max(0, bestContrast) };
  }

  return {
    x: clamp(bestX + subDx, 0, width - 1),
    y: clamp(bestY + subDy, 0, height - 1),
    confidence,
    contrast: bestContrast,
  };
}

function buildPiecewiseContourY(
  points: ReadonlyArray<{ x: number; y: number }>,
  width: number,
  fallbackY: number
): Float32Array {
  const arr = new Float32Array(width);
  if (points.length === 0) {
    arr.fill(fallbackY);
    return arr;
  }
  const sorted = [...points].sort((a, b) => a.x - b.x);
  for (let x = 0; x < width; x += 1) {
    if (x <= sorted[0].x) {
      arr[x] = sorted[0].y;
      continue;
    }
    const last = sorted[sorted.length - 1];
    if (x >= last.x) {
      arr[x] = last.y;
      continue;
    }
    let y = fallbackY;
    for (let i = 0; i < sorted.length - 1; i += 1) {
      const p0 = sorted[i];
      const p1 = sorted[i + 1];
      if (x >= p0.x && x <= p1.x) {
        const span = Math.max(1e-4, p1.x - p0.x);
        const t = (x - p0.x) / span;
        y = p0.y + (p1.y - p0.y) * t;
        break;
      }
    }
    arr[x] = y;
  }
  return arr;
}

/**
 * Extracts tight roll-aligned eye crops directly from the full-resolution <video> stream
 * and runs sub-pixel optical iris refinement in unmirrored normalized [0, 1] video coordinates.
 */
export class OpticalIrisRefiner {
  private ctx: CanvasRenderingContext2D | null = null;

  private ensureContext(): CanvasRenderingContext2D | null {
    if (this.ctx) return this.ctx;
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = PATCH_W;
    canvas.height = PATCH_H;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    this.ctx = ctx;
    return ctx;
  }

  private refineSingleEye(
    video: HTMLVideoElement,
    landmarks: LandmarkLike[],
    spec: typeof RIGHT_EYE_SPEC | typeof LEFT_EYE_SPEC,
    ctx: CanvasRenderingContext2D
  ): OpticalEyePoint | null {
    const videoW = video.videoWidth;
    const videoH = video.videoHeight;
    if (videoW <= 0 || videoH <= 0) return null;

    const cA = landmarks[spec.cornerA];
    const cB = landmarks[spec.cornerB];
    const iris = landmarks[spec.irisCenter];
    if (
      !cA ||
      !cB ||
      !iris ||
      !Number.isFinite(cA.x) ||
      !Number.isFinite(cA.y) ||
      !Number.isFinite(cB.x) ||
      !Number.isFinite(cB.y) ||
      !Number.isFinite(iris.x) ||
      !Number.isFinite(iris.y)
    ) {
      return null;
    }

    const ax = cA.x * videoW;
    const ay = cA.y * videoH;
    const bx = cB.x * videoW;
    const by = cB.y * videoH;
    const eyeWidthPx = Math.hypot(bx - ax, by - ay);
    if (!Number.isFinite(eyeWidthPx) || eyeWidthPx < 24) {
      return null;
    }

    const mx = (ax + bx) * 0.5;
    const my = (ay + by) * 0.5;
    const theta = Math.atan2(by - ay, bx - ax);
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    const scale = TARGET_EYE_SPAN_PX / eyeWidthPx;

    const mapToPatch = (pt: LandmarkLike) => {
      const dx = pt.x * videoW - mx;
      const dy = pt.y * videoH - my;
      return {
        x: PATCH_W * 0.5 + scale * (dx * cosT + dy * sinT),
        y: PATCH_H * 0.5 + scale * (-dx * sinT + dy * cosT),
      };
    };

    const halfSrc = Math.ceil(eyeWidthPx * 0.95);
    const sx = Math.max(0, Math.floor(mx - halfSrc));
    const sy = Math.max(0, Math.floor(my - halfSrc));
    const ex = Math.min(videoW, Math.ceil(mx + halfSrc));
    const ey = Math.min(videoH, Math.ceil(my + halfSrc));
    const sw = ex - sx;
    const sh = ey - sy;
    if (sw < 8 || sh < 8) return null;

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, PATCH_W, PATCH_H);
    ctx.translate(PATCH_W * 0.5, PATCH_H * 0.5);
    ctx.scale(scale, scale);
    ctx.rotate(-theta);
    ctx.drawImage(video, sx, sy, sw, sh, sx - mx, sy - my, sw, sh);
    ctx.restore();

    let imageData: ImageData;
    try {
      imageData = ctx.getImageData(0, 0, PATCH_W, PATCH_H);
    } catch {
      return null;
    }

    const upperPts: Array<{ x: number; y: number }> = [];
    for (const idx of spec.upperLid) {
      const pt = landmarks[idx];
      if (pt && Number.isFinite(pt.x) && Number.isFinite(pt.y)) upperPts.push(mapToPatch(pt));
    }
    const lowerPts: Array<{ x: number; y: number }> = [];
    for (const idx of spec.lowerLid) {
      const pt = landmarks[idx];
      if (pt && Number.isFinite(pt.x) && Number.isFinite(pt.y)) lowerPts.push(mapToPatch(pt));
    }

    const pA = mapToPatch(cA);
    const pB = mapToPatch(cB);
    const xLeft = Math.min(pA.x, pB.x);
    const xRight = Math.max(pA.x, pB.x);
    const upperY = buildPiecewiseContourY(upperPts, PATCH_W, 0);
    const lowerY = buildPiecewiseContourY(lowerPts, PATCH_W, PATCH_H - 1);

    const initPatch = mapToPatch(iris);
    const hA = landmarks[spec.horizA];
    const hB = landmarks[spec.horizB];
    const radiusPx =
      hA && hB && Number.isFinite(hA.x) && Number.isFinite(hA.y) && Number.isFinite(hB.x) && Number.isFinite(hB.y)
        ? clamp(
            0.5 * Math.hypot((hB.x - hA.x) * videoW, (hB.y - hA.y) * videoH) * scale,
            4.5,
            13.5
          )
        : clamp(eyeWidthPx * 0.21 * scale, 4.5, 13.5);

    const res = refineIrisInEyePatch({
      rgba: imageData.data,
      width: PATCH_W,
      height: PATCH_H,
      initX: initPatch.x,
      initY: initPatch.y,
      radiusPx,
      upperY,
      lowerY,
      xLeft,
      xRight,
    });

    if (res.confidence <= 0) return null;

    // Inverse-transform patch coordinates back to unmirrored video [0, 1] space
    const ux = (res.x - PATCH_W * 0.5) / scale;
    const uy = (res.y - PATCH_H * 0.5) / scale;
    const vx = mx + (ux * cosT - uy * sinT);
    const vy = my + (ux * sinT + uy * cosT);
    const nx = vx / videoW;
    const ny = vy / videoH;
    if (!Number.isFinite(nx) || !Number.isFinite(ny)) return null;

    return {
      x: clamp(nx, 0, 1),
      y: clamp(ny, 0, 1),
      confidence: res.confidence,
    };
  }

  refine(
    video: HTMLVideoElement,
    landmarks: LandmarkLike[],
    blinkLeft: number,
    blinkRight: number
  ): OpticalIrisPair {
    const ctx = this.ensureContext();
    if (!ctx || video.readyState < 2 || landmarks.length < 478) {
      return { right: null, left: null };
    }
    const right = blinkRight > 0.3 ? null : this.refineSingleEye(video, landmarks, RIGHT_EYE_SPEC, ctx);
    const left = blinkLeft > 0.3 ? null : this.refineSingleEye(video, landmarks, LEFT_EYE_SPEC, ctx);
    return { right, left };
  }

  dispose(): void {
    this.ctx = null;
  }
}
