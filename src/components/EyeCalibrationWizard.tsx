import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, CheckCircle2, Crosshair, RotateCcw } from 'lucide-react';
import { getNeutralEyeZ } from '../math/offAxisProjection';
import { useDesktop } from '../state/desktopStore';
import {
  computeTrimmedMeanFeatures,
  computeTrimmedMeanVec3,
  fitMultiFeatureGazeCalibration,
  type MultiFeatureCalibrationSample,
} from '../tracking/headPoseEstimator';
import { trackingBus } from '../tracking/trackingBus';
import type { GazeFeatureVector, TrackingState, Vec3 } from '../types/spatial';

type WizardPhase = 'intro' | 'calibrating' | 'verify';
type PauseReason = 'ok' | 'no-face' | 'blink' | 'unstable' | 'head-moved';

interface CalibrationPoint {
  id: string;
  label: string;
  shortLabel?: string;
  normX: number;
  normY: number;
}

const CALIBRATION_POINTS: CalibrationPoint[] = [
  { id: 'center', label: 'Center', normX: 0, normY: 0 },
  { id: 'tl', label: 'Top Left', normX: -0.82, normY: -0.78 },
  { id: 'tc', label: 'Top Center', normX: 0, normY: -0.78 },
  { id: 'tr', label: 'Top Right', normX: 0.82, normY: -0.78 },
  { id: 'mr', label: 'Middle Right', normX: 0.82, normY: 0 },
  { id: 'br', label: 'Bottom Right', normX: 0.82, normY: 0.78 },
  { id: 'bc', label: 'Bottom Center', normX: 0, normY: 0.78 },
  { id: 'bl', label: 'Bottom Left', normX: -0.82, normY: 0.78 },
  { id: 'ml', label: 'Middle Left', normX: -0.82, normY: 0 },
  // 4 inner-quadrant mid-screen points for nonlinear spherical/keystone LOOCV fit
  { id: 'q-tl', label: 'Inner Top Left', normX: -0.44, normY: -0.42 },
  { id: 'q-tr', label: 'Inner Top Right', normX: 0.44, normY: -0.42 },
  { id: 'q-br', label: 'Inner Bottom Right', normX: 0.44, normY: 0.42 },
  { id: 'q-bl', label: 'Inner Bottom Left', normX: -0.44, normY: 0.42 },
];

const VERIFY_MARKERS: CalibrationPoint[] = [
  { id: 'v-tl', label: 'Top Left', shortLabel: 'TL', normX: -0.78, normY: -0.76 },
  { id: 'v-tr', label: 'Top Right', shortLabel: 'TR', normX: 0.78, normY: -0.76 },
  { id: 'v-bl', label: 'Bottom Left', shortLabel: 'BL', normX: -0.78, normY: 0.76 },
  { id: 'v-br', label: 'Bottom Right', shortLabel: 'BR', normX: 0.78, normY: 0.76 },
];

const RING_RADIUS = 21;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const SETTLE_MS = 650;
const MIN_CAPTURE_MS = 520;
const TARGET_SAMPLES = 14;
const MANUAL_MIN_SAMPLES = 7;
const MANUAL_MIN_MS = 220;

const REFINE_SETTLE_MS = 450;
const REFINE_MIN_MS = 500;
const REFINE_SAMPLES = 12;

interface CapturedPoint {
  features: GazeFeatureVector;
  eye: Vec3;
}

interface VerifyStats {
  residual: number;
  r2X: number;
  r2Y: number;
}

function isJumpUnstable(f: GazeFeatureVector, prev: GazeFeatureVector): boolean {
  const prevAp = prev.apertureY ?? 0;
  const curAp = f.apertureY ?? 0;
  return (
    Math.abs(f.irisX - prev.irisX) > 0.18 ||
    Math.abs(f.irisY - prev.irisY) > 0.18 ||
    Math.abs(f.bsX - prev.bsX) > 0.18 ||
    Math.abs(f.bsY - prev.bsY) > 0.18 ||
    Math.abs(curAp - prevAp) > 0.18
  );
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
  const [isSettling, setIsSettling] = useState(true);
  const [pendingAutoStart, setPendingAutoStart] = useState(false);
  const [cameraAttempted, setCameraAttempted] = useState(false);
  const [fitError, setFitError] = useState<string | null>(null);
  const [verifyStats, setVerifyStats] = useState<VerifyStats>({ residual: 0, r2X: 0, r2Y: 0 });
  const [refiningMarkerId, setRefiningMarkerId] = useState<string | null>(null);
  const [pauseReason, setPauseReason] = useState<PauseReason>('ok');
  const [telemetry, setTelemetry] = useState<TrackingState>(() => trackingBus.snapshot());

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const progressRingRef = useRef<SVGCircleElement | null>(null);
  const verifyReticleRef = useRef<HTMLDivElement | null>(null);
  const verifyMarkerRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const verifyHitsRef = useRef<Set<string>>(new Set());
  const collectedRef = useRef<CapturedPoint[]>([]);
  const capturedSamplesRef = useRef<MultiFeatureCalibrationSample[]>([]);
  const calHeadRef = useRef<{ yaw: number; pitch: number } | null>(null);
  const manualAdvanceRef = useRef<() => void>(() => {});

  // Reset wizard state cleanly whenever opened
  useEffect(() => {
    if (!gazeWizardOpen) return;
    setPhase('intro');
    setStepIndex(0);
    setIsSettling(true);
    setPendingAutoStart(false);
    setCameraAttempted(false);
    setFitError(null);
    setRefiningMarkerId(null);
    setPauseReason('ok');
    collectedRef.current = [];
    capturedSamplesRef.current = [];
    calHeadRef.current = null;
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
    setRefiningMarkerId(null);
    setPauseReason('ok');
    setIsSettling(true);
    collectedRef.current = [];
    capturedSamplesRef.current = [];
    calHeadRef.current = null;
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
  }, [
    gazeWizardOpen,
    phase,
    pendingAutoStart,
    telemetry.mode,
    telemetry.faceDetected,
    telemetry.status,
    startCalibrationRun,
  ]);

  const finalizeCalibration = useCallback(
    (points: CapturedPoint[]) => {
      const samples: MultiFeatureCalibrationSample[] = [];
      for (let i = 0; i < CALIBRATION_POINTS.length; i += 1) {
        const target = CALIBRATION_POINTS[i];
        const pt = points[i];
        if (!pt) continue;
        samples.push({
          features: pt.features,
          targetScreenNorm: { x: target.normX, y: target.normY },
        });
      }

      const model = fitMultiFeatureGazeCalibration(samples);
      if (!model) {
        setFitError(
          'Could not fit a reliable eye model — ensure bright front lighting, hold your head still, and follow each dot with your eyes.'
        );
        setPhase('intro');
        return;
      }

      const center = points[0];
      const neutralZ = getNeutralEyeZ(calibration.screenPresetId);
      const neutralOffset = center
        ? { x: center.eye.x, y: center.eye.y, z: center.eye.z - neutralZ }
        : calibration.neutralOffset;

      capturedSamplesRef.current = samples;
      updateCalibration({
        gazeCalibration: model,
        irisCalibration: null,
        neutralOffset,
      });
      setShowGazeReticle(true);
      setVerifyStats({
        residual: model.residual,
        r2X: model.r2X ?? 0,
        r2Y: model.r2Y ?? 0,
      });
      setRefiningMarkerId(null);
      verifyHitsRef.current = new Set();
      verifyMarkerRefs.current.forEach((el) => el.classList.remove('is-hit'));
      setPhase('verify');
    },
    [calibration.screenPresetId, calibration.neutralOffset, updateCalibration, setShowGazeReticle]
  );

  // Fixation-stability-gated multi-frame capture loop for active point
  useEffect(() => {
    if (!gazeWizardOpen || phase !== 'calibrating') return;

    const startMs = performance.now();
    let captureStartMs: number | null = null;
    let manualRequested = false;
    let lastSeq = trackingBus.current.cameraFrameSeq;
    let finished = false;
    let lastPause: PauseReason = 'ok';
    let lastSettling = true;
    let blinkRecoveryFrames = 0;
    let prevFeat: GazeFeatureVector | null = null;
    const featBuf: GazeFeatureVector[] = [];
    const eyeBuf: Vec3[] = [];

    setIsSettling(true);
    setPauseReason('ok');
    if (progressRingRef.current) {
      progressRingRef.current.style.strokeDashoffset = `${RING_CIRCUMFERENCE.toFixed(2)}`;
    }

    manualAdvanceRef.current = () => {
      manualRequested = true;
      if (captureStartMs === null) {
        captureStartMs = performance.now();
      }
      if (lastSettling) {
        lastSettling = false;
        setIsSettling(false);
      }
    };

    const setPauseSafe = (next: PauseReason) => {
      if (lastPause !== next) {
        lastPause = next;
        setPauseReason(next);
      }
    };

    let rafId = 0;
    const loop = (nowMs: number) => {
      if (finished) return;

      const settled = nowMs - startMs >= SETTLE_MS || manualRequested;
      if (settled && lastSettling) {
        lastSettling = false;
        setIsSettling(false);
      }
      if (settled && captureStartMs === null) {
        captureStartMs = nowMs;
      }

      const bus = trackingBus.current;
      if (settled && captureStartMs !== null) {
        const isBlinkRisk = bus.isBlinking || bus.blinkLeft > 0.28 || bus.blinkRight > 0.28;
        const headDrifted =
          stepIndex > 0 &&
          calHeadRef.current !== null &&
          (Math.abs(bus.yaw - calHeadRef.current.yaw) > 0.175 ||
            Math.abs(bus.pitch - calHeadRef.current.pitch) > 0.175);

        if (!bus.faceDetected) {
          setPauseSafe('no-face');
        } else if (isBlinkRisk) {
          blinkRecoveryFrames = 2;
          setPauseSafe('blink');
        } else if (headDrifted) {
          setPauseSafe('head-moved');
        } else if (bus.cameraFrameSeq !== lastSeq) {
          lastSeq = bus.cameraFrameSeq;
          if (blinkRecoveryFrames > 0) {
            blinkRecoveryFrames -= 1;
            setPauseSafe('blink');
          } else {
            const f = bus.gazeFeatures;
            if (prevFeat && isJumpUnstable(f, prevFeat)) {
              setPauseSafe('unstable');
              // Flush entire buffer on jump so pre-saccade and post-saccade samples never mix
              featBuf.length = 0;
              eyeBuf.length = 0;
            } else {
              setPauseSafe('ok');
              featBuf.push({ ...f });
              eyeBuf.push({ x: bus.rawEye.x, y: bus.rawEye.y, z: bus.rawEye.z });
            }
            prevFeat = { ...f };
          }
        }

        const elapsed = nowMs - captureStartMs;
        const targetCount = manualRequested ? MANUAL_MIN_SAMPLES : TARGET_SAMPLES;
        const minMs = manualRequested ? MANUAL_MIN_MS : MIN_CAPTURE_MS;
        const sampleFrac = Math.min(1, featBuf.length / targetCount);
        const timeFrac = Math.min(1, elapsed / minMs);
        const progress = Math.min(sampleFrac, timeFrac);

        if (progressRingRef.current) {
          progressRingRef.current.style.strokeDashoffset = (
            RING_CIRCUMFERENCE *
            (1 - progress)
          ).toFixed(2);
        }

        if (featBuf.length >= targetCount && elapsed >= minMs) {
          finished = true;
          const avgFeatures = computeTrimmedMeanFeatures(featBuf);
          const avgEye = computeTrimmedMeanVec3(eyeBuf);
          if (!avgFeatures || !avgEye) {
            setFitError('Lost tracking during capture — keep your face visible and try again.');
            setPhase('intro');
            return;
          }

          if (stepIndex === 0) {
            calHeadRef.current = { yaw: avgFeatures.yaw, pitch: avgFeatures.pitch };
          }
          collectedRef.current[stepIndex] = { features: avgFeatures, eye: avgEye };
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

  // Quick 12-frame one-tap in-place corner refinement inside verify phase
  useEffect(() => {
    if (!gazeWizardOpen || phase !== 'verify' || !refiningMarkerId) return;
    const marker = VERIFY_MARKERS.find((m) => m.id === refiningMarkerId);
    if (!marker) {
      setRefiningMarkerId(null);
      return;
    }

    const startMs = performance.now();
    let captureStartMs: number | null = null;
    let lastSeq = trackingBus.current.cameraFrameSeq;
    let blinkRecoveryFrames = 0;
    let prevFeat: GazeFeatureVector | null = null;
    let finished = false;
    const featBuf: GazeFeatureVector[] = [];

    let rafId = 0;
    const loop = (nowMs: number) => {
      if (finished) return;
      const settled = nowMs - startMs >= REFINE_SETTLE_MS;
      if (settled && captureStartMs === null) {
        captureStartMs = nowMs;
      }

      const bus = trackingBus.current;
      const isBlinkRisk = bus.isBlinking || bus.blinkLeft > 0.28 || bus.blinkRight > 0.28;
      if (settled && captureStartMs !== null && bus.faceDetected) {
        if (isBlinkRisk) {
          blinkRecoveryFrames = 2;
        } else if (bus.cameraFrameSeq !== lastSeq) {
          lastSeq = bus.cameraFrameSeq;
          if (blinkRecoveryFrames > 0) {
            blinkRecoveryFrames -= 1;
          } else {
            const f = bus.gazeFeatures;
            if (prevFeat && isJumpUnstable(f, prevFeat)) {
              featBuf.length = 0;
            } else {
              featBuf.push({ ...f });
            }
            prevFeat = { ...f };
          }
        }

        const elapsed = nowMs - captureStartMs;
        if (featBuf.length >= REFINE_SAMPLES && elapsed >= REFINE_MIN_MS) {
          finished = true;
          const avgFeat = computeTrimmedMeanFeatures(featBuf);
          if (avgFeat) {
            // True in-place corner replacement so stale samples never dilute the refined corner
            const keptSamples = capturedSamplesRef.current.filter(
              (s) => Math.hypot(s.targetScreenNorm.x - marker.normX, s.targetScreenNorm.y - marker.normY) >= 0.18
            );
            const nextSamples = [
              ...keptSamples,
              { features: avgFeat, targetScreenNorm: { x: marker.normX, y: marker.normY } },
            ];
            const refit = fitMultiFeatureGazeCalibration(nextSamples);
            if (refit) {
              capturedSamplesRef.current = nextSamples;
              updateCalibration({ gazeCalibration: refit, irisCalibration: null });
              const hPct = Math.round(Math.max(0, refit.r2X ?? 0) * 100);
              const vPct = Math.round(Math.max(0, refit.r2Y ?? 0) * 100);
              setVerifyStats({
                residual: refit.residual,
                r2X: refit.r2X ?? 0,
                r2Y: refit.r2Y ?? 0,
              });
              notify(`Refined ${marker.label} (H ${hPct}% · V ${vPct}%)`, 'success');
            }
          }
          setRefiningMarkerId(null);
          return;
        }
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => {
      finished = true;
      cancelAnimationFrame(rafId);
    };
  }, [gazeWizardOpen, phase, refiningMarkerId, updateCalibration, notify]);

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
        } else if (refiningMarkerId) {
          setRefiningMarkerId(null);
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
  }, [gazeWizardOpen, phase, refiningMarkerId, dismissGazeWizard]);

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
    const hudPositionClass = stepIndex === 0 ? 'is-top' : 'is-center';

    let subText = isSettling
      ? 'Shift your eyes to the glowing dot…'
      : 'Hold gaze steady — keep head still';
    if (pauseReason === 'no-face') subText = 'Face lost — center your face in view';
    else if (pauseReason === 'blink') subText = 'Blink paused — hold eyes open';
    else if (pauseReason === 'head-moved') subText = 'Keep head still — move eyes only';
    else if (pauseReason === 'unstable') subText = 'Hold eyes steady on dot…';

    return (
      <div
        className="gaze-cal-overlay"
        role="dialog"
        aria-modal="true"
        aria-label="13-point eye-gaze calibration"
      >
        <div className={`cal-hud-bar ${hudPositionClass}`}>
          <div className="cal-hud-meta">
            <span className="cal-hud-title">
              {stepIndex + 1}/{CALIBRATION_POINTS.length} · {target.label}
            </span>
            <span className="cal-hud-sub">{subText}</span>
          </div>
          <div className="cal-hud-actions">
            {stepIndex > 0 && (
              <button
                type="button"
                className="subtle-btn"
                onClick={() => setStepIndex((prev) => Math.max(0, prev - 1))}
              >
                Back
              </button>
            )}
            <button
              type="button"
              className="subtle-btn"
              onClick={() => setPhase('intro')}
            >
              Cancel
            </button>
          </div>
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
          className={`gaze-cal-target ${isSettling ? 'is-settling' : ''}`}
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
              stroke="rgba(var(--accent-rgb), 0.24)"
              strokeWidth="2.5"
            />
            <circle
              ref={progressRingRef}
              cx="26"
              cy="26"
              r={RING_RADIUS}
              fill="none"
              stroke="var(--accent)"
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
    const hPct = Math.round(Math.max(0, verifyStats.r2X) * 100);
    const vPct = Math.round(Math.max(0, verifyStats.r2Y) * 100);
    const weakX = verifyStats.r2X < 0.35;
    const weakY = verifyStats.r2Y < 0.35;
    const weakAxisText =
      weakX && weakY
        ? 'Both horizontal and vertical tracking look weak — try brighter front lighting and recalibrate.'
        : weakY
          ? 'Vertical tracking looks weak — tilt the screen slightly up, hold your head steady, and recalibrate.'
          : weakX
            ? 'Horizontal tracking looks weak — move closer in even lighting and recalibrate.'
            : null;
    const refiningLabel = refiningMarkerId
      ? VERIFY_MARKERS.find((m) => m.id === refiningMarkerId)?.label
      : null;

    return (
      <div
        className="gaze-cal-overlay"
        role="dialog"
        aria-modal="true"
        aria-label="Verify eye-gaze calibration"
      >
        {VERIFY_MARKERS.map((m) => (
          <button
            key={m.id}
            type="button"
            ref={(el) => {
              if (el) verifyMarkerRefs.current.set(m.id, el);
              else verifyMarkerRefs.current.delete(m.id);
            }}
            className={`cal-verify-marker ${refiningMarkerId === m.id ? 'is-refining' : ''}`}
            style={{
              left: `${(m.normX * 0.5 + 0.5) * 100}%`,
              top: `${(m.normY * 0.5 + 0.5) * 100}%`,
            }}
            onClick={() => setRefiningMarkerId(m.id)}
            aria-label={`Look at and tap ${m.label} to refine calibration`}
            title={`Stare at ${m.label} and tap to refine`}
          >
            <span className="cal-verify-marker-dot" />
            <span className="cal-verify-marker-label">{m.shortLabel}</span>
          </button>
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
            {capturedSamplesRef.current.length} pts · H {hPct}% · V {vPct}%
          </h2>
          <div className="cal-verify-metrics">
            <span>LOOCV err ±{(verifyStats.residual * 100).toFixed(1)}%</span>
          </div>
          {weakAxisText && <p className="cal-verify-warn">{weakAxisText}</p>}
          <p className="cal-wizard-desc">
            {refiningLabel
              ? `Keep staring at ${refiningLabel} while refining…`
              : 'Glance around the corners — tap any corner ring while staring at it to refine accuracy.'}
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
                notify(
                  `Eye-gaze calibrated (H ${hPct}% · V ${vPct}%)`,
                  weakX || weakY ? 'warn' : 'success'
                );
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
  const cameraLoading = trackingMode === 'camera' && telemetry.status === 'initializing';

  let statusText = 'Camera will only start when you tap below.';
  let statusTone: 'neutral' | 'ok' | 'warn' = 'neutral';
  if (fitError) {
    statusText = fitError;
    statusTone = 'warn';
  } else if (cameraFailed) {
    statusText =
      telemetry.statusMessage ||
      'Camera unavailable — check permissions or continue without camera.';
    statusTone = 'warn';
  } else if (cameraReady) {
    const hasOpt = telemetry.opticalIrisConfidence > 0.35;
    statusText = pendingAutoStart
      ? hasOpt
        ? 'Face & sub-pixel iris lock active — starting calibration…'
        : 'Face & irises locked — starting calibration…'
      : hasOpt
        ? 'Face & sub-pixel iris lock active — ready to calibrate.'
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
          Follow 13 points with your eyes while keeping your head relaxed so ParallaxDesk maps
          both center and corner gaze accurately.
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
                  {fitError ? 'Try Again' : 'Start 13-Point Calibration'}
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
