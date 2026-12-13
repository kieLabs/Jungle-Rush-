export class AudioManager {
  constructor(settings = {}) {
    this.settings = {
      music: true,
      sound: true,
      musicVolume: 0.5,
      soundVolume: 0.78,
      ...settings,
    };
    this.context = null;
    this.master = null;
    this.musicBus = null;
    this.sfxBus = null;
    this.started = false;
    this.musicNodes = [];
    this.musicTimer = null;
    this.step = 0;
    this.noiseBuffer = null;
  }

  ensureContext() {
    if (typeof window === 'undefined') return;
    if (this.context) {
      if (this.context.state === 'suspended') {
        this.context.resume().catch(() => {});
      }
      return;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;

    this.context = new Ctx();
    this.master = this.context.createGain();
    this.musicBus = this.context.createGain();
    this.sfxBus = this.context.createGain();
    this.musicBus.connect(this.master);
    this.sfxBus.connect(this.master);
    this.master.connect(this.context.destination);
    this.master.gain.value = 0.88;

    // Shared noise buffer for forest wind, drums, & footsteps
    const len = this.context.sampleRate * 2;
    this.noiseBuffer = this.context.createBuffer(1, len, this.context.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    this.applySettings();
  }

  start() {
    this.ensureContext();
    if (!this.context) return;
    this.started = true;
    if (this.settings.music) this.startAmbient();
  }

  startAmbient() {
    if (!this.context || this.musicTimer) return;
    const ctx = this.context;
    const now = ctx.currentTime;

    // Soft forest wind bed
    const wind = ctx.createBufferSource();
    wind.buffer = this.noiseBuffer;
    wind.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 380;
    windFilter.Q.value = 1.2;
    const windGain = ctx.createGain();
    windGain.gain.value = 0.045;
    wind.connect(windFilter).connect(windGain).connect(this.musicBus);
    wind.start(now);

    // Warm tribal bass drone
    const drone = ctx.createOscillator();
    drone.type = 'triangle';
    drone.frequency.value = 73.42; // D2
    const droneFilter = ctx.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.value = 190;
    const droneGain = ctx.createGain();
    droneGain.gain.value = 0.055;
    drone.connect(droneFilter).connect(droneGain).connect(this.musicBus);
    drone.start(now);

    this.musicNodes.push(wind, windFilter, windGain, drone, droneFilter, droneGain);

    // Continuous upbeat 16-step jungle adventure loop (136 BPM)
    this.step = 0;
    this.musicTimer = window.setInterval(() => this.playMusicStep(), 220);
  }

  playMusicStep() {
    if (!this.context || !this.settings.music || !this.musicBus || this.context.state !== 'running') {
      return;
    }
    const ctx = this.context;
    const now = ctx.currentTime;
    const s = this.step % 16;
    this.step += 1;

    // 1. Tribal Djembe Kick (steps 0, 3, 6, 8, 11, 14)
    if (s === 0 || s === 3 || s === 6 || s === 8 || s === 11 || s === 14) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const accent = s === 0 || s === 8 ? 0.18 : 0.11;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(s % 4 === 0 ? 132 : 112, now);
      osc.frequency.exponentialRampToValueAtTime(48, now + 0.11);
      gain.gain.setValueAtTime(accent, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
      osc.connect(gain).connect(this.musicBus);
      osc.start(now);
      osc.stop(now + 0.14);
    }

    // 2. Crisp Jungle Shaker (every off-beat)
    if (s % 2 === 1 && this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 4600;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.032, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
      src.connect(hp).connect(gain).connect(this.musicBus);
      src.start(now, Math.random() * 0.8, 0.06);
    }

    // 3. Wooden Marimba / Kalimba Jungle Melody (D minor pentatonic)
    const melody = [
      293.66, 0, 349.23, 392.0,
      440.0, 0, 392.0, 349.23,
      523.25, 0, 440.0, 392.0,
      349.23, 392.0, 440.0, 0,
    ];
    const freq = melody[s];
    if (freq > 0) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.085, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
      osc.connect(gain).connect(this.musicBus);
      osc.start(now);
      osc.stop(now + 0.2);
    }

    // 4. Bamboo Flute accent every 8th step
    if (s === 0 || s === 10) {
      const flute = ctx.createOscillator();
      const gain = ctx.createGain();
      flute.type = 'sine';
      const note = s === 0 ? 587.33 : 698.46;
      flute.frequency.setValueAtTime(note * 0.96, now);
      flute.frequency.linearRampToValueAtTime(note, now + 0.09);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.042, now + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
      flute.connect(gain).connect(this.musicBus);
      flute.start(now);
      flute.stop(now + 0.44);
    }
  }

  stopAmbient() {
    if (this.musicTimer) window.clearInterval(this.musicTimer);
    this.musicTimer = null;
    for (const node of this.musicNodes) {
      try {
        if (typeof node.stop === 'function') node.stop();
      } catch {}
      try {
        node.disconnect();
      } catch {}
    }
    this.musicNodes = [];
  }

  applySettings(settings = {}) {
    this.settings = { ...this.settings, ...settings };
    if (this.context) {
      if (this.musicBus) {
        this.musicBus.gain.setTargetAtTime(
          this.settings.music ? this.settings.musicVolume : 0,
          this.context.currentTime,
          0.08
        );
      }
      if (this.sfxBus) {
        this.sfxBus.gain.setTargetAtTime(
          this.settings.sound ? this.settings.soundVolume : 0,
          this.context.currentTime,
          0.05
        );
      }
    }
    if (this.settings.music && this.started) this.startAmbient();
    else if (!this.settings.music) this.stopAmbient();
  }

  // Cheerful laughing sound ("Ha-Ha-Ha-Hee!") + 360 spin whoosh on Jump
  playJumpLaugh() {
    const ctx = this.context;
    const now = ctx.currentTime;

    // 360 flip air whoosh
    if (this.noiseBuffer) {
      const whoosh = ctx.createBufferSource();
      whoosh.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(320, now);
      bp.frequency.exponentialRampToValueAtTime(1400, now + 0.28);
      const wg = ctx.createGain();
      wg.gain.setValueAtTime(0.001, now);
      wg.gain.linearRampToValueAtTime(0.09, now + 0.08);
      wg.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      whoosh.connect(bp).connect(wg).connect(this.sfxBus);
      whoosh.start(now, 0, 0.36);
    }

    // 4 cheerful bouncing laugh syllables: "Ha-Ha-Ha-Hee!"
    const syllables = [
      { t: 0.0, f0: 410, f1: 540, form: 920, dur: 0.085 },
      { t: 0.11, f0: 460, f1: 600, form: 1050, dur: 0.085 },
      { t: 0.22, f0: 510, f1: 660, form: 1180, dur: 0.09 },
      { t: 0.33, f0: 560, f1: 720, form: 1320, dur: 0.13 },
    ];

    for (const syl of syllables) {
      const start = now + syl.t;
      const osc = ctx.createOscillator();
      const formant = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(syl.f0, start);
      osc.frequency.exponentialRampToValueAtTime(syl.f1, start + syl.dur * 0.55);
      osc.frequency.exponentialRampToValueAtTime(syl.f0 * 0.92, start + syl.dur);

      formant.type = 'bandpass';
      formant.frequency.setValueAtTime(syl.form, start);
      formant.Q.value = 3.2;

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.24, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + syl.dur);

      osc.connect(formant).connect(gain).connect(this.sfxBus);
      osc.start(start);
      osc.stop(start + syl.dur + 0.02);
    }
  }

  // Distinct crying / sobbing sound ("Waaah... uh-huh-waaah") on Death / Crash
  playCryDeath() {
    const ctx = this.context;
    const now = ctx.currentTime;

    // 3 trembling downward crying sobs
    const sobs = [
      { t: 0.04, startF: 520, endF: 290, dur: 0.36, vol: 0.24 },
      { t: 0.44, startF: 430, endF: 230, dur: 0.32, vol: 0.22 },
      { t: 0.8, startF: 360, endF: 175, dur: 0.48, vol: 0.2 },
    ];

    for (const sob of sobs) {
      const st = now + sob.t;
      const osc = ctx.createOscillator();
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      const formant = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(sob.startF, st);
      osc.frequency.exponentialRampToValueAtTime(sob.endF, st + sob.dur);

      // Trembling sob vibrato
      lfo.type = 'sine';
      lfo.frequency.value = 7.5;
      lfoGain.gain.value = 24;
      lfo.connect(lfoGain).connect(osc.frequency);

      // Vocal "waaah" filter sweep
      formant.type = 'bandpass';
      formant.frequency.setValueAtTime(980, st);
      formant.frequency.exponentialRampToValueAtTime(420, st + sob.dur);
      formant.Q.value = 2.8;

      gain.gain.setValueAtTime(0.001, st);
      gain.gain.linearRampToValueAtTime(sob.vol, st + 0.045);
      gain.gain.exponentialRampToValueAtTime(0.001, st + sob.dur);

      osc.connect(formant).connect(gain).connect(this.sfxBus);
      osc.start(st);
      lfo.start(st);
      osc.stop(st + sob.dur + 0.02);
      lfo.stop(st + sob.dur + 0.02);
    }
  }

  playBearRoar() {
    const ctx = this.context;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(118, now);
    osc.frequency.exponentialRampToValueAtTime(58, now + 0.45);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(420, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.22, now + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
    osc.connect(filter).connect(gain).connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.5);
  }

  play(type = 'tap') {
    if (!this.settings.sound) return;
    this.ensureContext();
    if (!this.context || !this.sfxBus) return;

    if (type === 'jump') {
      this.playJumpLaugh();
      return;
    }
    if (type === 'cry') {
      this.playCryDeath();
      return;
    }
    if (type === 'bearRoar') {
      this.playBearRoar();
      return;
    }
    if (type === 'crash') {
      // Impact thud + bear growl + crying sound
      const ctx = this.context;
      const now = ctx.currentTime;
      const thud = ctx.createOscillator();
      const g = ctx.createGain();
      thud.type = 'triangle';
      thud.frequency.setValueAtTime(120, now);
      thud.frequency.exponentialRampToValueAtTime(34, now + 0.22);
      g.gain.setValueAtTime(0.26, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      thud.connect(g).connect(this.sfxBus);
      thud.start(now);
      thud.stop(now + 0.25);
      this.playBearRoar();
      this.playCryDeath();
      return;
    }

    const presets = {
      tap: [520, 0.055, 'sine', 0.06],
      coin: [960, 0.13, 'sine', 0.12],
      gem: [1320, 0.23, 'triangle', 0.14],
      token: [740, 0.17, 'triangle', 0.11],
      slide: [210, 0.12, 'triangle', 0.08],
      animal: [260, 0.18, 'sawtooth', 0.09],
      power: [620, 0.26, 'sine', 0.13],
      chest: [470, 0.3, 'triangle', 0.15],
      success: [790, 0.27, 'sine', 0.11],
      revive: [540, 0.32, 'triangle', 0.14],
      gameover: [140, 0.35, 'triangle', 0.1],
    };

    const [freq, duration, wave, volume] = presets[type] || presets.tap;
    const ctx = this.context;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(freq, now);
    if (['coin', 'gem', 'success', 'chest', 'power'].includes(type)) {
      osc.frequency.exponentialRampToValueAtTime(freq * 1.55, now + duration * 0.8);
    }
    if (['slide', 'gameover', 'animal'].includes(type)) {
      osc.frequency.exponentialRampToValueAtTime(freq * 0.52, now + duration);
    }
    gain.gain.setValueAtTime(Math.max(0.0001, volume), now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain).connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  setMusic(enabled) {
    this.applySettings({ music: enabled });
  }

  setSound(enabled) {
    this.applySettings({ sound: enabled });
  }

  dispose() {
    this.stopAmbient();
    if (this.context && this.context.state !== 'closed') {
      this.context.close().catch(() => {});
    }
  }
}
