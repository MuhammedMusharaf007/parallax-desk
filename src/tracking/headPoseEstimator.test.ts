import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_CALIBRATION } from '../types/spatial.ts';
import {
  applyGazeCalibration,
  estimateHeadAndGaze,
  extractHeadEulerFromMatrix,
  fitGazeCalibration,
  type LandmarkLike,
} from './headPoseEstimator.ts';

function buildSyntheticFace(
  offsetX = 0,
  offsetY = 0,
  scale = 1,
  irisShiftX = 0,
  irisShiftY = 0,
  lidTopDroopY = 0
): LandmarkLike[] {
  const lms: LandmarkLike[] = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));

  const cx = 0.5 + offsetX;
  const cy = 0.5 + offsetY;
  const halfIpd = 0.055 * scale;
  const eyeW = 0.032 * scale;
  const eyeH = 0.012 * scale;

  // Subject right eye (camera left side)
  lms[33] = { x: cx - halfIpd - eyeW * 0.5, y: cy, z: 0 };
  lms[133] = { x: cx - halfIpd + eyeW * 0.5, y: cy, z: 0 };
  lms[159] = { x: cx - halfIpd, y: cy - eyeH * 0.5 + lidTopDroopY * eyeH, z: 0 };
  lms[145] = { x: cx - halfIpd, y: cy + eyeH * 0.5, z: 0 };
  lms[468] = {
    x: cx - halfIpd + irisShiftX * eyeW * 0.25,
    y: cy + irisShiftY * eyeW * 0.16,
    z: 0,
  };

  // Subject left eye (camera right side)
  lms[362] = { x: cx + halfIpd - eyeW * 0.5, y: cy, z: 0 };
  lms[263] = { x: cx + halfIpd + eyeW * 0.5, y: cy, z: 0 };
  lms[386] = { x: cx + halfIpd, y: cy - eyeH * 0.5 + lidTopDroopY * eyeH, z: 0 };
  lms[374] = { x: cx + halfIpd, y: cy + eyeH * 0.5, z: 0 };
  lms[473] = {
    x: cx + halfIpd + irisShiftX * eyeW * 0.25,
    y: cy + irisShiftY * eyeW * 0.16,
    z: 0,
  };

  // Face frame landmarks
  lms[1] = { x: cx, y: cy + 0.05 * scale, z: -0.04 };
  lms[234] = { x: cx - 0.14 * scale, y: cy + 0.04 * scale, z: 0.04 };
  lms[454] = { x: cx + 0.14 * scale, y: cy + 0.04 * scale, z: 0.04 };
  lms[10] = { x: cx, y: cy - 0.14 * scale, z: 0 };
  lms[152] = { x: cx, y: cy + 0.2 * scale, z: 0 };
  return lms;
}

function rotateFaceAroundCenter(lms: LandmarkLike[], angleRad: number, aspect: number): LandmarkLike[] {
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  return lms.map((p) => {
    const px = (p.x - 0.5) * aspect;
    const py = p.y - 0.5;
    return {
      x: (px * cos - py * sin) / aspect + 0.5,
      y: px * sin + py * cos + 0.5,
      z: p.z,
    };
  });
}

test('estimateHeadAndGaze mirrors X naturally and scales Z inversely with IPD', () => {
  const center = estimateHeadAndGaze(buildSyntheticFace(0, 0, 1.0), 640, 480, {
    ...DEFAULT_CALIBRATION,
    cameraMount: 'center',
  });
  const shiftedRightInMirror = estimateHeadAndGaze(buildSyntheticFace(-0.1, 0, 1.0), 640, 480, {
    ...DEFAULT_CALIBRATION,
    cameraMount: 'center',
  });
  const closer = estimateHeadAndGaze(buildSyntheticFace(0, 0, 1.35), 640, 480, {
    ...DEFAULT_CALIBRATION,
    cameraMount: 'center',
  });

  assert.ok(center && shiftedRightInMirror && closer);
  assert.ok(shiftedRightInMirror.eye.x > center.eye.x, 'Head moving right must increase eye.x');
  assert.ok(closer.rawEye.z < center.rawEye.z, 'Larger IPD (closer face) must decrease Z distance');
});

test('blink suppression holds previous gaze vector during blink frames', () => {
  const lms = buildSyntheticFace(0, 0, 1.0, 0);
  const previousGaze = { x: 0.62, y: -0.28 };
  const result = estimateHeadAndGaze(lms, 640, 480, DEFAULT_CALIBRATION, {
    blendshapes: [
      { categoryName: 'eyeBlinkLeft', score: 0.88 },
      { categoryName: 'eyeBlinkRight', score: 0.85 },
      { categoryName: 'eyeLookOutRight', score: 0.9 },
    ],
    previousGaze,
  });

  assert.ok(result);
  assert.equal(result.isBlinking, true);
  assert.equal(result.rawGaze.x, previousGaze.x);
  assert.equal(result.rawGaze.y, previousGaze.y);
});

test('iris landmarks and MediaPipe eye-look blendshapes reinforce instead of cancelling', () => {
  // Looking screen-RIGHT = iris moves image-LEFT (-irisShiftX) + subject triggers eyeLookOutRight & eyeLookInLeft
  const rightRes = estimateHeadAndGaze(buildSyntheticFace(0, 0, 1.0, -0.8, 0), 640, 480, DEFAULT_CALIBRATION, {
    blendshapes: [
      { categoryName: 'eyeLookOutRight', score: 0.5 },
      { categoryName: 'eyeLookInLeft', score: 0.5 },
    ],
  });
  const leftRes = estimateHeadAndGaze(buildSyntheticFace(0, 0, 1.0, 0.8, 0), 640, 480, DEFAULT_CALIBRATION, {
    blendshapes: [
      { categoryName: 'eyeLookOutLeft', score: 0.5 },
      { categoryName: 'eyeLookInRight', score: 0.5 },
    ],
  });
  assert.ok(rightRes && leftRes);
  assert.ok(rightRes.irisGaze.x > 0.6, `Expected strong positive right irisGaze, got ${rightRes.irisGaze.x}`);
  assert.ok(leftRes.irisGaze.x < -0.6, `Expected strong negative left irisGaze, got ${leftRes.irisGaze.x}`);
});

test('pure iris movement with stationary head drives irisGaze cleanly on X and Y', () => {
  const res = estimateHeadAndGaze(buildSyntheticFace(0, 0, 1.0, -0.65, 0.55), 640, 480, DEFAULT_CALIBRATION);
  assert.ok(res);
  assert.ok(Math.abs(res.yaw) < 0.05);
  assert.ok(res.irisGaze.x > 0.4, `Expected irisGaze.x > 0.4, got ${res.irisGaze.x}`);
  assert.ok(res.irisGaze.y > 0.35, `Expected irisGaze.y > 0.35, got ${res.irisGaze.y}`);
});

test('looking down with drooping upper eyelid still yields positive downward irisGaze.y', () => {
  const res = estimateHeadAndGaze(
    buildSyntheticFace(0, 0, 1.0, 0, 0.6, 0.45),
    480,
    640,
    DEFAULT_CALIBRATION
  );
  assert.ok(res);
  assert.ok(res.irisGaze.y > 0.25, `Expected downward irisGaze.y > 0.25, got ${res.irisGaze.y}`);
});

test('20 degree head roll does not introduce false iris gaze drift', () => {
  const aspect = 480 / 640;
  const straight = estimateHeadAndGaze(buildSyntheticFace(0, 0, 1.0, 0, 0), 480, 640, DEFAULT_CALIBRATION);
  const rolled = estimateHeadAndGaze(
    rotateFaceAroundCenter(buildSyntheticFace(0, 0, 1.0, 0, 0), (20 * Math.PI) / 180, aspect),
    480,
    640,
    DEFAULT_CALIBRATION
  );
  assert.ok(straight && rolled);
  assert.ok(
    Math.abs(rolled.irisGaze.x - straight.irisGaze.x) < 0.05,
    `Expected roll-invariant irisGaze.x, diff=${rolled.irisGaze.x - straight.irisGaze.x}`
  );
  assert.ok(
    Math.abs(rolled.irisGaze.y - straight.irisGaze.y) < 0.05,
    `Expected roll-invariant irisGaze.y, diff=${rolled.irisGaze.y - straight.irisGaze.y}`
  );
});

test('extractHeadEulerFromMatrix yields positive yaw when forward vector tilts screen-right', () => {
  // Column-major 4x4 matrix with forward +Z tilted toward -X (m[8] = -0.35, m[10] = 0.936)
  const theta = Math.asin(0.35);
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  const data = [
    c, 0, s, 0,
    0, 1, 0, 0,
    -s, 0, c, 0,
    0, 0, 0, 1,
  ];
  const euler = extractHeadEulerFromMatrix({ data });
  assert.ok(euler);
  assert.ok(euler.yaw > 0.3, `Expected positive yaw for screen-right turn, got ${euler.yaw}`);
});

test('neutralIrisOffset zeroes out resting iris gaze bias cleanly', () => {
  const baseline = estimateHeadAndGaze(buildSyntheticFace(0, 0, 1.0, -0.3, 0.25), 640, 480, DEFAULT_CALIBRATION);
  assert.ok(baseline);
  const zeroed = estimateHeadAndGaze(buildSyntheticFace(0, 0, 1.0, -0.3, 0.25), 640, 480, {
    ...DEFAULT_CALIBRATION,
    neutralIrisOffset: baseline.rawIrisGaze,
  });
  assert.ok(zeroed);
  assert.ok(Math.abs(zeroed.irisGaze.x) < 1e-6);
  assert.ok(Math.abs(zeroed.irisGaze.y) < 1e-6);
});

test('5-point affine gaze calibration fits accurately with low residual', () => {
  // Ground truth affine transform with scale, slight shear, and offset
  const samples = [
    { targetScreenNorm: { x: 0, y: 0 } },
    { targetScreenNorm: { x: -0.75, y: -0.7 } },
    { targetScreenNorm: { x: 0.75, y: -0.7 } },
    { targetScreenNorm: { x: -0.75, y: 0.7 } },
    { targetScreenNorm: { x: 0.75, y: 0.7 } },
  ].map(({ targetScreenNorm }) => ({
    targetScreenNorm,
    rawGaze: {
      x: targetScreenNorm.x * 0.55 + targetScreenNorm.y * 0.04 + 0.08,
      y: targetScreenNorm.y * 0.48 - targetScreenNorm.x * 0.02 - 0.05,
    },
  }));

  const matrix = fitGazeCalibration(samples, 1e-4);
  assert.ok(matrix);
  assert.ok(matrix.residual < 0.01, `Expected residual < 0.01, got ${matrix.residual}`);

  const mapped = applyGazeCalibration(samples[1].rawGaze, matrix);
  assert.ok(Math.abs(mapped.x - -0.75) < 0.02);
  assert.ok(Math.abs(mapped.y - -0.7) < 0.02);
});
