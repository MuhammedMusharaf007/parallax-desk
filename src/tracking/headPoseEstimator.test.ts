import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_CALIBRATION } from '../types/spatial.ts';
import {
  applyGazeCalibration,
  applyMultiFeatureGazeCalibration,
  computeTrimmedMeanVec2,
  computeTrimmedMeanVec3,
  estimateHeadAndGaze,
  extractHeadEulerFromMatrix,
  fitGazeCalibration,
  fitMultiFeatureGazeCalibration,
  type LandmarkLike,
  type MultiFeatureCalibrationSample,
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

test('9-point quadratic calibration accurately maps asymmetric phone top-bezel iris range', () => {
  // Simulate small vertical span (~0.14), downward camera offset (+0.42), and mild curvature
  const targets = [
    { x: 0, y: 0 },
    { x: -0.8, y: -0.78 },
    { x: 0, y: -0.78 },
    { x: 0.8, y: -0.78 },
    { x: 0.8, y: 0 },
    { x: 0.8, y: 0.78 },
    { x: 0, y: 0.78 },
    { x: -0.8, y: 0.78 },
    { x: -0.8, y: 0 },
  ];
  const samples = targets.map((targetScreenNorm) => {
    const sx = targetScreenNorm.x;
    const sy = targetScreenNorm.y;
    return {
      targetScreenNorm,
      rawGaze: {
        x: sx * 0.24 + sy * 0.015 + sx * sy * 0.018 + 0.03,
        y: sy * 0.09 + 0.42 + sx * sx * 0.012,
      },
    };
  });

  const matrix = fitGazeCalibration(samples, 0.005);
  assert.ok(matrix);
  assert.ok(matrix.residual < 0.03, `Expected residual < 0.03, got ${matrix.residual}`);
  for (const s of samples) {
    const mapped = applyGazeCalibration(s.rawGaze, matrix);
    assert.ok(
      Math.abs(mapped.x - s.targetScreenNorm.x) < 0.04,
      `Expected X close to ${s.targetScreenNorm.x}, got ${mapped.x}`
    );
    assert.ok(
      Math.abs(mapped.y - s.targetScreenNorm.y) < 0.04,
      `Expected Y close to ${s.targetScreenNorm.y}, got ${mapped.y}`
    );
  }
});

test('computeTrimmedMeanVec2 and computeTrimmedMeanVec3 reject extreme outliers', () => {
  const v2 = computeTrimmedMeanVec2([
    { x: -9.5, y: 8.2 },
    { x: 0.1, y: 0.2 },
    { x: 0.12, y: 0.21 },
    { x: 0.08, y: 0.19 },
    { x: 7.4, y: -6.9 },
  ]);
  assert.ok(v2);
  assert.ok(Math.abs(v2.x - 0.1) < 1e-6);
  assert.ok(Math.abs(v2.y - 0.2) < 1e-6);

  const v3 = computeTrimmedMeanVec3([
    { x: -5, y: 9, z: 0.1 },
    { x: 0.01, y: 0.02, z: 0.4 },
    { x: 0.02, y: 0.03, z: 0.42 },
    { x: 0.0, y: 0.01, z: 0.38 },
    { x: 4, y: -8, z: 1.9 },
  ]);
  assert.ok(v3);
  assert.ok(Math.abs(v3.x - 0.01) < 1e-6);
  assert.ok(Math.abs(v3.y - 0.02) < 1e-6);
  assert.ok(Math.abs(v3.z - 0.4) < 1e-6);
});

test('fitGazeCalibration returns null when raw iris signal is flat or degenerate', () => {
  const flatSamples = [
    { rawGaze: { x: 0.1, y: 0.2 }, targetScreenNorm: { x: -0.8, y: -0.78 } },
    { rawGaze: { x: 0.102, y: 0.201 }, targetScreenNorm: { x: 0, y: 0 } },
    { rawGaze: { x: 0.099, y: 0.199 }, targetScreenNorm: { x: 0.8, y: 0.78 } },
    { rawGaze: { x: 0.101, y: 0.2 }, targetScreenNorm: { x: -0.8, y: 0.78 } },
    { rawGaze: { x: 0.1, y: 0.202 }, targetScreenNorm: { x: 0.8, y: -0.78 } },
  ];
  assert.equal(fitGazeCalibration(flatSamples), null);
});

test('calibrated gaze and irisGaze remain invariant when neutralIrisOffset changes later', () => {
  const targets = [
    { x: 0, y: 0 },
    { x: -0.8, y: -0.78 },
    { x: 0.8, y: -0.78 },
    { x: -0.8, y: 0.78 },
    { x: 0.8, y: 0.78 },
  ];
  const samples = targets.map((t) => ({
    targetScreenNorm: t,
    rawGaze: { x: t.x * 0.4 + 0.05, y: t.y * 0.35 + 0.08 },
  }));
  const matrix = fitGazeCalibration(samples, 1e-3);
  assert.ok(matrix);

  const lms = buildSyntheticFace(0, 0, 1.0, -0.45, 0.3);
  const a = estimateHeadAndGaze(lms, 640, 480, {
    ...DEFAULT_CALIBRATION,
    gazeCalibration: matrix,
    irisCalibration: matrix,
    neutralIrisOffset: { x: 0, y: 0 },
  });
  const b = estimateHeadAndGaze(lms, 640, 480, {
    ...DEFAULT_CALIBRATION,
    gazeCalibration: matrix,
    irisCalibration: matrix,
    neutralIrisOffset: { x: 0.45, y: -0.35 },
  });
  assert.ok(a && b);
  assert.ok(Math.abs(a.gaze.x - b.gaze.x) < 1e-9);
  assert.ok(Math.abs(a.gaze.y - b.gaze.y) < 1e-9);
  assert.ok(Math.abs(a.irisGaze.x - b.irisGaze.x) < 1e-9);
  assert.ok(Math.abs(a.irisGaze.y - b.irisGaze.y) < 1e-9);
});

test('extreme off-screen raw inputs stay bounded within [-1, 1] without NaN or fold-back', () => {
  const targets = [
    { x: 0, y: 0 },
    { x: -0.8, y: -0.78 },
    { x: 0, y: -0.78 },
    { x: 0.8, y: -0.78 },
    { x: 0.8, y: 0 },
    { x: 0.8, y: 0.78 },
    { x: 0, y: 0.78 },
    { x: -0.8, y: 0.78 },
    { x: -0.8, y: 0 },
  ];
  const samples = targets.map((t) => ({
    targetScreenNorm: t,
    rawGaze: {
      x: t.x * 0.3 + t.x * t.y * 0.02,
      y: t.y * 0.2 + t.x * t.x * 0.015,
    },
  }));
  const matrix = fitGazeCalibration(samples);
  assert.ok(matrix);

  for (const raw of [
    { x: 5, y: 5 },
    { x: -5, y: -5 },
    { x: 5, y: -5 },
    { x: -5, y: 5 },
  ]) {
    const out = applyGazeCalibration(raw, matrix);
    assert.ok(Number.isFinite(out.x) && Number.isFinite(out.y));
    assert.ok(out.x >= -1 && out.x <= 1);
    assert.ok(out.y >= -1 && out.y <= 1);
  }
});

const GRID_9 = [
  { x: 0, y: 0 },
  { x: -0.8, y: -0.78 },
  { x: 0, y: -0.78 },
  { x: 0.8, y: -0.78 },
  { x: 0.8, y: 0 },
  { x: 0.8, y: 0.78 },
  { x: 0, y: 0.78 },
  { x: -0.8, y: 0.78 },
  { x: -0.8, y: 0 },
];

test('multi-feature LOOCV ridge maps phone vertical gaze from bsY and lidY when irisY is flat', () => {
  const samples: MultiFeatureCalibrationSample[] = GRID_9.map((t, i) => ({
    targetScreenNorm: t,
    features: {
      irisX: t.x * 0.32 + 0.04,
      irisY: 0.12 + ((i % 3) - 1) * 0.002, // essentially flat / noisy landmark Y
      bsX: t.x * 0.45 - 0.02,
      bsY: t.y * 0.55 + 0.22,
      lidY: t.y * 0.28 - 0.48,
      yaw: 0,
      pitch: 0,
    },
  }));

  const model = fitMultiFeatureGazeCalibration(samples);
  assert.ok(model && model.multiFeature);
  assert.ok((model.loocvErrorY ?? 1) < 0.05, `Expected loocvErrorY < 0.05, got ${model.loocvErrorY}`);
  assert.ok((model.r2Y ?? 0) > 0.95, `Expected r2Y > 0.95, got ${model.r2Y}`);
  for (const s of samples) {
    const out = applyMultiFeatureGazeCalibration(s.features, model);
    assert.ok(out);
    assert.ok(Math.abs(out.x - s.targetScreenNorm.x) < 0.05);
    assert.ok(Math.abs(out.y - s.targetScreenNorm.y) < 0.05);
  }
});

test('multi-feature calibration adapts to inverted bsX sign from mirrored camera stream', () => {
  const samples: MultiFeatureCalibrationSample[] = GRID_9.map((t) => ({
    targetScreenNorm: t,
    features: {
      irisX: t.x * 0.02,
      irisY: t.y * 0.22,
      bsX: -t.x * 0.65, // completely inverted blendshape X sign
      bsY: t.y * 0.48,
      lidY: t.y * 0.2,
      yaw: 0,
      pitch: 0,
    },
  }));

  const model = fitMultiFeatureGazeCalibration(samples);
  assert.ok(model);
  assert.ok((model.r2X ?? 0) > 0.95, `Expected r2X > 0.95, got ${model.r2X}`);
  for (const s of samples) {
    const out = applyMultiFeatureGazeCalibration(s.features, model);
    assert.ok(out);
    assert.ok(Math.abs(out.x - s.targetScreenNorm.x) < 0.05, `Expected X=${s.targetScreenNorm.x}, got ${out.x}`);
  }
});

test('multi-feature calibration works cleanly when blendshapes are absent (zeros)', () => {
  const samples: MultiFeatureCalibrationSample[] = GRID_9.map((t) => ({
    targetScreenNorm: t,
    features: {
      irisX: t.x * 0.42 + 0.03,
      irisY: t.y * 0.28 + 0.06,
      bsX: 0,
      bsY: 0,
      lidY: t.y * 0.16 - 0.5,
      yaw: 0,
      pitch: 0,
    },
  }));

  const model = fitMultiFeatureGazeCalibration(samples);
  assert.ok(model && model.multiFeature);
  assert.ok(model.multiFeature.weightsX.every(Number.isFinite));
  assert.ok(model.multiFeature.weightsY.every(Number.isFinite));
  assert.ok((model.loocvErrorX ?? 1) < 0.05);
  assert.ok((model.loocvErrorY ?? 1) < 0.05);
  const sample = samples[5];
  const out = applyMultiFeatureGazeCalibration(sample.features, model);
  assert.ok(out);
  assert.ok(Math.abs(out.x - sample.targetScreenNorm.x) < 0.05);
  assert.ok(Math.abs(out.y - sample.targetScreenNorm.y) < 0.05);
});

test('multi-feature calibration rejects flat features and reports low R2 on noise', () => {
  const flat: MultiFeatureCalibrationSample[] = GRID_9.map((t) => ({
    targetScreenNorm: t,
    features: { irisX: 0.1, irisY: 0.2, bsX: 0, bsY: 0, lidY: -0.4, yaw: 0, pitch: 0 },
  }));
  assert.equal(fitMultiFeatureGazeCalibration(flat), null);

  // Deterministic pseudo-random uncorrelated noise
  const noiseVals = [0.31, -0.42, 0.18, 0.55, -0.19, -0.61, 0.47, 0.06, -0.35];
  const noisy: MultiFeatureCalibrationSample[] = GRID_9.map((t, i) => ({
    targetScreenNorm: t,
    features: {
      irisX: noiseVals[(i * 3) % 9],
      irisY: noiseVals[(i * 5 + 1) % 9],
      bsX: noiseVals[(i * 7 + 2) % 9],
      bsY: noiseVals[(i * 2 + 4) % 9],
      lidY: noiseVals[(i * 4 + 3) % 9],
      yaw: 0,
      pitch: 0,
    },
  }));
  const noiseModel = fitMultiFeatureGazeCalibration(noisy);
  assert.ok(noiseModel);
  assert.ok((noiseModel.r2X ?? 1) < 0.25, `Expected low r2X on noise, got ${noiseModel.r2X}`);
  assert.ok((noiseModel.r2Y ?? 1) < 0.25, `Expected low r2Y on noise, got ${noiseModel.r2Y}`);
});

test('estimateHeadAndGaze outputs synchronized gaze and irisGaze when multiFeature model is active', () => {
  const samples: MultiFeatureCalibrationSample[] = GRID_9.map((t) => {
    const shiftX = -t.x * 0.7;
    const shiftY = t.y * 0.6;
    const est = estimateHeadAndGaze(
      buildSyntheticFace(0, 0, 1.0, shiftX, shiftY, t.y * 0.25),
      640,
      480,
      DEFAULT_CALIBRATION
    );
    assert.ok(est);
    return { features: est.gazeFeatures, targetScreenNorm: t };
  });

  const model = fitMultiFeatureGazeCalibration(samples);
  assert.ok(model && model.multiFeature);

  const testTarget = { x: 0.8, y: -0.78 };
  const live = estimateHeadAndGaze(
    buildSyntheticFace(0, 0, 1.0, -testTarget.x * 0.7, testTarget.y * 0.6, testTarget.y * 0.25),
    640,
    480,
    {
      ...DEFAULT_CALIBRATION,
      gazeCalibration: model,
    }
  );
  assert.ok(live);
  assert.equal(live.gaze.x, live.irisGaze.x);
  assert.equal(live.gaze.y, live.irisGaze.y);
  assert.ok(Math.abs(live.gaze.x - testTarget.x) < 0.08, `Expected X=${testTarget.x}, got ${live.gaze.x}`);
  assert.ok(Math.abs(live.gaze.y - testTarget.y) < 0.08, `Expected Y=${testTarget.y}, got ${live.gaze.y}`);
});
