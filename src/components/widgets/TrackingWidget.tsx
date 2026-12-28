import { useEffect, useRef, useState } from 'react';
import { Crosshair, Eye, EyeOff } from 'lucide-react';
import { useDesktop } from '../../state/desktopStore';
import { trackingBus } from '../../tracking/trackingBus';
import type { TrackingState } from '../../types/spatial';

export function TrackingWidget() {
  const {
    tracker,
    showCameraVideo,
    setShowCameraVideo,
    gazeDwellEnabled,
    setGazeDwellEnabled,
    showGazeReticle,
    setShowGazeReticle,
    calibration,
    updateCalibration,
    systemTelemetry,
  } = useDesktop();

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [snap, setSnap] = useState<TrackingState>(() => trackingBus.snapshot());

  useEffect(() => {
    const canvas = canvasRef.current;
    tracker.attachPreviewCanvas(canvas);
    return () => {
      tracker.detachPreviewCanvas(canvas);
    };
  }, [tracker]);

  useEffect(() => {
    return trackingBus.subscribeTelemetry((next) => setSnap(next));
  }, []);

  const eyeXCm = (snap.eye.x * 100).toFixed(1);
  const eyeYCm = (snap.eye.y * 100).toFixed(1);
  const eyeZCm = (snap.eye.z * 100).toFixed(0);
  const yawDeg = ((snap.yaw * 180) / Math.PI).toFixed(0);

  return (
    <div className="tracking-widget">
      <div className="tracking-top-row">
        <div className="tracking-canvas-wrap">
          <canvas
            ref={canvasRef}
            width={165}
            height={165}
            className="tracking-canvas"
            aria-label="Face and eye-gaze tracking preview"
          />
          {snap.mode === 'camera' && (
            <button
              type="button"
              className="privacy-toggle-btn"
              title={showCameraVideo ? 'Hide camera feed (wireframe only)' : 'Show camera feed'}
              aria-label={showCameraVideo ? 'Hide camera video' : 'Show camera video'}
              onClick={() => setShowCameraVideo(!showCameraVideo)}
            >
              {showCameraVideo ? <EyeOff size={12} /> : <Eye size={12} />}
            </button>
          )}
        </div>

        <div className="tracking-stats">
          <div className="stat-row">
            <span>Eye XY</span>
            <span className="stat-val">
              {eyeXCm}, {eyeYCm} cm
            </span>
          </div>
          <div className="stat-row">
            <span>Depth</span>
            <span className="stat-val">{eyeZCm} cm</span>
          </div>
          <div className="stat-row">
            <span>Gaze</span>
            <span className="stat-val">
              {snap.gaze.x.toFixed(2)}, {snap.gaze.y.toFixed(2)}
            </span>
          </div>
          <div className="stat-row">
            <span>
              Iris
              {snap.mode === 'camera' && snap.opticalIrisConfidence > 0.35 && (
                <span style={{ color: 'var(--accent)', fontSize: 8.5, marginLeft: 4 }}>· OPT</span>
              )}
            </span>
            <span className="stat-val">
              {snap.irisGaze.x.toFixed(2)}, {snap.irisGaze.y.toFixed(2)}
            </span>
          </div>
          <div className="stat-row">
            <span>Yaw</span>
            <span className="stat-val">{yawDeg}°</span>
          </div>
          {systemTelemetry.isElectron ? (
            <div className="stat-row">
              <span>CPU · RAM</span>
              <span className="stat-val">
                {Math.round(systemTelemetry.cpuPercent)}% · {systemTelemetry.memoryUsedGb.toFixed(1)}G
              </span>
            </div>
          ) : (
            <div className="stat-row">
              <span>Rate</span>
              <span className="stat-val">
                {snap.mode === 'camera' ? `${snap.trackingFps} / ` : ''}
                {snap.renderFps} fps
              </span>
            </div>
          )}
        </div>
      </div>

      <div className="tracking-controls-bar">
        <div style={{ display: 'flex', gap: 4 }}>
          <button
            type="button"
            className={`mini-toggle ${showGazeReticle ? 'is-active' : ''}`}
            onClick={() => setShowGazeReticle(!showGazeReticle)}
            title="Toggle eye-gaze reticle"
          >
            <Crosshair size={10} />
            Reticle
          </button>
          <button
            type="button"
            className={`mini-toggle ${gazeDwellEnabled ? 'is-active' : ''}`}
            onClick={() => setGazeDwellEnabled(!gazeDwellEnabled)}
            title="Auto-focus window when gazed at"
          >
            Dwell
          </button>
          <button
            type="button"
            className={`mini-toggle ${(calibration.irisParallaxStrength ?? 0.55) > 0.01 ? 'is-active' : ''}`}
            onClick={() =>
              updateCalibration({
                irisParallaxStrength: (calibration.irisParallaxStrength ?? 0.55) > 0.01 ? 0 : 0.55,
              })
            }
            title="Couple iris movement directly into 3D camera parallax"
          >
            Iris 3D
          </button>
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 10, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
          Depth
          <input
            type="range"
            className="range-slider"
            style={{ width: 42 }}
            min={0.5}
            max={1.8}
            step={0.05}
            value={calibration.depthSensitivity}
            onChange={(e) => updateCalibration({ depthSensitivity: Number(e.target.value) })}
            aria-label="Parallax depth intensity"
          />
        </label>
      </div>
    </div>
  );
}
