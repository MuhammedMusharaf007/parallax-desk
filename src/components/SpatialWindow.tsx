import { useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type WheelEvent } from 'react';
import { Minus, Plus, X } from 'lucide-react';
import {
  computePhysicalScreenMetrics,
  screenDeltaToWorldDelta,
} from '../math/offAxisProjection';
import { trackingBus } from '../tracking/trackingBus';
import type { ScreenSizePresetId, SpatialWindowState, WindowId } from '../types/spatial';

interface SpatialWindowProps {
  win: SpatialWindowState;
  screenPresetId: ScreenSizePresetId;
  registerEl: (id: WindowId, el: HTMLDivElement | null) => void;
  onFocus: (id: WindowId) => void;
  onClose: (id: WindowId) => void;
  onMove: (id: WindowId, x: number, y: number) => void;
  onDepthChange: (id: WindowId, z: number) => void;
  isMobile?: boolean;
  children: ReactNode;
}

export function SpatialWindow({
  win,
  screenPresetId,
  registerEl,
  onFocus,
  onClose,
  onMove,
  onDepthChange,
  isMobile = false,
  children,
}: SpatialWindowProps) {
  const [dragging, setDragging] = useState(false);
  const dragStateRef = useRef<{
    startClientX: number;
    startClientY: number;
    startWorldX: number;
    startWorldY: number;
    pointerId: number;
  } | null>(null);

  const handleHeaderPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (isMobile) return;
    if ((e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    onFocus(win.id);
    dragStateRef.current = {
      startClientX: e.clientX,
      startClientY: e.clientY,
      startWorldX: win.x,
      startWorldY: win.y,
      pointerId: e.pointerId,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
  };

  const handleHeaderPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (isMobile) return;
    const state = dragStateRef.current;
    if (!state || state.pointerId !== e.pointerId) return;
    const screen = computePhysicalScreenMetrics(
      window.innerWidth,
      window.innerHeight,
      screenPresetId
    );
    const dx = e.clientX - state.startClientX;
    const dy = e.clientY - state.startClientY;
    const dWorld = screenDeltaToWorldDelta(dx, dy, win.z, trackingBus.current.eye.z, screen);
    const maxX = screen.screenW * 0.44;
    const maxY = screen.screenH * 0.42;
    const nx = Math.max(-maxX, Math.min(maxX, state.startWorldX + dWorld.x));
    const ny = Math.max(-maxY, Math.min(maxY, state.startWorldY + dWorld.y));
    onMove(win.id, nx, ny);
  };

  const handleHeaderPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const state = dragStateRef.current;
    if (!state || state.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragStateRef.current = null;
    setDragging(false);
  };

  const handleWheel = (e: WheelEvent<HTMLDivElement>) => {
    if (!e.altKey) return;
    e.preventDefault();
    e.stopPropagation();
    const step = isMobile ? (e.deltaY < 0 ? 0.008 : -0.008) : e.deltaY < 0 ? 0.015 : -0.015;
    onDepthChange(win.id, win.z + step);
  };

  const depthStep = isMobile ? 0.008 : 0.02;
  const depthCmVal = isMobile ? (win.z * 100).toFixed(1) : String(Math.round(win.z * 100));
  const depthLabel = win.z > 0.0005 ? `+${depthCmVal} cm` : `${depthCmVal} cm`;

  return (
    <div
      ref={(el) => registerEl(win.id, el)}
      className={`spatial-window ${win.focused ? 'is-focused' : ''} ${dragging ? 'is-dragging' : ''} ${isMobile ? 'is-mobile-card' : ''}`}
      data-window-id={win.id}
      style={{
        width: `${win.width}px`,
        height: `${win.height}px`,
        zIndex: win.focused ? 30 : Math.round((win.z + 0.35) * 40),
      }}
      onPointerDown={() => onFocus(win.id)}
      onWheel={handleWheel}
    >
      <div
        className="window-header"
        onPointerDown={handleHeaderPointerDown}
        onPointerMove={handleHeaderPointerMove}
        onPointerUp={handleHeaderPointerUp}
        onPointerCancel={handleHeaderPointerUp}
      >
        <div className="window-title-group">
          <span className="window-title">{win.title}</span>
          <span className="window-depth-chip" title="Z-depth relative to glass (Alt+Scroll)">
            {depthLabel}
          </span>
        </div>
        <div className="window-controls">
          <button
            type="button"
            className="icon-btn"
            title={`Push deeper (-${isMobile ? '0.8' : '2'} cm)`}
            aria-label={`Push ${win.title} deeper`}
            onClick={() => onDepthChange(win.id, win.z - depthStep)}
          >
            <Minus size={isMobile ? 13 : 11} />
          </button>
          <button
            type="button"
            className="icon-btn"
            title={`Bring closer (+${isMobile ? '0.8' : '2'} cm)`}
            aria-label={`Bring ${win.title} closer`}
            onClick={() => onDepthChange(win.id, win.z + depthStep)}
          >
            <Plus size={isMobile ? 13 : 11} />
          </button>
          <button
            type="button"
            className="icon-btn"
            title={isMobile ? 'Hide to 3D Chamber View' : `Close ${win.title}`}
            aria-label={isMobile ? 'Hide card to view 3D chamber' : `Close ${win.title}`}
            onClick={() => onClose(win.id)}
          >
            <X size={isMobile ? 14 : 12} />
          </button>
        </div>
      </div>
      <div className="window-body">{children}</div>
    </div>
  );
}
