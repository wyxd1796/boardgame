// Procedural WebAudio Tabletop Foley & Lovecraftian Ambience Synthesizer (Zero external files)

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.ambienceOn = false;
    this._ambienceNodes = null;
  }

  _ensureCtx() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  playCardSlide() {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bufferSize = Math.floor(ctx.sampleRate * 0.12);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.35));
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1400, now);
    filter.frequency.exponentialRampToValueAtTime(600, now + 0.12);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start(now);
  }

  playCardFlip() {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.09);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
    this.playCardSlide();
  }

  playTokenClink() {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    [1860, 2790].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.02);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.09, now + i * 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + i * 0.02);
      osc.stop(now + 0.2);
    });
  }

  playPawnMove() {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(65, now + 0.12);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  playBagShake() {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    for (let i = 0; i < 4; i++) {
      setTimeout(() => this.playTokenClink(), i * 75);
    }
  }

  playTokenSlam(outcome = 'success') {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Impact thud
    const thud = ctx.createOscillator();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(135, now);
    thud.frequency.exponentialRampToValueAtTime(38, now + 0.22);
    const tGain = ctx.createGain();
    tGain.gain.setValueAtTime(0.32, now);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    thud.connect(tGain).connect(ctx.destination);
    thud.start(now);
    thud.stop(now + 0.25);

    // Musical outcome cue
    const notes = outcome === 'elder_sign'
      ? [392, 493.88, 587.33, 783.99]
      : outcome === 'success'
        ? [329.63, 440, 523.25]
        : outcome === 'auto_fail'
          ? [110, 116.54, 73.42]
          : [220, 207.65, 164.81];

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      osc.type = outcome === 'auto_fail' ? 'sawtooth' : 'triangle';
      const g = ctx.createGain();
      const start = now + 0.06 + idx * 0.055;
      osc.frequency.setValueAtTime(freq, start);
      g.gain.setValueAtTime(0.001, start);
      g.gain.linearRampToValueAtTime(outcome === 'auto_fail' ? 0.11 : 0.09, start + 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, start + 0.65);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(outcome === 'auto_fail' ? 650 : 1800, start);
      osc.connect(lp).connect(g).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.7);
    });
  }

  playDoomBell() {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    [130.81, 196.0, 311.13].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.14 / (i + 1), now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.4);
      osc.connect(g).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 1.45);
    });
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.muted && this.ambienceOn) this.toggleAmbience(false);
    return this.muted;
  }

  toggleAmbience(force = null) {
    const target = force !== null ? force : !this.ambienceOn;
    if (target === this.ambienceOn) return this.ambienceOn;

    if (!target) {
      if (this._ambienceNodes) {
        try {
          this._ambienceNodes.gain.gain.linearRampToValueAtTime(0.0001, this.ctx.currentTime + 0.4);
          setTimeout(() => {
            try { this._ambienceNodes?.osc1.stop(); this._ambienceNodes?.osc2.stop(); } catch {}
            this._ambienceNodes = null;
          }, 450);
        } catch {}
      }
      this.ambienceOn = false;
      return false;
    }

    const ctx = this._ensureCtx();
    if (!ctx) return false;
    const now = ctx.currentTime;
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    osc1.type = 'sine';
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(55, now);
    osc2.frequency.setValueAtTime(82.41, now);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(140, now);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.055, now + 1.2);
    osc1.connect(lp);
    osc2.connect(lp);
    lp.connect(gain).connect(ctx.destination);
    osc1.start(now);
    osc2.start(now);
    this._ambienceNodes = { osc1, osc2, gain };
    this.ambienceOn = true;
    return true;
  }
}

export const soundEngine = new SoundEngine();
