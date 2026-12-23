import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, CheckCircle2, Crosshair, RotateCcw } from 'lucide-react';
import { getNeutralEyeZ } from '../math/offAxisProjection';
import { useDesktop } from '../state/desktopStore';
import {
  computeTrimmedMeanVec2,
  computeTrimmedMeanVec3,
  fitGazeCalibration,
  type GazeCalibrationSample,
} from '../tracking/headPoseEstimator';
import { trackingBus } from '../tracking/trackingBus';
import type { TrackingState, Vec2, Vec3 } from '../types/spatial';

type WizardPhase = 'intro' | 'calibrating' | 'verify';

interface CalibrationPoint {
  id: string;
  label: string;
  normX: number;
  normY: number;
}

const CALIBRATION_POINTS: CalibrationPoint[] = [
  { id: 'center', label: 'Center', normX: 0, normY: 0 },
  { id: 'tl', label: 'Top Left', normX: -0.8, normY: -0.78 },
  { id: 'tc', label: 'Top Center', normX: 0, normY: -0.78 },
  { id: 'tr', label: 'Top Right', normX: 0.8, normY: -0.78 },
  { id: 'mr', label: 'Middle Right', normX: 0.8, normY: 0 },
  { id: 'br', label: 'Bottom Right', normX: 0.8, normY: 0.78 },
  { id: 'bc', label: 'Bottom Center', normX: 0, normY: 0.78 },
  { id: 'bl', label: 'Bottom Left', normX: -0.8, normY: 0.78 },
  { id: 'ml', label: 'Middle Left', normX: -0.8, normY: 0 },
];

const VERIFY_MARKERS: CalibrationPoint[] = [
  { id: 'v-tl', label: 'Top Left', normX: -0.75, normY: -0.72 },
  { id: 'v-tr', label: 'Top Right', normX: 0.75, normY: -0.72 },
  { id: 'v-bl', label: 'Bottom Left', normX: -0.75, normY: 0.72 },
  { id: 'v-br', label: 'Bottom Right', normX: 0.75, normY: 0.72 },
  { id: 'v-c', label: 'Center', normX: 0, normY: 0 },
];

const RING_RADIUS = 21;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const SETTLE_MS = 500;
const MIN_CAPTURE_MS = 550;
const TARGET_SAMPLES = 12;
const MANUAL_MIN_SAMPLES = 5;
const MANUAL_MIN_MS = 200;

interface CapturedPoint {
  gaze: Vec2;
  iris: Vec2;
  eye: Vec3;
}

export function EyeCalibrationWizard() {
  const {
    gazeWizardOpen,
    dismissGazeWizard,
    trackingMode,
    setTrackingMode,
    tracker,
    calibration,
    updateCalibration,
    setShowGazeReticle,
    notify,
  } = useDesktop();

  const [phase, setPhase] = useState<WizardPhase>('intro');
  const [stepIndex, setStepIndex] = useState(0);
  const [pendingAutoStart, setPendingAutoStart] = useState(false);
  const [cameraAttempted, setCameraAttempted] = useState(false);
  const [fitError, setFitError] = useState<string | null>(null);
  const [verifyResidual, setVerifyResidual] = useState<number>(0);
  const [pauseReason, setPauseReason] = useState<'ok' | 'no-face' | 'blink'>('ok');
  const [telemetry, setTelemetry] = useState<TrackingState>(() => trackingBus.snapshot());

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const progressRingRef = useRef<SVGCircleElement | null>(null);
  const verifyReticleRef = useRef<HTMLDivElement | null>(null);
  const verifyMarkerRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const verifyHitsRef = useRef<Set<string>>(new Set());
  const collectedRef = useRef<CapturedPoint[]>([]);
  const manualAdvanceRef = useRef<() => void>(() => {});

  // Reset wizard state cleanly whenever opened
  useEffect(() => {
    if (!gazeWizardOpen) return;
    setPhase('intro');
    setStepIndex(0);
    setPendingAutoStart(false);
    setCameraAttempted(false);
    setFitError(null);
    setPauseReason('ok');
    collectedRef.current = [];
    verifyHitsRef.current = new Set();
  }, [gazeWizardOpen]);

  // Subscribe to telemetry while wizard is open
  useEffect(() => {
    if (!gazeWizardOpen) return;
    return trackingBus.subscribeTelemetry((snap) => setTelemetry(snap));
  }, [gazeWizardOpen]);

  // Attach/detach live preview canvas on intro screen when in camera mode
  useEffect(() => {
    if (!gazeWizardOpen || phase !== 'intro' || trackingMode !== 'camera') return;
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    tracker.attachPreviewCanvas(canvas);
    return () => {
      tracker.detachPreviewCanvas(canvas);
    };
  }, [gazeWizardOpen, phase, trackingMode, tracker]);

  const startCalibrationRun = useCallback(() => {
    setFitError(null);
    setPendingAutoStart(false);
    setPauseReason('ok');
    collectedRef.current = [];
    setStepIndex(0);
    setPhase('calibrating');
  }, []);

  // Auto-advance from intro once user clicks Enable Camera & face is locked
  useEffect(() => {
    if (!gazeWizardOpen || phase !== 'intro' || !pendingAutoStart) return;
    if (telemetry.status === 'no-camera' || telemetry.status === 'error') {
      setPendingAutoStart(false);
      return;
    }
    if (telemetry.mode === 'camera' && telemetry.faceDetected) {
      const timer = window.setTimeout(() => {
        startCalibrationRun();
      }, 500);
      return () => window.clearTimeout(timer);
    }
  }, [gazeWizardOpen, phase, pendingAutoStart, telemetry.mode, telemetry.faceDetected, telemetry.status, startCalibrationRun]);

  const finalizeCalibration = useCallback(
    (points: CapturedPoint[]) => {
      const gazeSamples: GazeCalibrationSample[] = [];
      const irisSamples: GazeCalibrationSample[] = [];

      for (let i = 0; i < CALIBRATION_POINTS.length; i += 1) {
        const target = CALIBRATION_POINTS[i];
        const pt = points[i];
        if (!pt) continue;
        gazeSamples.push({
          rawGaze: pt.gaze,
          targetScreenNorm: { x: target.normX, y: target.normY },
        });
        irisSamples.push({
          rawGaze: pt.iris,
          targetScreenNorm: { x: target.normX, y: target.normY },
        });
      }

      const gazeMatrix = fitGazeCalibration(gazeSamples);
      const irisMatrix = fitGazeCalibration(irisSamples);

      if (!gazeMatrix) {
        setFitError(
          'Could not calibrate — ensure good front lighting and follow each dot with your eyes.'
        );
        setPhase('intro');
        return;
      }

      const center = points[0];
      const neutralZ = getNeutralEyeZ(calibration.screenPresetId);
      const neutralOffset = center
        ? { x: center.eye.x, y: center.eye.y, z: center.eye.z - neutralZ }
        : calibration.neutralOffset;
      const neutralIrisOffset = center ? { x: center.iris.x, y: center.iris.y } : calibration.neutralIrisOffset;

      updateCalibration({
        gazeCalibration: gazeMatrix,
        irisCalibration: irisMatrix ?? null,
        neutralOffset,
        neutralIrisOffset,
      });
      setShowGazeReticle(true);
      setVerifyResidual(gazeMatrix.residual);
      verifyHitsRef.current = new Set();
      verifyMarkerRefs.current.forEach((el) => el.classList.remove('is-hit'));
      setPhase('verify');
    },
    [calibration.screenPresetId, calibration.neutralOffset, calibration.neutralIrisOffset, updateCalibration, setShowGazeReticle]
  );

  // Multi-frame trimmed-mean capture loop for active point
  useEffect(() => {
    if (!gazeWizardOpen || phase !== 'calibrating') return;

    const startMs = performance.now();
    let captureStartMs: number | null = null;
    let manualRequested = false;
    let lastSeq = trackingBus.current.cameraFrameSeq;
    let finished = false;
    let lastPause: 'ok' | 'no-face' | 'blink' = 'ok';
    const rawGazeBuf: Vec2[] = [];
    const rawIrisBuf: Vec2[] = [];
    const rawEyeBuf: Vec3[] = [];

    if (progressRingRef.current) {
      progressRingRef.current.style.strokeDashoffset = `${RING_CIRCUMFERENCE.toFixed(2)}`;
    }

    manualAdvanceRef.current = () => {
      manualRequested = true;
      if (captureStartMs === null) {
        captureStartMs = performance.now();
      }
    };

    const setPauseSafe = (next: 'ok' | 'no-face' | 'blink') => {
      if (lastPause !== next) {
        lastPause = next;
        setPauseReason(next);
      }
    };

    let rafId = 0;
    const loop = (nowMs: number) => {
      if (finished) return;

      const settled = nowMs - startMs >= SETTLE_MS || manualRequested;
      if (settled && captureStartMs === null) {
        captureStartMs = nowMs;
      }

      const bus = trackingBus.current;
      if (settled && captureStartMs !== null) {
        if (!bus.faceDetected) {
          setPauseSafe('no-face');
        } else if (bus.isBlinking) {
          setPauseSafe('blink');
        } else {
          setPauseSafe('ok');
          if (bus.cameraFrameSeq !== lastSeq) {
            lastSeq = bus.cameraFrameSeq;
            rawGazeBuf.push({ x: bus.rawGaze.x, y: bus.rawGaze.y });
            rawIrisBuf.push({ x: bus.rawIrisGaze.x, y: bus.rawIrisGaze.y });
            rawEyeBuf.push({ x: bus.rawEye.x, y: bus.rawEye.y, z: bus.rawEye.z });
          }
        }

        const elapsed = nowMs - captureStartMs;
        const targetCount = manualRequested ? MANUAL_MIN_SAMPLES : TARGET_SAMPLES;
        const minMs = manualRequested ? MANUAL_MIN_MS : MIN_CAPTURE_MS;
        const sampleFrac = Math.min(1, rawGazeBuf.length / targetCount);
        const timeFrac = Math.min(1, elapsed / minMs);
        const progress = Math.min(sampleFrac, timeFrac);

        if (progressRingRef.current) {
          progressRingRef.current.style.strokeDashoffset = (
            RING_CIRCUMFERENCE *
            (1 - progress)
          ).toFixed(2);
        }

        if (rawGazeBuf.length >= targetCount && elapsed >= minMs) {
          finished = true;
          const avgGaze = computeTrimmedMeanVec2(rawGazeBuf);
          const avgIris = computeTrimmedMeanVec2(rawIrisBuf);
          const avgEye = computeTrimmedMeanVec3(rawEyeBuf);
          if (!avgGaze || !avgIris || !avgEye) {
            setFitError('Lost tracking during capture — keep your face visible and try again.');
            setPhase('intro');
            return;
          }

          collectedRef.current[stepIndex] = { gaze: avgGaze, iris: avgIris, eye: avgEye };
          if (stepIndex + 1 < CALIBRATION_POINTS.length) {
            setStepIndex(stepIndex + 1);
          } else {
            finalizeCalibration(collectedRef.current);
          }
          return;
        }
      } else {
        setPauseSafe(bus.faceDetected ? 'ok' : 'no-face');
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => {
      finished = true;
      cancelAnimationFrame(rafId);
      manualAdvanceRef.current = () => {};
    };
  }, [gazeWizardOpen, phase, stepIndex, finalizeCalibration]);

  // 60fps calibrated reticle + corner hit highlighting in verify phase
  useEffect(() => {
    if (!gazeWizardOpen || phase !== 'verify') return;
    return trackingBus.subscribeFrame((st) => {
      const vw = Math.max(1, window.innerWidth);
      const vh = Math.max(1, window.innerHeight);
      const px = (st.gaze.x * 0.5 + 0.5) * vw;
      const py = (st.gaze.y * 0.5 + 0.5) * vh;
      if (verifyReticleRef.current) {
        verifyReticleRef.current.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0)`;
      }
      for (const m of VERIFY_MARKERS) {
        if (verifyHitsRef.current.has(m.id)) continue;
        const dist = Math.hypot(st.gaze.x - m.normX, st.gaze.y - m.normY);
        if (dist <= 0.36) {
          verifyHitsRef.current.add(m.id);
          verifyMarkerRefs.current.get(m.id)?.classList.add('is-hit');
        }
      }
    });
  }, [gazeWizardOpen, phase]);

  // Keyboard shortcuts while wizard is open
  useEffect(() => {
    if (!gazeWizardOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        if (phase === 'calibrating') {
          setPhase('intro');
        } else {
          dismissGazeWizard();
        }
      } else if (phase === 'calibrating' && (e.code === 'Space' || e.code === 'Enter')) {
        e.preventDefault();
        manualAdvanceRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [gazeWizardOpen, phase, dismissGazeWizard]);

  if (!gazeWizardOpen) return null;

  const handleEnableCamera = () => {
    setFitError(null);
    setCameraAttempted(true);
    setPendingAutoStart(true);
    void setTrackingMode('camera');
  };

  if (phase === 'calibrating') {
    const target = CALIBRATION_POINTS[stepIndex];
    const leftPct = (target.normX * 0.5 + 0.5) * 100;
    const topPct = (target.normY * 0.5 + 0.5) * 100;
    const hudAtTop = target.normY >= 0;

    return (
      <div
        className="gaze-cal-overlay"
        role="dialog"
        aria-modal="true"
        aria-label="9-point eye-gaze calibration"
      >
        <div className={`cal-hud-bar ${hudAtTop ? 'is-top' : 'is-bottom'}`}>
          <div className="cal-hud-meta">
            <span className="cal-hud-title">
              Point {stepIndex + 1} of {CALIBRATION_POINTS.length} — {target.label}
            </span>
            <span className="cal-hud-sub">
              {pauseReason === 'no-face'
                ? 'Face lost — center your face in view'
                : pauseReason === 'blink'
                  ? 'Blink paused — hold eyes open'
                  : 'Hold gaze on the dot — keep head still'}
            </span>
          </div>
          <button
            type="button"
            className="subtle-btn"
            onClick={() => setPhase('intro')}
          >
            Cancel
          </button>
        </div>

        {CALIBRATION_POINTS.map((pt, idx) => {
          const px = (pt.normX * 0.5 + 0.5) * 100;
          const py = (pt.normY * 0.5 + 0.5) * 100;
          return (
            <span
              key={pt.id}
              className={`cal-breadcrumb-dot ${idx < stepIndex ? 'is-done' : idx === stepIndex ? 'is-active' : ''}`}
              style={{ left: `${px}%`, top: `${py}%` }}
              aria-hidden="true"
            />
          );
        })}

        <button
          type="button"
          className="gaze-cal-target"
          style={{ left: `${leftPct}%`, top: `${topPct}%` }}
          onClick={() => manualAdvanceRef.current()}
          aria-label={`Capture calibration sample for ${target.label}`}
        >
          <svg className="gaze-cal-ring-svg" viewBox="0 0 52 52" aria-hidden="true">
            <circle
              cx="26"
              cy="26"
              r={RING_RADIUS}
              fill="none"
              stroke="rgba(243, 239, 232, 0.22)"
              strokeWidth="2.5"
            />
            <circle
              ref={progressRingRef}
              cx="26"
              cy="26"
              r={RING_RADIUS}
              fill="none"
              stroke="#c99c58"
              strokeWidth="2.8"
              strokeLinecap="round"
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={RING_CIRCUMFERENCE}
              transform="rotate(-90 26 26)"
            />
          </svg>
          <span className="gaze-cal-dot" />
        </button>
      </div>
    );
  }

  if (phase === 'verify') {
    return (
      <div
        className="gaze-cal-overlay"
        role="dialog"
        aria-modal="true"
        aria-label="Verify eye-gaze calibration"
      >
        {VERIFY_MARKERS.map((m) => (
          <div
            key={m.id}
            ref={(el) => {
              if (el) verifyMarkerRefs.current.set(m.id, el);
              else verifyMarkerRefs.current.delete(m.id);
            }}
            className="cal-verify-marker"
            style={{
              left: `${(m.normX * 0.5 + 0.5) * 100}%`,
              top: `${(m.normY * 0.5 + 0.5) * 100}%`,
            }}
            aria-hidden="true"
          >
            <span className="cal-verify-marker-dot" />
          </div>
        ))}

        <div ref={verifyReticleRef} className="cal-verify-reticle" aria-hidden="true">
          <span className="gaze-reticle-dot" />
        </div>

        <div className="cal-wizard-card is-verify">
          <span className="cal-wizard-eyebrow">
            <CheckCircle2 size={12} />
            Calibration Complete
          </span>
          <h2 className="cal-wizard-title">
            9 points · avg error {(verifyResidual * 100).toFixed(1)}%
          </h2>
          <p className="cal-wizard-desc">
            Glance around the corners to verify the reticle follows your eyes.
          </p>
          <div className="cal-wizard-actions">
            <button type="button" className="subtle-btn" onClick={startCalibrationRun}>
              <RotateCcw size={13} />
              Recalibrate
            </button>
            <button
              type="button"
              className="subtle-btn is-primary"
              onClick={() => {
                dismissGazeWizard();
                notify('9-point eye-gaze calibrated', 'success');
              }}
            >
              Enter 3D Desktop
            </button>
          </div>
        </div>
      </div>
    );
  }

  const cameraFailed =
    telemetry.status === 'no-camera' ||
    telemetry.status === 'error' ||
    (cameraAttempted && trackingMode !== 'camera' && telemetry.status !== 'initializing');
  const cameraReady = trackingMode === 'camera' && telemetry.faceDetected;
  const cameraLoading =
    trackingMode === 'camera' && telemetry.status === 'initializing';

  let statusText = 'Camera will only start when you tap below.';
  let statusTone: 'neutral' | 'ok' | 'warn' = 'neutral';
  if (fitError) {
    statusText = fitError;
    statusTone = 'warn';
  } else if (cameraFailed) {
    statusText = telemetry.statusMessage || 'Camera unavailable — check permissions or continue without camera.';
    statusTone = 'warn';
  } else if (cameraReady) {
    statusText = pendingAutoStart
      ? 'Face & irises locked — starting calibration…'
      : 'Face & irises locked — ready to calibrate.';
    statusTone = 'ok';
  } else if (cameraLoading) {
    statusText = 'Loading face & iris tracker…';
  } else if (trackingMode === 'camera') {
    statusText = 'Center your face and eyes in the preview.';
  }

  return (
    <div
      className="cal-wizard-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Eye-gaze calibration setup"
    >
      <div className="cal-wizard-card">
        <span className="cal-wizard-eyebrow">
          <Crosshair size={12} />
          Eye-Gaze Calibration
        </span>
        <h2 className="cal-wizard-title">Map Your Eyes to the Screen</h2>
        <p className="cal-wizard-desc">
          Follow 9 points with your eyes while keeping your head relaxed so ParallaxDesk knows
          exactly where you are looking.
        </p>

        <div className="cal-wizard-preview-row">
          {trackingMode === 'camera' && (
            <div className="cal-wizard-canvas-wrap">
              <canvas
                ref={previewCanvasRef}
                width={165}
                height={165}
                className="tracking-canvas"
                aria-label="Live face and iris alignment preview"
              />
            </div>
          )}
          <div className={`cal-wizard-status is-${statusTone}`}>
            <span className="cal-wizard-status-dot" aria-hidden="true" />
            <span>{statusText}</span>
          </div>
        </div>

        <div className="cal-wizard-actions">
          {cameraFailed ? (
            <>
              <button type="button" className="subtle-btn" onClick={dismissGazeWizard}>
                Continue Without Camera
              </button>
              <button type="button" className="subtle-btn is-primary" onClick={handleEnableCamera}>
                <Camera size={13} />
                Retry Camera
              </button>
            </>
          ) : (
            <>
              <button type="button" className="subtle-btn" onClick={dismissGazeWizard}>
                Skip for now
              </button>
              {cameraReady ? (
                <button
                  type="button"
                  className="subtle-btn is-primary"
                  onClick={startCalibrationRun}
                >
                  <Crosshair size={13} />
                  {fitError ? 'Try Again' : 'Start 9-Point Calibration'}
                </button>
              ) : (
                <button
                  type="button"
                  className="subtle-btn is-primary"
                  onClick={handleEnableCamera}
                  disabled={cameraLoading}
                >
                  <Camera size={13} />
                  {cameraLoading ? 'Starting Camera…' : 'Enable Camera & Calibrate'}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
