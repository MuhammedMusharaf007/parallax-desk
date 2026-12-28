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

export interface SaccadeAwareOptions extends OneEuroOptions {
  saccadeThreshold?: number;
  microJitterRadius?: number;
  microJitterDamping?: number;
  snapBlend?: number;
  glitchBlend?: number;
}

/**
 * Fixation-locked gaze stabilizer:
 * - Damps micro-jitter aggressively while staring at a single target
 * - Suppresses single-frame landmark glitches
 * - Snaps quickly once a 2-frame sustained eye saccade is confirmed
 */
export class SaccadeAwareGazeFilter2D {
  private readonly euro: OneEuroFilter2D;
  private readonly saccadeThreshold: number;
  private readonly microJitterRadius: number;
  private readonly microJitterDamping: number;
  private readonly snapBlend: number;
  private readonly glitchBlend: number;
  private lastOut: Vec2 | null = null;
  private pendingJump: Vec2 | null = null;
  private lastTimestampSec: number | null = null;

  constructor(options: SaccadeAwareOptions = {}) {
    this.euro = new OneEuroFilter2D({
      minCutoff: options.minCutoff ?? 0.55,
      beta: options.beta ?? 2.2,
      dCutoff: options.dCutoff ?? 2.2,
    });
    this.saccadeThreshold = options.saccadeThreshold ?? 0.2;
    this.microJitterRadius = options.microJitterRadius ?? 0.015;
    this.microJitterDamping = options.microJitterDamping ?? 0.4;
    this.snapBlend = options.snapBlend ?? 0.82;
    this.glitchBlend = options.glitchBlend ?? 0.28;
  }

  filter(raw: Vec2, timestampSec: number): Vec2 {
    if (!Number.isFinite(raw.x) || !Number.isFinite(raw.y)) {
      return this.lastOut ? { ...this.lastOut } : { x: 0, y: 0 };
    }
    const ts = Number.isFinite(timestampSec) ? timestampSec : (this.lastTimestampSec ?? 0);
    if (!this.lastOut) {
      this.euro.reset(raw, ts);
      this.lastOut = { x: raw.x, y: raw.y };
      this.pendingJump = null;
      this.lastTimestampSec = ts;
      return { ...this.lastOut };
    }

    const dx = raw.x - this.lastOut.x;
    const dy = raw.y - this.lastOut.y;
    const dist = Math.hypot(dx, dy);

    if (dist > this.saccadeThreshold) {
      if (this.pendingJump) {
        const pdx = this.pendingJump.x - this.lastOut.x;
        const pdy = this.pendingJump.y - this.lastOut.y;
        const agrees = dx * pdx + dy * pdy > 0;
        if (agrees) {
          // Confirmed 2-frame saccade — fast snap and reset filter state
          const snapped: Vec2 = {
            x: this.lastOut.x + dx * this.snapBlend,
            y: this.lastOut.y + dy * this.snapBlend,
          };
          this.euro.reset(snapped, ts);
          this.lastOut = snapped;
          this.pendingJump = null;
          this.lastTimestampSec = ts;
          return { ...snapped };
        }
      }
      // First large jump — guard against 1-frame landmark glitch
      this.pendingJump = { x: raw.x, y: raw.y };
      const eased: Vec2 = {
        x: this.lastOut.x + dx * this.glitchBlend,
        y: this.lastOut.y + dy * this.glitchBlend,
      };
      this.lastOut = eased;
      this.lastTimestampSec = ts;
      return { ...eased };
    }

    this.pendingJump = null;
    const filtered = this.euro.filter(raw, ts);
    const out: Vec2 =
      dist < this.microJitterRadius
        ? {
            x: this.lastOut.x + (filtered.x - this.lastOut.x) * this.microJitterDamping,
            y: this.lastOut.y + (filtered.y - this.lastOut.y) * this.microJitterDamping,
          }
        : filtered;
    this.lastOut = { x: out.x, y: out.y };
    this.lastTimestampSec = ts;
    return { ...this.lastOut };
  }

  reset(initial?: Vec2, timestampSec?: number): void {
    this.pendingJump = null;
    if (initial && Number.isFinite(initial.x) && Number.isFinite(initial.y)) {
      this.lastOut = { x: initial.x, y: initial.y };
      this.lastTimestampSec = timestampSec !== undefined && Number.isFinite(timestampSec) ? timestampSec : null;
      this.euro.reset(initial, timestampSec);
    } else {
      this.lastOut = null;
      this.lastTimestampSec = null;
      this.euro.reset();
    }
  }
}
