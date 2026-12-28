export type ThemeId = 'obsidian' | 'nordic' | 'observatory';

export type TrackingMode = 'camera' | 'mouse' | 'demo';

export type LayoutPresetId = 'studio' | 'focus' | 'cockpit';

export type CameraMountPosition = 'top' | 'center' | 'bottom';

export type ScreenSizePresetId = '6.1' | '6.7' | '14' | '15.6' | '24' | '27' | '32';

export type WindowId =
  | 'chrono'
  | 'notes'
  | 'launcher'
  | 'tracking'
  | 'calculator'
  | 'soundscape';

export interface Vec2 {
  x: number;
  y: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface SpatialWindowState {
  id: WindowId;
  title: string;
  subtitle: string;
  /** World X in meters from center of monitor (+right). */
  x: number;
  /** World Y in meters from center of monitor (+up). */
  y: number;
  /** World Z in meters from monitor glass plane (+toward viewer, -into room). */
  z: number;
  /** Optional Y-axis yaw rotation in degrees. */
  rotY: number;
  /** CSS pixel width at z = 0 plane. */
  width: number;
  /** CSS pixel height at z = 0 plane. */
  height: number;
  open: boolean;
  focused: boolean;
  minimized: boolean;
}

export interface AppShortcut {
  id: string;
  name: string;
  subtitle: string;
  category: 'pinned' | 'installed' | 'system' | 'custom';
  target: string;
  targetType: 'path' | 'url' | 'command';
  iconKey: string;
  iconDataUrl?: string;
  pinnedToDock: boolean;
  accent?: string;
}

export interface NoteItem {
  id: string;
  title: string;
  body: string;
  mode: 'text' | 'checklist';
  checklist: Array<{ id: string; text: string; done: boolean }>;
  updatedAt: number;
}

export interface GazeFeatureVector {
  irisX: number;
  irisY: number;
  bsX: number;
  bsY: number;
  lidY: number;
  /** Lower-lid-to-iris vertical gap normalized by eye width (optional for v2 compatibility). */
  apertureY?: number;
  yaw: number;
  pitch: number;
}

export interface MultiFeatureGazeModel {
  /** Model schema version (undefined/2 = v2 linear, 3 = v3 with apertureY & optional nonlinear quad terms). */
  version?: number;
  nonlinearMode?: 'none' | 'iris_quad' | 'bs_quad';
  featureDimsX?: number;
  featureDimsY?: number;
  /** Standardized linear weights for screen X: [irisX, bsX, irisY, (...quad), intercept] */
  weightsX: number[];
  meansX: number[];
  scalesX: number[];
  lambdaX: number;
  /** Standardized linear weights for screen Y: [irisY, bsY, lidY, (apertureY), irisX, (...quad), intercept] */
  weightsY: number[];
  meansY: number[];
  scalesY: number[];
  lambdaY: number;
}

export interface GazeCalibrationMatrix {
  /** Affine mapping (in standardized space when scaleX/scaleY are set): screenX = ax*zx + bx*zy + cx (+ quadratic) */
  ax: number;
  bx: number;
  cx: number;
  /** Affine mapping: screenY = ay*zx + by*zy + cy (+ quadratic) */
  ay: number;
  by: number;
  cy: number;
  /** Optional quadratic polynomial terms for zx^2, zy^2, zx*zy */
  dxx?: number;
  dyy?: number;
  dxy?: number;
  exx?: number;
  eyy?: number;
  exy?: number;
  /** Optional standardization parameters used during ridge polynomial fitting */
  meanX?: number;
  meanY?: number;
  scaleX?: number;
  scaleY?: number;
  /** Optional multi-feature LOOCV ridge model (v2 / v3 calibration) */
  multiFeature?: MultiFeatureGazeModel;
  loocvErrorX?: number;
  loocvErrorY?: number;
  r2X?: number;
  r2Y?: number;
  residual: number;
  samplesCount: number;
  calibratedAt: number;
}

export interface CalibrationConfig {
  screenPresetId: ScreenSizePresetId;
  cameraMount: CameraMountPosition;
  cameraFovDeg: number;
  ipdMeters: number;
  neutralOffset: Vec3;
  neutralIrisOffset: Vec2;
  depthSensitivity: number;
  irisParallaxStrength: number;
  gazeCalibration: GazeCalibrationMatrix | null;
  irisCalibration: GazeCalibrationMatrix | null;
}

export interface TrackingState {
  /** Smoothed viewer head eye position in physical meters. */
  eye: Vec3;
  /** Head eye position + optional iris-coupled look-around offset used for 3D projection. */
  effectiveEye: Vec3;
  /** Unsmoothed estimated viewer eye position in meters. */
  rawEye: Vec3;
  /** Normalized combined gaze vector in [-1, 1] (+X right, +Y down in screen space). */
  gaze: Vec2;
  /** Pure iris + eye-look blendshape gaze in [-1, 1], independent of head angle. */
  irisGaze: Vec2;
  /** Uncalibrated raw iris + blendshape signal before neutral offset or calibration. */
  rawIrisGaze: Vec2;
  /** Uncalibrated raw gaze vector before affine/polynomial calibration. */
  rawGaze: Vec2;
  /** Uncalibrated multi-feature eye signal vector for LOOCV ridge calibration. */
  gazeFeatures: GazeFeatureVector;
  /** Confidence (0..1) of the sub-pixel optical iris refiner on the live camera crop. */
  opticalIrisConfidence: number;
  /** Monotonic sequence counter incremented on each processed camera frame with a valid face. */
  cameraFrameSeq: number;
  /** Estimated head yaw in radians (+looking right). */
  yaw: number;
  /** Estimated head pitch in radians (+looking up). */
  pitch: number;
  /** Estimated head roll in radians. */
  roll: number;
  isBlinking: boolean;
  blinkLeft: number;
  blinkRight: number;
  faceDetected: boolean;
  trackingFps: number;
  renderFps: number;
  mode: TrackingMode;
  status: 'idle' | 'initializing' | 'active' | 'no-camera' | 'error';
  statusMessage: string;
  delegate: 'GPU' | 'CPU' | 'NONE';
  modelSource: 'local' | 'cdn' | 'none';
  gazeTargetWindowId: WindowId | null;
  gazeDwellProgress: number;
  gazeScreenPx: Vec2;
  timestampMs: number;
}

export interface SystemTelemetry {
  cpuPercent: number;
  memoryUsedGb: number;
  memoryTotalGb: number;
  hostname: string;
  platform: string;
  arch: string;
  uptimeSeconds: number;
  isElectron: boolean;
}

export interface ScreenPreset {
  id: ScreenSizePresetId;
  label: string;
  diagonalInches: number;
  aspectW: number;
  aspectH: number;
}

export const SCREEN_PRESETS: ScreenPreset[] = [
  { id: '6.1', label: '6.1" Phone', diagonalInches: 6.1, aspectW: 9, aspectH: 19.5 },
  { id: '6.7', label: '6.7" Phone', diagonalInches: 6.7, aspectW: 9, aspectH: 19.5 },
  { id: '14', label: '14" Laptop', diagonalInches: 14, aspectW: 16, aspectH: 10 },
  { id: '15.6', label: '15.6" Laptop', diagonalInches: 15.6, aspectW: 16, aspectH: 9 },
  { id: '24', label: '24" Desktop', diagonalInches: 24, aspectW: 16, aspectH: 9 },
  { id: '27', label: '27" QHD', diagonalInches: 27, aspectW: 16, aspectH: 9 },
  { id: '32', label: '32" Studio', diagonalInches: 32, aspectW: 16, aspectH: 9 },
];

export function isPhonePreset(id: ScreenSizePresetId): boolean {
  return id === '6.1' || id === '6.7';
}

export const DEFAULT_CALIBRATION: CalibrationConfig = {
  screenPresetId: '24',
  cameraMount: 'top',
  cameraFovDeg: 58,
  ipdMeters: 0.063,
  neutralOffset: { x: 0, y: 0, z: 0 },
  neutralIrisOffset: { x: 0, y: 0 },
  depthSensitivity: 1.0,
  irisParallaxStrength: 0.55,
  gazeCalibration: null,
  irisCalibration: null,
};
