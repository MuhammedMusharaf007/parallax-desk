import {
  isPhonePreset,
  type CalibrationConfig,
  type GazeCalibrationMatrix,
  type GazeFeatureVector,
  type MultiFeatureGazeModel,
  type ScreenSizePresetId,
  type Vec2,
  type Vec3,
} from '../types/spatial.ts';
import { clamp, getNeutralEyeZ, MAX_EYE_Z, MIN_EYE_Z } from '../math/offAxisProjection.ts';

export interface LandmarkLike {
  x: number;
  y: number;
  z: number;
}

export interface BlendshapeCategoryLike {
  categoryName: string;
  score: number;
}

export interface MatrixLike {
  data: ArrayLike<number>;
}

export interface HeadPoseEstimate {
  eye: Vec3;
  rawEye: Vec3;
  gaze: Vec2;
  irisGaze: Vec2;
  rawIrisGaze: Vec2;
  rawGaze: Vec2;
  gazeFeatures: GazeFeatureVector;
  yaw: number;
  pitch: number;
  roll: number;
  isBlinking: boolean;
  blinkLeft: number;
  blinkRight: number;
}

export interface GazeCalibrationSample {
  rawGaze: Vec2;
  targetScreenNorm: Vec2; // x, y in [-1, 1] (+Y down)
}

export interface MultiFeatureCalibrationSample {
  features: GazeFeatureVector;
  targetScreenNorm: Vec2; // x, y in [-1, 1] (+Y down)
}

function getBlendshape(categories: BlendshapeCategoryLike[] | undefined, name: string): number {
  if (!categories) return 0;
  for (let i = 0; i < categories.length; i += 1) {
    if (categories[i].categoryName === name) {
      return categories[i].score;
    }
  }
  return 0;
}

function safeLandmark(landmarks: LandmarkLike[], idx: number): LandmarkLike | null {
  const lm = landmarks[idx];
  if (!lm || !Number.isFinite(lm.x) || !Number.isFinite(lm.y)) return null;
  return lm;
}

function midpoint(a: LandmarkLike, b: LandmarkLike): Vec2 {
  return { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 };
}

/**
 * Extracts yaw (+screen right), pitch (+up), roll from MediaPipe's column-major
 * 4x4 facialTransformationMatrix using its forward (+Z) column (m[8], m[9], m[10]).
 */
export function extractHeadEulerFromMatrix(matrix: MatrixLike | undefined): {
  yaw: number;
  pitch: number;
  roll: number;
} | null {
  if (!matrix || !matrix.data || matrix.data.length < 16) return null;
  const m = matrix.data;
  const fx = m[8];
  const fy = m[9];
  const fz = m[10];
  if (!Number.isFinite(fx) || !Number.isFinite(fy) || !Number.isFinite(fz)) return null;
  const horiz = Math.hypot(fx, fz);
  const yaw = Math.atan2(-fx, Math.max(1e-4, fz));
  const pitch = Math.atan2(fy, Math.max(1e-4, horiz));
  const roll = Math.atan2(m[1], m[0]);
  return { yaw, pitch, roll };
}

function estimateFallbackEuler(landmarks: LandmarkLike[], aspect: number): {
  yaw: number;
  pitch: number;
  roll: number;
} {
  const nose = safeLandmark(landmarks, 1);
  const leftCheek = safeLandmark(landmarks, 234);
  const rightCheek = safeLandmark(landmarks, 454);
  const forehead = safeLandmark(landmarks, 10);
  const chin = safeLandmark(landmarks, 152);
  const rOuter = safeLandmark(landmarks, 33);
  const lOuter = safeLandmark(landmarks, 263);

  let yaw = 0;
  let pitch = 0;
  let roll = 0;

  if (nose && leftCheek && rightCheek) {
    const midX = (leftCheek.x + rightCheek.x) * 0.5;
    const spanX = Math.max(1e-4, Math.abs(rightCheek.x - leftCheek.x) * 0.5);
    // Negative mirror sign so turning head toward viewer's right yields +yaw
    yaw = clamp(-((nose.x - midX) / spanX) * 0.85, -1.1, 1.1);
  }

  if (nose && forehead && chin) {
    const midY = (forehead.y + chin.y) * 0.5;
    const spanY = Math.max(1e-4, Math.abs(chin.y - forehead.y) * 0.5);
    pitch = clamp(-((nose.y - midY) / spanY) * 0.75, -0.9, 0.9);
  }

  if (rOuter && lOuter) {
    roll = Math.atan2(lOuter.y - rOuter.y, (lOuter.x - rOuter.x) * aspect);
  }

  return { yaw, pitch, roll };
}

/**
 * Projects iris center onto the rigid, roll-invariant, aspect-corrected eye-corner frame.
 * `imageLeftCorner` is the corner toward image-left (screen-right in mirrored front view):
 *   - Subject right eye: imageLeftCorner = 33 (outer), imageRightCorner = 133 (inner)
 *   - Subject left eye:  imageLeftCorner = 362 (inner), imageRightCorner = 263 (outer)
 * Returns (+X screen right, +Y screen down) normalized roughly to [-1, 1].
 */
function irisOffsetInRigidCornerFrame(
  iris: LandmarkLike,
  imageLeftCorner: LandmarkLike,
  imageRightCorner: LandmarkLike,
  aspect: number
): Vec2 {
  const lx = imageLeftCorner.x * aspect;
  const ly = imageLeftCorner.y;
  const rx = imageRightCorner.x * aspect;
  const ry = imageRightCorner.y;
  const ix = iris.x * aspect;
  const iy = iris.y;

  // Axis from image-right corner toward image-left corner (+screen right in mirrored view)
  const dx = lx - rx;
  const dy = ly - ry;
  const width = Math.max(1e-4, Math.hypot(dx, dy));
  const ux = dx / width;
  const uy = dy / width;

  // Orthogonal axis pointing screen-down: when u = (-1, 0), v = (0, +1)
  const vx = uy;
  const vy = -ux;

  const mx = (lx + rx) * 0.5;
  const my = (ly + ry) * 0.5;
  const relX = ix - mx;
  const relY = iy - my;

  const rawU = (relX * ux + relY * uy) / width;
  const rawV = (relX * vx + relY * vy) / width;

  return {
    x: clamp(rawU * 4.2, -2.5, 2.5),
    y: clamp(rawV * 5.6, -2.5, 2.5),
  };
}

/**
 * Computes a stabilized 5-point iris centroid from MediaPipe center + 4 limbus ring points.
 * Falls back cleanly to centerIdx when ring points are absent or uninitialized (>0.05 away).
 */
function computeIrisCentroid(
  landmarks: LandmarkLike[],
  centerIdx: number,
  ringIndices: readonly number[],
  cornerA: LandmarkLike | null,
  cornerB: LandmarkLike | null
): LandmarkLike | null {
  const center = safeLandmark(landmarks, centerIdx);
  if (!center) return null;
  const maxRadius =
    cornerA && cornerB
      ? Math.max(0.008, Math.hypot(cornerB.x - cornerA.x, cornerB.y - cornerA.y) * 0.45)
      : 0.03;
  let sumX = 0;
  let sumY = 0;
  let sumZ = 0;
  let count = 0;
  for (const idx of ringIndices) {
    const r = safeLandmark(landmarks, idx);
    if (!r) continue;
    if (Math.hypot(r.x - center.x, r.y - center.y) < maxRadius) {
      sumX += r.x;
      sumY += r.y;
      sumZ += Number.isFinite(r.z) ? r.z : center.z;
      count += 1;
    }
  }
  if (count === ringIndices.length) {
    return {
      x: center.x * 0.5 + (sumX / count) * 0.5,
      y: center.y * 0.5 + (sumY / count) * 0.5,
      z: center.z * 0.5 + (sumZ / count) * 0.5,
    };
  }
  return center;
}

/**
 * Projects upper eyelid center relative to rigid eye-corner baseline along screen-down axis.
 * Only includes flanking lid points when near the primary point (guards synthetic fixtures).
 */
function upperLidOffsetInCornerFrame(
  landmarks: LandmarkLike[],
  lidIndices: readonly number[],
  imageLeftCorner: LandmarkLike,
  imageRightCorner: LandmarkLike,
  aspect: number
): number | null {
  const primary = safeLandmark(landmarks, lidIndices[0]);
  if (!primary) return null;
  let sumX = primary.x;
  let sumY = primary.y;
  let count = 1;
  for (let i = 1; i < lidIndices.length; i += 1) {
    const pt = safeLandmark(landmarks, lidIndices[i]);
    if (!pt) continue;
    if (Math.hypot(pt.x - primary.x, pt.y - primary.y) < 0.08) {
      sumX += pt.x;
      sumY += pt.y;
      count += 1;
    }
  }
  const lx = imageLeftCorner.x * aspect;
  const ly = imageLeftCorner.y;
  const rx = imageRightCorner.x * aspect;
  const ry = imageRightCorner.y;
  const dx = lx - rx;
  const dy = ly - ry;
  const width = Math.max(1e-4, Math.hypot(dx, dy));
  const ux = dx / width;
  const uy = dy / width;
  const vx = uy;
  const vy = -ux;
  const mx = (lx + rx) * 0.5;
  const my = (ly + ry) * 0.5;
  const relX = (sumX / count) * aspect - mx;
  const relY = sumY / count - my;
  return clamp(((relX * vx + relY * vy) / width) * 3.2, -2.5, 2.5);
}

/**
 * Solves an n x n linear system A * x = b via Gaussian elimination with partial pivoting.
 */
function solveLinearSystem(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col += 1) {
    let pivotRow = col;
    for (let r = col + 1; r < n; r += 1) {
      if (Math.abs(M[r][col]) > Math.abs(M[pivotRow][col])) {
        pivotRow = r;
      }
    }
    if (Math.abs(M[pivotRow][col]) < 1e-9) return null;
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }
    const pivot = M[col][col];
    for (let c = col; c <= n; c += 1) M[col][c] /= pivot;
    for (let r = 0; r < n; r += 1) {
      if (r === col) continue;
      const factor = M[r][col];
      for (let c = col; c <= n; c += 1) {
        M[r][c] -= factor * M[col][c];
      }
    }
  }
  return M.map((row) => row[n]);
}

function invertMatrix(A: number[][]): number[][] | null {
  const n = A.length;
  const inv: number[][] = Array.from({ length: n }, () => Array(n).fill(0));
  for (let k = 0; k < n; k += 1) {
    const e = Array(n).fill(0);
    e[k] = 1;
    const col = solveLinearSystem(A, e);
    if (!col) return null;
    for (let r = 0; r < n; r += 1) inv[r][k] = col[r];
  }
  return inv;
}

function trimmedMeanAxis(values: number[], trimFraction: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  const trim = n >= 5 ? Math.floor(n * trimFraction) : 0;
  const start = trim;
  const end = n - trim;
  let sum = 0;
  for (let i = start; i < end; i += 1) sum += sorted[i];
  return sum / Math.max(1, end - start);
}

/**
 * Per-axis trimmed mean to reject blink/jitter outliers during multi-frame gaze capture.
 */
export function computeTrimmedMeanVec2(points: Vec2[], trimFraction = 0.2): Vec2 | null {
  const valid = points.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (valid.length === 0) return null;
  return {
    x: trimmedMeanAxis(valid.map((p) => p.x), trimFraction),
    y: trimmedMeanAxis(valid.map((p) => p.y), trimFraction),
  };
}

/**
 * Per-axis trimmed mean for 3D eye position capture.
 */
export function computeTrimmedMeanVec3(points: Vec3[], trimFraction = 0.2): Vec3 | null {
  const valid = points.filter(
    (p) => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z)
  );
  if (valid.length === 0) return null;
  return {
    x: trimmedMeanAxis(valid.map((p) => p.x), trimFraction),
    y: trimmedMeanAxis(valid.map((p) => p.y), trimFraction),
    z: trimmedMeanAxis(valid.map((p) => p.z), trimFraction),
  };
}

/**
 * Per-feature trimmed mean across multi-feature gaze vectors.
 */
export function computeTrimmedMeanFeatures(
  points: GazeFeatureVector[],
  trimFraction = 0.2
): GazeFeatureVector | null {
  const valid = points.filter(
    (p) =>
      Number.isFinite(p.irisX) &&
      Number.isFinite(p.irisY) &&
      Number.isFinite(p.bsX) &&
      Number.isFinite(p.bsY) &&
      Number.isFinite(p.lidY) &&
      Number.isFinite(p.yaw) &&
      Number.isFinite(p.pitch)
  );
  if (valid.length === 0) return null;
  return {
    irisX: trimmedMeanAxis(valid.map((p) => p.irisX), trimFraction),
    irisY: trimmedMeanAxis(valid.map((p) => p.irisY), trimFraction),
    bsX: trimmedMeanAxis(valid.map((p) => p.bsX), trimFraction),
    bsY: trimmedMeanAxis(valid.map((p) => p.bsY), trimFraction),
    lidY: trimmedMeanAxis(valid.map((p) => p.lidY), trimFraction),
    yaw: trimmedMeanAxis(valid.map((p) => p.yaw), trimFraction),
    pitch: trimmedMeanAxis(valid.map((p) => p.pitch), trimFraction),
  };
}

function computeFeatureStats(rows: number[][]): { means: number[]; stds: number[]; scales: number[] } {
  const n = rows.length;
  const cols = rows[0].length;
  const means = Array(cols).fill(0);
  const stds = Array(cols).fill(0);
  for (let i = 0; i < n; i += 1) {
    for (let c = 0; c < cols; c += 1) means[c] += rows[i][c];
  }
  for (let c = 0; c < cols; c += 1) means[c] /= n;
  for (let i = 0; i < n; i += 1) {
    for (let c = 0; c < cols; c += 1) stds[c] += (rows[i][c] - means[c]) ** 2;
  }
  const scales = stds.map((v, c) => {
    const s = Math.sqrt(v / n);
    stds[c] = s;
    return Number.isFinite(s) && s >= 1e-4 ? s : 0;
  });
  return { means, stds, scales };
}

function fitAxisRidgeLoocv(
  rawRows: number[][],
  targets: number[],
  means: number[],
  scales: number[]
): { weights: number[]; lambda: number; loocvError: number; r2: number } | null {
  const n = rawRows.length;
  const featDims = rawRows[0].length;
  const dims = featDims + 1; // + intercept
  const LAMBDAS = [0.03, 0.1, 0.3, 0.8, 2.0, 5.0];

  const Z: number[][] = rawRows.map((row) => [
    ...row.map((v, k) => (scales[k] > 0 ? (v - means[k]) / scales[k] : 0)),
    1,
  ]);

  let targetMean = 0;
  for (let i = 0; i < n; i += 1) targetMean += targets[i];
  targetMean /= n;
  let targetVar = 0;
  for (let i = 0; i < n; i += 1) targetVar += (targets[i] - targetMean) ** 2;
  targetVar /= n;

  let best: { weights: number[]; lambda: number; mse: number } | null = null;
  for (const lambda of LAMBDAS) {
    const A: number[][] = Array.from({ length: dims }, (_, r) =>
      Array.from({ length: dims }, (_, c) => (r === c ? (r < featDims ? lambda : 1e-4) : 0))
    );
    const b = Array(dims).fill(0);
    for (let i = 0; i < n; i += 1) {
      const zi = Z[i];
      for (let r = 0; r < dims; r += 1) {
        for (let c = 0; c < dims; c += 1) A[r][c] += zi[r] * zi[c];
        b[r] += zi[r] * targets[i];
      }
    }
    const w = solveLinearSystem(A, b);
    const Ainv = invertMatrix(A);
    if (!w || !Ainv || !w.every(Number.isFinite)) continue;

    let mse = 0;
    let valid = true;
    for (let i = 0; i < n; i += 1) {
      const zi = Z[i];
      let pred = 0;
      let h = 0;
      for (let r = 0; r < dims; r += 1) {
        pred += zi[r] * w[r];
        let rowDot = 0;
        for (let c = 0; c < dims; c += 1) rowDot += Ainv[r][c] * zi[c];
        h += zi[r] * rowDot;
      }
      const err = (targets[i] - pred) / Math.max(0.05, 1 - h);
      if (!Number.isFinite(err)) {
        valid = false;
        break;
      }
      mse += err * err;
    }
    if (!valid) continue;
    mse /= n;
    if (!best || mse < best.mse) {
      best = { weights: w, lambda, mse };
    }
  }

  if (!best) return null;
  return {
    weights: best.weights,
    lambda: best.lambda,
    loocvError: Math.sqrt(best.mse),
    r2: clamp(1 - best.mse / Math.max(1e-6, targetVar), -1, 1),
  };
}

/**
 * Fits independent standardized multi-feature ridge regressions for screen X and Y
 * using exact analytical leave-one-out cross-validation (LOOCV) to pick lambda.
 */
export function fitMultiFeatureGazeCalibration(
  samples: MultiFeatureCalibrationSample[]
): GazeCalibrationMatrix | null {
  if (samples.length < 5) return null;

  for (const s of samples) {
    const f = s.features;
    if (
      !Number.isFinite(f.irisX) ||
      !Number.isFinite(f.irisY) ||
      !Number.isFinite(f.bsX) ||
      !Number.isFinite(f.bsY) ||
      !Number.isFinite(f.lidY) ||
      !Number.isFinite(s.targetScreenNorm.x) ||
      !Number.isFinite(s.targetScreenNorm.y)
    ) {
      return null;
    }
  }

  const rawXRows = samples.map((s) => [s.features.irisX, s.features.bsX, s.features.irisY]);
  const rawYRows = samples.map((s) => [
    s.features.irisY,
    s.features.bsY,
    s.features.lidY,
    s.features.irisX,
  ]);
  const targetsX = samples.map((s) => s.targetScreenNorm.x);
  const targetsY = samples.map((s) => s.targetScreenNorm.y);

  const statsX = computeFeatureStats(rawXRows);
  const statsY = computeFeatureStats(rawYRows);

  // Degeneracy guard: require actual movement on both horizontal and vertical signal groups
  const hasHorizSignal = statsX.stds[0] >= 0.008 || statsX.stds[1] >= 0.008;
  const hasVertSignal =
    statsY.stds[0] >= 0.008 || statsY.stds[1] >= 0.008 || statsY.stds[2] >= 0.008;
  if (!hasHorizSignal || !hasVertSignal) return null;

  const xFit = fitAxisRidgeLoocv(rawXRows, targetsX, statsX.means, statsX.scales);
  const yFit = fitAxisRidgeLoocv(rawYRows, targetsY, statsY.means, statsY.scales);
  if (!xFit || !yFit) return null;

  const multiFeature: MultiFeatureGazeModel = {
    weightsX: xFit.weights,
    meansX: statsX.means,
    scalesX: statsX.scales,
    lambdaX: xFit.lambda,
    weightsY: yFit.weights,
    meansY: statsY.means,
    scalesY: statsY.scales,
    lambdaY: yFit.lambda,
  };

  return {
    ax: xFit.weights[0],
    bx: xFit.weights[2],
    cx: xFit.weights[3],
    ay: yFit.weights[3],
    by: yFit.weights[0],
    cy: yFit.weights[4],
    multiFeature,
    loocvErrorX: xFit.loocvError,
    loocvErrorY: yFit.loocvError,
    r2X: xFit.r2,
    r2Y: yFit.r2,
    residual: Math.hypot(xFit.loocvError, yFit.loocvError),
    samplesCount: samples.length,
    calibratedAt: Date.now(),
  };
}

export function applyMultiFeatureGazeCalibration(
  features: GazeFeatureVector,
  calibration: GazeCalibrationMatrix | null
): Vec2 | null {
  const mf = calibration?.multiFeature;
  if (!mf) return null;

  const featsX = [features.irisX, features.bsX, features.irisY];
  let x = mf.weightsX[3] ?? 0;
  for (let k = 0; k < 3; k += 1) {
    const z = mf.scalesX[k] > 0 ? clamp((featsX[k] - mf.meansX[k]) / mf.scalesX[k], -3.2, 3.2) : 0;
    x += (mf.weightsX[k] ?? 0) * z;
  }

  const featsY = [features.irisY, features.bsY, features.lidY, features.irisX];
  let y = mf.weightsY[4] ?? 0;
  for (let k = 0; k < 4; k += 1) {
    const z = mf.scalesY[k] > 0 ? clamp((featsY[k] - mf.meansY[k]) / mf.scalesY[k], -3.2, 3.2) : 0;
    y += (mf.weightsY[k] ?? 0) * z;
  }

  return {
    x: clamp(x, -1, 1),
    y: clamp(y, -1, 1),
  };
}

/**
 * Fits a standardized ridge-regularized gaze-to-screen transform.
 * Uses a 6-term quadratic polynomial when >= 7 samples are available (9-point wizard)
 * and a 3-term affine model for 3-6 samples.
 */
export function fitGazeCalibration(
  samples: GazeCalibrationSample[],
  ridgeLambda = 0.015
): GazeCalibrationMatrix | null {
  if (samples.length < 3) return null;

  const n = samples.length;
  let sumX = 0;
  let sumY = 0;
  for (const s of samples) {
    if (!Number.isFinite(s.rawGaze.x) || !Number.isFinite(s.rawGaze.y)) return null;
    if (!Number.isFinite(s.targetScreenNorm.x) || !Number.isFinite(s.targetScreenNorm.y)) return null;
    sumX += s.rawGaze.x;
    sumY += s.rawGaze.y;
  }
  const meanX = sumX / n;
  const meanY = sumY / n;

  let varX = 0;
  let varY = 0;
  for (const s of samples) {
    varX += (s.rawGaze.x - meanX) ** 2;
    varY += (s.rawGaze.y - meanY) ** 2;
  }
  const stdX = Math.sqrt(varX / n);
  const stdY = Math.sqrt(varY / n);

  // Degeneracy guard: prevent fitting noise when eyes/camera did not move
  if (!Number.isFinite(stdX) || !Number.isFinite(stdY) || stdX < 0.008 || stdY < 0.008) {
    return null;
  }

  const useQuadratic = n >= 7;
  const dims = useQuadratic ? 6 : 3;
  const quadLambda = ridgeLambda * 20;
  const diagRidge = useQuadratic
    ? [ridgeLambda, ridgeLambda, ridgeLambda * 0.05, quadLambda, quadLambda, quadLambda]
    : [ridgeLambda, ridgeLambda, ridgeLambda * 0.05];

  const xtx: number[][] = Array.from({ length: dims }, (_, i) =>
    Array.from({ length: dims }, (_, j) => (i === j ? diagRidge[i] : 0))
  );
  const xtyX: number[] = Array(dims).fill(0);
  const xtyY: number[] = Array(dims).fill(0);

  for (const s of samples) {
    const zx = (s.rawGaze.x - meanX) / stdX;
    const zy = (s.rawGaze.y - meanY) / stdY;
    const row = useQuadratic ? [zx, zy, 1, zx * zx, zy * zy, zx * zy] : [zx, zy, 1];
    for (let i = 0; i < dims; i += 1) {
      for (let j = 0; j < dims; j += 1) {
        xtx[i][j] += row[i] * row[j];
      }
      xtyX[i] += row[i] * s.targetScreenNorm.x;
      xtyY[i] += row[i] * s.targetScreenNorm.y;
    }
  }

  const wx = solveLinearSystem(xtx, xtyX);
  const wy = solveLinearSystem(xtx, xtyY);
  if (!wx || !wy) return null;
  if (!wx.every(Number.isFinite) || !wy.every(Number.isFinite)) return null;

  const matrix: GazeCalibrationMatrix = {
    ax: wx[0],
    bx: wx[1],
    cx: wx[2],
    ay: wy[0],
    by: wy[1],
    cy: wy[2],
    ...(useQuadratic
      ? {
          dxx: wx[3],
          dyy: wx[4],
          dxy: wx[5],
          exx: wy[3],
          eyy: wy[4],
          exy: wy[5],
        }
      : {}),
    meanX,
    meanY,
    scaleX: stdX,
    scaleY: stdY,
    residual: 0,
    samplesCount: n,
    calibratedAt: Date.now(),
  };

  let sqErr = 0;
  for (const s of samples) {
    const zx = clamp((s.rawGaze.x - meanX) / stdX, -3.2, 3.2);
    const zy = clamp((s.rawGaze.y - meanY) / stdY, -3.2, 3.2);
    const px =
      matrix.ax * zx +
      matrix.bx * zy +
      matrix.cx +
      (matrix.dxx ?? 0) * zx * zx +
      (matrix.dyy ?? 0) * zy * zy +
      (matrix.dxy ?? 0) * zx * zy;
    const py =
      matrix.ay * zx +
      matrix.by * zy +
      matrix.cy +
      (matrix.exx ?? 0) * zx * zx +
      (matrix.eyy ?? 0) * zy * zy +
      (matrix.exy ?? 0) * zx * zy;
    sqErr += (px - s.targetScreenNorm.x) ** 2 + (py - s.targetScreenNorm.y) ** 2;
  }
  matrix.residual = Math.sqrt(sqErr / n);

  return matrix;
}

export function applyGazeCalibration(rawGaze: Vec2, calibration: GazeCalibrationMatrix | null): Vec2 {
  if (!calibration) {
    return {
      x: clamp(rawGaze.x, -1, 1),
      y: clamp(rawGaze.y, -1, 1),
    };
  }
  const scaleX = calibration.scaleX && calibration.scaleX > 1e-6 ? calibration.scaleX : 1;
  const scaleY = calibration.scaleY && calibration.scaleY > 1e-6 ? calibration.scaleY : 1;
  // Soft-clamp standardized input to avoid quadratic fold-back when looking off-screen
  const zx = clamp((rawGaze.x - (calibration.meanX ?? 0)) / scaleX, -3.2, 3.2);
  const zy = clamp((rawGaze.y - (calibration.meanY ?? 0)) / scaleY, -3.2, 3.2);
  const x =
    calibration.ax * zx +
    calibration.bx * zy +
    calibration.cx +
    (calibration.dxx ?? 0) * zx * zx +
    (calibration.dyy ?? 0) * zy * zy +
    (calibration.dxy ?? 0) * zx * zy;
  const y =
    calibration.ay * zx +
    calibration.by * zy +
    calibration.cy +
    (calibration.exx ?? 0) * zx * zx +
    (calibration.eyy ?? 0) * zy * zy +
    (calibration.exy ?? 0) * zx * zy;
  return {
    x: clamp(x, -1, 1),
    y: clamp(y, -1, 1),
  };
}

function cameraMountOffsetY(
  mount: CalibrationConfig['cameraMount'],
  presetId: ScreenSizePresetId
): number {
  const offset = isPhonePreset(presetId) ? 0.055 : 0.085;
  if (mount === 'top') return offset;
  if (mount === 'bottom') return -offset;
  return 0;
}

/**
 * Pure head & eye-gaze estimator from 478 MediaPipe landmarks, optional transformation
 * matrix, and optional ARKit blendshapes.
 */
export function estimateHeadAndGaze(
  landmarks: LandmarkLike[],
  videoW: number,
  videoH: number,
  calibration: CalibrationConfig,
  options?: {
    transformationMatrix?: MatrixLike;
    blendshapes?: BlendshapeCategoryLike[];
    previousGaze?: Vec2;
    previousIrisGaze?: Vec2;
    previousFeatures?: GazeFeatureVector;
  }
): HeadPoseEstimate | null {
  if (!landmarks || landmarks.length < 468) return null;

  const aspect = clamp(videoW / Math.max(1, videoH), 0.3, 3.0);

  // Iris centers (5-point centroid with fallback to center index): 468 (right), 473 (left)
  const rOuter = safeLandmark(landmarks, 33);
  const rInner = safeLandmark(landmarks, 133);
  const lInner = safeLandmark(landmarks, 362);
  const lOuter = safeLandmark(landmarks, 263);

  const irisR = computeIrisCentroid(landmarks, 468, [469, 470, 471, 472], rOuter, rInner);
  const irisL = computeIrisCentroid(landmarks, 473, [474, 475, 476, 477], lInner, lOuter);

  const rightEyeCenter: Vec2 | null = irisR
    ? { x: irisR.x, y: irisR.y }
    : rOuter && rInner
      ? midpoint(rOuter, rInner)
      : null;

  const leftEyeCenter: Vec2 | null = irisL
    ? { x: irisL.x, y: irisL.y }
    : lOuter && lInner
      ? midpoint(lOuter, lInner)
      : null;

  if (!rightEyeCenter || !leftEyeCenter) return null;

  const euler =
    extractHeadEulerFromMatrix(options?.transformationMatrix) ??
    estimateFallbackEuler(landmarks, aspect);

  // Aspect-corrected normalized inter-pupillary distance with yaw foreshortening compensation
  const dx = leftEyeCenter.x - rightEyeCenter.x;
  const dy = (leftEyeCenter.y - rightEyeCenter.y) / aspect;
  const ipdNorm = Math.hypot(dx, dy);
  if (!Number.isFinite(ipdNorm) || ipdNorm < 0.012) return null;

  const cosYaw = Math.max(0.55, Math.abs(Math.cos(euler.yaw)));
  const compensatedIpd = ipdNorm / cosYaw;

  const hfovRad = (clamp(calibration.cameraFovDeg, 35, 95) * Math.PI) / 180;
  const fx = 1 / (2 * Math.tan(hfovRad * 0.5));
  const fy = fx * aspect;

  const rawZ = clamp((calibration.ipdMeters * fx) / compensatedIpd, MIN_EYE_Z, MAX_EYE_Z);
  const midX = (rightEyeCenter.x + leftEyeCenter.x) * 0.5;
  const midY = (rightEyeCenter.y + leftEyeCenter.y) * 0.5;

  // Mirror X so moving head right in real world moves eye +X right
  const rawX = (0.5 - midX) * (rawZ / fx);
  const rawY =
    (0.5 - midY) * (rawZ / fy) + cameraMountOffsetY(calibration.cameraMount, calibration.screenPresetId);
  const rawEye: Vec3 = { x: rawX, y: rawY, z: rawZ };

  const sens = clamp(calibration.depthSensitivity, 0.3, 2.2);
  const neutralZ = getNeutralEyeZ(calibration.screenPresetId);
  const centeredX = (rawX - calibration.neutralOffset.x) * sens;
  const centeredY = (rawY - calibration.neutralOffset.y) * sens;
  const centeredZ = clamp(
    neutralZ + (rawZ - (neutralZ + calibration.neutralOffset.z)) * sens,
    MIN_EYE_Z,
    MAX_EYE_Z
  );

  // Blink detection from blendshapes or eyelid aperture fallback
  const blendshapes = options?.blendshapes;
  let blinkLeft = getBlendshape(blendshapes, 'eyeBlinkLeft');
  let blinkRight = getBlendshape(blendshapes, 'eyeBlinkRight');

  const rLidTop = safeLandmark(landmarks, 159);
  const rLidBot = safeLandmark(landmarks, 145);
  const lLidTop = safeLandmark(landmarks, 386);
  const lLidBot = safeLandmark(landmarks, 374);

  if (!blendshapes && rOuter && rInner && rLidTop && rLidBot && lOuter && lInner && lLidTop && lLidBot) {
    const rEar =
      (Math.abs(rLidBot.y - rLidTop.y) / aspect) / Math.max(1e-4, Math.abs(rInner.x - rOuter.x));
    const lEar =
      (Math.abs(lLidBot.y - lLidTop.y) / aspect) / Math.max(1e-4, Math.abs(lOuter.x - lInner.x));
    blinkRight = clamp((0.21 - rEar) / 0.14, 0, 1);
    blinkLeft = clamp((0.21 - lEar) / 0.14, 0, 1);
  }

  const isBlinking = blinkLeft > 0.55 || blinkRight > 0.55;

  const neutralIris = calibration.neutralIrisOffset ?? { x: 0, y: 0 };
  let rawIrisGaze: Vec2;
  let rawGaze: Vec2;
  let gazeFeatures: GazeFeatureVector;

  if (isBlinking && options?.previousGaze) {
    rawIrisGaze = options.previousIrisGaze
      ? { x: options.previousIrisGaze.x, y: options.previousIrisGaze.y }
      : { x: options.previousGaze.x, y: options.previousGaze.y };
    rawGaze = { x: options.previousGaze.x, y: options.previousGaze.y };
    gazeFeatures = options.previousFeatures
      ? { ...options.previousFeatures }
      : {
          irisX: rawIrisGaze.x,
          irisY: rawIrisGaze.y,
          bsX: 0,
          bsY: 0,
          lidY: 0,
          yaw: euler.yaw,
          pitch: euler.pitch,
        };
  } else {
    // 1. Roll-invariant rigid eye-corner iris offset (+X screen right, +Y screen down)
    let irisX = 0;
    let irisY = 0;
    let irisCount = 0;
    let lidSum = 0;
    let lidCount = 0;
    if (irisR && rOuter && rInner) {
      const o = irisOffsetInRigidCornerFrame(irisR, rOuter, rInner, aspect);
      irisX += o.x;
      irisY += o.y;
      irisCount += 1;
      const rLid = upperLidOffsetInCornerFrame(landmarks, [159, 158, 160], rOuter, rInner, aspect);
      if (rLid !== null) {
        lidSum += rLid;
        lidCount += 1;
      }
    }
    if (irisL && lInner && lOuter) {
      const o = irisOffsetInRigidCornerFrame(irisL, lInner, lOuter, aspect);
      irisX += o.x;
      irisY += o.y;
      irisCount += 1;
      const lLid = upperLidOffsetInCornerFrame(landmarks, [386, 385, 387], lInner, lOuter, aspect);
      if (lLid !== null) {
        lidSum += lLid;
        lidCount += 1;
      }
    }
    if (irisCount > 0) {
      irisX = clamp(irisX / irisCount, -2.5, 2.5);
      irisY = clamp(irisY / irisCount, -2.5, 2.5);
    }
    const lidY = lidCount > 0 ? clamp(lidSum / lidCount, -2.5, 2.5) : 0;

    // 2. ARKit blendshape gaze cue
    let bsX = 0;
    let bsY = 0;
    let hasBs = false;
    if (blendshapes && blendshapes.length > 0) {
      const lookOutR = getBlendshape(blendshapes, 'eyeLookOutRight');
      const lookInR = getBlendshape(blendshapes, 'eyeLookInRight');
      const lookOutL = getBlendshape(blendshapes, 'eyeLookOutLeft');
      const lookInL = getBlendshape(blendshapes, 'eyeLookInLeft');
      const lookUpR = getBlendshape(blendshapes, 'eyeLookUpRight');
      const lookUpL = getBlendshape(blendshapes, 'eyeLookUpLeft');
      const lookDownR = getBlendshape(blendshapes, 'eyeLookDownRight');
      const lookDownL = getBlendshape(blendshapes, 'eyeLookDownLeft');

      bsX = clamp((lookOutR + lookInL - (lookOutL + lookInR)) * 1.15, -2.5, 2.5);
      bsY = clamp((lookDownL + lookDownR - (lookUpL + lookUpR)) * 1.15, -2.5, 2.5);
      hasBs = true;
    }

    gazeFeatures = {
      irisX,
      irisY,
      bsX,
      bsY,
      lidY,
      yaw: euler.yaw,
      pitch: euler.pitch,
    };

    // Pure iris + eye-look signal (independent of head yaw/pitch and mutable neutralIrisOffset)
    rawIrisGaze = hasBs
      ? {
          x: clamp(irisX * 0.58 + bsX * 0.52, -2.5, 2.5),
          y: clamp(irisY * 0.48 + bsY * 0.62, -2.5, 2.5),
        }
      : {
          x: irisX,
          y: irisY,
        };

    // 3. Combined raw gaze from unshifted rawIrisGaze + subtle sign-aligned head orientation assist
    const headX = clamp(euler.yaw * 1.15, -1.5, 1.5);
    const headY = clamp(-euler.pitch * 1.25, -1.5, 1.5);
    rawGaze = {
      x: clamp(rawIrisGaze.x * 0.85 + headX * 0.18, -2.5, 2.5),
      y: clamp(rawIrisGaze.y * 0.85 + headY * 0.18, -2.5, 2.5),
    };
  }

  const multiOut = applyMultiFeatureGazeCalibration(gazeFeatures, calibration.gazeCalibration);
  let irisGaze: Vec2;
  let gaze: Vec2;
  if (multiOut) {
    irisGaze = multiOut;
    gaze = multiOut;
  } else {
    irisGaze = calibration.irisCalibration
      ? applyGazeCalibration(rawIrisGaze, calibration.irisCalibration)
      : {
          x: clamp(rawIrisGaze.x - neutralIris.x, -1, 1),
          y: clamp(rawIrisGaze.y - neutralIris.y, -1, 1),
        };

    gaze = calibration.gazeCalibration
      ? applyGazeCalibration(rawGaze, calibration.gazeCalibration)
      : {
          x: clamp(irisGaze.x * 0.85 + clamp(euler.yaw * 1.15, -1, 1) * 0.18, -1, 1),
          y: clamp(irisGaze.y * 0.85 + clamp(-euler.pitch * 1.25, -1, 1) * 0.18, -1, 1),
        };
  }

  return {
    eye: { x: centeredX, y: centeredY, z: centeredZ },
    rawEye,
    gaze,
    irisGaze,
    rawIrisGaze,
    rawGaze,
    gazeFeatures,
    yaw: euler.yaw,
    pitch: euler.pitch,
    roll: euler.roll,
    isBlinking,
    blinkLeft,
    blinkRight,
  };
}
