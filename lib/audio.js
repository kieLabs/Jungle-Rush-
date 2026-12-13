// Procedural Web Audio SFX — Zero file downloads, zero lag
class JungleAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    if (typeof window !== 'undefined') {
      this.muted = window.localStorage.getItem('gk_jr_muted') === '1';
    }
  }

  init() {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('gk_jr_muted', this.muted ? '1' : '0');
    }
    return this.muted;
  }

  tone(freq, endFreq, duration, type = 'triangle', gainVal = 0.14) {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;

    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);

      gain.gain.setValueAtTime(gainVal, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

      osc.connect(gain);
      gain.connect(this.ctx.destination);

      osc.start(now);
      osc.stop(now + duration + 0.01);
    } catch {
      // Ignore audio block errors before user interaction
    }
  }

  jump(isDouble = false) {
    this.tone(isDouble ? 420 : 280, isDouble ? 780 : 540, 0.12, 'triangle', 0.14);
  }

  slide() {
    this.tone(240, 110, 0.11, 'sine', 0.12);
  }

  coin() {
    this.tone(720, 1140, 0.09, 'sine', 0.11);
  }

  powerup() {
    this.tone(440, 880, 0.14, 'triangle', 0.15);
    setTimeout(() => this.tone(660, 1280, 0.16, 'sine', 0.13), 75);
  }

  shieldBreak() {
    this.tone(520, 140, 0.22, 'sawtooth', 0.14);
  }

  crash() {
    this.tone(190, 52, 0.3, 'sawtooth', 0.18);
  }
}

export const jungleAudio = new JungleAudio();
