import { useEffect, useState } from 'react';
import {
  Camera,
  LocateFixed,
  Maximize2,
  Minus,
  MousePointer2,
  Orbit,
  SlidersHorizontal,
  Square,
  X,
} from 'lucide-react';
import { useDesktop } from '../state/desktopStore';
import { trackingBus } from '../tracking/trackingBus';
import type { LayoutPresetId, TrackingMode, TrackingState } from '../types/spatial';

const MODE_OPTIONS: Array<{
  id: TrackingMode;
  label: string;
  mobileLabel: string;
  icon: typeof Camera;
}> = [
  { id: 'camera', label: 'Camera', mobileLabel: 'Camera', icon: Camera },
  { id: 'mouse', label: 'Mouse', mobileLabel: 'Touch', icon: MousePointer2 },
  { id: 'demo', label: 'Demo Orbit', mobileLabel: 'Orbit', icon: Orbit },
];

const LAYOUT_OPTIONS: Array<{ id: LayoutPresetId; label: string }> = [
  { id: 'studio', label: 'Studio' },
  { id: 'focus', label: 'Focus' },
  { id: 'cockpit', label: 'Cockpit' },
];

export function TopHudBar() {
  const {
    trackingMode,
    setTrackingMode,
    layoutPreset,
    applyLayout,
    recenter,
    setCalibrationOpen,
    isElectron,
    isMobile,
  } = useDesktop();

  const [telemetry, setTelemetry] = useState<TrackingState>(() => trackingBus.snapshot());

  useEffect(() => {
    return trackingBus.subscribeTelemetry((snap) => setTelemetry(snap));
  }, []);

  const distCm = Math.round(telemetry.eye.z * 100);

  return (
    <header className="top-hud">
      <div className="top-hud-group">
        <div className="brand-mark" aria-label="ParallaxDesk">
          <img src="./favicon.svg" alt="" className="brand-logo" />
          {!isMobile && <h1 className="brand-title">ParallaxDesk</h1>}
          {isMobile && <h1 className="sr-only">ParallaxDesk</h1>}
        </div>

        <div className="hud-pill" role="group" aria-label="Tracking mode">
          {MODE_OPTIONS.map(({ id, label, mobileLabel, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className={`mode-btn ${trackingMode === id ? 'is-active' : ''}`}
              onClick={() => void setTrackingMode(id)}
            >
              <Icon size={12} />
              {isMobile ? mobileLabel : label}
            </button>
          ))}
        </div>
      </div>

      <div className="top-hud-group">
        {!isMobile && (
          <div className="hud-telemetry" aria-live="polite">
            <span>
              DIST <strong>{distCm} cm</strong>
            </span>
            <span>
              FPS <strong>{telemetry.renderFps}</strong>
            </span>
          </div>
        )}

        {!isMobile && (
          <div className="hud-pill" role="group" aria-label="Spatial layout presets">
            {LAYOUT_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`mode-btn ${layoutPreset === opt.id ? 'is-active' : ''}`}
                onClick={() => applyLayout(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}

        <div className="hud-pill">
          <button
            type="button"
            className="icon-btn"
            style={{ width: isMobile ? 28 : 24, height: isMobile ? 28 : 24 }}
            title="Recenter head position (Space)"
            aria-label="Recenter head position"
            onClick={recenter}
          >
            <LocateFixed size={13} />
          </button>
          <button
            type="button"
            className="icon-btn"
            style={{ width: isMobile ? 28 : 24, height: isMobile ? 28 : 24 }}
            title="Screen & eye-gaze calibration"
            aria-label="Open calibration"
            onClick={() => setCalibrationOpen(true)}
          >
            <SlidersHorizontal size={13} />
          </button>

          {isElectron && (
            <div className="win-controls">
              <button
                type="button"
                className="icon-btn"
                style={{ width: 22, height: 22 }}
                aria-label="Minimize window"
                onClick={() => void window.parallaxDesktop?.windowControl('minimize')}
              >
                <Minus size={11} />
              </button>
              <button
                type="button"
                className="icon-btn"
                style={{ width: 22, height: 22 }}
                aria-label="Maximize window"
                onClick={() => void window.parallaxDesktop?.windowControl('maximize')}
              >
                <Square size={10} />
              </button>
              <button
                type="button"
                className="icon-btn"
                style={{ width: 22, height: 22 }}
                aria-label="Toggle fullscreen"
                onClick={() => void window.parallaxDesktop?.windowControl('fullscreen')}
              >
                <Maximize2 size={10} />
              </button>
              <button
                type="button"
                className="icon-btn"
                style={{ width: 22, height: 22 }}
                aria-label="Close application"
                onClick={() => void window.parallaxDesktop?.windowControl('close')}
              >
                <X size={12} />
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
