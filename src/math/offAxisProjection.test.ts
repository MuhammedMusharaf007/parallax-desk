import assert from 'node:assert/strict';
import test from 'node:test';
import { PerspectiveCamera, Vector3 } from 'three';
import {
  applyOffAxisCamera,
  computeCssPerspective,
  computePhysicalScreenMetrics,
  projectWorldToScreen,
  screenDeltaToWorldDelta,
} from './offAxisProjection.ts';

test('z = 0 screen corners lock to exact NDC (±1, ±1) for arbitrary head positions', () => {
  const screen = computePhysicalScreenMetrics(1440, 900, '24');
  const eyePositions = [
    { x: 0, y: 0, z: 0.6 },
    { x: 0.14, y: -0.07, z: 0.45 },
    { x: -0.22, y: 0.11, z: 0.85 },
    { x: 0.08, y: 0.09, z: 1.15 },
  ];

  const corners = [
    { x: -screen.screenW / 2, y: -screen.screenH / 2, nx: -1, ny: -1 },
    { x: screen.screenW / 2, y: -screen.screenH / 2, nx: 1, ny: -1 },
    { x: -screen.screenW / 2, y: screen.screenH / 2, nx: -1, ny: 1 },
    { x: screen.screenW / 2, y: screen.screenH / 2, nx: 1, ny: 1 },
  ];

  for (const eye of eyePositions) {
    const camera = new PerspectiveCamera();
    applyOffAxisCamera(camera, eye, screen, 0.05, 12);

    for (const c of corners) {
      const p = new Vector3(c.x, c.y, 0).project(camera);
      assert.ok(
        Math.abs(p.x - c.nx) < 1e-5,
        `Expected NDC x=${c.nx}, got ${p.x} for eye=${JSON.stringify(eye)}`
      );
      assert.ok(
        Math.abs(p.y - c.ny) < 1e-5,
        `Expected NDC y=${c.ny}, got ${p.y} for eye=${JSON.stringify(eye)}`
      );
    }
  }
});

test('projectWorldToScreen matches Three.js off-axis projection to < 1e-4 px across positive and negative z', () => {
  const screen = computePhysicalScreenMetrics(1920, 1080, '27');
  const eye = { x: -0.11, y: 0.06, z: 0.64 };
  const camera = new PerspectiveCamera();
  applyOffAxisCamera(camera, eye, screen, 0.05, 15);

  const testPoints = [
    { x: 0, y: 0, z: 0 },
    { x: -0.18, y: 0.09, z: -0.25 },
    { x: 0.21, y: -0.07, z: -0.48 },
    { x: 0.09, y: 0.05, z: 0.08 },
    { x: -0.14, y: -0.11, z: -0.12 },
  ];

  for (const pt of testPoints) {
    const ndc = new Vector3(pt.x, pt.y, pt.z).project(camera);
    const threeSx = (ndc.x * 0.5 + 0.5) * screen.viewportW;
    const threeSy = (-ndc.y * 0.5 + 0.5) * screen.viewportH;
    const ours = projectWorldToScreen(pt, eye, screen);

    assert.equal(ours.visible, true);
    assert.ok(
      Math.abs(ours.sx - threeSx) < 1e-4,
      `X mismatch for ${JSON.stringify(pt)}: ours=${ours.sx}, three=${threeSx}`
    );
    assert.ok(
      Math.abs(ours.sy - threeSy) < 1e-4,
      `Y mismatch for ${JSON.stringify(pt)}: ours=${ours.sy}, three=${threeSy}`
    );
  }
});

test('CSS perspective parameters produce identical screen projection to WebGL off-axis frustum', () => {
  const screen = computePhysicalScreenMetrics(1440, 900, '24');
  const eye = { x: 0.13, y: -0.05, z: 0.58 };
  const css = computeCssPerspective(eye, screen);

  const pt = { x: -0.09, y: 0.07, z: -0.16 };
  const pz = pt.z * screen.pxPerUnit;
  const px = screen.viewportW * 0.5 + pt.x * screen.pxPerUnit;
  const py = screen.viewportH * 0.5 - pt.y * screen.pxPerUnit;

  // CSS perspective projection formula relative to perspective-origin
  const factor = css.perspectivePx / (css.perspectivePx - pz);
  const cssSx = css.originXPx + (px - css.originXPx) * factor;
  const cssSy = css.originYPx + (py - css.originYPx) * factor;

  const projected = projectWorldToScreen(pt, eye, screen);
  assert.ok(Math.abs(cssSx - projected.sx) < 1e-6);
  assert.ok(Math.abs(cssSy - projected.sy) < 1e-6);
});

test('screenDeltaToWorldDelta is exact inverse of projectWorldToScreen at any depth', () => {
  const screen = computePhysicalScreenMetrics(1600, 900, '24');
  const eye = { x: 0.07, y: 0.04, z: 0.62 };
  const depths = [-0.3, -0.12, 0, 0.05, 0.11];

  for (const wz of depths) {
    const startWorld = { x: -0.06, y: 0.03, z: wz };
    const startPx = projectWorldToScreen(startWorld, eye, screen);
    const dxPx = 142.5;
    const dyPx = -68.25;
    const dWorld = screenDeltaToWorldDelta(dxPx, dyPx, wz, eye.z, screen);
    const endPx = projectWorldToScreen(
      { x: startWorld.x + dWorld.x, y: startWorld.y + dWorld.y, z: wz },
      eye,
      screen
    );

    assert.ok(Math.abs(endPx.sx - (startPx.sx + dxPx)) < 1e-6);
    assert.ok(Math.abs(endPx.sy - (startPx.sy + dyPx)) < 1e-6);
  }
});

test('portrait phone preset preserves exact diagonal meters and z = 0 NDC corner lock', () => {
  const screen = computePhysicalScreenMetrics(390, 844, '6.1');
  const expectedDiag = 6.1 * 0.0254;
  assert.ok(Math.abs(Math.hypot(screen.screenW, screen.screenH) - expectedDiag) < 1e-6);
  assert.ok(screen.screenH > screen.screenW, 'Portrait phone must have height > width');

  const eye = { x: 0.03, y: -0.02, z: 0.36 };
  const camera = new PerspectiveCamera();
  applyOffAxisCamera(camera, eye, screen, 0.05, 12);

  const corners = [
    { x: -screen.screenW / 2, y: -screen.screenH / 2, nx: -1, ny: -1 },
    { x: screen.screenW / 2, y: -screen.screenH / 2, nx: 1, ny: -1 },
    { x: -screen.screenW / 2, y: screen.screenH / 2, nx: -1, ny: 1 },
    { x: screen.screenW / 2, y: screen.screenH / 2, nx: 1, ny: 1 },
  ];

  for (const c of corners) {
    const p = new Vector3(c.x, c.y, 0).project(camera);
    assert.ok(Math.abs(p.x - c.nx) < 1e-5);
    assert.ok(Math.abs(p.y - c.ny) < 1e-5);
  }
});
