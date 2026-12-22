/* ===================== Procedural music =====================
   A small step sequencer on the Web Audio clock. Menu: slow pads and a soft arpeggio.
   Race: driving drums, an eighth-note bass and a sixteenth arpeggio over Am-F-C-G. No audio files. */

const CHORDS = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]]; // Am F C G
const hz = m => 440 * Math.pow(2, (m - 69) / 12);

export class Music {
  constructor(audio) { this.a = audio; this.mode = null; this.step = 0; this.next = 0; this.timer = null; }
  play(mode) {
    const c = this.a.ctx; if (!c || this.mode === mode) return;
    this.mode = mode; this.bpm = mode === 'race' ? 126 : 92; this.step = 0; this.next = c.currentTime + 0.08;
    if (!this.timer) this.timer = setInterval(() => this._tick(), 30);
  }
  stop() { this.mode = null; }
  _tick() {
    const c = this.a.ctx; if (!c || !this.mode || c.state !== 'running') return;
    const spb = 60 / this.bpm / 4;
    if (this.next < c.currentTime - 0.2) this.next = c.currentTime + 0.05; // after a stall, resync
    while (this.next < c.currentTime + 0.18) { this._play(this.step, this.next, spb); this.next += spb; this.step = (this.step + 1) % 64; }
  }
  _osc(type, f, t, dur, vol, { attack = 0.01, cutoff = 0, slide = 0, detune = 0 } = {}) {
    const c = this.a.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t); if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur); if (detune) o.detune.value = detune;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node = o;
    if (cutoff) { const f2 = c.createBiquadFilter(); f2.type = 'lowpass'; f2.frequency.value = cutoff; f2.Q.value = 2; o.connect(f2); node = f2; }
    node.connect(g); g.connect(this.a.musicBus); o.start(t); o.stop(t + dur + 0.05);
  }
  _noise(t, dur, vol, type, freq) {
    const c = this.a.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.a.noiseBuf; f.type = type; f.frequency.value = freq;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.a.musicBus); s.start(t, Math.random()); s.stop(t + dur + 0.02);
  }
  _play(s, t, spb) {
    const bar = Math.floor(s / 16) % 4, i = s % 16, ch = CHORDS[bar];
    if (this.mode === 'menu') {
      if (i === 0) ch.forEach((m, k) => { this._osc('sawtooth', hz(m), t, spb * 16, 0.035, { attack: 0.6, cutoff: 900, detune: k * 6 - 6 }); this._osc('triangle', hz(m - 12), t, spb * 16, 0.03, { attack: 0.5 }); });
      if (i % 2 === 0) this._osc('triangle', hz(ch[(i / 2) % 3] + 12 + (i >= 8 ? 12 : 0)), t, spb * 1.8, 0.035);
      if (i === 0 || i === 8) this._osc('sine', 120, t, 0.25, 0.12, { slide: 45 });
      return;
    }
    // race
    if (i % 4 === 0) this._osc('sine', 150, t, 0.22, 0.5, { slide: 42 });
    if (i === 4 || i === 12) this._noise(t, 0.18, 0.28, 'bandpass', 1800);
    if (i % 2 === 0) this._noise(t, 0.05, 0.08, 'highpass', 7000);
    if (i % 2 === 0) this._osc('sawtooth', hz(ch[0] - 24 + (i % 8 === 6 ? 12 : 0)), t, spb * 1.7, 0.12, { cutoff: 700 });
    this._osc('square', hz(ch[i % 3] + 12 + (Math.floor(i / 3) % 2 ? 12 : 0)), t, spb * 0.9, 0.03, { cutoff: 2400 });
    if (i === 0) ch.forEach((m, k) => this._osc('sawtooth', hz(m), t, spb * 16, 0.02, { attack: 0.3, cutoff: 1200, detune: k * 7 - 7 }));
  }
}
