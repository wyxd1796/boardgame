// Web Audio API Neon Arcade Synth SFX (No external audio files needed)

class NeonSound {
  constructor() {
    this.enabled = true;
    this.ctx = null;
  }

  _ensureCtx() {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  toggle() {
    this.enabled = !this.enabled;
    if (this.enabled) this.click();
    return this.enabled;
  }

  _tone(freq, duration = 0.12, type = 'sine', gainPeak = 0.12, delay = 0, freqEnd = null) {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (freqEnd !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  click() {
    this._tone(680, 0.06, 'triangle', 0.08, 0, 920);
  }

  diceTick() {
    this._tone(320 + Math.random() * 240, 0.045, 'square', 0.05);
  }

  step(idx = 0) {
    this._tone(380 + idx * 35, 0.08, 'triangle', 0.09, 0, 520 + idx * 35);
  }

  card() {
    this._tone(520, 0.1, 'sine', 0.11, 0, 780);
    this._tone(780, 0.14, 'triangle', 0.1, 0.07, 1040);
  }

  boost() {
    this._tone(300, 0.25, 'sawtooth', 0.08, 0, 1200);
    this._tone(600, 0.22, 'triangle', 0.1, 0.08, 1500);
  }

  shield() {
    this._tone(660, 0.14, 'sine', 0.11, 0);
    this._tone(990, 0.2, 'sine', 0.11, 0.08);
  }

  explosion() {
    this._tone(160, 0.32, 'sawtooth', 0.16, 0, 38);
    this._tone(110, 0.26, 'square', 0.12, 0.03, 30);
  }

  swap() {
    this._tone(440, 0.12, 'triangle', 0.12, 0, 880);
    this._tone(880, 0.12, 'triangle', 0.12, 0.1, 330);
    this._tone(660, 0.18, 'sine', 0.13, 0.2, 1320);
  }

  victory() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => {
      this._tone(n, 0.26, 'triangle', 0.13, i * 0.11);
      this._tone(n * 1.5, 0.2, 'sine', 0.06, i * 0.11 + 0.04);
    });
  }
}

export const sound = new NeonSound();
