import type { TrackingState } from '../types/spatial';
import { DEFAULT_EYE_Z } from '../math/offAxisProjection';

export type FrameListener = (state: TrackingState) => void;
export type TelemetryListener = (state: TrackingState) => void;

const INITIAL_TRACKING_STATE: TrackingState = {
  eye: { x: 0, y: 0, z: DEFAULT_EYE_Z },
  effectiveEye: { x: 0, y: 0, z: DEFAULT_EYE_Z },
  rawEye: { x: 0, y: 0, z: DEFAULT_EYE_Z },
  gaze: { x: 0, y: 0 },
  irisGaze: { x: 0, y: 0 },
  rawIrisGaze: { x: 0, y: 0 },
  rawGaze: { x: 0, y: 0 },
  gazeFeatures: { irisX: 0, irisY: 0, bsX: 0, bsY: 0, lidY: 0, apertureY: 0, yaw: 0, pitch: 0 },
  opticalIrisConfidence: 0,
  cameraFrameSeq: 0,
  yaw: 0,
  pitch: 0,
  roll: 0,
  isBlinking: false,
  blinkLeft: 0,
  blinkRight: 0,
  faceDetected: false,
  trackingFps: 0,
  renderFps: 60,
  mode: 'mouse',
  status: 'idle',
  statusMessage: 'Mouse parallax active — enable Camera for live face tracking',
  delegate: 'NONE',
  modelSource: 'none',
  gazeTargetWindowId: null,
  gazeDwellProgress: 0,
  gazeScreenPx: { x: 720, y: 450 },
  timestampMs: 0,
};

/**
 * Zero-React-re-render 60fps mutable state bus shared between tracking service,
 * Three.js off-axis WebGL chamber, and CSS 3D spatial DOM stage.
 * UI telemetry readouts subscribe at a throttled ~8Hz cadence.
 */
class TrackingBus {
  readonly current: TrackingState = {
    ...INITIAL_TRACKING_STATE,
    eye: { ...INITIAL_TRACKING_STATE.eye },
    effectiveEye: { ...INITIAL_TRACKING_STATE.effectiveEye },
    rawEye: { ...INITIAL_TRACKING_STATE.rawEye },
    gaze: { ...INITIAL_TRACKING_STATE.gaze },
    irisGaze: { ...INITIAL_TRACKING_STATE.irisGaze },
    rawIrisGaze: { ...INITIAL_TRACKING_STATE.rawIrisGaze },
    rawGaze: { ...INITIAL_TRACKING_STATE.rawGaze },
    gazeFeatures: { ...INITIAL_TRACKING_STATE.gazeFeatures },
    gazeScreenPx: { ...INITIAL_TRACKING_STATE.gazeScreenPx },
  };

  private readonly frameListeners = new Set<FrameListener>();
  private readonly telemetryListeners = new Set<TelemetryListener>();
  private lastTelemetryEmitMs = 0;

  subscribeFrame(listener: FrameListener): () => void {
    this.frameListeners.add(listener);
    return () => {
      this.frameListeners.delete(listener);
    };
  }

  subscribeTelemetry(listener: TelemetryListener): () => void {
    this.telemetryListeners.add(listener);
    listener(this.snapshot());
    return () => {
      this.telemetryListeners.delete(listener);
    };
  }

  snapshot(): TrackingState {
    return {
      ...this.current,
      eye: { ...this.current.eye },
      effectiveEye: { ...this.current.effectiveEye },
      rawEye: { ...this.current.rawEye },
      gaze: { ...this.current.gaze },
      irisGaze: { ...this.current.irisGaze },
      rawIrisGaze: { ...this.current.rawIrisGaze },
      rawGaze: { ...this.current.rawGaze },
      gazeFeatures: { ...this.current.gazeFeatures },
      gazeScreenPx: { ...this.current.gazeScreenPx },
    };
  }

  emitFrame(forceTelemetry = false): void {
    for (const listener of this.frameListeners) {
      listener(this.current);
    }
    const now = performance.now();
    if (forceTelemetry || now - this.lastTelemetryEmitMs >= 120) {
      this.lastTelemetryEmitMs = now;
      const snap = this.snapshot();
      for (const listener of this.telemetryListeners) {
        listener(snap);
      }
    }
  }
}

export const trackingBus = new TrackingBus();
