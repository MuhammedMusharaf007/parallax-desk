import {
  Calculator,
  Clock,
  Eye,
  EyeOff,
  Grid,
  Headphones,
  Layers,
  NotebookPen,
  SlidersHorizontal,
} from 'lucide-react';
import { useDesktop } from '../state/desktopStore';
import type { WindowId } from '../types/spatial';
import { renderShortcutIcon } from './widgets/AppLauncherWidget';

const DOCK_WIDGETS: Array<{ id: WindowId; label: string; icon: typeof Clock }> = [
  { id: 'chrono', label: 'Chrono', icon: Clock },
  { id: 'launcher', label: 'Apps', icon: Grid },
  { id: 'notes', label: 'Notes', icon: NotebookPen },
  { id: 'tracking', label: 'Tracker', icon: Eye },
  { id: 'calculator', label: 'Calculator', icon: Calculator },
  { id: 'soundscape', label: 'Soundscape', icon: Headphones },
];

export function SpatialDock() {
  const {
    windows,
    toggleWindow,
    shortcuts,
    launchShortcut,
    setCalibrationOpen,
    isMobile,
    isElectron,
    mobileActiveWindowId,
    setMobileActiveWindowId,
  } = useDesktop();
  const pinnedShortcuts = shortcuts.filter((s) => s.pinnedToDock).slice(0, 5);

  const handleWidgetClick = (id: WindowId) => {
    if (isMobile) {
      setMobileActiveWindowId(mobileActiveWindowId === id ? null : id);
    } else {
      toggleWindow(id);
    }
  };

  return (
    <div className="spatial-dock-anchor">
      <nav className="spatial-dock" aria-label="Spatial desktop dock">
        {DOCK_WIDGETS.map(({ id, label, icon: Icon }) => {
          const isOpen = isMobile
            ? mobileActiveWindowId === id
            : windows.some((w) => w.id === id && w.open && !w.minimized);
          return (
            <button
              key={id}
              type="button"
              className={`dock-item ${isOpen ? 'is-open' : ''}`}
              onClick={() => handleWidgetClick(id)}
              aria-label={`Toggle ${label}`}
            >
              <Icon size={isMobile ? 18 : 17} strokeWidth={1.75} />
              <span className="dock-tooltip">{label}</span>
            </button>
          );
        })}

        {isMobile && (
          <>
            <span className="dock-divider" aria-hidden="true" />
            <button
              type="button"
              className={`dock-item ${mobileActiveWindowId === null ? 'is-open' : ''}`}
              onClick={() => setMobileActiveWindowId(mobileActiveWindowId === null ? 'chrono' : null)}
              aria-label={mobileActiveWindowId === null ? 'Show floating card' : 'Pure 3D chamber view'}
              title={mobileActiveWindowId === null ? 'Show card' : 'Pure 3D Chamber'}
            >
              {mobileActiveWindowId === null ? (
                <Layers size={18} strokeWidth={1.75} />
              ) : (
                <EyeOff size={17} strokeWidth={1.75} />
              )}
              <span className="dock-tooltip">
                {mobileActiveWindowId === null ? 'Show Card' : '3D Room'}
              </span>
            </button>
          </>
        )}

        {(!isMobile || isElectron) && pinnedShortcuts.length > 0 && (
          <>
            <span className="dock-divider" aria-hidden="true" />
            {pinnedShortcuts.map((shortcut) => (
              <button
                key={shortcut.id}
                type="button"
                className="dock-item"
                onClick={() => void launchShortcut(shortcut)}
                aria-label={`Launch ${shortcut.name}`}
              >
                {shortcut.iconDataUrl ? (
                  <img src={shortcut.iconDataUrl} alt="" className="dock-app-img" />
                ) : (
                  renderShortcutIcon(shortcut, 17)
                )}
                <span className="dock-tooltip">{shortcut.name}</span>
              </button>
            ))}
          </>
        )}

        {!isMobile && (
          <>
            <span className="dock-divider" aria-hidden="true" />
            <button
              type="button"
              className="dock-item"
              onClick={() => setCalibrationOpen(true)}
              aria-label="Open calibration settings"
            >
              <SlidersHorizontal size={16} strokeWidth={1.75} />
              <span className="dock-tooltip">Calibrate</span>
            </button>
          </>
        )}
      </nav>
    </div>
  );
}
