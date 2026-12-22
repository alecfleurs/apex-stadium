import { clamp, Store } from './constants.js';

/* ===================== AudioEngine ===================== */
export class AudioEngine {
  constructor() { this.ctx = null; this.muted = !!Store.get('apex.muted', false); this.vol = Object.assign({ master: 0.85, music: 0.5, sfx: 0.9 }, Store.get('apex.vol', {})); }
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const c = this.ctx = new AC();
    // buses: effects (master) and music feed the main gain, then a limiter
    this.main = c.createGain(); this.main.gain.value = this.muted ? 0 : this.vol.master;
    this.master = c.createGain(); this.master.gain.value = this.vol.sfx;
    this.musicBus = c.createGain(); this.musicBus.gain.value = this.vol.music * 0.6;
    const comp = c.createDynamicsCompressor(); this.master.connect(this.main); this.musicBus.connect(this.main); this.main.connect(comp); comp.connect(c.destination);
    const nb = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = nb.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = nb;
    this.engGain = c.createGain(); this.engGain.gain.value = 0;
    this.engFilter = c.createBiquadFilter(); this.engFilter.type = 'lowpass'; this.engFilter.Q.value = 4; this.engFilter.frequency.value = 600;
    this.o1 = c.createOscillator(); this.o1.type = 'sawtooth';
    this.o2 = c.createOscillator(); this.o2.type = 'square';
    const g2 = c.createGain(); g2.gain.value = 0.35;
    this.o1.connect(this.engFilter); this.o2.connect(g2); g2.connect(this.engFilter);
    this.engFilter.connect(this.engGain); this.engGain.connect(this.master);
    this.o1.start(); this.o2.start();
    this.scr = c.createBufferSource(); this.scr.buffer = nb; this.scr.loop = true;
    this.scrBP = c.createBiquadFilter(); this.scrBP.type = 'bandpass'; this.scrBP.frequency.value = 1900; this.scrBP.Q.value = 6;
    this.scrGain = c.createGain(); this.scrGain.gain.value = 0;
    this.scr.connect(this.scrBP); this.scrBP.connect(this.scrGain); this.scrGain.connect(this.master); this.scr.start();
    if (this._rainWanted) this.setRain(true);
  }
  // rain bed: filtered noise
  setRain(on) {
    if (!this.ctx) { this._rainWanted = on; return; }
    if (!this.rainG) {
      const c = this.ctx, src = c.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
      const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 900;
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 5200;
      this.rainG = c.createGain(); this.rainG.gain.value = 0; src.connect(hp); hp.connect(lp); lp.connect(this.rainG); this.rainG.connect(this.master); src.start();
    }
    this.rainG.gain.setTargetAtTime(on ? 0.09 : 0, this.ctx.currentTime, 0.4);
  }
  setMuted(m) { this.muted = m; Store.set('apex.muted', m); if (this.main) this.main.gain.setTargetAtTime(m ? 0 : this.vol.master, this.ctx.currentTime, 0.02); }
  setVolume(k, v) {
    this.vol[k] = v; Store.set('apex.vol', this.vol); if (!this.ctx) return; const t = this.ctx.currentTime;
    if (k === 'master' && !this.muted) this.main.gain.setTargetAtTime(v, t, 0.02);
    if (k === 'sfx') this.master.gain.setTargetAtTime(v, t, 0.02);
    if (k === 'music') this.musicBus.gain.setTargetAtTime(v * 0.6 * (this.duck || 1), t, 0.05);
  }
  duckMusic(f) { this.duck = f; if (this.ctx) this.musicBus.gain.setTargetAtTime(this.vol.music * 0.6 * f, this.ctx.currentTime, 0.2); }
  suspend(s) { if (!this.ctx) return; if (s) this.ctx.suspend(); else this.ctx.resume(); }
  update(speedN, throttle, slip, grounded, active) {
    const c = this.ctx; if (!c) return; const t = c.currentTime;
    const s = clamp(speedN, 0, 1.5), gears = 6, gf = s * gears, g = Math.min(gears - 1, Math.floor(gf));
    let rpm = s >= 1 ? 1 : 0.3 + 0.7 * (gf - g);
    if (s < 0.03) rpm = 0.22 + throttle * 0.25;
    if (!grounded) rpm = throttle ? Math.max(rpm, 0.95) : rpm * 0.92;
    const f = 48 + rpm * 150 + g * 7;
    this.o1.frequency.setTargetAtTime(f, t, 0.04); this.o2.frequency.setTargetAtTime(f * 0.5, t, 0.04);
    this.engFilter.frequency.setTargetAtTime(350 + rpm * (throttle ? 2600 : 1100), t, 0.05);
    this.engGain.gain.setTargetAtTime(active ? 0.05 + 0.06 * throttle + 0.03 * rpm : 0.03, t, 0.08);
    const sc = grounded && speedN > 0.1 ? clamp((slip - 3.5) / 9, 0, 1) : 0;
    this.scrGain.gain.setTargetAtTime(sc * 0.22, t, 0.05);
    this.scrBP.frequency.setTargetAtTime(1600 + sc * 900, t, 0.1);
  }
  tone(freq, dur, o = {}) {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime + (o.delay || 0), osc = c.createOscillator(), g = c.createGain();
    osc.type = o.type || 'square'; osc.frequency.setValueAtTime(freq, t);
    if (o.slide) osc.frequency.exponentialRampToValueAtTime(o.slide, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(o.vol || 0.12, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g); g.connect(this.master); osc.start(t); osc.stop(t + dur + 0.05);
  }
  noise(dur, type, f0, f1, vol, q = 1) {
    const c = this.ctx; if (!c) return; const t = c.currentTime;
    const s = c.createBufferSource(); s.buffer = this.noiseBuf;
    const f = c.createBiquadFilter(); f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur * 0.75);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.04); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.master); s.start(t); s.stop(t + dur + 0.05);
  }
  count() { this.tone(520, 0.14, { vol: 0.13 }); }
  go() { this.tone(1040, 0.35, { vol: 0.15 }); }
  whoosh(turbo) { this.noise(turbo ? 1.1 : 0.75, 'bandpass', turbo ? 250 : 350, turbo ? 6000 : 4200, turbo ? 0.7 : 0.5, 1.2); this.tone(turbo ? 160 : 220, turbo ? 0.8 : 0.5, { type: 'sawtooth', vol: turbo ? 0.08 : 0.06, slide: turbo ? 1200 : 880 }); }
  splash() { this.noise(0.9, 'lowpass', 2400, 300, 0.55, 0.8); this.noise(0.5, 'bandpass', 900, 3000, 0.25, 1); }
  thump(k) { this.noise(0.18, 'lowpass', 400, 90, 0.25 + 0.4 * k, 0.7); }
  cp(s) {
    if (s > 0) { this.tone(880, 0.09, { type: 'triangle', vol: 0.16 }); this.tone(1320, 0.16, { type: 'triangle', vol: 0.16, delay: 0.08 }); }
    else if (s < 0) { this.tone(660, 0.09, { type: 'triangle', vol: 0.16 }); this.tone(440, 0.18, { type: 'triangle', vol: 0.16, delay: 0.08 }); }
    else this.tone(988, 0.14, { type: 'triangle', vol: 0.16 });
  }
  fanfare(pb) {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.tone(f, 0.16, { type: 'triangle', vol: 0.16, delay: i * 0.11 }));
    const chord = pb ? [523.25, 659.25, 783.99, 1318.5] : [523.25, 659.25, 783.99];
    chord.forEach(f => this.tone(f, 0.75, { type: 'square', vol: 0.05, delay: 0.46 }));
  }
}

