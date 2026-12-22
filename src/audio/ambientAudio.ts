export type SoundscapeId = 'rain' | 'brown' | 'studio' | 'drone';

export interface SoundscapeTrack {
  id: SoundscapeId;
  name: string;
  description: string;
}

export const SOUNDSCAPE_TRACKS: SoundscapeTrack[] = [
  { id: 'rain', name: 'Warm Rain', description: 'Filtered soft rainfall texture' },
  { id: 'brown', name: 'Deep Brown', description: 'Low-frequency focus masking' },
  { id: 'studio', name: 'Atelier Hum', description: 'Gentle acoustic room tone' },
  { id: 'drone', name: 'Brass Drone', description: 'Warm harmonic fifth bed' },
];

class AmbientAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private currentSource: AudioNode | null = null;
  private extraNodes: AudioNode[] = [];
  private activeTrack: SoundscapeId | null = null;
  private volume = 0.42;
  private freqBins: Uint8Array<ArrayBuffer> | null = null;

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.0001;
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 64;
      this.analyser.smoothingTimeConstant = 0.82;
      this.masterGain.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
      this.freqBins = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private createNoiseBuffer(ctx: AudioContext, type: 'white' | 'brown'): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const length = sampleRate * 4;
    const buffer = ctx.createBuffer(2, length, sampleRate);

    for (let ch = 0; ch < 2; ch += 1) {
      const data = buffer.getChannelData(ch);
      if (type === 'white') {
        for (let i = 0; i < length; i += 1) {
          data[i] = Math.random() * 2 - 1;
        }
      } else {
        let lastOut = 0;
        for (let i = 0; i < length; i += 1) {
          const white = Math.random() * 2 - 1;
          data[i] = (lastOut + 0.02 * white) / 1.02;
          lastOut = data[i];
          data[i] *= 3.0;
        }
      }
    }
    return buffer;
  }

  private stopNodes(): void {
    if (this.currentSource && 'stop' in this.currentSource && typeof this.currentSource.stop === 'function') {
      try {
        (this.currentSource as AudioScheduledSourceNode).stop();
      } catch {
        // Already stopped
      }
    }
    this.currentSource?.disconnect();
    this.currentSource = null;

    for (const node of this.extraNodes) {
      if ('stop' in node && typeof (node as AudioScheduledSourceNode).stop === 'function') {
        try {
          (node as AudioScheduledSourceNode).stop();
        } catch {
          // Ignore
        }
      }
      node.disconnect();
    }
    this.extraNodes = [];
  }

  play(track: SoundscapeId): void {
    const ctx = this.ensureContext();
    this.stopNodes();
    this.activeTrack = track;

    const now = ctx.currentTime;
    if (track === 'rain') {
      const src = ctx.createBufferSource();
      src.buffer = this.createNoiseBuffer(ctx, 'white');
      src.loop = true;

      const bandpass = ctx.createBiquadFilter();
      bandpass.type = 'lowpass';
      bandpass.frequency.value = 1150;
      bandpass.Q.value = 0.6;

      const highpass = ctx.createBiquadFilter();
      highpass.type = 'highpass';
      highpass.frequency.value = 180;

      src.connect(bandpass);
      bandpass.connect(highpass);
      highpass.connect(this.masterGain!);
      src.start();
      this.currentSource = src;
      this.extraNodes.push(bandpass, highpass);
    } else if (track === 'brown') {
      const src = ctx.createBufferSource();
      src.buffer = this.createNoiseBuffer(ctx, 'brown');
      src.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 340;
      src.connect(filter);
      filter.connect(this.masterGain!);
      src.start();
      this.currentSource = src;
      this.extraNodes.push(filter);
    } else if (track === 'studio') {
      const src = ctx.createBufferSource();
      src.buffer = this.createNoiseBuffer(ctx, 'brown');
      src.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 140;
      filter.Q.value = 1.2;

      const hum = ctx.createOscillator();
      hum.type = 'sine';
      hum.frequency.value = 60;
      const humGain = ctx.createGain();
      humGain.gain.value = 0.04;

      src.connect(filter);
      filter.connect(this.masterGain!);
      hum.connect(humGain);
      humGain.connect(this.masterGain!);
      src.start();
      hum.start();
      this.currentSource = src;
      this.extraNodes.push(filter, hum, humGain);
    } else {
      // Warm harmonic fifth drone (D2 + A2 + F#3 soft shimmer)
      const freqs = [73.42, 110.0, 146.83];
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 420;
      filter.connect(this.masterGain!);
      this.extraNodes.push(filter);

      freqs.forEach((f, idx) => {
        const osc = ctx.createOscillator();
        osc.type = idx === 0 ? 'sine' : 'triangle';
        osc.frequency.value = f;
        const g = ctx.createGain();
        g.gain.value = idx === 0 ? 0.28 : idx === 1 ? 0.14 : 0.05;
        osc.connect(g);
        g.connect(filter);
        osc.start();
        this.extraNodes.push(osc, g);
      });
    }

    this.masterGain!.gain.cancelScheduledValues(now);
    this.masterGain!.gain.setValueAtTime(Math.max(0.0001, this.masterGain!.gain.value), now);
    this.masterGain!.gain.exponentialRampToValueAtTime(Math.max(0.001, this.volume * 0.55), now + 0.45);
  }

  stop(): void {
    this.activeTrack = null;
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setValueAtTime(Math.max(0.0001, this.masterGain.gain.value), now);
    this.masterGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);
    window.setTimeout(() => {
      if (this.activeTrack === null) {
        this.stopNodes();
      }
    }, 280);
  }

  setVolume(val: number): void {
    this.volume = Math.max(0, Math.min(1, val));
    if (this.ctx && this.masterGain && this.activeTrack) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(Math.max(0.001, this.volume * 0.55), now, 0.08);
    }
  }

  getVolume(): number {
    return this.volume;
  }

  getActiveTrack(): SoundscapeId | null {
    return this.activeTrack;
  }

  getLevel(): number {
    if (!this.analyser || !this.freqBins || !this.activeTrack) return 0;
    this.analyser.getByteFrequencyData(this.freqBins);
    let sum = 0;
    for (let i = 0; i < 16; i += 1) {
      sum += this.freqBins[i];
    }
    return sum / (16 * 255);
  }

  getSpectrum(bars: number): number[] {
    if (!this.analyser || !this.freqBins || !this.activeTrack) {
      return Array.from({ length: bars }, () => 0.04);
    }
    this.analyser.getByteFrequencyData(this.freqBins);
    const out: number[] = [];
    const stride = Math.max(1, Math.floor(this.freqBins.length / bars));
    for (let i = 0; i < bars; i += 1) {
      const val = this.freqBins[Math.min(this.freqBins.length - 1, i * stride)] / 255;
      out.push(Math.max(0.05, val));
    }
    return out;
  }
}

export const ambientAudio = new AmbientAudioEngine();
