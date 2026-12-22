import { useEffect, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import {
  ambientAudio,
  SOUNDSCAPE_TRACKS,
  type SoundscapeId,
} from '../../audio/ambientAudio';

const BAR_COUNT = 12;

export function SoundscapeWidget() {
  const [active, setActive] = useState<SoundscapeId | null>(() => ambientAudio.getActiveTrack());
  const [volume, setVolume] = useState<number>(() => ambientAudio.getVolume());
  const [bars, setBars] = useState<number[]>(() => Array.from({ length: BAR_COUNT }, () => 0.06));

  useEffect(() => {
    const id = window.setInterval(() => {
      if (active) {
        setBars(ambientAudio.getSpectrum(BAR_COUNT));
      } else {
        setBars(Array.from({ length: BAR_COUNT }, () => 0.06));
      }
    }, 90);
    return () => window.clearInterval(id);
  }, [active]);

  const toggleTrack = (track: SoundscapeId) => {
    if (active === track) {
      ambientAudio.stop();
      setActive(null);
    } else {
      ambientAudio.play(track);
      setActive(track);
    }
  };

  return (
    <div className="sound-widget">
      <div className="sound-tracks">
        {SOUNDSCAPE_TRACKS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`sound-track-btn ${active === t.id ? 'is-active' : ''}`}
            onClick={() => toggleTrack(t.id)}
          >
            <span className="sound-track-name">{t.name}</span>
            <span className="sound-track-desc">{t.description}</span>
          </button>
        ))}
      </div>

      <div className="sound-footer">
        <button
          type="button"
          className="icon-btn"
          aria-label={active ? 'Mute soundscape' : 'Play warm rain'}
          onClick={() => (active ? toggleTrack(active) : toggleTrack('rain'))}
        >
          {active ? <Volume2 size={14} /> : <VolumeX size={14} />}
        </button>
        <input
          type="range"
          className="range-slider"
          style={{ flex: 1 }}
          min={0}
          max={1}
          step={0.02}
          value={volume}
          onChange={(e) => {
            const v = Number(e.target.value);
            setVolume(v);
            ambientAudio.setVolume(v);
          }}
          aria-label="Ambient volume"
        />
        <div className="sound-bars" aria-hidden="true">
          {bars.map((b, i) => (
            <span
              key={i}
              className="sound-bar"
              style={{ height: `${Math.max(12, Math.round(b * 100))}%` }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
