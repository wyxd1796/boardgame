// Traditional Korean Percussion & Wooden Yut Stick SFX (Web Audio API)

class YutSound {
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
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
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
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  click() {
    this._tone(620, 0.05, 'triangle', 0.08, 0, 820);
  }

  // Crisp wooden Yut sticks knocking together on straw mat!
  yutClack() {
    const pitches = [480, 610, 530, 720, 440];
    pitches.forEach((f, i) => {
      this._tone(f + Math.random() * 80, 0.055, 'triangle', 0.12, i * 0.052, f * 0.62);
    });
  }

  // Warm Janggu drum thump on piece placement
  janggu() {
    this._tone(165, 0.16, 'sine', 0.15, 0, 92);
    this._tone(540, 0.06, 'triangle', 0.09, 0.02, 320);
  }

  // Rising wooden hop tap per board tile step
  stepHop(stepIdx = 0) {
    const base = 360 + Math.min(stepIdx, 6) * 48;
    this._tone(base, 0.075, 'triangle', 0.1, 0, base * 1.28);
  }

  // Exciting capture drum & gong!
  capture() {
    this._tone(140, 0.22, 'sine', 0.18, 0, 75);
    this._tone(880, 0.14, 'sawtooth', 0.07, 0.03, 660);
    this._tone(1174, 0.22, 'triangle', 0.11, 0.08, 1320);
  }

  // Festive Yut / Mo kkwaenggwari chime!
  yutMo() {
    this._tone(784, 0.14, 'triangle', 0.12, 0);
    this._tone(988, 0.16, 'triangle', 0.12, 0.09);
    this._tone(1174, 0.28, 'sine', 0.13, 0.18);
  }

  // Comedic Nak (out of bounds) thud
  nak() {
    this._tone(320, 0.24, 'sawtooth', 0.1, 0, 110);
    this._tone(160, 0.28, 'triangle', 0.12, 0.12, 70);
  }

  // Traditional pentatonic victory cadence (국악 5음계 팡파레)
  victory() {
    const notes = [523.25, 587.33, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => {
      this._tone(n, 0.3, 'triangle', 0.12, i * 0.1);
    });
  }
}

export const sound = new YutSound();
