import { useEffect, useState } from 'react';
import { Crosshair, LocateFixed, RotateCcw, X } from 'lucide-react';
import { useDesktop } from '../state/desktopStore';
import {
  SCREEN_PRESETS,
  type CameraMountPosition,
  type ThemeId,
} from '../types/spatial';

const MOUNT_OPTIONS: Array<{ id: CameraMountPosition; label: string }> = [
  { id: 'top', label: 'Top Bezel' },
  { id: 'center', label: 'Center' },
  { id: 'bottom', label: 'Bottom Bezel' },
];

const THEME_OPTIONS: Array<{ id: ThemeId; label: string }> = [
  { id: 'obsidian', label: 'Holo Cyan' },
  { id: 'nordic', label: 'Prism Light' },
  { id: 'observatory', label: 'Solar Holo' },
];

export function CalibrationModal() {
  const {
    calibrationOpen,
    setCalibrationOpen,
    openGazeWizard,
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

  const [autoLaunch, setAutoLaunch] = useState(false);

  useEffect(() => {
    if (!isElectron || !calibrationOpen) return;
    void window.parallaxDesktop?.getAutoLaunch().then((val) => setAutoLaunch(val));
  }, [isElectron, calibrationOpen]);

  if (!calibrationOpen) return null;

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
                ? calibration.gazeCalibration.r2X !== undefined &&
                  calibration.gazeCalibration.r2Y !== undefined
                  ? `Calibrated (${calibration.gazeCalibration.samplesCount} pts · H ${Math.round(Math.max(0, calibration.gazeCalibration.r2X) * 100)}% · V ${Math.round(Math.max(0, calibration.gazeCalibration.r2Y) * 100)}%${calibration.gazeCalibration.multiFeature?.nonlinearMode && calibration.gazeCalibration.multiFeature.nonlinearMode !== 'none' ? ' · Curved' : ''})`
                  : `Calibrated (${calibration.gazeCalibration.samplesCount} pts · ${(calibration.gazeCalibration.residual * 100).toFixed(1)}% err)`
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
                  updateCalibration({ gazeCalibration: null, irisCalibration: null });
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
            onClick={openGazeWizard}
          >
            <Crosshair size={13} />
            13-Point Eye Calibration
          </button>
        </div>
      </div>
    </div>
  );
}
