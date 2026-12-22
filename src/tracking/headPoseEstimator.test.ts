import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_CALIBRATION } from '../types/spatial.ts';
import {
  applyGazeCalibration,
  estimateHeadAndGaze,
  fitGazeCalibration,
  type LandmarkLike,
} from './headPoseEstimator.ts';

function buildSyntheticFace(offsetX = 0, offsetY = 0, scale = 1, irisShiftX = 0): LandmarkLike[] {
  const lms: LandmarkLike[] = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));

  const cx = 0.5 + offsetX;
  const cy = 0.5 + offsetY;
  const halfIpd = 0.055 * scale;
  const eyeW = 0.032 * scale;
  const eyeH = 0.012 * scale;

  // Subject right eye (camera left side)
  lms[33] = { x: cx - halfIpd - eyeW * 0.5, y: cy, z: 0 };
  lms[133] = { x: cx - halfIpd + eyeW * 0.5, y: cy, z: 0 };
  lms[159] = { x: cx - halfIpd, y: cy - eyeH * 0.5, z: 0 };
  lms[145] = { x: cx - halfIpd, y: cy + eyeH * 0.5, z: 0 };
  lms[468] = { x: cx - halfIpd + irisShiftX * eyeW * 0.35, y: cy, z: 0 };

  // Subject left eye (camera right side)
  lms[362] = { x: cx + halfIpd - eyeW * 0.5, y: cy, z: 0 };
  lms[263] = { x: cx + halfIpd + eyeW * 0.5, y: cy, z: 0 };
  lms[386] = { x: cx + halfIpd, y: cy - eyeH * 0.5, z: 0 };
  lms[374] = { x: cx + halfIpd, y: cy + eyeH * 0.5, z: 0 };
  lms[473] = { x: cx + halfIpd + irisShiftX * eyeW * 0.35, y: cy, z: 0 };

  // Face frame landmarks
  lms[1] = { x: cx, y: cy + 0.05 * scale, z: -0.04 };
  lms[234] = { x: cx - 0.14 * scale, y: cy + 0.04 * scale, z: 0.04 };
  lms[454] = { x: cx + 0.14 * scale, y: cy + 0.04 * scale, z: 0.04 };
  lms[10] = { x: cx, y: cy - 0.14 * scale, z: 0 };
  lms[152] = { x: cx, y: cy + 0.2 * scale, z: 0 };
  return lms;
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
