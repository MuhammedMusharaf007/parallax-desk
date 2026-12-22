import {
  isPhonePreset,
  type CalibrationConfig,
  type GazeCalibrationMatrix,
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
  rawGaze: Vec2;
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
 * Extracts yaw, pitch, roll (in radians) from MediaPipe column-major 4x4 facialTransformationMatrix.
 */
export function extractHeadEulerFromMatrix(matrix: MatrixLike | undefined): {
  yaw: number;
  pitch: number;
  roll: number;
} | null {
  if (!matrix || !matrix.data || matrix.data.length < 16) return null;
  const m = matrix.data;
  // Column-major 3x3 rotation block
  const r00 = m[0];
  const r10 = m[1];
  const r20 = m[2];
  const r21 = m[6];
  const r22 = m[10];
  const sy = Math.hypot(r00, r10);
  if (!Number.isFinite(sy)) return null;

  let pitch = 0;
  let yaw = 0;
  let roll = 0;
  if (sy > 1e-6) {
    pitch = Math.atan2(r21, r22);
    yaw = Math.atan2(-r20, sy);
    roll = Math.atan2(r10, r00);
  } else {
    pitch = Math.atan2(-m[9], m[5]);
    yaw = Math.atan2(-r20, sy);
    roll = 0;
  }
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

function irisOffsetInSocket(
  iris: LandmarkLike,
  cornerA: LandmarkLike,
  cornerB: LandmarkLike,
  lidTop: LandmarkLike,
  lidBottom: LandmarkLike
): Vec2 {
  const minX = Math.min(cornerA.x, cornerB.x);
  const maxX = Math.max(cornerA.x, cornerB.x);
  const width = Math.max(1e-4, maxX - minX);
  const minY = Math.min(lidTop.y, lidBottom.y);
  const maxY = Math.max(lidTop.y, lidBottom.y);
  const height = Math.max(1e-4, maxY - minY);

  // Image x increases rightward; viewer moving eye right moves iris left in raw unmirrored camera frame
  const normX = ((iris.x - minX) / width - 0.5) * 2;
  const normY = ((iris.y - minY) / height - 0.5) * 2;
  return {
    x: clamp(-normX, -1, 1),
    y: clamp(normY, -1, 1),
  };
}

/**
 * Solves 3x3 linear system A * x = b via Gaussian elimination with partial pivoting.
 */
function solve3x3(A: number[][], b: number[]): number[] | null {
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < 3; col += 1) {
    let pivotRow = col;
    for (let r = col + 1; r < 3; r += 1) {
      if (Math.abs(M[r][col]) > Math.abs(M[pivotRow][col])) {
        pivotRow = r;
      }
    }
    if (Math.abs(M[pivotRow][col]) < 1e-8) return null;
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }
    const pivot = M[col][col];
    for (let c = col; c <= 3; c += 1) M[col][c] /= pivot;
    for (let r = 0; r < 3; r += 1) {
      if (r === col) continue;
      const factor = M[r][col];
      for (let c = col; c <= 3; c += 1) {
        M[r][c] -= factor * M[col][c];
      }
    }
  }
  return [M[0][3], M[1][3], M[2][3]];
}

/**
 * Fits an affine gaze-to-screen calibration transform using ridge-regularized least squares.
 */
export function fitGazeCalibration(
  samples: GazeCalibrationSample[],
  ridgeLambda = 0.015
): GazeCalibrationMatrix | null {
  if (samples.length < 3) return null;

  // Build normal equations (X^T X + λI) w = X^T y where row = [gx, gy, 1]
  const xtx = [
    [ridgeLambda, 0, 0],
    [0, ridgeLambda, 0],
    [0, 0, ridgeLambda * 0.05],
  ];
  const xtyX = [0, 0, 0];
  const xtyY = [0, 0, 0];

  for (const s of samples) {
    const row = [s.rawGaze.x, s.rawGaze.y, 1];
    for (let i = 0; i < 3; i += 1) {
      for (let j = 0; j < 3; j += 1) {
        xtx[i][j] += row[i] * row[j];
      }
      xtyX[i] += row[i] * s.targetScreenNorm.x;
      xtyY[i] += row[i] * s.targetScreenNorm.y;
    }
  }

  const wx = solve3x3(xtx, xtyX);
  const wy = solve3x3(xtx, xtyY);
  if (!wx || !wy) return null;

  let sqErr = 0;
  for (const s of samples) {
    const px = wx[0] * s.rawGaze.x + wx[1] * s.rawGaze.y + wx[2];
    const py = wy[0] * s.rawGaze.x + wy[1] * s.rawGaze.y + wy[2];
    sqErr += (px - s.targetScreenNorm.x) ** 2 + (py - s.targetScreenNorm.y) ** 2;
  }

  return {
    ax: wx[0],
    bx: wx[1],
    cx: wx[2],
    ay: wy[0],
    by: wy[1],
    cy: wy[2],
    residual: Math.sqrt(sqErr / samples.length),
    samplesCount: samples.length,
    calibratedAt: Date.now(),
  };
}

export function applyGazeCalibration(rawGaze: Vec2, calibration: GazeCalibrationMatrix | null): Vec2 {
  if (!calibration) {
    return {
      x: clamp(rawGaze.x, -1, 1),
      y: clamp(rawGaze.y, -1, 1),
    };
  }
  return {
    x: clamp(calibration.ax * rawGaze.x + calibration.bx * rawGaze.y + calibration.cx, -1, 1),
    y: clamp(calibration.ay * rawGaze.x + calibration.by * rawGaze.y + calibration.cy, -1, 1),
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
  }
): HeadPoseEstimate | null {
  if (!landmarks || landmarks.length < 468) return null;

  const aspect = Math.max(0.5, videoW / Math.max(1, videoH));

  // Iris centers: 468 (subject right eye), 473 (subject left eye); fallback to eye corners
  const rOuter = safeLandmark(landmarks, 33);
  const rInner = safeLandmark(landmarks, 133);
  const lInner = safeLandmark(landmarks, 362);
  const lOuter = safeLandmark(landmarks, 263);

  const irisR = safeLandmark(landmarks, 468);
  const irisL = safeLandmark(landmarks, 473);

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

  let rawGaze: Vec2;
  if (isBlinking && options?.previousGaze) {
    rawGaze = { x: options.previousGaze.x, y: options.previousGaze.y };
  } else {
    // 1. Iris-in-socket cue
    let irisX = 0;
    let irisY = 0;
    let irisCount = 0;
    if (irisR && rOuter && rInner && rLidTop && rLidBot) {
      const o = irisOffsetInSocket(irisR, rOuter, rInner, rLidTop, rLidBot);
      irisX += o.x;
      irisY += o.y;
      irisCount += 1;
    }
    if (irisL && lOuter && lInner && lLidTop && lLidBot) {
      const o = irisOffsetInSocket(irisL, lInner, lOuter, lLidTop, lLidBot);
      irisX += o.x;
      irisY += o.y;
      irisCount += 1;
    }
    if (irisCount > 0) {
      irisX = clamp((irisX / irisCount) * 2.2, -1, 1);
      irisY = clamp((irisY / irisCount) * 2.6, -1, 1);
    }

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

      // Subject looking to their RIGHT (viewer's left in mirror => Wait: screen right is subject's left!)
      // In mirrored desktop view, moving eyes right (toward screen right = subject's left) triggers:
      // eyeLookOutLeft and eyeLookInRight.
      bsX = clamp((lookOutL + lookInR - (lookOutR + lookInL)) * 0.9, -1, 1);
      bsY = clamp((lookDownL + lookDownR - (lookUpL + lookUpR)) * 0.9, -1, 1);
      hasBs = true;
    }

    // 3. Subtle head orientation cue (+yaw = looking right, +pitch = looking up => -gazeY)
    const headX = clamp(euler.yaw * 1.15, -1, 1);
    const headY = clamp(-euler.pitch * 1.25, -1, 1);

    rawGaze = hasBs
      ? {
          x: clamp(bsX * 0.48 + irisX * 0.34 + headX * 0.32, -1, 1),
          y: clamp(bsY * 0.45 + irisY * 0.35 + headY * 0.3, -1, 1),
        }
      : {
          x: clamp(irisX * 0.62 + headX * 0.45, -1, 1),
          y: clamp(irisY * 0.58 + headY * 0.42, -1, 1),
        };
  }

  const gaze = applyGazeCalibration(rawGaze, calibration.gazeCalibration);

  return {
    eye: { x: centeredX, y: centeredY, z: centeredZ },
    rawEye,
    gaze,
    rawGaze,
    yaw: euler.yaw,
    pitch: euler.pitch,
    roll: euler.roll,
    isBlinking,
    blinkLeft,
    blinkRight,
  };
}
