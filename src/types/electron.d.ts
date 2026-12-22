import type { AppShortcut, SystemTelemetry } from './spatial';

export type WindowControlAction =
  | 'minimize'
  | 'maximize'
  | 'fullscreen'
  | 'close'
  | 'hide';

export interface LaunchAppResult {
  ok: boolean;
  error?: string;
}

export interface PickedShortcutResult {
  canceled: boolean;
  name?: string;
  target?: string;
  targetType?: 'path';
  iconDataUrl?: string;
}

export interface ParallaxDesktopAPI {
  isElectron: true;
  platform: string;
  getSystemInfo: () => Promise<SystemTelemetry>;
  scanWindowsApps: () => Promise<AppShortcut[]>;
  launchApp: (target: string, targetType?: 'path' | 'url' | 'command') => Promise<LaunchAppResult>;
  pickAppShortcut: () => Promise<PickedShortcutResult>;
  windowControl: (action: WindowControlAction) => Promise<void>;
  setAutoLaunch: (enabled: boolean) => Promise<boolean>;
  getAutoLaunch: () => Promise<boolean>;
  onRecenterShortcut: (handler: () => void) => () => void;
  onWindowStateChange: (handler: (state: { maximized: boolean; fullscreen: boolean }) => void) => () => void;
}

declare global {
  interface Window {
    parallaxDesktop?: ParallaxDesktopAPI;
  }
}

export {};
