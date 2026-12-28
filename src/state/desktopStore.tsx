import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { FaceTrackerService } from '../tracking/faceTrackerService';
import { trackingBus } from '../tracking/trackingBus';
import {
  DEFAULT_CALIBRATION,
  isPhonePreset,
  type AppShortcut,
  type CalibrationConfig,
  type LayoutPresetId,
  type NoteItem,
  type SpatialWindowState,
  type SystemTelemetry,
  type ThemeId,
  type TrackingMode,
  type WindowId,
} from '../types/spatial';
import { DEFAULT_WINDOWS_SHORTCUTS } from './defaultShortcuts';

const STORAGE_KEY = 'parallaxdesk.state.v1';
const CALIBRATION_ONBOARDING_VERSION = 3;

const DEFAULT_NOTES: NoteItem[] = [
  {
    id: 'note-welcome',
    title: 'Spatial Notes',
    body: 'Lean left or right to peek around the acoustic wall slats and floating windows.\n\n• Drag any title bar to move in 1:1 depth\n• Alt + Scroll (or +/-) pushes windows in Z\n• Press Space anytime to recenter view\n• Open Camera mode in the top bar for live face & iris tracking',
    mode: 'checklist',
    checklist: [
      { id: 'c1', text: 'Try Demo Orbit or move your mouse', done: true },
      { id: 'c2', text: 'Enable Camera for live face tracking', done: false },
      { id: 'c3', text: 'Run 13-point eye-gaze calibration', done: false },
      { id: 'c4', text: 'Pin favorite Windows apps to the 3D dock', done: false },
    ],
    updatedAt: Date.now(),
  },
  {
    id: 'note-desk',
    title: 'Daily Focus',
    body: 'Keep active research pushed slightly back at -6 cm and pull the primary workspace forward near +2 cm so eye focus shifts feel natural and effortless.',
    mode: 'text',
    checklist: [],
    updatedAt: Date.now(),
  },
];

export function buildLayoutWindows(preset: LayoutPresetId): SpatialWindowState[] {
  if (preset === 'focus') {
    return [
      {
        id: 'chrono',
        title: 'Chrono',
        subtitle: 'Clock & Focus Timer',
        x: -0.17,
        y: 0.055,
        z: -0.12,
        rotY: 16,
        width: 268,
        height: 248,
        open: true,
        focused: false,
        minimized: false,
      },
      {
        id: 'launcher',
        title: 'Apps',
        subtitle: 'Windows Launcher',
        x: 0,
        y: 0.022,
        z: 0.028,
        rotY: 0,
        width: 390,
        height: 318,
        open: true,
        focused: true,
        minimized: false,
      },
      {
        id: 'notes',
        title: 'Notes',
        subtitle: 'Spatial Scratchpad',
        x: 0.175,
        y: 0.05,
        z: -0.11,
        rotY: -16,
        width: 274,
        height: 276,
        open: true,
        focused: false,
        minimized: false,
      },
      {
        id: 'tracking',
        title: 'Tracker',
        subtitle: 'Face, Gaze & System',
        x: 0.165,
        y: -0.072,
        z: -0.06,
        rotY: -12,
        width: 280,
        height: 214,
        open: false,
        focused: false,
        minimized: false,
      },
      {
        id: 'calculator',
        title: 'Calc',
        subtitle: 'Precision Calculator',
        x: -0.14,
        y: -0.062,
        z: 0.01,
        rotY: 8,
        width: 256,
        height: 300,
        open: false,
        focused: false,
        minimized: false,
      },
      {
        id: 'soundscape',
        title: 'Ambient',
        subtitle: 'Procedural Soundscape',
        x: -0.01,
        y: -0.068,
        z: -0.05,
        rotY: 0,
        width: 296,
        height: 224,
        open: false,
        focused: false,
        minimized: false,
      },
    ];
  }

  if (preset === 'cockpit') {
    return [
      {
        id: 'chrono',
        title: 'Chrono',
        subtitle: 'Clock & Focus Timer',
        x: -0.156,
        y: 0.062,
        z: 0.016,
        rotY: 16,
        width: 264,
        height: 242,
        open: true,
        focused: false,
        minimized: false,
      },
      {
        id: 'launcher',
        title: 'Apps',
        subtitle: 'Windows Launcher',
        x: 0,
        y: 0.044,
        z: -0.048,
        rotY: 0,
        width: 372,
        height: 298,
        open: true,
        focused: true,
        minimized: false,
      },
      {
        id: 'notes',
        title: 'Notes',
        subtitle: 'Spatial Scratchpad',
        x: 0.156,
        y: 0.062,
        z: 0.016,
        rotY: -16,
        width: 286,
        height: 260,
        open: true,
        focused: false,
        minimized: false,
      },
      {
        id: 'tracking',
        title: 'Tracker',
        subtitle: 'Face, Gaze & System',
        x: -0.152,
        y: -0.068,
        z: 0.018,
        rotY: 14,
        width: 288,
        height: 212,
        open: true,
        focused: false,
        minimized: false,
      },
      {
        id: 'soundscape',
        title: 'Ambient',
        subtitle: 'Procedural Soundscape',
        x: 0.152,
        y: -0.068,
        z: 0.018,
        rotY: -14,
        width: 274,
        height: 210,
        open: true,
        focused: false,
        minimized: false,
      },
      {
        id: 'calculator',
        title: 'Calc',
        subtitle: 'Precision Calculator',
        x: -0.04,
        y: -0.056,
        z: 0.024,
        rotY: 0,
        width: 252,
        height: 296,
        open: false,
        focused: false,
        minimized: false,
      },
    ];
  }

  // Default: 'studio' — airy, balanced 4-panel gallery layout
  return [
    {
      id: 'chrono',
      title: 'Chrono',
      subtitle: 'Clock & Focus Timer',
      x: -0.162,
      y: 0.056,
      z: -0.042,
      rotY: 10,
      width: 272,
      height: 254,
      open: true,
      focused: false,
      minimized: false,
    },
    {
      id: 'launcher',
      title: 'Apps',
      subtitle: 'Windows Launcher',
      x: -0.002,
      y: 0.042,
      z: -0.012,
      rotY: 0,
      width: 372,
      height: 304,
      open: true,
      focused: true,
      minimized: false,
    },
    {
      id: 'notes',
      title: 'Notes',
      subtitle: 'Spatial Scratchpad',
      x: 0.162,
      y: 0.058,
      z: -0.058,
      rotY: -10,
      width: 288,
      height: 268,
      open: true,
      focused: false,
      minimized: false,
    },
    {
      id: 'tracking',
      title: 'Tracker',
      subtitle: 'Face, Gaze & System',
      x: 0.158,
      y: -0.068,
      z: 0.016,
      rotY: -8,
      width: 290,
      height: 214,
      open: true,
      focused: false,
      minimized: false,
    },
    {
      id: 'calculator',
      title: 'Calc',
      subtitle: 'Precision Calculator',
      x: -0.156,
      y: -0.064,
      z: 0.012,
      rotY: 8,
      width: 252,
      height: 294,
      open: false,
      focused: false,
      minimized: false,
    },
    {
      id: 'soundscape',
      title: 'Ambient',
      subtitle: 'Procedural Soundscape',
      x: -0.005,
      y: -0.072,
      z: -0.036,
      rotY: 0,
      width: 294,
      height: 212,
      open: false,
      focused: false,
      minimized: false,
    },
  ];
}

interface PersistedDesktopState {
  theme: ThemeId;
  layoutPreset: LayoutPresetId;
  windows: SpatialWindowState[];
  notes: NoteItem[];
  customShortcuts: AppShortcut[];
  pinnedIds: string[];
  calibration: CalibrationConfig;
  gazeDwellEnabled: boolean;
  showGazeReticle: boolean;
  showCameraVideo: boolean;
  calibrationOnboardingDone?: boolean;
  calibrationOnboardingVersion?: number;
}

function loadPersisted(): Partial<PersistedDesktopState> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Partial<PersistedDesktopState>;
  } catch {
    return {};
  }
}

export interface DesktopToast {
  id: number;
  message: string;
  tone: 'neutral' | 'success' | 'warn';
}

interface DesktopContextValue {
  theme: ThemeId;
  setTheme: (theme: ThemeId) => void;
  layoutPreset: LayoutPresetId;
  applyLayout: (preset: LayoutPresetId) => void;
  windows: SpatialWindowState[];
  focusWindow: (id: WindowId) => void;
  toggleWindow: (id: WindowId) => void;
  closeWindow: (id: WindowId) => void;
  updateWindowPosition: (id: WindowId, x: number, y: number) => void;
  updateWindowDepth: (id: WindowId, z: number) => void;
  updateWindowYaw: (id: WindowId, rotY: number) => void;
  notes: NoteItem[];
  addNote: () => void;
  updateNote: (id: string, patch: Partial<NoteItem>) => void;
  deleteNote: (id: string) => void;
  shortcuts: AppShortcut[];
  launchShortcut: (shortcut: AppShortcut) => Promise<void>;
  addCustomShortcut: (shortcut: Omit<AppShortcut, 'id'>) => void;
  removeCustomShortcut: (id: string) => void;
  togglePinShortcut: (id: string) => void;
  pickNativeShortcut: () => Promise<void>;
  calibration: CalibrationConfig;
  updateCalibration: (patch: Partial<CalibrationConfig>) => void;
  recenter: () => void;
  trackingMode: TrackingMode;
  setTrackingMode: (mode: TrackingMode) => Promise<void>;
  gazeDwellEnabled: boolean;
  setGazeDwellEnabled: (val: boolean) => void;
  showGazeReticle: boolean;
  setShowGazeReticle: (val: boolean) => void;
  showCameraVideo: boolean;
  setShowCameraVideo: (val: boolean) => void;
  calibrationOpen: boolean;
  setCalibrationOpen: (open: boolean) => void;
  gazeWizardOpen: boolean;
  openGazeWizard: () => void;
  dismissGazeWizard: () => void;
  systemTelemetry: SystemTelemetry;
  toast: DesktopToast | null;
  notify: (message: string, tone?: DesktopToast['tone']) => void;
  tracker: FaceTrackerService;
  isElectron: boolean;
  isMobile: boolean;
  mobileActiveWindowId: WindowId | null;
  setMobileActiveWindowId: (id: WindowId | null) => void;
  mobileDepthZ: number;
  setMobileDepthZ: (z: number) => void;
}

const DesktopContext = createContext<DesktopContextValue | null>(null);

export function DesktopProvider({ children }: { children: ReactNode }) {
  const persisted = useMemo(() => loadPersisted(), []);
  const isElectron = Boolean(window.parallaxDesktop?.isElectron);
  const initialIsMobile = typeof window !== 'undefined' && window.innerWidth < 820;

  const [isMobile, setIsMobile] = useState<boolean>(initialIsMobile);
  const [mobileActiveWindowId, setMobileActiveWindowId] = useState<WindowId | null>('chrono');
  const [mobileDepthZ, setMobileDepthZState] = useState<number>(-0.018);

  const [theme, setThemeState] = useState<ThemeId>(persisted.theme ?? 'obsidian');
  const [layoutPreset, setLayoutPreset] = useState<LayoutPresetId>(persisted.layoutPreset ?? 'studio');
  const [windows, setWindows] = useState<SpatialWindowState[]>(() =>
    persisted.windows && persisted.windows.length >= 6
      ? persisted.windows
      : buildLayoutWindows('studio')
  );
  const [notes, setNotes] = useState<NoteItem[]>(() =>
    persisted.notes && persisted.notes.length > 0 ? persisted.notes : DEFAULT_NOTES
  );
  const [scannedShortcuts, setScannedShortcuts] = useState<AppShortcut[]>(DEFAULT_WINDOWS_SHORTCUTS);
  const [customShortcuts, setCustomShortcuts] = useState<AppShortcut[]>(
    persisted.customShortcuts ?? []
  );
  const [pinnedIds, setPinnedIds] = useState<string[]>(
    persisted.pinnedIds ?? DEFAULT_WINDOWS_SHORTCUTS.filter((s) => s.pinnedToDock).map((s) => s.id)
  );
  const [calibration, setCalibration] = useState<CalibrationConfig>(() => {
    const rawPreset = persisted.calibration?.screenPresetId;
    const screenPresetId =
      rawPreset && isPhonePreset(rawPreset) === initialIsMobile
        ? rawPreset
        : initialIsMobile
          ? '6.1'
          : '24';
    return {
      ...DEFAULT_CALIBRATION,
      ...persisted.calibration,
      screenPresetId,
      neutralOffset: {
        ...DEFAULT_CALIBRATION.neutralOffset,
        ...persisted.calibration?.neutralOffset,
      },
      neutralIrisOffset: {
        ...DEFAULT_CALIBRATION.neutralIrisOffset,
        ...persisted.calibration?.neutralIrisOffset,
      },
      irisParallaxStrength:
        persisted.calibration?.irisParallaxStrength ?? DEFAULT_CALIBRATION.irisParallaxStrength,
      gazeCalibration: persisted.calibration?.gazeCalibration ?? null,
      irisCalibration: persisted.calibration?.irisCalibration ?? null,
    };
  });
  const initialOnboardingDone = Boolean(
    (persisted.calibrationOnboardingVersion ?? 0) >= CALIBRATION_ONBOARDING_VERSION ||
      persisted.calibration?.gazeCalibration?.multiFeature?.version === 3
  );
  const [calibrationOnboardingDone, setCalibrationOnboardingDone] =
    useState<boolean>(initialOnboardingDone);
  const [gazeWizardOpen, setGazeWizardOpen] = useState<boolean>(!initialOnboardingDone);
  const [trackingMode, setTrackingModeState] = useState<TrackingMode>('mouse');
  const [gazeDwellEnabled, setGazeDwellEnabled] = useState<boolean>(
    persisted.gazeDwellEnabled ?? true
  );
  const [showGazeReticle, setShowGazeReticle] = useState<boolean>(
    persisted.showGazeReticle ?? true
  );
  const [showCameraVideo, setShowCameraVideoState] = useState<boolean>(
    persisted.showCameraVideo ?? false
  );
  const [calibrationOpen, setCalibrationOpen] = useState(false);
  const [toast, setToast] = useState<DesktopToast | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const setMobileDepthZ = useCallback((z: number) => {
    setMobileDepthZState(Math.max(-0.08, Math.min(0.045, z)));
  }, []);

  useEffect(() => {
    const onResize = () => {
      const nextMobile = window.innerWidth < 820;
      setIsMobile(nextMobile);
      setCalibration((prev) => {
        if (nextMobile && !isPhonePreset(prev.screenPresetId)) {
          return { ...prev, screenPresetId: '6.1' };
        }
        if (!nextMobile && isPhonePreset(prev.screenPresetId)) {
          return { ...prev, screenPresetId: '24' };
        }
        return prev;
      });
    };
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const [systemTelemetry, setSystemTelemetry] = useState<SystemTelemetry>({
    cpuPercent: 0,
    memoryUsedGb: 0,
    memoryTotalGb: 0,
    hostname: isElectron ? 'Windows PC' : 'Browser Preview',
    platform: isElectron ? window.parallaxDesktop!.platform : 'web',
    arch: 'x64',
    uptimeSeconds: 0,
    isElectron,
  });

  const trackerRef = useRef<FaceTrackerService | null>(null);
  if (!trackerRef.current) {
    trackerRef.current = new FaceTrackerService();
  }
  const tracker = trackerRef.current;

  const notify = useCallback((message: string, tone: DesktopToast['tone'] = 'neutral') => {
    setToast({ id: Date.now(), message, tone });
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 3200);
  }, []);

  // Sync theme attribute to <html>
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  // Persist user configuration to localStorage
  useEffect(() => {
    try {
      const payload: PersistedDesktopState = {
        theme,
        layoutPreset,
        windows,
        notes,
        customShortcuts,
        pinnedIds,
        calibration,
        gazeDwellEnabled,
        showGazeReticle,
        showCameraVideo,
        calibrationOnboardingDone,
        calibrationOnboardingVersion: calibrationOnboardingDone
          ? CALIBRATION_ONBOARDING_VERSION
          : (persisted.calibrationOnboardingVersion ?? 0),
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Storage quota or privacy mode
    }
  }, [
    theme,
    layoutPreset,
    windows,
    notes,
    customShortcuts,
    pinnedIds,
    calibration,
    gazeDwellEnabled,
    showGazeReticle,
    showCameraVideo,
    calibrationOnboardingDone,
    persisted.calibrationOnboardingVersion,
  ]);

  // Initialize FaceTrackerService lifecycle
  useEffect(() => {
    tracker.setCalibration(calibration);
    tracker.setShowVideo(showCameraVideo);
    tracker.setCalibrationChangeListener((nextCal) => {
      setCalibration(nextCal);
    });
    tracker.start();
    return () => {
      tracker.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    tracker.setCalibration(calibration);
  }, [tracker, calibration]);

  const setShowCameraVideo = useCallback(
    (show: boolean) => {
      setShowCameraVideoState(show);
      tracker.setShowVideo(show);
    },
    [tracker]
  );

  // Sync real Windows apps & system telemetry when running inside Electron
  useEffect(() => {
    const api = window.parallaxDesktop;
    if (!api) return;

    let alive = true;
    void api
      .scanWindowsApps()
      .then((apps) => {
        if (alive && apps && apps.length > 0) {
          setScannedShortcuts(apps);
        }
      })
      .catch((err) => {
        console.warn('[DesktopStore] Failed scanning Windows apps:', err);
      });

    const pollSystem = () => {
      void api
        .getSystemInfo()
        .then((info) => {
          if (alive) setSystemTelemetry(info);
        })
        .catch(() => {});
    };
    pollSystem();
    const timer = window.setInterval(pollSystem, 2500);
    const unsubRecenter = api.onRecenterShortcut(() => {
      tracker.recenter();
      notify('Head position recentered', 'success');
    });

    return () => {
      alive = false;
      window.clearInterval(timer);
      unsubRecenter();
    };
  }, [tracker, notify]);

  // Listen to tracking mode updates if camera gracefully falls back to mouse
  useEffect(() => {
    return trackingBus.subscribeTelemetry((snap) => {
      if (snap.mode !== trackingMode) {
        setTrackingModeState(snap.mode);
      }
      if (snap.status === 'no-camera' && trackingMode === 'camera') {
        notify('Camera unavailable — switched to Mouse Parallax', 'warn');
      }
    });
  }, [trackingMode, notify]);

  const recenter = useCallback(() => {
    tracker.recenter();
    notify('View recentered to neutral position', 'success');
  }, [tracker, notify]);

  const openGazeWizard = useCallback(() => {
    setCalibrationOpen(false);
    setGazeWizardOpen(true);
  }, []);

  const dismissGazeWizard = useCallback(() => {
    setGazeWizardOpen(false);
    setCalibrationOnboardingDone(true);
  }, []);

  // Keyboard shortcuts: Space to recenter (when not typing or calibrating), Escape to close calibration modal
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);

      if (e.code === 'Escape' && calibrationOpen && !gazeWizardOpen) {
        setCalibrationOpen(false);
        return;
      }
      if (e.code === 'Space' && !isEditing && !calibrationOpen && !gazeWizardOpen && !e.repeat) {
        e.preventDefault();
        recenter();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [calibrationOpen, gazeWizardOpen, recenter]);

  const setTheme = useCallback((next: ThemeId) => {
    setThemeState(next);
  }, []);

  const applyLayout = useCallback(
    (preset: LayoutPresetId) => {
      setLayoutPreset(preset);
      setWindows(buildLayoutWindows(preset));
      notify(`Applied ${preset.charAt(0).toUpperCase() + preset.slice(1)} spatial layout`);
    },
    [notify]
  );

  const focusWindow = useCallback((id: WindowId) => {
    setWindows((prev) =>
      prev.map((w) => ({
        ...w,
        focused: w.id === id,
        minimized: w.id === id ? false : w.minimized,
      }))
    );
  }, []);

  const toggleWindow = useCallback((id: WindowId) => {
    setWindows((prev) => {
      const target = prev.find((w) => w.id === id);
      if (!target) return prev;
      const shouldOpen = !target.open || target.minimized;
      return prev.map((w) => {
        if (w.id === id) {
          return { ...w, open: shouldOpen, minimized: false, focused: shouldOpen };
        }
        return shouldOpen ? { ...w, focused: false } : w;
      });
    });
  }, []);

  const closeWindow = useCallback((id: WindowId) => {
    setWindows((prev) =>
      prev.map((w) => (w.id === id ? { ...w, open: false, focused: false } : w))
    );
  }, []);

  const updateWindowPosition = useCallback((id: WindowId, x: number, y: number) => {
    setWindows((prev) =>
      prev.map((w) => (w.id === id ? { ...w, x, y } : w))
    );
  }, []);

  const updateWindowDepth = useCallback((id: WindowId, z: number) => {
    const clampedZ = Math.max(-0.28, Math.min(0.08, z));
    setWindows((prev) =>
      prev.map((w) => (w.id === id ? { ...w, z: clampedZ } : w))
    );
  }, []);

  const updateWindowYaw = useCallback((id: WindowId, rotY: number) => {
    const clamped = Math.max(-32, Math.min(32, rotY));
    setWindows((prev) =>
      prev.map((w) => (w.id === id ? { ...w, rotY: clamped } : w))
    );
  }, []);

  const addNote = useCallback(() => {
    const newNote: NoteItem = {
      id: `note-${Date.now()}`,
      title: `Note ${notes.length + 1}`,
      body: '',
      mode: 'text',
      checklist: [{ id: `item-${Date.now()}`, text: 'New task', done: false }],
      updatedAt: Date.now(),
    };
    setNotes((prev) => [newNote, ...prev]);
  }, [notes.length]);

  const updateNote = useCallback((id: string, patch: Partial<NoteItem>) => {
    setNotes((prev) =>
      prev.map((n) => (n.id === id ? { ...n, ...patch, updatedAt: Date.now() } : n))
    );
  }, []);

  const deleteNote = useCallback((id: string) => {
    setNotes((prev) => (prev.length <= 1 ? prev : prev.filter((n) => n.id !== id)));
  }, []);

  const shortcuts = useMemo(() => {
    const merged = [...customShortcuts, ...scannedShortcuts];
    const seen = new Set<string>();
    return merged
      .filter((s) => {
        if (seen.has(s.id)) return false;
        seen.add(s.id);
        return true;
      })
      .map((s) => ({
        ...s,
        pinnedToDock: pinnedIds.includes(s.id),
      }));
  }, [customShortcuts, scannedShortcuts, pinnedIds]);

  const launchShortcut = useCallback(
    async (shortcut: AppShortcut) => {
      const api = window.parallaxDesktop;
      if (api) {
        const res = await api.launchApp(shortcut.target, shortcut.targetType);
        if (res.ok) {
          notify(`Launched ${shortcut.name}`, 'success');
        } else {
          notify(`Could not launch ${shortcut.name}: ${res.error ?? 'Unknown error'}`, 'warn');
        }
        return;
      }

      if (shortcut.targetType === 'url' && /^https?:\/\//i.test(shortcut.target)) {
        window.open(shortcut.target, '_blank', 'noopener,noreferrer');
        notify(`Opened ${shortcut.name} in browser tab`, 'success');
      } else {
        notify(`Desktop launch simulated: ${shortcut.name} (${shortcut.target}) — run in Electron on Windows`);
      }
    },
    [notify]
  );

  const addCustomShortcut = useCallback(
    (shortcut: Omit<AppShortcut, 'id'>) => {
      const id = `custom-${Date.now()}`;
      setCustomShortcuts((prev) => [{ ...shortcut, id }, ...prev]);
      if (shortcut.pinnedToDock) {
        setPinnedIds((prev) => [...new Set([...prev, id])]);
      }
      notify(`Added shortcut: ${shortcut.name}`, 'success');
    },
    [notify]
  );

  const removeCustomShortcut = useCallback((id: string) => {
    setCustomShortcuts((prev) => prev.filter((s) => s.id !== id));
    setPinnedIds((prev) => prev.filter((p) => p !== id));
  }, []);

  const togglePinShortcut = useCallback((id: string) => {
    setPinnedIds((prev) =>
      prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id]
    );
  }, []);

  const pickNativeShortcut = useCallback(async () => {
    const api = window.parallaxDesktop;
    if (!api) {
      notify('Native .exe/.lnk picker is available inside the Electron Windows app');
      return;
    }
    const picked = await api.pickAppShortcut();
    if (!picked.canceled && picked.target && picked.name) {
      addCustomShortcut({
        name: picked.name,
        subtitle: picked.target,
        category: 'custom',
        target: picked.target,
        targetType: 'path',
        iconKey: 'app-window',
        iconDataUrl: picked.iconDataUrl,
        pinnedToDock: true,
      });
    }
  }, [addCustomShortcut, notify]);

  const updateCalibration = useCallback((patch: Partial<CalibrationConfig>) => {
    setCalibration((prev) => ({
      ...prev,
      ...patch,
      neutralOffset: patch.neutralOffset
        ? { ...prev.neutralOffset, ...patch.neutralOffset }
        : prev.neutralOffset,
      neutralIrisOffset: patch.neutralIrisOffset
        ? { ...prev.neutralIrisOffset, ...patch.neutralIrisOffset }
        : prev.neutralIrisOffset,
    }));
  }, []);

  const setTrackingMode = useCallback(
    async (mode: TrackingMode) => {
      setTrackingModeState(mode);
      await tracker.setMode(mode);
      if (mode === 'demo') {
        notify('Demo Orbit active — watching live off-axis parallax');
      } else if (mode === 'mouse') {
        notify(isMobile ? 'Touch Parallax active — swipe background to look around' : 'Mouse Parallax active');
      }
    },
    [tracker, notify, isMobile]
  );

  const value: DesktopContextValue = {
    theme,
    setTheme,
    layoutPreset,
    applyLayout,
    windows,
    focusWindow,
    toggleWindow,
    closeWindow,
    updateWindowPosition,
    updateWindowDepth,
    updateWindowYaw,
    notes,
    addNote,
    updateNote,
    deleteNote,
    shortcuts,
    launchShortcut,
    addCustomShortcut,
    removeCustomShortcut,
    togglePinShortcut,
    pickNativeShortcut,
    calibration,
    updateCalibration,
    recenter,
    trackingMode,
    setTrackingMode,
    gazeDwellEnabled,
    setGazeDwellEnabled,
    showGazeReticle,
    setShowGazeReticle,
    showCameraVideo,
    setShowCameraVideo,
    calibrationOpen,
    setCalibrationOpen,
    gazeWizardOpen,
    openGazeWizard,
    dismissGazeWizard,
    systemTelemetry,
    toast,
    notify,
    tracker,
    isElectron,
    isMobile,
    mobileActiveWindowId,
    setMobileActiveWindowId,
    mobileDepthZ,
    setMobileDepthZ,
  };

  return <DesktopContext.Provider value={value}>{children}</DesktopContext.Provider>;
}

export function useDesktop(): DesktopContextValue {
  const ctx = useContext(DesktopContext);
  if (!ctx) throw new Error('useDesktop must be used inside DesktopProvider');
  return ctx;
}
