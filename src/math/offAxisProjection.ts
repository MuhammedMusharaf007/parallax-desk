import type { PerspectiveCamera } from 'three';
import type { ScreenSizePresetId, Vec2, Vec3 } from '../types/spatial.ts';
import { isPhonePreset, SCREEN_PRESETS } from '../types/spatial.ts';

export const MIN_EYE_Z = 0.18;
export const MAX_EYE_Z = 1.4;
export const DEFAULT_EYE_Z = 0.6;
export const PHONE_EYE_Z = 0.38;
export const MAX_WINDOW_Z_OFFSET = 0.09;

export function getNeutralEyeZ(presetId: ScreenSizePresetId = '24'): number {
  return isPhonePreset(presetId) ? PHONE_EYE_Z : DEFAULT_EYE_Z;
}

export interface PhysicalScreenMetrics {
  screenW: number;
  screenH: number;
  pxPerUnit: number;
  viewportW: number;
  viewportH: number;
}

export interface FrustumBounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
  near: number;
  far: number;
}

export interface CssPerspectiveParams {
  perspectivePx: number;
  originXPx: number;
  originYPx: number;
}

export interface ProjectedPoint {
  sx: number;
  sy: number;
  scale: number;
  visible: boolean;
}

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export function computePhysicalScreenMetrics(
  viewportW: number,
  viewportH: number,
  presetId: ScreenSizePresetId = '24'
): PhysicalScreenMetrics {
  const safeW = Math.max(1, viewportW);
  const safeH = Math.max(1, viewportH);
  const preset = SCREEN_PRESETS.find((p) => p.id === presetId) ?? SCREEN_PRESETS[4];
  const diagMeters = preset.diagonalInches * 0.0254;
  const viewportAspect = safeW / safeH;
  const screenH = diagMeters / Math.hypot(1, viewportAspect);
  const screenW = screenH * viewportAspect;
  const pxPerUnit = safeH / screenH;
  return {
    screenW,
    screenH,
    pxPerUnit,
    viewportW: safeW,
    viewportH: safeH,
  };
}

export function clampEyePosition(eye: Vec3, screen: PhysicalScreenMetrics): Vec3 {
  const maxX = Math.max(0.26, screen.screenW * 0.85);
  const maxY = Math.max(0.18, screen.screenH * 0.85);
  return {
    x: clamp(eye.x, -maxX, maxX),
    y: clamp(eye.y, -maxY, maxY),
    z: clamp(eye.z, MIN_EYE_Z, MAX_EYE_Z),
  };
}

export function computeFrustumBounds(
  eye: Vec3,
  screen: PhysicalScreenMetrics,
  near = 0.05,
  far = 12
): FrustumBounds {
  const safeEyeZ = clamp(eye.z, MIN_EYE_Z, MAX_EYE_Z);
  const ratio = near / safeEyeZ;
  const halfW = screen.screenW * 0.5;
  const halfH = screen.screenH * 0.5;
  return {
    left: (-halfW - eye.x) * ratio,
    right: (halfW - eye.x) * ratio,
    top: (halfH - eye.y) * ratio,
    bottom: (-halfH - eye.y) * ratio,
    near,
    far,
  };
}

/**
 * Applies exact off-axis (asymmetric frustum) projection to a Three.js PerspectiveCamera.
 * IMPORTANT: Never call `camera.lookAt()` or `camera.updateProjectionMatrix()` afterward.
 */
export function applyOffAxisCamera(
  camera: PerspectiveCamera,
  eye: Vec3,
  screen: PhysicalScreenMetrics,
  near = 0.05,
  far = 12
): FrustumBounds {
  const safeEyeZ = clamp(eye.z, MIN_EYE_Z, MAX_EYE_Z);
  const bounds = computeFrustumBounds({ x: eye.x, y: eye.y, z: safeEyeZ }, screen, near, far);
  camera.near = near;
  camera.far = far;
  camera.position.set(eye.x, eye.y, safeEyeZ);
  camera.quaternion.identity();
  camera.updateMatrixWorld(true);
  // Three.js Matrix4.makePerspective parameter order: (left, right, top, bottom, near, far)
  camera.projectionMatrix.makePerspective(
    bounds.left,
    bounds.right,
    bounds.top,
    bounds.bottom,
    bounds.near,
    bounds.far
  );
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  return bounds;
}

/**
 * Computes exact 1:1 CSS 3D perspective and perspective-origin values synchronized
 * with `applyOffAxisCamera` so DOM spatial windows align sub-pixel with WebGL geometry.
 */
export function computeCssPerspective(
  eye: Vec3,
  screen: PhysicalScreenMetrics
): CssPerspectiveParams {
  const safeEyeZ = clamp(eye.z, MIN_EYE_Z, MAX_EYE_Z);
  return {
    perspectivePx: safeEyeZ * screen.pxPerUnit,
    originXPx: screen.viewportW * 0.5 + eye.x * screen.pxPerUnit,
    originYPx: screen.viewportH * 0.5 - eye.y * screen.pxPerUnit,
  };
}

export function clampWindowZ(wz: number, eyeZ: number): number {
  const maxAllowed = Math.min(0.18, clamp(eyeZ, MIN_EYE_Z, MAX_EYE_Z) - MAX_WINDOW_Z_OFFSET);
  return clamp(wz, -0.34, maxAllowed);
}

/**
 * Builds the exact CSS transform for a spatial DOM panel centered at world (wx, wy, wz).
 */
export function computeSpatialWindowTransform(
  worldPos: Vec3,
  rotYDeg: number,
  screen: PhysicalScreenMetrics,
  eyeZ: number
): string {
  const safeZ = clampWindowZ(worldPos.z, eyeZ);
  const tx = worldPos.x * screen.pxPerUnit;
  const ty = -worldPos.y * screen.pxPerUnit;
  const tz = safeZ * screen.pxPerUnit;
  return `translate3d(${tx.toFixed(3)}px, ${ty.toFixed(3)}px, ${tz.toFixed(3)}px) rotateY(${rotYDeg.toFixed(2)}deg) translate(-50%, -50%)`;
}

/**
 * Projects a world-space point (wx, wy, wz) into viewport pixel coordinates (+X right, +Y down)
 * matching both Three.js asymmetric frustum and CSS 3D perspective projection exactly.
 */
export function projectWorldToScreen(
  world: Vec3,
  eye: Vec3,
  screen: PhysicalScreenMetrics
): ProjectedPoint {
  const safeEyeZ = clamp(eye.z, MIN_EYE_Z, MAX_EYE_Z);
  const denom = safeEyeZ - world.z;
  if (denom <= 0.01) {
    return { sx: -9999, sy: -9999, scale: 0, visible: false };
  }
  const scale = safeEyeZ / denom;
  const projX = eye.x + (world.x - eye.x) * scale;
  const projY = eye.y + (world.y - eye.y) * scale;
  return {
    sx: screen.viewportW * 0.5 + projX * screen.pxPerUnit,
    sy: screen.viewportH * 0.5 - projY * screen.pxPerUnit,
    scale,
    visible: true,
  };
}

/**
 * Converts a 2D pointer drag delta (dxPx, dyPx) into an exact world-space translation
 * delta at depth `wz` so dragging a floating window stays locked 1:1 under the cursor.
 */
export function screenDeltaToWorldDelta(
  dxPx: number,
  dyPx: number,
  wz: number,
  eyeZ: number,
  screen: PhysicalScreenMetrics
): Vec2 {
  const safeEyeZ = clamp(eyeZ, MIN_EYE_Z, MAX_EYE_Z);
  const factor = Math.max(0.05, (safeEyeZ - wz) / safeEyeZ);
  return {
    x: (dxPx / screen.pxPerUnit) * factor,
    y: -(dyPx / screen.pxPerUnit) * factor,
  };
}

/**
 * Computes the apparent world-space position where a shadow of a window at (wx, wy, wz)
 * falls onto the recessed back wall at `wallZ`, illuminated by a light at `lightPos`.
 */
export function projectShadowOntoWall(
  windowPos: Vec3,
  wallZ: number,
  lightPos: Vec3
): Vec2 {
  const dz = lightPos.z - windowPos.z;
  if (Math.abs(dz) < 1e-4) {
    return { x: windowPos.x, y: windowPos.y };
  }
  const t = (lightPos.z - wallZ) / dz;
  return {
    x: lightPos.x + (windowPos.x - lightPos.x) * t,
    y: lightPos.y + (windowPos.y - lightPos.y) * t,
  };
}
