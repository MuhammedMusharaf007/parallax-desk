import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import type {
  CalibrationConfig,
  GazeFeatureVector,
  TrackingMode,
  Vec2,
  Vec3,
} from '../types/spatial';
import { DEFAULT_CALIBRATION } from '../types/spatial';
import {
  clamp,
  computePhysicalScreenMetrics,
  getNeutralEyeZ,
  MAX_EYE_Z,
  MIN_EYE_Z,
} from '../math/offAxisProjection';
import {
  estimateHeadAndGaze,
  type LandmarkLike,
} from './headPoseEstimator';
import { OneEuroFilter3D, SaccadeAwareGazeFilter2D } from './oneEuroFilter';
import { OpticalIrisRefiner } from './opticalIrisRefiner';
import { trackingBus } from './trackingBus';

const LOCAL_WASM_PATH = './mediapipe/wasm';
const LOCAL_MODEL_PATH = './models/face_landmarker.task';
const CDN_WASM_PATH = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm';
const CDN_MODEL_PATH =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

const FACE_OVAL_INDICES = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152,
  148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109, 10,
];
const RIGHT_EYE_INDICES = [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246, 33];
const LEFT_EYE_INDICES = [362, 382, 381, 380, 374, 373, 390, 249, 263, 466, 388, 387, 386, 385, 384, 398, 362];

interface PreviewThemeColors {
  bg: string;
  stripBg: string;
  accent: string;
  accentRgb: string;
  secondary: string;
  text: string;
  textRgb: string;
}

function getPreviewThemeColors(): PreviewThemeColors {
  const theme = typeof document !== 'undefined' ? document.documentElement.dataset.theme : 'obsidian';
  if (theme === 'observatory') {
    return {
      bg: 'rgba(5, 11, 20, 0.9)',
      stripBg: 'rgba(4, 9, 17, 0.72)',
      accent: '#f5b95b',
      accentRgb: '245, 185, 91',
      secondary: '#56d4ff',
      text: '#f2f7fc',
      textRgb: '242, 247, 252',
    };
  }
  if (theme === 'nordic') {
    return {
      bg: 'rgba(219, 231, 240, 0.94)',
      stripBg: 'rgba(232, 242, 249, 0.86)',
      accent: '#0284c7',
      accentRgb: '2, 132, 199',
      secondary: '#0d9488',
      text: '#0c1b29',
      textRgb: '12, 27, 41',
    };
  }
  return {
    bg: 'rgba(4, 10, 18, 0.9)',
    stripBg: 'rgba(3, 10, 18, 0.72)',
    accent: '#38e8ff',
    accentRgb: '56, 232, 255',
    secondary: '#7cf6ff',
    text: '#e8fbff',
    textRgb: '232, 251, 255',
  };
}

export class FaceTrackerService {
  private landmarker: FaceLandmarker | null = null;
  private videoEl: HTMLVideoElement | null = null;
  private mediaStream: MediaStream | null = null;
  private readonly previewCanvases = new Set<HTMLCanvasElement>();
  private showVideo = false;
  private rafId: number | null = null;
  private disposed = false;
  private initPromise: Promise<void> | null = null;

  private mode: TrackingMode = 'mouse';
  private calibration: CalibrationConfig = {
    ...DEFAULT_CALIBRATION,
    neutralOffset: { ...DEFAULT_CALIBRATION.neutralOffset },
    neutralIrisOffset: { ...DEFAULT_CALIBRATION.neutralIrisOffset },
  };
  private onCalibrationChange?: (cal: CalibrationConfig) => void;

  private readonly eyeFilter = new OneEuroFilter3D({ minCutoff: 1.15, beta: 0.08, dCutoff: 1.0 });
  private readonly gazeFilter = new SaccadeAwareGazeFilter2D({ minCutoff: 0.55, beta: 2.2, dCutoff: 2.2 });
  private readonly irisFilter = new SaccadeAwareGazeFilter2D({ minCutoff: 0.6, beta: 2.2, dCutoff: 2.2 });
  private readonly opticalRefiner = new OpticalIrisRefiner();
  private readonly mouseTargetEye: Vec3 = { x: 0, y: 0, z: getNeutralEyeZ(DEFAULT_CALIBRATION.screenPresetId) };
  private readonly mouseTargetGaze: Vec2 = { x: 0, y: 0 };
  private lastRawGaze: Vec2 = { x: 0, y: 0 };
  private lastRawIrisGaze: Vec2 = { x: 0, y: 0 };
  private lastGazeFeatures: GazeFeatureVector = {
    irisX: 0,
    irisY: 0,
    bsX: 0,
    bsY: 0,
    lidY: 0,
    apertureY: 0,
    yaw: 0,
    pitch: 0,
  };
  private lastRefinedIris: { right: Vec2 | null; left: Vec2 | null; confidence: number } = {
    right: null,
    left: null,
    confidence: 0,
  };
  private lastVideoTime = -1;
  private filterMediaTsSec = 0;
  private lastVideoTimestamp = -1;
  private lastFrameMs = performance.now();
  private trackingFrames = 0;
  private trackingFpsTimer = performance.now();
  private renderFrames = 0;
  private renderFpsTimer = performance.now();
  private lastLandmarks: LandmarkLike[] | null = null;
  private pointerListenerAttached = false;

  start(): void {
    this.disposed = false;
    this.attachPointerListeners();
    if (this.rafId === null) {
      this.lastFrameMs = performance.now();
      this.rafId = requestAnimationFrame(this.tick);
    }
  }

  setCalibrationChangeListener(fn: (cal: CalibrationConfig) => void): void {
    this.onCalibrationChange = fn;
  }

  setCalibration(cal: CalibrationConfig): void {
    const prevPreset = this.calibration.screenPresetId;
    const prevCalibratedAt = this.calibration.gazeCalibration?.calibratedAt;
    const nextCalibratedAt = cal.gazeCalibration?.calibratedAt;
    const mf = cal.gazeCalibration?.multiFeature;
    this.calibration = {
      ...cal,
      neutralOffset: { ...cal.neutralOffset },
      neutralIrisOffset: { ...(cal.neutralIrisOffset ?? { x: 0, y: 0 }) },
      gazeCalibration: cal.gazeCalibration
        ? {
            ...cal.gazeCalibration,
            ...(mf
              ? {
                  multiFeature: {
                    ...mf,
                    ...(mf.version !== undefined ? { version: mf.version } : {}),
                    ...(mf.nonlinearMode !== undefined ? { nonlinearMode: mf.nonlinearMode } : {}),
                    ...(mf.featureDimsX !== undefined ? { featureDimsX: mf.featureDimsX } : {}),
                    ...(mf.featureDimsY !== undefined ? { featureDimsY: mf.featureDimsY } : {}),
                    weightsX: [...mf.weightsX],
                    meansX: [...mf.meansX],
                    scalesX: [...mf.scalesX],
                    weightsY: [...mf.weightsY],
                    meansY: [...mf.meansY],
                    scalesY: [...mf.scalesY],
                  },
                }
              : {}),
          }
        : null,
      irisCalibration: cal.irisCalibration ? { ...cal.irisCalibration } : null,
    };
    if (nextCalibratedAt !== prevCalibratedAt) {
      this.gazeFilter.reset();
      this.irisFilter.reset();
    }
    if (prevPreset !== cal.screenPresetId && this.mode !== 'camera') {
      const neutralZ = getNeutralEyeZ(cal.screenPresetId);
      this.mouseTargetEye.z = neutralZ;
      trackingBus.current.eye.z = neutralZ;
      trackingBus.current.effectiveEye.z = neutralZ;
      trackingBus.current.rawEye.z = neutralZ;
    }
  }

  getCalibration(): CalibrationConfig {
    return this.calibration;
  }

  attachPreviewCanvas(canvas: HTMLCanvasElement | null): void {
    if (!canvas) return;
    this.previewCanvases.add(canvas);
    this.drawPreviewToCanvas(canvas, this.lastLandmarks);
  }

  detachPreviewCanvas(canvas: HTMLCanvasElement | null): void {
    if (!canvas) return;
    this.previewCanvases.delete(canvas);
  }

  setShowVideo(show: boolean): void {
    this.showVideo = show;
    this.drawPreview(this.lastLandmarks);
  }

  recenter(): void {
    const neutralZ = getNeutralEyeZ(this.calibration.screenPresetId);
    const nowSec = performance.now() / 1000;
    if (this.mode === 'camera' && trackingBus.current.faceDetected) {
      const raw = trackingBus.current.rawEye;
      const hasCalibration = Boolean(
        this.calibration.gazeCalibration || this.calibration.irisCalibration
      );
      this.calibration = {
        ...this.calibration,
        neutralOffset: {
          x: raw.x,
          y: raw.y,
          z: raw.z - neutralZ,
        },
        ...(hasCalibration
          ? {}
          : {
              neutralIrisOffset: {
                x: this.lastRawIrisGaze.x,
                y: this.lastRawIrisGaze.y,
              },
            }),
      };
      this.eyeFilter.reset({ x: 0, y: 0, z: neutralZ }, nowSec);
      trackingBus.current.eye = { x: 0, y: 0, z: neutralZ };
      trackingBus.current.effectiveEye = { x: 0, y: 0, z: neutralZ };
      if (!hasCalibration) {
        this.irisFilter.reset({ x: 0, y: 0 }, nowSec);
        this.gazeFilter.reset({ x: 0, y: 0 }, nowSec);
        trackingBus.current.irisGaze = { x: 0, y: 0 };
        trackingBus.current.gaze = { x: 0, y: 0 };
      }
      this.onCalibrationChange?.(this.calibration);
    } else {
      this.mouseTargetEye.x = 0;
      this.mouseTargetEye.y = 0;
      this.mouseTargetEye.z = neutralZ;
      this.mouseTargetGaze.x = 0;
      this.mouseTargetGaze.y = 0;
      trackingBus.current.eye = { x: 0, y: 0, z: neutralZ };
      trackingBus.current.effectiveEye = { x: 0, y: 0, z: neutralZ };
      trackingBus.current.irisGaze = { x: 0, y: 0 };
      trackingBus.current.rawIrisGaze = { x: 0, y: 0 };
      trackingBus.current.gaze = { x: 0, y: 0 };
      this.eyeFilter.reset({ x: 0, y: 0, z: neutralZ }, nowSec);
      this.irisFilter.reset({ x: 0, y: 0 }, nowSec);
      this.gazeFilter.reset({ x: 0, y: 0 }, nowSec);
    }
    trackingBus.emitFrame(true);
  }

  async setMode(nextMode: TrackingMode): Promise<void> {
    if (this.mode === nextMode) {
      if (nextMode === 'camera' && trackingBus.current.status === 'idle') {
        await this.startCamera();
      }
      return;
    }

    this.mode = nextMode;
    trackingBus.current.mode = nextMode;
    this.eyeFilter.reset();
    this.gazeFilter.reset();
    this.irisFilter.reset();

    if (nextMode === 'camera') {
      await this.startCamera();
    } else {
      this.stopCameraStream();
      trackingBus.current.faceDetected = false;
      trackingBus.current.isBlinking = false;
      trackingBus.current.trackingFps = 0;
      trackingBus.current.status = 'idle';
      trackingBus.current.statusMessage =
        nextMode === 'demo'
          ? 'Demo orbit active — autonomous off-axis head motion'
          : 'Mouse parallax active — move pointer to explore depth';
      this.lastLandmarks = null;
      this.drawPreview(null);
      trackingBus.emitFrame(true);
    }
  }

  private async hasLocalMediaPipeAssets(): Promise<boolean> {
    try {
      const [wasmRes, modelRes] = await Promise.all([
        fetch(`${LOCAL_WASM_PATH}/vision_wasm_internal.js`, { method: 'HEAD', cache: 'no-cache' }),
        fetch(LOCAL_MODEL_PATH, { method: 'HEAD', cache: 'no-cache' }),
      ]);
      return wasmRes.ok && modelRes.ok;
    } catch {
      return false;
    }
  }

  private async ensureLandmarker(): Promise<boolean> {
    if (this.landmarker) return true;
    if (this.initPromise) {
      await this.initPromise;
      return this.landmarker !== null;
    }

    this.initPromise = (async () => {
      const localAvailable = await this.hasLocalMediaPipeAssets();
      const attempts: Array<{ wasm: string; model: string; source: 'local' | 'cdn' }> = localAvailable
        ? [
            { wasm: LOCAL_WASM_PATH, model: LOCAL_MODEL_PATH, source: 'local' },
            { wasm: CDN_WASM_PATH, model: CDN_MODEL_PATH, source: 'cdn' },
          ]
        : [{ wasm: CDN_WASM_PATH, model: CDN_MODEL_PATH, source: 'cdn' }];

      for (const attempt of attempts) {
        try {
          const vision = await FilesetResolver.forVisionTasks(attempt.wasm);
          for (const delegate of ['GPU', 'CPU'] as const) {
            try {
              const instance = await FaceLandmarker.createFromOptions(vision, {
                baseOptions: {
                  modelAssetPath: attempt.model,
                  delegate,
                },
                runningMode: 'VIDEO',
                numFaces: 1,
                minFaceDetectionConfidence: 0.5,
                minFacePresenceConfidence: 0.5,
                minTrackingConfidence: 0.5,
                outputFaceBlendshapes: true,
                outputFacialTransformationMatrixes: true,
              });
              this.landmarker = instance;
              trackingBus.current.delegate = delegate;
              trackingBus.current.modelSource = attempt.source;
              return;
            } catch (delegateErr) {
              console.warn(`[FaceTracker] Failed delegate=${delegate} from ${attempt.source}:`, delegateErr);
            }
          }
        } catch (err) {
          console.warn(`[FaceTracker] Failed loading MediaPipe from ${attempt.source}:`, err);
        }
      }
      throw new Error('Could not initialize MediaPipe FaceLandmarker from local assets or CDN.');
    })();

    try {
      await this.initPromise;
    } finally {
      this.initPromise = null;
    }
    return this.landmarker !== null;
  }

  private async startCamera(): Promise<void> {
    if (this.disposed) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      trackingBus.current.status = 'no-camera';
      trackingBus.current.statusMessage = 'Camera API unavailable — falling back to Touch Parallax';
      this.mode = 'mouse';
      trackingBus.current.mode = 'mouse';
      trackingBus.emitFrame(true);
      return;
    }

    trackingBus.current.status = 'initializing';
    trackingBus.current.statusMessage = 'Loading face & iris tracker…';
    trackingBus.emitFrame(true);
    this.lastVideoTime = -1;

    try {
      const isPortrait = window.innerHeight > window.innerWidth;
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: isPortrait ? 720 : 1280 },
          height: { ideal: isPortrait ? 1280 : 720 },
          frameRate: { ideal: 30 },
          facingMode: 'user',
        },
        audio: false,
      });

      if (this.disposed || this.mode !== 'camera') {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      this.mediaStream = stream;
      if (!this.videoEl) {
        const video = document.createElement('video');
        video.playsInline = true;
        video.muted = true;
        video.autoplay = true;
        video.setAttribute('playsinline', 'true');
        video.setAttribute('muted', 'true');
        video.setAttribute('autoplay', 'true');
        this.videoEl = video;
      }
      this.videoEl.srcObject = stream;
      await this.videoEl.play();

      const ok = await this.ensureLandmarker();
      if (!ok || this.disposed || this.mode !== 'camera') {
        return;
      }

      trackingBus.current.status = 'active';
      trackingBus.current.statusMessage = `Tracking active (${trackingBus.current.delegate} · ${trackingBus.current.modelSource})`;
      trackingBus.emitFrame(true);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Camera permission denied';
      console.warn('[FaceTracker] Camera start failed:', message);
      this.stopCameraStream();
      trackingBus.current.status = 'no-camera';
      trackingBus.current.statusMessage = `Camera unavailable (${message}) — using Touch Parallax`;
      this.mode = 'mouse';
      trackingBus.current.mode = 'mouse';
      trackingBus.emitFrame(true);
    }
  }

  private stopCameraStream(): void {
    this.lastVideoTime = -1;
    this.filterMediaTsSec = 0;
    this.lastRefinedIris = { right: null, left: null, confidence: 0 };
    trackingBus.current.opticalIrisConfidence = 0;
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((track) => track.stop());
      this.mediaStream = null;
    }
    if (this.videoEl) {
      this.videoEl.srcObject = null;
    }
  }

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.mode !== 'mouse') return;
    if (e.pointerType === 'touch') {
      const target = e.target as HTMLElement | null;
      if (target && target.closest('input, textarea, .window-body, .modal-panel, button')) {
        return;
      }
    }
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const screen = computePhysicalScreenMetrics(w, h, this.calibration.screenPresetId);
    const neutralZ = getNeutralEyeZ(this.calibration.screenPresetId);
    const nx = (e.clientX / w - 0.5) * 2; // [-1, 1]
    const ny = (e.clientY / h - 0.5) * 2; // [-1, 1] (+down)
    const sens = clamp(this.calibration.depthSensitivity, 0.3, 2.2);
    this.mouseTargetEye.x = nx * screen.screenW * 0.34 * sens;
    this.mouseTargetEye.y = -ny * screen.screenH * 0.3 * sens;
    this.mouseTargetEye.z = clamp(neutralZ - Math.abs(nx) * (neutralZ * 0.05), MIN_EYE_Z, MAX_EYE_Z);
    this.mouseTargetGaze.x = clamp(nx, -1, 1);
    this.mouseTargetGaze.y = clamp(ny, -1, 1);
  };

  private handlePointerLeave = (): void => {
    if (this.mode !== 'mouse') return;
    const neutralZ = getNeutralEyeZ(this.calibration.screenPresetId);
    this.mouseTargetEye.x = 0;
    this.mouseTargetEye.y = 0;
    this.mouseTargetEye.z = neutralZ;
    this.mouseTargetGaze.x = 0;
    this.mouseTargetGaze.y = 0;
  };

  private attachPointerListeners(): void {
    if (this.pointerListenerAttached) return;
    this.pointerListenerAttached = true;
    window.addEventListener('pointermove', this.handlePointerMove, { passive: true });
    window.addEventListener('pointerleave', this.handlePointerLeave, { passive: true });
  }

  private detachPointerListeners(): void {
    if (!this.pointerListenerAttached) return;
    this.pointerListenerAttached = false;
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerleave', this.handlePointerLeave);
  }

  private tick = (nowMs: number): void => {
    if (this.disposed) return;

    const dtSec = clamp((nowMs - this.lastFrameMs) / 1000, 0.001, 0.1);
    this.lastFrameMs = nowMs;

    this.renderFrames += 1;
    if (nowMs - this.renderFpsTimer >= 600) {
      trackingBus.current.renderFps = Math.round((this.renderFrames * 1000) / (nowMs - this.renderFpsTimer));
      this.renderFrames = 0;
      this.renderFpsTimer = nowMs;
    }

    if (this.mode === 'camera') {
      this.stepCamera(nowMs);
      if (trackingBus.current.faceDetected) {
        const screen = computePhysicalScreenMetrics(
          Math.max(1, window.innerWidth),
          Math.max(1, window.innerHeight),
          this.calibration.screenPresetId
        );
        const strength = clamp(this.calibration.irisParallaxStrength ?? 0.55, 0, 1);
        const eye = trackingBus.current.eye;
        const look = this.calibration.gazeCalibration?.multiFeature
          ? trackingBus.current.gaze
          : this.calibration.irisCalibration
            ? trackingBus.current.irisGaze
            : this.calibration.gazeCalibration
              ? trackingBus.current.gaze
              : trackingBus.current.irisGaze;
        const maxX = screen.screenW * 0.42;
        const maxY = screen.screenH * 0.36;
        trackingBus.current.effectiveEye = {
          x: clamp(eye.x + look.x * screen.screenW * 0.28 * strength, -maxX, maxX),
          y: clamp(eye.y - look.y * screen.screenH * 0.22 * strength, -maxY, maxY),
          z: eye.z,
        };
      } else {
        trackingBus.current.effectiveEye = { ...trackingBus.current.eye };
      }
    } else if (this.mode === 'demo') {
      this.stepDemo(nowMs);
      trackingBus.current.effectiveEye = { ...trackingBus.current.eye };
      trackingBus.current.irisGaze = { ...trackingBus.current.gaze };
      trackingBus.current.rawIrisGaze = { ...trackingBus.current.gaze };
    } else {
      this.stepMouse(dtSec, nowMs);
      trackingBus.current.effectiveEye = { ...trackingBus.current.eye };
      trackingBus.current.irisGaze = { ...trackingBus.current.gaze };
      trackingBus.current.rawIrisGaze = { ...trackingBus.current.gaze };
    }

    trackingBus.current.gazeScreenPx.x =
      (trackingBus.current.gaze.x * 0.5 + 0.5) * Math.max(1, window.innerWidth);
    trackingBus.current.gazeScreenPx.y =
      (trackingBus.current.gaze.y * 0.5 + 0.5) * Math.max(1, window.innerHeight);
    trackingBus.current.timestampMs = nowMs;

    trackingBus.emitFrame(false);
    this.rafId = requestAnimationFrame(this.tick);
  };

  private stepCamera(nowMs: number): void {
    const video = this.videoEl;
    const landmarker = this.landmarker;
    if (!video || !landmarker || video.readyState < 2 || video.videoWidth === 0) {
      return;
    }

    // Only run inference and bump cameraFrameSeq when a brand new video frame arrives
    if (video.currentTime === this.lastVideoTime) {
      return;
    }
    const prevVideoTime = this.lastVideoTime;
    this.lastVideoTime = video.currentTime;

    const safeTs = nowMs > this.lastVideoTimestamp ? nowMs : this.lastVideoTimestamp + 1;
    this.lastVideoTimestamp = safeTs;

    if (prevVideoTime >= 0 && video.currentTime > prevVideoTime) {
      this.filterMediaTsSec += clamp(video.currentTime - prevVideoTime, 1 / 120, 0.1);
    } else {
      this.filterMediaTsSec = safeTs / 1000;
    }

    let result;
    try {
      result = landmarker.detectForVideo(video, safeTs);
    } catch (err) {
      console.warn('[FaceTracker] detectForVideo error:', err);
      return;
    }

    this.trackingFrames += 1;
    if (nowMs - this.trackingFpsTimer >= 600) {
      trackingBus.current.trackingFps = Math.round((this.trackingFrames * 1000) / (nowMs - this.trackingFpsTimer));
      this.trackingFrames = 0;
      this.trackingFpsTimer = nowMs;
    }

    const landmarks = result.faceLandmarks?.[0];
    if (!landmarks || landmarks.length < 468) {
      trackingBus.current.faceDetected = false;
      trackingBus.current.opticalIrisConfidence = 0;
      this.lastRefinedIris = { right: null, left: null, confidence: 0 };
      this.lastLandmarks = null;
      this.drawPreview(null);
      return;
    }

    const blendshapes = result.faceBlendshapes?.[0]?.categories;
    let blinkL = 0;
    let blinkR = 0;
    if (blendshapes) {
      for (let i = 0; i < blendshapes.length; i += 1) {
        if (blendshapes[i].categoryName === 'eyeBlinkLeft') blinkL = blendshapes[i].score;
        else if (blendshapes[i].categoryName === 'eyeBlinkRight') blinkR = blendshapes[i].score;
      }
    }

    const opticalIris = this.opticalRefiner.refine(video, landmarks, blinkL, blinkR);

    this.lastLandmarks = landmarks;
    const estimate = estimateHeadAndGaze(
      landmarks,
      video.videoWidth,
      video.videoHeight,
      this.calibration,
      {
        transformationMatrix: result.facialTransformationMatrixes?.[0],
        blendshapes,
        previousGaze: this.lastRawGaze,
        previousIrisGaze: this.lastRawIrisGaze,
        previousFeatures: this.lastGazeFeatures,
        opticalIris,
      }
    );

    if (!estimate) {
      trackingBus.current.faceDetected = false;
      trackingBus.current.opticalIrisConfidence = 0;
      return;
    }

    const tsSec = this.filterMediaTsSec;
    const smoothEye = this.eyeFilter.filter(estimate.eye, safeTs / 1000);
    const smoothIris = this.irisFilter.filter(estimate.irisGaze, tsSec);
    const smoothGaze = this.gazeFilter.filter(estimate.gaze, tsSec);

    if (!estimate.isBlinking) {
      this.lastRawGaze = estimate.rawGaze;
      this.lastRawIrisGaze = estimate.rawIrisGaze;
      this.lastGazeFeatures = estimate.gazeFeatures;
    }

    this.lastRefinedIris = {
      right: estimate.refinedIrisR ?? null,
      left: estimate.refinedIrisL ?? null,
      confidence: estimate.opticalConfidence,
    };

    trackingBus.current.faceDetected = true;
    trackingBus.current.opticalIrisConfidence = estimate.opticalConfidence;
    trackingBus.current.cameraFrameSeq += 1;
    trackingBus.current.rawEye = estimate.rawEye;
    trackingBus.current.eye = {
      x: smoothEye.x,
      y: smoothEye.y,
      z: clamp(smoothEye.z, MIN_EYE_Z, MAX_EYE_Z),
    };
    trackingBus.current.irisGaze = smoothIris;
    trackingBus.current.rawIrisGaze = estimate.rawIrisGaze;
    trackingBus.current.rawGaze = estimate.rawGaze;
    trackingBus.current.gazeFeatures = estimate.gazeFeatures;
    trackingBus.current.gaze = smoothGaze;
    trackingBus.current.yaw = estimate.yaw;
    trackingBus.current.pitch = estimate.pitch;
    trackingBus.current.roll = estimate.roll;
    trackingBus.current.isBlinking = estimate.isBlinking;
    trackingBus.current.blinkLeft = estimate.blinkLeft;
    trackingBus.current.blinkRight = estimate.blinkRight;

    this.drawPreview(landmarks);
  }

  private stepMouse(dtSec: number, nowMs: number): void {
    const k = 1 - Math.exp(-dtSec * 8.5);
    const eye = trackingBus.current.eye;
    eye.x += (this.mouseTargetEye.x - eye.x) * k;
    eye.y += (this.mouseTargetEye.y - eye.y) * k;
    eye.z += (this.mouseTargetEye.z - eye.z) * k;
    trackingBus.current.rawEye = { ...eye };

    const g = trackingBus.current.gaze;
    g.x += (this.mouseTargetGaze.x - g.x) * k;
    g.y += (this.mouseTargetGaze.y - g.y) * k;
    trackingBus.current.rawGaze = { ...g };
    trackingBus.current.yaw = g.x * 0.28;
    trackingBus.current.pitch = -g.y * 0.22;
    trackingBus.current.roll = 0;

    if (this.previewCanvases.size > 0) {
      this.drawSyntheticPreview(nowMs);
    }
  }

  private stepDemo(nowMs: number): void {
    const t = nowMs / 1000;
    const screen = computePhysicalScreenMetrics(
      Math.max(1, window.innerWidth),
      Math.max(1, window.innerHeight),
      this.calibration.screenPresetId
    );
    const neutralZ = getNeutralEyeZ(this.calibration.screenPresetId);
    const sens = clamp(this.calibration.depthSensitivity, 0.3, 2.2);
    const x = Math.sin(t * 0.65) * screen.screenW * 0.3 * sens;
    const y = Math.sin(t * 1.3) * screen.screenH * 0.22 * sens;
    const z = neutralZ + Math.cos(t * 0.45) * (neutralZ * 0.14) * sens;

    trackingBus.current.eye = { x, y, z: clamp(z, MIN_EYE_Z, MAX_EYE_Z) };
    trackingBus.current.rawEye = { ...trackingBus.current.eye };

    const gx = Math.sin(t * 0.5) * 0.68;
    const gy = Math.cos(t * 0.37) * 0.42;
    trackingBus.current.gaze = { x: gx, y: gy };
    trackingBus.current.rawGaze = { x: gx, y: gy };
    trackingBus.current.yaw = (x / Math.max(0.05, screen.screenW * 0.3)) * 0.25;
    trackingBus.current.pitch = -(y / Math.max(0.05, screen.screenH * 0.22)) * 0.18;
    trackingBus.current.roll = Math.sin(t * 0.4) * 0.04;
    trackingBus.current.faceDetected = true;

    if (this.previewCanvases.size > 0) {
      this.drawSyntheticPreview(nowMs);
    }
  }

  private drawSyntheticPreviewToCanvas(canvas: HTMLCanvasElement, nowMs: number): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const palette = getPreviewThemeColors();
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Subtle holographic optical scanner surface
    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, 0, w, h);

    // Faint scanner grid lines
    ctx.strokeStyle = `rgba(${palette.accentRgb}, 0.08)`;
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i += 1) {
      const gx = (w / 4) * i;
      const gy = (h / 4) * i;
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, h);
      ctx.moveTo(0, gy);
      ctx.lineTo(w, gy);
      ctx.stroke();
    }

    const screen = computePhysicalScreenMetrics(
      Math.max(1, window.innerWidth),
      Math.max(1, window.innerHeight),
      this.calibration.screenPresetId
    );
    const neutralZ = getNeutralEyeZ(this.calibration.screenPresetId);
    const eye = trackingBus.current.eye;
    const gaze = trackingBus.current.gaze;
    const cx = w * 0.5 + (eye.x / Math.max(0.04, screen.screenW * 0.45)) * (w * 0.25);
    const cy = h * 0.5 - (eye.y / Math.max(0.04, screen.screenH * 0.45)) * (h * 0.25);
    const scale = clamp(neutralZ / Math.max(0.15, eye.z), 0.7, 1.35);

    // Minimalist wireframe head ellipse
    ctx.strokeStyle = `rgba(${palette.textRgb}, 0.28)`;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 34 * scale, 45 * scale, trackingBus.current.roll, 0, Math.PI * 2);
    ctx.stroke();

    // Crosshair reference lines
    ctx.strokeStyle = `rgba(${palette.accentRgb}, 0.24)`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(w * 0.5, 12);
    ctx.lineTo(w * 0.5, h - 12);
    ctx.moveTo(16, h * 0.5);
    ctx.lineTo(w - 16, h * 0.5);
    ctx.stroke();

    // Two stylized eye sockets + iris dots tracking gaze
    const eyeSep = 15 * scale;
    const eyeY = cy - 6 * scale;
    for (const sign of [-1, 1]) {
      const ex = cx + sign * eyeSep;
      ctx.strokeStyle = `rgba(${palette.textRgb}, 0.56)`;
      ctx.beginPath();
      ctx.ellipse(ex, eyeY, 8 * scale, 4.5 * scale, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = palette.accent;
      ctx.beginPath();
      ctx.arc(ex + gaze.x * 3.5 * scale, eyeY + gaze.y * 1.8 * scale, 2.3 * scale, 0, Math.PI * 2);
      ctx.fill();
    }

    // Subtle gaze vector ray
    ctx.strokeStyle = `rgba(${palette.accentRgb}, 0.72)`;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(cx, eyeY);
    ctx.lineTo(cx + gaze.x * 58, eyeY + gaze.y * 38);
    ctx.stroke();

    // Mode tag
    ctx.fillStyle = `rgba(${palette.textRgb}, 0.68)`;
    ctx.font = '500 9.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    const isNarrow = window.innerWidth < 820;
    const label =
      this.mode === 'demo'
        ? `DEMO ORBIT${Math.sin(nowMs / 500) * 0.5 + 0.5 > 0.2 ? ' ●' : ' ○'}`
        : isNarrow
          ? 'TOUCH'
          : 'MOUSE';
    ctx.fillText(label, w * 0.5, h - 10);
    ctx.textAlign = 'left';
  }

  private drawSyntheticPreview(nowMs: number): void {
    for (const canvas of this.previewCanvases) {
      this.drawSyntheticPreviewToCanvas(canvas, nowMs);
    }
  }

  private drawPreviewToCanvas(canvas: HTMLCanvasElement, landmarks: LandmarkLike[] | null): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    if (this.mode !== 'camera') {
      this.drawSyntheticPreviewToCanvas(canvas, performance.now());
      return;
    }

    const palette = getPreviewThemeColors();
    const video = this.videoEl;
    const hasVideo = Boolean(video && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0);
    const srcW = hasVideo && video ? video.videoWidth : w;
    const srcH = hasVideo && video ? video.videoHeight : h;
    const srcAspect = srcW / Math.max(1, srcH);
    const dstAspect = w / Math.max(1, h);

    // Aspect-preserving cover crop so portrait phone cameras never stretch face/eyes
    let drawW = w;
    let drawH = h;
    let offsetX = 0;
    let offsetY = 0;
    if (srcAspect > dstAspect) {
      drawH = h;
      drawW = h * srcAspect;
      offsetX = (w - drawW) * 0.5;
    } else {
      drawW = w;
      drawH = w / srcAspect;
      offsetY = (h - drawH) * 0.5;
    }

    if (this.showVideo && hasVideo && video) {
      ctx.save();
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(video, offsetX, offsetY, drawW, drawH);
      ctx.restore();
      ctx.fillStyle = 'rgba(4, 12, 20, 0.28)';
      ctx.fillRect(0, 0, w, h);
    } else {
      ctx.fillStyle = palette.bg;
      ctx.fillRect(0, 0, w, h);
    }

    const drawIrisGauges = () => {
      const iris = trackingBus.current.irisGaze;
      const gy = h - 19;
      const rx = 18;
      const ry = 10;

      // Subtle translucent strip for legibility over live video
      ctx.fillStyle = palette.stripBg;
      ctx.fillRect(0, h - 36, w, 36);

      for (const cx of [29, w - 29]) {
        ctx.strokeStyle = `rgba(${palette.textRgb}, 0.48)`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.ellipse(cx, gy, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();

        // Crosshair axes
        ctx.strokeStyle = `rgba(${palette.accentRgb}, 0.34)`;
        ctx.beginPath();
        ctx.moveTo(cx - rx + 3, gy);
        ctx.lineTo(cx + rx - 3, gy);
        ctx.moveTo(cx, gy - ry + 2);
        ctx.lineTo(cx, gy + ry - 2);
        ctx.stroke();

        // Isolated iris pupil indicator
        const px = cx + clamp(iris.x, -1, 1) * 11;
        const py = gy + clamp(iris.y, -1, 1) * 5.8;
        ctx.strokeStyle = palette.accent;
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.arc(px, py, 3.6, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = palette.secondary;
        ctx.beginPath();
        ctx.arc(px, py, 1.4, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = `rgba(${palette.textRgb}, 0.68)`;
      ctx.font = '500 8.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('IRIS', w * 0.5, gy - 2);
      ctx.fillStyle = palette.accent;
      ctx.fillText(`${iris.x >= 0 ? '+' : ''}${iris.x.toFixed(1)} ${iris.y >= 0 ? '+' : ''}${iris.y.toFixed(1)}`, w * 0.5, gy + 8);
      ctx.textAlign = 'left';
    };

    if (!landmarks || landmarks.length < 468) {
      ctx.fillStyle = `rgba(${palette.textRgb}, 0.62)`;
      ctx.font = '500 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('AWAITING FACE', w * 0.5, h * 0.44);
      ctx.textAlign = 'left';
      drawIrisGauges();
      return;
    }

    const toPx = (pt: Vec2) => ({
      x: offsetX + (1 - pt.x) * drawW,
      y: offsetY + pt.y * drawH,
    });

    const drawPath = (indices: number[], stroke: string, lineWidth = 1.2) => {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.beginPath();
      indices.forEach((idx, i) => {
        const pt = landmarks[idx];
        if (!pt) return;
        const p = toPx(pt);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.stroke();
    };

    drawPath(FACE_OVAL_INDICES, `rgba(${palette.accentRgb}, 0.36)`, 1.05);
    drawPath(RIGHT_EYE_INDICES, `rgba(${palette.textRgb}, 0.78)`, 1.2);
    drawPath(LEFT_EYE_INDICES, `rgba(${palette.textRgb}, 0.78)`, 1.2);

    const irisR = this.lastRefinedIris.right ?? landmarks[468];
    const irisL = this.lastRefinedIris.left ?? landmarks[473];
    const hasOpticalLock = this.lastRefinedIris.confidence > 0.35;
    for (const iris of [irisR, irisL]) {
      if (!iris) continue;
      const p = toPx(iris);
      if (hasOpticalLock) {
        ctx.save();
        ctx.strokeStyle = palette.secondary;
        ctx.lineWidth = 0.9;
        ctx.setLineDash([2.2, 2.2]);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 7.2, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      ctx.strokeStyle = palette.accent;
      ctx.lineWidth = 1.45;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4.6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = palette.secondary;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }

    if (irisR && irisL) {
      const pR = toPx(irisR);
      const pL = toPx(irisL);
      const midX = (pR.x + pL.x) * 0.5;
      const midY = (pR.y + pL.y) * 0.5;
      ctx.strokeStyle = `rgba(${palette.accentRgb}, 0.85)`;
      ctx.lineWidth = 1.35;
      ctx.beginPath();
      ctx.moveTo(midX, midY);
      ctx.lineTo(
        midX + trackingBus.current.gaze.x * 46,
        midY + trackingBus.current.gaze.y * 30
      );
      ctx.stroke();
    }

    drawIrisGauges();
  }

  private drawPreview(landmarks: LandmarkLike[] | null): void {
    for (const canvas of this.previewCanvases) {
      this.drawPreviewToCanvas(canvas, landmarks);
    }
  }

  dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.detachPointerListeners();
    this.stopCameraStream();
    this.opticalRefiner.dispose();
    if (this.landmarker) {
      try {
        this.landmarker.close();
      } catch {
        // Ignore teardown errors
      }
      this.landmarker = null;
    }
  }
}
