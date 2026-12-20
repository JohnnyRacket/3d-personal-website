import type { SurfaceType } from '../types/game';

/**
 * Pure Web Audio API procedural synthesizer for warm, crisp BotW-style golf audio.
 * Zero external assets; safe in SSR and headless browsers.
 */
const AMBIENT_MAX_GAIN = 0.028;

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private ambientBuffer: AudioBuffer | null = null;
  private ambientMasterGain: GainNode | null = null;
  private ambientStarted = false;
  private suspendTimer: number | null = null;
  private muted = false;
  private paused = false;

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx) {
      if (muted) {
        this.updateAmbientGain(this.ctx, 0.12);
      } else if (!this.paused) {
        this.clearSuspendTimer();
        if (this.ctx.state === 'suspended') {
          void this.ctx.resume().catch(() => {});
        }
        this.startAmbient(this.ctx);
        this.updateAmbientGain(this.ctx, 0.35);
      }
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    this.clearSuspendTimer();

    const ctx = this.ctx;
    if (!ctx) return;

    if (paused) {
      this.updateAmbientGain(ctx, 0.08);
      if (typeof window !== 'undefined') {
        this.suspendTimer = window.setTimeout(() => {
          this.suspendTimer = null;
          if (this.paused && this.ctx && this.ctx.state === 'running') {
            void this.ctx.suspend().catch(() => {});
          }
        }, 110);
      }
    } else if (!this.muted) {
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      this.startAmbient(ctx);
      this.updateAmbientGain(ctx, 0.35);
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    if (!this.muted && !this.paused) {
      this.unlock();
      this.playUiTick();
    }
    return this.muted;
  }

  public unlock(): void {
    this.ensureContext();
  }

  private clearSuspendTimer(): void {
    if (this.suspendTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.suspendTimer);
      this.suspendTimer = null;
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.muted || this.paused) return null;
    if (typeof window === 'undefined') return null;

    try {
      this.clearSuspendTimer();
      if (!this.ctx) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      if (!this.noiseBuffer) {
        this.noiseBuffer = this.buildNoiseBuffer(this.ctx);
      }
      this.startAmbient(this.ctx);
      this.updateAmbientGain(this.ctx, 0.45);
      return this.ctx;
    } catch {
      return null;
    }
  }

  private buildAmbientNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 4.0);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    // Warm pink-ish noise via simple leaky integration for organic ocean surf & breeze
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.09) * 1.4));
    }
    // Gentle seamless loop crossfade at edges
    const fade = Math.floor(ctx.sampleRate * 0.15);
    for (let i = 0; i < fade; i++) {
      const t = i / fade;
      data[length - fade + i] = data[length - fade + i] * (1 - t) + data[i] * t;
    }
    return buffer;
  }

  private startAmbient(ctx: AudioContext): void {
    if (this.ambientStarted) return;
    try {
      if (!this.ambientBuffer) {
        this.ambientBuffer = this.buildAmbientNoiseBuffer(ctx);
      }

      const master = ctx.createGain();
      master.gain.setValueAtTime(0.0001, ctx.currentTime);
      master.connect(ctx.destination);
      this.ambientMasterGain = master;

      // Soft ocean surf swells modulated by a slow ~0.11 Hz sine LFO
      const surfSrc = ctx.createBufferSource();
      surfSrc.buffer = this.ambientBuffer;
      surfSrc.loop = true;

      const surfFilter = ctx.createBiquadFilter();
      surfFilter.type = 'lowpass';
      surfFilter.frequency.setValueAtTime(360, ctx.currentTime);
      surfFilter.Q.setValueAtTime(0.7, ctx.currentTime);

      const surfGain = ctx.createGain();
      surfGain.gain.setValueAtTime(0.46, ctx.currentTime);

      const surfLfo = ctx.createOscillator();
      surfLfo.type = 'sine';
      surfLfo.frequency.setValueAtTime(0.11, ctx.currentTime);
      const surfLfoGain = ctx.createGain();
      surfLfoGain.gain.setValueAtTime(0.32, ctx.currentTime);
      surfLfo.connect(surfLfoGain);
      surfLfoGain.connect(surfGain.gain);

      surfSrc.connect(surfFilter);
      surfFilter.connect(surfGain);
      surfGain.connect(master);

      // Faint soft coastal breeze bed
      const breezeSrc = ctx.createBufferSource();
      breezeSrc.buffer = this.ambientBuffer;
      breezeSrc.loop = true;

      const breezeFilter = ctx.createBiquadFilter();
      breezeFilter.type = 'bandpass';
      breezeFilter.frequency.setValueAtTime(680, ctx.currentTime);
      breezeFilter.Q.setValueAtTime(0.6, ctx.currentTime);

      const breezeGain = ctx.createGain();
      breezeGain.gain.setValueAtTime(0.18, ctx.currentTime);

      const breezeLfo = ctx.createOscillator();
      breezeLfo.type = 'sine';
      breezeLfo.frequency.setValueAtTime(0.07, ctx.currentTime);
      const breezeLfoGain = ctx.createGain();
      breezeLfoGain.gain.setValueAtTime(0.07, ctx.currentTime);
      breezeLfo.connect(breezeLfoGain);
      breezeLfoGain.connect(breezeGain.gain);

      breezeSrc.connect(breezeFilter);
      breezeFilter.connect(breezeGain);
      breezeGain.connect(master);

      const now = ctx.currentTime;
      surfSrc.start(now);
      surfLfo.start(now);
      breezeSrc.start(now, 1.3);
      breezeLfo.start(now);

      this.ambientStarted = true;
    } catch {
      // Never break gameplay on restricted audio backends
    }
  }

  private updateAmbientGain(ctx: AudioContext, fadeSeconds: number): void {
    const master = this.ambientMasterGain;
    if (!master) return;
    try {
      const now = ctx.currentTime;
      const target = this.muted || this.paused ? 0.0001 : AMBIENT_MAX_GAIN;
      master.gain.cancelScheduledValues(now);
      master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), now);
      master.gain.exponentialRampToValueAtTime(target, now + Math.max(0.02, fadeSeconds));
    } catch {
      // Ignore scheduling errors on restricted audio backends
    }
  }

  private buildNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 1.2);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private withCtx(fn: (ctx: AudioContext, now: number) => void): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    try {
      fn(ctx, ctx.currentTime);
    } catch {
      // Never break gameplay on restricted audio backends
    }
  }

  private playTone(
    ctx: AudioContext,
    startTime: number,
    freqStart: number,
    freqEnd: number,
    duration: number,
    volume: number,
    type: OscillatorType = 'sine'
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freqStart), startTime);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), startTime + duration);
    }

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + Math.min(0.012, duration * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  private playNoise(
    ctx: AudioContext,
    startTime: number,
    duration: number,
    volume: number,
    filterType: BiquadFilterType,
    freqStart: number,
    freqEnd: number,
    q = 1.2
  ): void {
    if (!this.noiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.setValueAtTime(q, startTime);
    filter.frequency.setValueAtTime(Math.max(60, freqStart), startTime);
    if (freqEnd !== freqStart) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(60, freqEnd), startTime + duration);
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + Math.min(0.015, duration * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(startTime);
    src.stop(startTime + duration + 0.02);
  }

  public playClubHit(power: number): void {
    const p = Math.min(1, Math.max(0.12, power));
    this.withCtx((ctx, now) => {
      // Crisp club whoosh
      this.playNoise(ctx, now, 0.14 + p * 0.06, 0.11 + p * 0.11, 'bandpass', 650, 2200, 1.4);
      // Warm metallic iron strike transient
      this.playTone(ctx, now + 0.015, 290 + p * 120, 110, 0.075, 0.18 + p * 0.1, 'triangle');
      // Subtle sweet-spot click
      this.playTone(ctx, now + 0.015, 1650 + p * 420, 820, 0.032, 0.09 + p * 0.07, 'sine');
    });
  }

  public playBounce(surface: SurfaceType, speed: number): void {
    const intensity = Math.min(1, Math.max(0.12, speed / 12));
    this.withCtx((ctx, now) => {
      switch (surface) {
        case 'green':
          this.playTone(ctx, now, 220, 95, 0.065, 0.12 * intensity, 'sine');
          this.playNoise(ctx, now, 0.05, 0.06 * intensity, 'lowpass', 900, 400);
          break;
        case 'patio':
          this.playTone(ctx, now, 780, 340, 0.045, 0.14 * intensity, 'triangle');
          this.playTone(ctx, now, 1920, 980, 0.025, 0.06 * intensity, 'sine');
          break;
        case 'bunker':
        case 'beach':
          this.playNoise(ctx, now, 0.14, 0.14 * intensity, 'bandpass', 1100, 420, 0.9);
          break;
        case 'rough':
          this.playNoise(ctx, now, 0.09, 0.09 * intensity, 'lowpass', 680, 280);
          this.playTone(ctx, now, 145, 78, 0.06, 0.08 * intensity, 'sine');
          break;
        case 'ocean':
          this.playWaterSplash();
          break;
        default:
          // fairway & tee
          this.playTone(ctx, now, 185, 86, 0.06, 0.11 * intensity, 'triangle');
          this.playNoise(ctx, now, 0.06, 0.06 * intensity, 'bandpass', 850, 380);
          break;
      }
    });
  }

  public playCeramicClink(): void {
    this.withCtx((ctx, now) => {
      this.playTone(ctx, now, 2280, 2240, 0.16, 0.11, 'sine');
      this.playTone(ctx, now, 3420, 3360, 0.12, 0.065, 'sine');
      this.playNoise(ctx, now, 0.02, 0.06, 'highpass', 3200, 2000, 2.0);
    });
  }

  public playCoffeeSplash(): void {
    this.withCtx((ctx, now) => {
      // Cozy deep bloop
      this.playTone(ctx, now, 190, 520, 0.14, 0.18, 'sine');
      this.playTone(ctx, now + 0.055, 290, 680, 0.11, 0.12, 'sine');
      // Soft foamy splash
      this.playNoise(ctx, now + 0.01, 0.28, 0.14, 'bandpass', 1400, 520, 1.0);
      // Warm happy sparkle chime
      this.playTone(ctx, now + 0.18, 659.25, 659.25, 0.36, 0.11, 'triangle');
      this.playTone(ctx, now + 0.28, 987.77, 987.77, 0.42, 0.1, 'sine');
    });
  }

  public playWaterSplash(): void {
    this.withCtx((ctx, now) => {
      this.playNoise(ctx, now, 0.42, 0.2, 'bandpass', 2200, 460, 0.85);
      this.playTone(ctx, now + 0.02, 240, 95, 0.14, 0.12, 'sine');
      this.playTone(ctx, now + 0.1, 380, 720, 0.09, 0.07, 'sine');
      this.playTone(ctx, now + 0.18, 520, 880, 0.08, 0.05, 'sine');
    });
  }

  public playCupDrop(): void {
    this.withCtx((ctx, now) => {
      // Classic three-tap hollow cup rattle!
      const taps = [0, 0.075, 0.145];
      const pitches = [620, 490, 390];
      for (let i = 0; i < taps.length; i++) {
        this.playTone(ctx, now + taps[i], pitches[i], pitches[i] * 0.72, 0.055, 0.13 - i * 0.025, 'triangle');
        this.playTone(ctx, now + taps[i], pitches[i] * 2.1, pitches[i] * 1.9, 0.03, 0.05, 'sine');
      }
    });
  }

  public playHoleInOneFanfare(): void {
    this.withCtx((ctx, now) => {
      // Bright joyful BotW-style ascending pentatonic celebration chord
      const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
      notes.forEach((freq, i) => {
        const t = now + i * 0.075;
        this.playTone(ctx, t, freq, freq, 0.65 - i * 0.05, 0.13, 'triangle');
        this.playTone(ctx, t, freq * 2, freq * 2, 0.35, 0.045, 'sine');
      });
    });
  }

  public playGreenChime(): void {
    this.withCtx((ctx, now) => {
      this.playTone(ctx, now, 587.33, 587.33, 0.28, 0.1, 'triangle');
      this.playTone(ctx, now + 0.09, 880.0, 880.0, 0.36, 0.09, 'sine');
    });
  }

  public playLaptopClick(): void {
    this.withCtx((ctx, now) => {
      // Crisp mechanical key switch + playful boop
      this.playNoise(ctx, now, 0.025, 0.09, 'highpass', 2400, 1400, 1.5);
      this.playTone(ctx, now + 0.015, 520, 740, 0.07, 0.08, 'triangle');
    });
  }

  public playLaptopGlitch(): void {
    this.withCtx((ctx, now) => {
      // Crunchy digital static burst + descending square glitch bleeps + quick reboot chirp
      this.playNoise(ctx, now, 0.18, 0.16, 'highpass', 3200, 900, 2.2);
      const freqs = [980, 310, 840, 210, 620, 140];
      freqs.forEach((f, i) => {
        const t = now + i * 0.048;
        this.playTone(ctx, t, f, f * 0.72, 0.045, 0.085, 'square');
      });
      this.playNoise(ctx, now + 0.34, 0.12, 0.09, 'bandpass', 1800, 650, 2.4);
      this.playTone(ctx, now + 0.78, 520, 1040, 0.14, 0.07, 'triangle');
    });
  }

  public playCoffeeVolcano(): void {
    this.withCtx((ctx, now) => {
      // Stage 1 (0 -> 0.72s): pressurized steam rumble & rising espresso bubbles
      this.playNoise(ctx, now, 0.72, 0.11, 'bandpass', 180, 980, 1.4);
      this.playTone(ctx, now, 88, 220, 0.72, 0.09, 'sawtooth');
      for (let i = 0; i < 6; i++) {
        const bt = now + 0.08 + i * 0.095;
        this.playTone(ctx, bt, 220 + i * 55, 420 + i * 85, 0.065, 0.06, 'sine');
      }
      // Stage 2 (0.72s): juicy POP-WHOOSH eruption + happy caffeinated chime!
      const boom = now + 0.72;
      this.playTone(ctx, boom, 240, 68, 0.38, 0.22, 'sine');
      this.playNoise(ctx, boom, 0.95, 0.20, 'bandpass', 920, 260, 0.65);
      this.playNoise(ctx, boom + 0.06, 0.75, 0.14, 'highpass', 2200, 800, 0.9);
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, i) => {
        this.playTone(ctx, boom + 0.12 + i * 0.08, freq, freq, 0.35, 0.085, 'triangle');
      });
    });
  }

  public playSurfSplash(): void {
    this.withCtx((ctx, now) => {
      this.playNoise(ctx, now, 0.65, 0.14, 'bandpass', 420, 1450, 0.7);
      this.playNoise(ctx, now + 0.2, 0.55, 0.1, 'lowpass', 1200, 320, 0.6);
    });
  }

  public playTotoroChime(): void {
    this.withCtx((ctx, now) => {
      // Warm wistful pentatonic shrine chord (F4 - G4 - A4 - C5 - F5)
      const notes = [349.23, 392.0, 440.0, 523.25, 698.46];
      notes.forEach((freq, i) => {
        const t = now + i * 0.11;
        this.playTone(ctx, t, freq, freq * 1.002, 1.05 - i * 0.08, 0.11, 'sine');
        this.playTone(ctx, t, freq * 0.5, freq * 0.5, 0.9, 0.05, 'triangle');
      });
    });
  }

  public playHolyLight(): void {
    this.withCtx((ctx, now) => {
      // Majestic heavenly major-9th choir swell + sparkling ascending harp arpeggio
      const pad = [174.61, 261.63, 329.63, 392.0, 440.0];
      pad.forEach((freq) => {
        this.playTone(ctx, now, freq, freq * 1.003, 2.2, 0.055, 'triangle');
        this.playTone(ctx, now + 0.05, freq * 2, freq * 2, 1.9, 0.025, 'sine');
      });
      const harp = [349.23, 440.0, 523.25, 659.25, 783.99, 1046.5];
      harp.forEach((freq, i) => {
        const t = now + 0.06 + i * 0.095;
        this.playTone(ctx, t, freq, freq, 1.15 - i * 0.05, 0.1, 'sine');
        this.playTone(ctx, t, freq * 2, freq * 2, 0.65, 0.035, 'triangle');
      });
    });
  }

  public playCatMeow(excited = false): void {
    this.withCtx((ctx, now) => {
      // Playful synthesized "mrr-ow!" feline vocal sweep
      const base = excited ? 640 : 540;
      const osc = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      osc.type = 'sawtooth';
      osc2.type = 'triangle';
      filter.type = 'bandpass';
      filter.Q.setValueAtTime(3.2, now);

      osc.frequency.setValueAtTime(base * 0.85, now);
      osc.frequency.exponentialRampToValueAtTime(base * 1.38, now + 0.09);
      osc.frequency.exponentialRampToValueAtTime(base * 0.92, now + 0.34);

      osc2.frequency.setValueAtTime(base * 1.7, now);
      osc2.frequency.exponentialRampToValueAtTime(base * 2.7, now + 0.09);
      osc2.frequency.exponentialRampToValueAtTime(base * 1.6, now + 0.34);

      filter.frequency.setValueAtTime(900, now);
      filter.frequency.exponentialRampToValueAtTime(1950, now + 0.11);
      filter.frequency.exponentialRampToValueAtTime(820, now + 0.36);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.11, now + 0.045);
      gain.gain.exponentialRampToValueAtTime(0.085, now + 0.18);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.39);

      osc.connect(filter);
      osc2.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc2.start(now);
      osc.stop(now + 0.42);
      osc2.stop(now + 0.42);
    });
  }

  public playSandwormRumble(): void {
    this.withCtx((ctx, now) => {
      // Stage 1 (0 -> 0.80s): escalating sub-bass tremor + filtered shifting sand hiss
      const subOsc = ctx.createOscillator();
      const subGain = ctx.createGain();
      subOsc.type = 'sawtooth';
      subOsc.frequency.setValueAtTime(42, now);
      subOsc.frequency.exponentialRampToValueAtTime(68, now + 0.8);

      const subFilter = ctx.createBiquadFilter();
      subFilter.type = 'lowpass';
      subFilter.frequency.setValueAtTime(110, now);
      subFilter.frequency.exponentialRampToValueAtTime(220, now + 0.8);

      subGain.gain.setValueAtTime(0.0001, now);
      subGain.gain.linearRampToValueAtTime(0.16, now + 0.25);
      subGain.gain.linearRampToValueAtTime(0.24, now + 0.78);
      subGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.15);

      subOsc.connect(subFilter);
      subFilter.connect(subGain);
      subGain.connect(ctx.destination);
      subOsc.start(now);
      subOsc.stop(now + 1.18);

      this.playNoise(ctx, now, 0.82, 0.14, 'bandpass', 320, 1280, 0.9);

      // Stage 2 (0.80s): explosive sand breach + ominous resonant brass bellow
      const breach = now + 0.8;
      this.playNoise(ctx, breach, 0.95, 0.26, 'bandpass', 1400, 280, 0.6);
      this.playTone(ctx, breach, 110, 52, 0.48, 0.24, 'sine');
      const brassNotes = [73.42, 110.0, 146.83];
      brassNotes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, breach);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.94, breach + 1.1);
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(480 + idx * 140, breach);
        filter.frequency.exponentialRampToValueAtTime(190, breach + 1.1);
        gain.gain.setValueAtTime(0.0001, breach);
        gain.gain.linearRampToValueAtTime(0.09, breach + 0.08);
        gain.gain.exponentialRampToValueAtTime(0.0001, breach + 1.12);
        osc.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);
        osc.start(breach);
        osc.stop(breach + 1.15);
      });

      // Stage 3 (1.48s): crisp jaw crunch as teeth snap shut!
      const crunch = now + 1.48;
      this.playNoise(ctx, crunch, 0.14, 0.24, 'highpass', 1200, 620, 1.4);
      this.playTone(ctx, crunch, 260, 65, 0.12, 0.22, 'triangle');
      this.playTone(ctx, crunch + 0.02, 1380, 420, 0.06, 0.11, 'square');
    });
  }

  public playUmbrellaBounce(): void {
    this.withCtx((ctx, now) => {
      // Playful elastic canvas *boing*!
      this.playTone(ctx, now, 145, 390, 0.24, 0.18, 'triangle');
      this.playTone(ctx, now + 0.04, 290, 480, 0.18, 0.09, 'sine');
      this.playNoise(ctx, now, 0.09, 0.14, 'bandpass', 580, 260, 1.1);
    });
  }

  public playSharkChomp(): void {
    this.withCtx((ctx, now) => {
      // Dramatic low Jaws-style two-note pulse + splashy jaw chomp crunch!
      this.playTone(ctx, now, 82.41, 80.5, 0.16, 0.16, 'sawtooth');
      this.playTone(ctx, now + 0.16, 87.31, 68.0, 0.28, 0.2, 'sawtooth');
      this.playNoise(ctx, now + 0.02, 0.16, 0.24, 'highpass', 1100, 520, 1.3);
      this.playTone(ctx, now + 0.02, 220, 62, 0.13, 0.22, 'triangle');
      this.playNoise(ctx, now + 0.04, 0.36, 0.18, 'bandpass', 1800, 420, 0.85);
    });
  }

  public playSecretUnlocked(): void {
    this.withCtx((ctx, now) => {
      // Bright 4-note ascending discovery chime (G5 -> B5 -> D6 -> G6)
      const notes = [783.99, 987.77, 1174.66, 1567.98];
      notes.forEach((freq, i) => {
        const t = now + i * 0.085;
        this.playTone(ctx, t, freq, freq, 0.58 - i * 0.04, 0.115, 'triangle');
        this.playTone(ctx, t + 0.01, freq * 2, freq * 2, 0.42 - i * 0.03, 0.042, 'sine');
      });
    });
  }

  public playUiTick(): void {
    this.withCtx((ctx, now) => {
      this.playTone(ctx, now, 840, 620, 0.032, 0.06, 'sine');
    });
  }
}

export const soundEngine = new SoundEngine();
