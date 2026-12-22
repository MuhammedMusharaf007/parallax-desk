import assert from 'node:assert/strict';
import test from 'node:test';
import { OneEuroFilter, OneEuroFilter3D } from './oneEuroFilter.ts';

test('OneEuroFilter significantly reduces high-frequency jitter while staying finite', () => {
  const filter = new OneEuroFilter({ minCutoff: 0.8, beta: 0.02, dCutoff: 1.0 });
  let sumAbsRawErr = 0;
  let sumAbsFilteredErr = 0;

  for (let i = 0; i < 180; i += 1) {
    const t = i / 60;
    const noise = Math.sin(i * 1.9) * 0.02 + Math.cos(i * 3.1) * 0.015;
    const raw = 0.5 + noise;
    const out = filter.filter(raw, t);
    assert.ok(Number.isFinite(out));
    if (i >= 30) {
      sumAbsRawErr += Math.abs(raw - 0.5);
      sumAbsFilteredErr += Math.abs(out - 0.5);
    }
  }

  assert.ok(
    sumAbsFilteredErr < sumAbsRawErr * 0.35,
    `Expected strong jitter reduction: filtered=${sumAbsFilteredErr}, raw=${sumAbsRawErr}`
  );
});

test('OneEuroFilter responds quickly to step changes without NaN on repeated/zero timestamps', () => {
  const filter = new OneEuroFilter({ minCutoff: 1.0, beta: 0.35, dCutoff: 1.0 });
  assert.equal(filter.filter(0, 0), 0);
  // Duplicate timestamp should safely return previous value
  assert.equal(filter.filter(1, 0), 0);
  // Negative delta timestamp should safely return previous value
  assert.equal(filter.filter(1, -0.1), 0);

  let latest = 0;
  for (let i = 1; i <= 25; i += 1) {
    latest = filter.filter(1, i / 60);
    assert.ok(Number.isFinite(latest));
  }
  assert.ok(latest > 0.9, `Expected rapid tracking after step change, got ${latest}`);
});

test('OneEuroFilter3D resets cleanly and handles NaN inputs', () => {
  const f3 = new OneEuroFilter3D({ minCutoff: 1.2, beta: 0.04 });
  const v1 = f3.filter({ x: 0.2, y: -0.1, z: 0.6 }, 0.016);
  assert.deepEqual(v1, { x: 0.2, y: -0.1, z: 0.6 });

  const vNan = f3.filter({ x: Number.NaN, y: Number.POSITIVE_INFINITY, z: 0.6 }, 0.032);
  assert.ok(Number.isFinite(vNan.x));
  assert.ok(Number.isFinite(vNan.y));
  assert.ok(Number.isFinite(vNan.z));

  f3.reset({ x: 0, y: 0, z: 0.6 }, 1.0);
  const vReset = f3.filter({ x: 0, y: 0, z: 0.6 }, 1.016);
  assert.equal(vReset.x, 0);
  assert.equal(vReset.y, 0);
  assert.ok(Math.abs(vReset.z - 0.6) < 1e-12);
});
