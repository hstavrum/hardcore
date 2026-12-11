import { SoundEvent } from './types';

export class SoundEngine {
  private ctx: AudioContext | null = null;
  public muted = false;

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public unlock(): void {
    this.ensureContext();
  }

  public play(event: SoundEvent): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;

    switch (event.type) {
      case 'paddle':
        this.tone(ctx, 'triangle', 190, 120, 0.08, 0.18, now);
        break;

      case 'wall':
        this.tone(ctx, 'sine', 520, 440, 0.045, 0.1, now);
        break;

      case 'brick': {
        const pitch = Math.min(980, 320 + event.combo * 38);
        this.tone(ctx, 'square', pitch, pitch * 1.25, 0.075, 0.09, now);
        this.tone(ctx, 'triangle', pitch * 0.5, pitch * 0.7, 0.09, 0.08, now);
        break;
      }

      case 'armor':
        // Metallic clang
        this.tone(ctx, 'sawtooth', 880, 620, 0.06, 0.1, now);
        this.tone(ctx, 'square', 1320, 990, 0.05, 0.06, now);
        break;

      case 'debrisHit':
        // Harsh crunch downward
        this.tone(ctx, 'sawtooth', 160, 52, 0.18, 0.22, now);
        this.tone(ctx, 'square', 95, 40, 0.16, 0.14, now + 0.02);
        break;

      case 'repair':
        // Rising chime
        this.tone(ctx, 'sine', 523.25, 659.25, 0.09, 0.15, now);
        this.tone(ctx, 'sine', 659.25, 1046.5, 0.14, 0.15, now + 0.07);
        break;

      case 'regen':
        // Sci-fi materialization hum
        this.tone(ctx, 'sine', 240, 480, 0.16, 0.09, now);
        break;

      case 'shift':
        // Subtle mechanical slide
        this.tone(ctx, 'triangle', 260, 200, 0.08, 0.06, now);
        break;

      case 'ufoWarn':
        // Rising two-step warble
        this.tone(ctx, 'sine', 330, 660, 0.12, 0.12, now);
        this.tone(ctx, 'sine', 440, 880, 0.14, 0.12, now + 0.13);
        break;

      case 'ufoBeam':
        // Sustained tractor hum
        this.tone(ctx, 'triangle', 180, 260, 0.35, 0.14, now);
        this.tone(ctx, 'sine', 360, 520, 0.35, 0.08, now);
        break;

      case 'ufoCrack':
        // Metallic crack
        this.tone(ctx, 'square', 1400, 900, 0.05, 0.1, now);
        this.tone(ctx, 'sawtooth', 700, 420, 0.09, 0.08, now + 0.03);
        break;

      case 'ufoHit':
        // Descending zap
        this.tone(ctx, 'sawtooth', 1200, 220, 0.24, 0.16, now);
        this.tone(ctx, 'square', 600, 110, 0.2, 0.1, now + 0.04);
        break;

      case 'sharkWarn':
        // Two low ominous pulses
        this.tone(ctx, 'sine', 70, 55, 0.22, 0.2, now);
        this.tone(ctx, 'sawtooth', 110, 82, 0.2, 0.07, now + 0.24);
        break;

      case 'sharkBite':
        // Heavy crunch plus splash
        this.tone(ctx, 'sawtooth', 130, 38, 0.3, 0.26, now);
        this.tone(ctx, 'square', 70, 30, 0.26, 0.18, now + 0.03);
        this.tone(ctx, 'triangle', 900, 300, 0.12, 0.08, now);
        break;

      case 'sharkMiss':
        // Splash only
        this.tone(ctx, 'triangle', 520, 180, 0.22, 0.1, now);
        this.tone(ctx, 'sine', 760, 300, 0.18, 0.07, now + 0.05);
        break;

      case 'gapHeal':
        // Re-knit chime
        this.tone(ctx, 'sine', 392, 587.33, 0.1, 0.14, now);
        this.tone(ctx, 'sine', 587.33, 783.99, 0.14, 0.14, now + 0.08);
        break;

      case 'lifeLost':
        this.tone(ctx, 'sawtooth', 260, 110, 0.28, 0.18, now);
        this.tone(ctx, 'triangle', 150, 65, 0.35, 0.16, now + 0.08);
        break;

      case 'victory': {
        const notes = [523.25, 659.25, 783.99, 1046.5];
        notes.forEach((freq, i) => {
          this.tone(ctx, 'triangle', freq, freq, 0.18, 0.16, now + i * 0.09);
        });
        break;
      }

      case 'gameOver': {
        const notes = [330, 293.66, 261.63, 196];
        notes.forEach((freq, i) => {
          this.tone(ctx, 'sawtooth', freq, freq * 0.92, 0.22, 0.12, now + i * 0.12);
        });
        break;
      }
    }
  }

  private tone(
    ctx: AudioContext,
    type: OscillatorType,
    startFreq: number,
    endFreq: number,
    duration: number,
    volume: number,
    startTime: number
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, startTime);
    if (endFreq !== startFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), startTime + duration);
    }

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.01);
  }
}
