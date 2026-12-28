import { useCallback, useEffect, useRef } from 'react';
import {
  computeCssPerspective,
  computePhysicalScreenMetrics,
  computeSpatialWindowTransform,
  projectWorldToScreen,
} from '../math/offAxisProjection';
import { useDesktop } from '../state/desktopStore';
import { trackingBus } from '../tracking/trackingBus';
import type { SpatialWindowState, WindowId } from '../types/spatial';
import { SpatialDock } from './SpatialDock';
import { SpatialWindow } from './SpatialWindow';
import { AppLauncherWidget } from './widgets/AppLauncherWidget';
import { CalculatorWidget } from './widgets/CalculatorWidget';
import { ChronoWidget } from './widgets/ChronoWidget';
import { NotesWidget } from './widgets/NotesWidget';
import { SoundscapeWidget } from './widgets/SoundscapeWidget';
import { TrackingWidget } from './widgets/TrackingWidget';

const DWELL_MS = 950;
const RETICLE_CIRCUMFERENCE = 2 * Math.PI * 12;

function renderWidgetBody(id: WindowId) {
  switch (id) {
    case 'chrono':
      return <ChronoWidget />;
    case 'launcher':
      return <AppLauncherWidget />;
    case 'notes':
      return <NotesWidget />;
    case 'tracking':
      return <TrackingWidget />;
    case 'calculator':
      return <CalculatorWidget />;
    case 'soundscape':
      return <SoundscapeWidget />;
  }
}

export function SpatialStage() {
  const {
    windows,
    focusWindow,
    closeWindow,
    updateWindowPosition,
    updateWindowDepth,
    calibration,
    gazeDwellEnabled,
    showGazeReticle,
    calibrationOpen,
    gazeWizardOpen,
    isMobile,
    mobileActiveWindowId,
    setMobileActiveWindowId,
    mobileDepthZ,
    setMobileDepthZ,
  } = useDesktop();

  const stageRef = useRef<HTMLDivElement | null>(null);
  const reticleRef = useRef<HTMLDivElement | null>(null);
  const ringRef = useRef<SVGCircleElement | null>(null);
  const windowElsRef = useRef<Map<WindowId, HTMLDivElement>>(new Map());
  const windowsRef = useRef<SpatialWindowState[]>(windows);
  const liftMapRef = useRef<Map<WindowId, number>>(new Map());
  const presetRef = useRef(calibration.screenPresetId);
  const irisStrengthRef = useRef(calibration.irisParallaxStrength ?? 0.55);
  const mobileRef = useRef({ isMobile, mobileActiveWindowId, mobileDepthZ });
  const dwellRef = useRef<{ targetId: WindowId | null; sinceMs: number; triggered: boolean }>({
    targetId: null,
    sinceMs: 0,
    triggered: false,
  });
  const flagsRef = useRef({ gazeDwellEnabled, showGazeReticle, calibrationOpen, gazeWizardOpen });

  useEffect(() => {
    windowsRef.current = windows;
  }, [windows]);

  useEffect(() => {
    presetRef.current = calibration.screenPresetId;
  }, [calibration.screenPresetId]);

  useEffect(() => {
    irisStrengthRef.current = calibration.irisParallaxStrength ?? 0.55;
  }, [calibration.irisParallaxStrength]);

  useEffect(() => {
    mobileRef.current = { isMobile, mobileActiveWindowId, mobileDepthZ };
  }, [isMobile, mobileActiveWindowId, mobileDepthZ]);

  useEffect(() => {
    flagsRef.current = { gazeDwellEnabled, showGazeReticle, calibrationOpen, gazeWizardOpen };
  }, [gazeDwellEnabled, showGazeReticle, calibrationOpen, gazeWizardOpen]);

  const registerEl = useCallback((id: WindowId, el: HTMLDivElement | null) => {
    if (el) {
      windowElsRef.current.set(id, el);
    } else {
      windowElsRef.current.delete(id);
    }
  }, []);

  useEffect(() => {
    let rafId = 0;
    const syncFrame = (nowMs: number) => {
      const stage = stageRef.current;
      if (stage) {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const screen = computePhysicalScreenMetrics(vw, vh, presetRef.current);
        const state = trackingBus.current;
        const mob = mobileRef.current;

        // 1. Synchronized CSS 3D perspective & perspective-origin
        const css = computeCssPerspective(state.effectiveEye, screen);
        stage.style.perspective = `${css.perspectivePx.toFixed(2)}px`;
        stage.style.perspectiveOrigin = `${css.originXPx.toFixed(2)}px ${css.originYPx.toFixed(2)}px`;

        // 1b. Update eye-angle reactive holographic sheen (zero React re-renders)
        const hx = Math.max(-1, Math.min(1, state.effectiveEye.x / Math.max(0.04, screen.screenW * 0.35)));
        const hy = Math.max(-1, Math.min(1, state.effectiveEye.y / Math.max(0.04, screen.screenH * 0.35)));
        const rootStyle = document.documentElement.style;
        rootStyle.setProperty('--holo-angle', `${(128 + hx * 42 - hy * 28).toFixed(1)}deg`);
        rootStyle.setProperty('--holo-x', `${(50 + hx * 38).toFixed(1)}%`);
        rootStyle.setProperty('--holo-y', `${(50 - hy * 38).toFixed(1)}%`);

        if (mob.isMobile) {
          state.gazeTargetWindowId = mob.mobileActiveWindowId;
          state.gazeDwellProgress = 0;
          if (mob.mobileActiveWindowId) {
            const el = windowElsRef.current.get(mob.mobileActiveWindowId);
            if (el) {
              const unitScale = Math.max(
                0.28,
                Math.min(1.15, Math.min(screen.screenW, screen.screenH) / 0.299)
              );
              const cameraFaceActive = state.mode === 'camera' && state.faceDetected;
              const targetLift = cameraFaceActive ? 0.005 : 0;
              const irisStrength = cameraFaceActive
                ? Math.max(0, Math.min(1, irisStrengthRef.current))
                : 0;
              const rotY = state.irisGaze.x * 5.5 * irisStrength;
              el.style.transform = computeSpatialWindowTransform(
                { x: 0, y: 0.005 * unitScale, z: mob.mobileDepthZ + targetLift },
                rotY,
                screen,
                state.effectiveEye.z
              );
              el.classList.remove('is-gazed');
            }
          }
        } else {
          // 2. Eye-gaze hit testing across open spatial windows
          const gxPx = state.gazeScreenPx.x;
          const gyPx = state.gazeScreenPx.y;
          let hitId: WindowId | null = null;
          let hitScore = -Infinity;

          for (const win of windowsRef.current) {
            if (!win.open || win.minimized) continue;
            const p = projectWorldToScreen({ x: win.x, y: win.y, z: win.z }, state.effectiveEye, screen);
            if (!p.visible) continue;
            const hw = (win.width * p.scale) * 0.5;
            const hh = (win.height * p.scale) * 0.5;
            if (gxPx >= p.sx - hw && gxPx <= p.sx + hw && gyPx >= p.sy - hh && gyPx <= p.sy + hh) {
              const zPriority = win.z * 10 + (win.focused ? 0.5 : 0);
              if (zPriority > hitScore) {
                hitScore = zPriority;
                hitId = win.id;
              }
            }
          }

          state.gazeTargetWindowId = hitId;

          // Dwell-to-focus logic (only when active in camera mode and dwell enabled)
          let dwellProgress = 0;
          if (
            flagsRef.current.gazeDwellEnabled &&
            !flagsRef.current.calibrationOpen &&
            !flagsRef.current.gazeWizardOpen &&
            state.mode === 'camera' &&
            state.faceDetected &&
            hitId
          ) {
            if (dwellRef.current.targetId !== hitId) {
              dwellRef.current = { targetId: hitId, sinceMs: nowMs, triggered: false };
            } else {
              const elapsed = nowMs - dwellRef.current.sinceMs;
              dwellProgress = Math.min(1, elapsed / DWELL_MS);
              if (dwellProgress >= 1 && !dwellRef.current.triggered) {
                dwellRef.current.triggered = true;
                const targetWin = windowsRef.current.find((w) => w.id === hitId);
                if (targetWin && !targetWin.focused) {
                  focusWindow(hitId);
                }
              }
            }
          } else {
            dwellRef.current = { targetId: hitId, sinceMs: nowMs, triggered: false };
          }
          state.gazeDwellProgress = dwellProgress;

          // 3. Apply 60fps per-window off-axis transform with subtle eye-gaze lift
          for (const win of windowsRef.current) {
            const el = windowElsRef.current.get(win.id);
            if (!el || !win.open || win.minimized) continue;
            const isGazed = state.mode === 'camera' && state.faceDetected && hitId === win.id;
            const targetLift = isGazed ? 0.015 : 0;
            const curLift = liftMapRef.current.get(win.id) ?? 0;
            const nextLift = curLift + (targetLift - curLift) * 0.14;
            liftMapRef.current.set(win.id, nextLift);

            el.style.transform = computeSpatialWindowTransform(
              { x: win.x, y: win.y, z: win.z + nextLift },
              win.rotY,
              screen,
              state.effectiveEye.z
            );
            if (isGazed) {
              el.classList.add('is-gazed');
            } else {
              el.classList.remove('is-gazed');
            }
          }
        }

        // 4. Update subtle eye-gaze reticle
        const reticle = reticleRef.current;
        if (reticle) {
          const shouldShow =
            flagsRef.current.showGazeReticle &&
            !flagsRef.current.calibrationOpen &&
            !flagsRef.current.gazeWizardOpen &&
            (state.mode === 'demo' || (state.mode === 'camera' && state.faceDetected));
          reticle.style.opacity = shouldShow ? '1' : '0';
          reticle.style.transform = `translate3d(${state.gazeScreenPx.x.toFixed(1)}px, ${state.gazeScreenPx.y.toFixed(1)}px, 0)`;
          if (ringRef.current) {
            ringRef.current.style.strokeDashoffset = `${(
              RETICLE_CIRCUMFERENCE * (1 - state.gazeDwellProgress)
            ).toFixed(2)}`;
          }
        }
      }
      rafId = requestAnimationFrame(syncFrame);
    };
    rafId = requestAnimationFrame(syncFrame);
    return () => cancelAnimationFrame(rafId);
  }, [focusWindow]);

  const activeMobileWin = isMobile && mobileActiveWindowId
    ? windows.find((w) => w.id === mobileActiveWindowId) ?? null
    : null;

  const mobileCardW = typeof window !== 'undefined' ? Math.min(340, window.innerWidth - 36) : 340;
  const mobileCardH = typeof window !== 'undefined' ? Math.min(410, window.innerHeight - 178) : 380;

  return (
    <>
      <div ref={stageRef} className="spatial-stage" role="main" aria-label="3D spatial desktop">
        <div className="spatial-plane">
          {isMobile ? (
            activeMobileWin && (
              <SpatialWindow
                key={activeMobileWin.id}
                win={{
                  ...activeMobileWin,
                  x: 0,
                  y: 0,
                  z: mobileDepthZ,
                  rotY: 0,
                  width: mobileCardW,
                  height: mobileCardH,
                  focused: true,
                }}
                screenPresetId={calibration.screenPresetId}
                registerEl={registerEl}
                onFocus={focusWindow}
                onClose={() => setMobileActiveWindowId(null)}
                onMove={updateWindowPosition}
                onDepthChange={(_id, z) => setMobileDepthZ(z)}
                isMobile
              >
                {renderWidgetBody(activeMobileWin.id)}
              </SpatialWindow>
            )
          ) : (
            windows
              .filter((win) => win.open && !win.minimized)
              .map((win) => (
                <SpatialWindow
                  key={win.id}
                  win={win}
                  screenPresetId={calibration.screenPresetId}
                  registerEl={registerEl}
                  onFocus={focusWindow}
                  onClose={closeWindow}
                  onMove={updateWindowPosition}
                  onDepthChange={updateWindowDepth}
                >
                  {renderWidgetBody(win.id)}
                </SpatialWindow>
              ))
          )}
        </div>
        <SpatialDock />
      </div>

      <div ref={reticleRef} className="gaze-reticle" style={{ opacity: 0 }} aria-hidden="true">
        <svg className="gaze-reticle-ring" viewBox="0 0 32 32">
          <circle
            cx="16"
            cy="16"
            r="12"
            fill="none"
            stroke="rgba(var(--accent-rgb), 0.36)"
            strokeWidth="1.1"
          />
          <line x1="16" y1="0.5" x2="16" y2="4.2" stroke="var(--accent)" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="16" y1="27.8" x2="16" y2="31.5" stroke="var(--accent)" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="0.5" y1="16" x2="4.2" y2="16" stroke="var(--accent)" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="27.8" y1="16" x2="31.5" y2="16" stroke="var(--accent)" strokeWidth="1.2" strokeLinecap="round" />
          <circle
            ref={ringRef}
            cx="16"
            cy="16"
            r="12"
            fill="none"
            stroke="var(--accent)"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeDasharray={2 * Math.PI * 12}
            strokeDashoffset={2 * Math.PI * 12}
          />
        </svg>
        <span className="gaze-reticle-dot" />
      </div>
    </>
  );
}
