// Web Audio API Casino Sound Effects (Dice Clatter, Chip Clack, Cash Register, Fanfare)

class CasinoSound {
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

  _tone(freq, duration = 0.1, type = 'sine', gainPeak = 0.1, delay = 0, freqEnd = null) {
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
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  click() {
    this._tone(740, 0.055, 'triangle', 0.08, 0, 960);
  }

  diceClatter() {
    // Rapid wooden dice rattle taps
    for (let i = 0; i < 6; i++) {
      const f = 260 + Math.random() * 260;
      this._tone(f, 0.045, 'triangle', 0.08, i * 0.048, f * 0.65);
    }
  }

  diceBounce() {
    this._tone(210 + Math.random() * 90, 0.06, 'triangle', 0.09, 0, 120);
    this._tone(340 + Math.random() * 110, 0.04, 'sine', 0.06, 0.035, 190);
  }

  cardFlick() {
    this._tone(920, 0.045, 'triangle', 0.055, 0, 420);
  }

  placeChip(isTie = false) {
    this._tone(520, 0.06, 'sine', 0.11, 0, 380);
    this._tone(880, 0.08, 'triangle', 0.09, 0.04, 1180);
    if (isTie) {
      this._tone(210, 0.24, 'sawtooth', 0.09, 0.1, 140);
    }
  }

  payout() {
    // Crisp cash register bell ("cha-ching!")
    this._tone(1046.5, 0.12, 'triangle', 0.12, 0);
    this._tone(1318.5, 0.16, 'triangle', 0.12, 0.08);
    this._tone(1567.98, 0.28, 'sine', 0.13, 0.16);
  }

  victory() {
    const chord = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    chord.forEach((n, i) => {
      this._tone(n, 0.34, 'triangle', 0.11, i * 0.095);
    });
  }
}

export const sound = new CasinoSound();
