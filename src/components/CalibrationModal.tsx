import { useCallback, useEffect, useState } from 'react';
import { Crosshair, LocateFixed, RotateCcw, X } from 'lucide-react';
import { useDesktop } from '../state/desktopStore';
import {
  fitGazeCalibration,
  type GazeCalibrationSample,
} from '../tracking/headPoseEstimator';
import { trackingBus } from '../tracking/trackingBus';
import {
  SCREEN_PRESETS,
  type CameraMountPosition,
  type ThemeId,
} from '../types/spatial';

const GAZE_TARGETS: Array<{ id: string; label: string; normX: number; normY: number }> = [
  { id: 'center', label: 'Center', normX: 0, normY: 0 },
  { id: 'tl', label: 'Top Left', normX: -0.74, normY: -0.68 },
  { id: 'tr', label: 'Top Right', normX: 0.74, normY: -0.68 },
  { id: 'br', label: 'Bottom Right', normX: 0.74, normY: 0.68 },
  { id: 'bl', label: 'Bottom Left', normX: -0.74, normY: 0.68 },
];

const MOUNT_OPTIONS: Array<{ id: CameraMountPosition; label: string }> = [
  { id: 'top', label: 'Top Bezel' },
  { id: 'center', label: 'Center' },
  { id: 'bottom', label: 'Bottom Bezel' },
];

const THEME_OPTIONS: Array<{ id: ThemeId; label: string }> = [
  { id: 'obsidian', label: 'Atelier Obsidian' },
  { id: 'nordic', label: 'Nordic Studio' },
  { id: 'observatory', label: 'Observatory Dusk' },
];

export function CalibrationModal() {
  const {
    calibrationOpen,
    setCalibrationOpen,
    calibration,
    updateCalibration,
    recenter,
    theme,
    setTheme,
    gazeDwellEnabled,
    setGazeDwellEnabled,
    showGazeReticle,
    setShowGazeReticle,
    notify,
    isElectron,
  } = useDesktop();

  const [calStep, setCalStep] = useState<number | null>(null);
  const [samples, setSamples] = useState<GazeCalibrationSample[]>([]);
  const [autoLaunch, setAutoLaunch] = useState(false);

  useEffect(() => {
    if (!isElectron || !calibrationOpen) return;
    void window.parallaxDesktop?.getAutoLaunch().then((val) => setAutoLaunch(val));
  }, [isElectron, calibrationOpen]);

  const recordGazeSample = useCallback(() => {
    if (calStep === null) return;
    const target = GAZE_TARGETS[calStep];
    const currentRaw = { ...trackingBus.current.rawGaze };
    const nextSamples = [
      ...samples,
      {
        rawGaze: currentRaw,
        targetScreenNorm: { x: target.normX, y: target.normY },
      },
    ];

    if (calStep + 1 < GAZE_TARGETS.length) {
      setSamples(nextSamples);
      setCalStep(calStep + 1);
    } else {
      const matrix = fitGazeCalibration(nextSamples);
      setCalStep(null);
      setSamples([]);
      if (matrix) {
        updateCalibration({ gazeCalibration: matrix });
        notify(
          `5-point eye-gaze calibrated (residual ${(matrix.residual * 100).toFixed(1)}%)`,
          'success'
        );
      } else {
        notify('Could not fit gaze calibration — ensure face is clearly visible', 'warn');
      }
    }
  }, [calStep, samples, updateCalibration, notify]);

  useEffect(() => {
    if (calStep === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault();
        recordGazeSample();
      } else if (e.code === 'Escape') {
        setCalStep(null);
        setSamples([]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [calStep, recordGazeSample]);

  if (!calibrationOpen) return null;

  if (calStep !== null) {
    const target = GAZE_TARGETS[calStep];
    const leftPct = (target.normX * 0.5 + 0.5) * 100;
    const topPct = (target.normY * 0.5 + 0.5) * 100;
    return (
      <div className="gaze-cal-overlay" role="dialog" aria-modal="true" aria-label="5-point eye-gaze calibration">
        <div className="gaze-cal-instructions">
          <div style={{ fontSize: 15, fontWeight: 600 }}>
            Target {calStep + 1} of {GAZE_TARGETS.length} — {target.label}
          </div>
          <div style={{ fontSize: 12.5, color: 'rgba(243,239,232,0.72)' }}>
            Look directly at the brass reticle, keep your head relaxed, then click it or press{' '}
            <strong className="mono">Space</strong>.
          </div>
          <div style={{ marginTop: 10 }}>
            <button
              type="button"
              className="subtle-btn"
              onClick={() => {
                setCalStep(null);
                setSamples([]);
              }}
            >
              Cancel
            </button>
          </div>
        </div>
        <button
          type="button"
          className="gaze-cal-target"
          style={{ left: `${leftPct}%`, top: `${topPct}%` }}
          onClick={recordGazeSample}
          aria-label={`Record calibration sample for ${target.label}`}
        >
          <span className="gaze-cal-dot" />
        </button>
      </div>
    );
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="ParallaxDesk Calibration & Settings"
      onClick={(e) => {
        if (e.target === e.currentTarget) setCalibrationOpen(false);
      }}
    >
      <div className="modal-panel">
        <div className="modal-header">
          <div>
            <h2 className="modal-title">Depth & Eye-Gaze Calibration</h2>
            <p className="modal-subtitle">
              Match the off-axis 3D frustum to your physical monitor size and webcam position.
            </p>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="Close calibration modal"
            onClick={() => setCalibrationOpen(false)}
          >
            <X size={16} />
          </button>
        </div>

        <div className="cal-section">
          <span className="cal-label">Monitor Diagonal</span>
          <div className="cal-grid">
            {SCREEN_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className={`cal-option ${calibration.screenPresetId === preset.id ? 'is-active' : ''}`}
                onClick={() => updateCalibration({ screenPresetId: preset.id })}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <div className="cal-section">
          <span className="cal-label">Webcam Mounting Position</span>
          <div className="cal-grid">
            {MOUNT_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`cal-option ${calibration.cameraMount === opt.id ? 'is-active' : ''}`}
                onClick={() => updateCalibration({ cameraMount: opt.id })}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="cal-section">
          <span className="cal-label">Room Material Theme</span>
          <div className="cal-grid">
            {THEME_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`cal-option ${theme === opt.id ? 'is-active' : ''}`}
                onClick={() => setTheme(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="cal-row">
          <div>
            <div style={{ fontSize: 12.5, fontWeight: 500 }}>Parallax Depth Intensity</div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              Scale head-coupled motion relative to physical 1:1 depth.
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input
              type="range"
              className="range-slider"
              style={{ width: 108 }}
              min={0.5}
              max={1.8}
              step={0.05}
              value={calibration.depthSensitivity}
              onChange={(e) => updateCalibration({ depthSensitivity: Number(e.target.value) })}
              aria-label="Parallax depth intensity"
            />
            <span className="mono" style={{ fontSize: 11, minWidth: 34, textAlign: 'right' }}>
              {calibration.depthSensitivity.toFixed(2)}×
            </span>
          </div>
        </div>

        <div className="cal-row">
          <div>
            <div style={{ fontSize: 12.5, fontWeight: 500 }}>Iris Look-Around 3D</div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              Shift the 3D view directly from iris movement (0% = head-only).
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input
              type="range"
              className="range-slider"
              style={{ width: 108 }}
              min={0}
              max={1}
              step={0.05}
              value={calibration.irisParallaxStrength ?? 0.55}
              onChange={(e) => updateCalibration({ irisParallaxStrength: Number(e.target.value) })}
              aria-label="Iris look-around 3D strength"
            />
            <span className="mono" style={{ fontSize: 11, minWidth: 34, textAlign: 'right' }}>
              {Math.round((calibration.irisParallaxStrength ?? 0.55) * 100)}%
            </span>
          </div>
        </div>

        <div className="cal-row">
          <div>
            <div style={{ fontSize: 12.5, fontWeight: 500 }}>Eye-Gaze Interaction</div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              {calibration.gazeCalibration
                ? `Calibrated (${calibration.gazeCalibration.samplesCount} pts · ${(calibration.gazeCalibration.residual * 100).toFixed(1)}% err)`
                : 'Using uncalibrated default iris + blendshape estimate.'}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className={`cal-option ${showGazeReticle ? 'is-active' : ''}`}
              style={{ height: 28, padding: '0 10px' }}
              onClick={() => setShowGazeReticle(!showGazeReticle)}
            >
              Reticle
            </button>
            <button
              type="button"
              className={`cal-option ${gazeDwellEnabled ? 'is-active' : ''}`}
              style={{ height: 28, padding: '0 10px' }}
              onClick={() => setGazeDwellEnabled(!gazeDwellEnabled)}
            >
              Dwell
            </button>
          </div>
        </div>

        {isElectron && (
          <div className="cal-row">
            <div>
              <div style={{ fontSize: 12.5, fontWeight: 500 }}>Launch on Windows Startup</div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                Start ParallaxDesk automatically when signing into Windows.
              </div>
            </div>
            <button
              type="button"
              className={`cal-option ${autoLaunch ? 'is-active' : ''}`}
              style={{ height: 28, padding: '0 12px' }}
              onClick={() => {
                const next = !autoLaunch;
                setAutoLaunch(next);
                void window.parallaxDesktop?.setAutoLaunch(next);
              }}
            >
              {autoLaunch ? 'Enabled' : 'Disabled'}
            </button>
          </div>
        )}

        <div className="cal-actions">
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" className="subtle-btn" onClick={recenter}>
              <LocateFixed size={13} />
              Recenter Head
            </button>
            {calibration.gazeCalibration && (
              <button
                type="button"
                className="subtle-btn"
                onClick={() => {
                  updateCalibration({ gazeCalibration: null });
                  notify('Reset eye-gaze calibration');
                }}
              >
                <RotateCcw size={12} />
                Reset Gaze
              </button>
            )}
          </div>
          <button
            type="button"
            className="subtle-btn is-primary"
            onClick={() => {
              setSamples([]);
              setCalStep(0);
            }}
          >
            <Crosshair size={13} />
            5-Point Gaze Calibrate
          </button>
        </div>
      </div>
    </div>
  );
}
