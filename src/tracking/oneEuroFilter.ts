import type { Vec2, Vec3 } from '../types/spatial.ts';

function smoothingFactor(teSec: number, cutoffHz: number): number {
  const r = 2 * Math.PI * cutoffHz * teSec;
  return r / (r + 1);
}

function expSmoothing(alpha: number, x: number, xPrev: number): number {
  return alpha * x + (1 - alpha) * xPrev;
}

export interface OneEuroOptions {
  minCutoff?: number;
  beta?: number;
  dCutoff?: number;
}

/**
 * Casiez et al. (CHI 2012) 1€ adaptive low-pass filter.
 * Eliminates resting webcam jitter while keeping fast head movements responsive.
 */
export class OneEuroFilter {
  minCutoff: number;
  beta: number;
  dCutoff: number;
  private xPrev: number | null = null;
  private dxPrev = 0;
  private tPrevSec: number | null = null;

  constructor(options: OneEuroOptions = {}) {
    this.minCutoff = options.minCutoff ?? 1.2;
    this.beta = options.beta ?? 0.04;
    this.dCutoff = options.dCutoff ?? 1.0;
  }

  filter(value: number, timestampSec: number): number {
    if (!Number.isFinite(value)) {
      return this.xPrev ?? 0;
    }
    if (this.xPrev === null || this.tPrevSec === null || !Number.isFinite(timestampSec)) {
      this.xPrev = value;
      this.dxPrev = 0;
      this.tPrevSec = Number.isFinite(timestampSec) ? timestampSec : 0;
      return value;
    }

    let dt = timestampSec - this.tPrevSec;
    if (dt <= 1e-4) {
      return this.xPrev;
    }
    if (dt > 0.5) {
      dt = 1 / 60;
    }

    const aD = smoothingFactor(dt, this.dCutoff);
    const dx = (value - this.xPrev) / dt;
    const dxHat = expSmoothing(aD, dx, this.dxPrev);

    const cutoff = this.minCutoff + this.beta * Math.abs(dxHat);
    const a = smoothingFactor(dt, cutoff);
    const xHat = expSmoothing(a, value, this.xPrev);

    this.xPrev = xHat;
    this.dxPrev = dxHat;
    this.tPrevSec = timestampSec;
    return xHat;
  }

  reset(initialValue?: number, timestampSec?: number): void {
    if (initialValue !== undefined && Number.isFinite(initialValue)) {
      this.xPrev = initialValue;
      this.tPrevSec = timestampSec !== undefined && Number.isFinite(timestampSec) ? timestampSec : null;
    } else {
      this.xPrev = null;
      this.tPrevSec = null;
    }
    this.dxPrev = 0;
  }
}

export class OneEuroFilter2D {
  private readonly fx: OneEuroFilter;
  private readonly fy: OneEuroFilter;

  constructor(options: OneEuroOptions = {}) {
    this.fx = new OneEuroFilter(options);
    this.fy = new OneEuroFilter(options);
  }

  filter(v: Vec2, timestampSec: number): Vec2 {
    return {
      x: this.fx.filter(v.x, timestampSec),
      y: this.fy.filter(v.y, timestampSec),
    };
  }

  reset(initial?: Vec2, timestampSec?: number): void {
    this.fx.reset(initial?.x, timestampSec);
    this.fy.reset(initial?.y, timestampSec);
  }
}

export class OneEuroFilter3D {
  private readonly fx: OneEuroFilter;
  private readonly fy: OneEuroFilter;
  private readonly fz: OneEuroFilter;

  constructor(options: OneEuroOptions = {}) {
    this.fx = new OneEuroFilter(options);
    this.fy = new OneEuroFilter(options);
    this.fz = new OneEuroFilter(options);
  }

  filter(v: Vec3, timestampSec: number): Vec3 {
    return {
      x: this.fx.filter(v.x, timestampSec),
      y: this.fy.filter(v.y, timestampSec),
      z: this.fz.filter(v.z, timestampSec),
    };
  }

  reset(initial?: Vec3, timestampSec?: number): void {
    this.fx.reset(initial?.x, timestampSec);
    this.fy.reset(initial?.y, timestampSec);
    this.fz.reset(initial?.z, timestampSec);
  }
}
