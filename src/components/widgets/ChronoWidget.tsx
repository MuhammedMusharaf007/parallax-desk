import { useEffect, useState } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import { useDesktop } from '../../state/desktopStore';
import type { ThemeId } from '../../types/spatial';

const PRESET_MINUTES = [25, 15, 5];

const THEME_CHIPS: Array<{ id: ThemeId; label: string; swatch: string }> = [
  { id: 'obsidian', label: 'Holo Cyan', swatch: '#38e8ff' },
  { id: 'nordic', label: 'Prism Light', swatch: '#7dd3fc' },
  { id: 'observatory', label: 'Solar Holo', swatch: '#f5b95b' },
];

export function ChronoWidget() {
  const { theme, setTheme } = useDesktop();
  const [now, setNow] = useState(() => new Date());
  const [presetIdx, setPresetIdx] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(PRESET_MINUTES[0] * 60);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [running]);

  const totalSec = PRESET_MINUTES[presetIdx] * 60;
  const progress = Math.max(0, Math.min(1, 1 - secondsLeft / totalSec));
  const circumference = 2 * Math.PI * 14;
  const dashOffset = circumference * (1 - progress);

  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const dateText = now.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });

  const mins = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const secs = String(secondsLeft % 60).padStart(2, '0');

  const cyclePreset = () => {
    const nextIdx = (presetIdx + 1) % PRESET_MINUTES.length;
    setPresetIdx(nextIdx);
    setRunning(false);
    setSecondsLeft(PRESET_MINUTES[nextIdx] * 60);
  };

  return (
    <div className="chrono-widget">
      <div className="chrono-clock-block">
        <div className="chrono-time">
          {hh}:{mm}
        </div>
        <div className="chrono-date">{dateText}</div>
      </div>

      <div className="chrono-timer">
        <div className="chrono-timer-left">
          <svg className="chrono-ring" viewBox="0 0 36 36" aria-hidden="true">
            <circle
              cx="18"
              cy="18"
              r="14"
              fill="none"
              stroke="var(--divider)"
              strokeWidth="2.5"
            />
            <circle
              cx="18"
              cy="18"
              r="14"
              fill="none"
              stroke="var(--accent)"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
            />
          </svg>
          <div>
            <div className="chrono-timer-value">
              {mins}:{secs}
            </div>
            <button
              type="button"
              className="chrono-timer-label"
              onClick={cyclePreset}
              title="Switch timer preset"
            >
              Focus · {PRESET_MINUTES[presetIdx]}m ↻
            </button>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 4 }}>
          <button
            type="button"
            className="icon-btn"
            aria-label={running ? 'Pause focus timer' : 'Start focus timer'}
            onClick={() => setRunning((r) => !r)}
          >
            {running ? <Pause size={13} /> : <Play size={13} />}
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="Reset focus timer"
            onClick={() => {
              setRunning(false);
              setSecondsLeft(PRESET_MINUTES[presetIdx] * 60);
            }}
          >
            <RotateCcw size={13} />
          </button>
        </div>
      </div>

      <div className="chrono-theme-row" role="group" aria-label="Room theme">
        {THEME_CHIPS.map((chip) => (
          <button
            key={chip.id}
            type="button"
            className={`theme-chip ${theme === chip.id ? 'is-active' : ''}`}
            onClick={() => setTheme(chip.id)}
          >
            <span className="theme-swatch" style={{ background: chip.swatch }} />
            {chip.label}
          </button>
        ))}
      </div>
    </div>
  );
}
