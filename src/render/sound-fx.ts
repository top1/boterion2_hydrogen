/**
 * Lightweight procedural Web Audio synthesizer for tactile Toy-Diorama SFX.
 * Requires zero external audio assets and fails safely in headless/muted environments.
 */
export class SoundFx {
  private ctx: AudioContext | null = null;
  private muted = false;

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (!this.muted) {
      this.playUiClick();
    }
    return this.muted;
  }

  public unlock(): void {
    if (this.muted || typeof window === "undefined") return;
    if (!this.ctx) {
      const AudioCtor = window.AudioContext;
      if (!AudioCtor) return;
      try {
        this.ctx = new AudioCtor();
      } catch {
        return;
      }
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume().catch(() => {});
    }
  }

  private playTone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    delay = 0
  ): void {
    if (this.muted) return;
    this.unlock();
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running") return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(30, freqStart), now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), now + duration);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + Math.min(0.015, duration * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public playStep(): void {
    this.playTone(130, 68, 0.055, "triangle", 0.045);
  }

  public playDash(): void {
    this.playTone(320, 740, 0.14, "sawtooth", 0.06);
    this.playTone(540, 220, 0.18, "triangle", 0.05, 0.03);
  }

  public playPulseAttack(): void {
    this.playTone(580, 190, 0.14, "sawtooth", 0.085);
    this.playTone(880, 340, 0.11, "square", 0.04, 0.02);
  }

  public playEnemyHit(): void {
    this.playTone(180, 58, 0.16, "square", 0.1);
    this.playTone(960, 420, 0.09, "triangle", 0.06);
  }

  public playBoyHit(): void {
    this.playTone(165, 72, 0.22, "sawtooth", 0.11);
  }

  public playBeaconPlace(): void {
    this.playTone(523.25, 523.25, 0.1, "triangle", 0.075, 0);
    this.playTone(783.99, 783.99, 0.18, "sine", 0.08, 0.08);
  }

  public playBeaconRemove(): void {
    this.playTone(620, 310, 0.12, "triangle", 0.065);
  }

  public playSalvage(): void {
    this.playTone(523.25, 523.25, 0.1, "triangle", 0.08, 0);
    this.playTone(659.25, 659.25, 0.1, "triangle", 0.08, 0.09);
    this.playTone(783.99, 783.99, 0.1, "triangle", 0.085, 0.18);
    this.playTone(1046.5, 1046.5, 0.28, "sine", 0.1, 0.27);
  }

  public playDecoy(): void {
    this.playTone(440, 880, 0.12, "sine", 0.07, 0);
    this.playTone(980, 240, 0.24, "sine", 0.08, 0.12);
  }

  public playScanPulse(): void {
    this.playTone(640, 860, 0.12, "sine", 0.025);
  }

  public playMorningChord(): void {
    this.playTone(261.63, 261.63, 0.45, "triangle", 0.06, 0);
    this.playTone(329.63, 329.63, 0.45, "triangle", 0.06, 0.04);
    this.playTone(392.0, 392.0, 0.45, "triangle", 0.06, 0.08);
    this.playTone(493.88, 493.88, 0.55, "sine", 0.07, 0.12);
  }

  public playUiClick(): void {
    this.playTone(720, 880, 0.045, "sine", 0.045);
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
