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
    /* Engine: three layers into one gain.
       body  – sawtooth an octave down, lowpassed (the rumble);
       crank – sawtooth at firing frequency through a soft-clip waveshaper and a resonant bandpass that opens with load;
       whine – square two octaves up, narrow bandpass, rises with rpm (gear and transmission whine). */
    const osc = (type) => { const o = c.createOscillator(); o.type = type; o.start(); return o; };
    const filt = (type, f, q) => { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
    const gain = v => { const g = c.createGain(); g.gain.value = v; return g; };
    this.engGain = gain(0); this.engGain.connect(this.master);
    this.oBody = osc('sawtooth'); this.fBody = filt('lowpass', 260, 1.2); this.gBody = gain(0.55); this.oBody.connect(this.fBody); this.fBody.connect(this.gBody); this.gBody.connect(this.engGain);
    this.oCrank = osc('sawtooth'); this.oCrank2 = osc('sawtooth'); this.oCrank2.detune.value = 9;
    const shaper = c.createWaveShaper(), curve = new Float32Array(1024); for (let k = 0; k < 1024; k++) { const x = k / 511.5 - 1; curve[k] = Math.tanh(2.4 * x); } shaper.curve = curve;
    this.fCrank = filt('bandpass', 900, 1.4); this.gCrank = gain(0.5);
    this.oCrank.connect(shaper); this.oCrank2.connect(shaper); shaper.connect(this.fCrank); this.fCrank.connect(this.gCrank); this.gCrank.connect(this.engGain);
    this.oWhine = osc('square'); this.fWhine = filt('bandpass', 2000, 9); this.gWhine = gain(0); this.oWhine.connect(this.fWhine); this.fWhine.connect(this.gWhine); this.gWhine.connect(this.engGain);
    // turbo: a sine whistle that spools with load, plus a blow-off hiss when the throttle closes at high rpm
    this.oTurbo = osc('sine'); this.gTurbo = gain(0); this.oTurbo.connect(this.gTurbo); this.gTurbo.connect(this.master); this.spool = 0;
    // tyres: squeal (two detuned bandpassed noise voices wobbling in pitch) when the grip limit is reached; scrub noise for slides
    const loop = () => { const n = c.createBufferSource(); n.buffer = nb; n.loop = true; n.loopStart = Math.random(); n.start(0, Math.random() * 1.5); return n; };
    this.sqGain = gain(0); this.sqGain.connect(this.master);
    this.sqF = [filt('bandpass', 1250, 28), filt('bandpass', 1630, 24)];
    for (const f of this.sqF) { const n = loop(); n.connect(f); f.connect(this.sqGain); }
    this.sqLfo = osc('sine'); this.sqLfo.frequency.value = 7; const lfoG = gain(60); this.sqLfo.connect(lfoG); for (const f of this.sqF) lfoG.connect(f.frequency);
    this.scr = loop(); this.scrBP = filt('bandpass', 1900, 2.5); this.scrGain = gain(0);
    this.scr.connect(this.scrBP); this.scrBP.connect(this.scrGain); this.scrGain.connect(this.master);
    // wind: lowpassed noise that grows with the square of speed and brightens
    this.wind = loop(); this.windF = filt('lowpass', 400, 0.7); this.windG = gain(0); this.wind.connect(this.windF); this.windF.connect(this.windG); this.windG.connect(this.master);
    // surface: gravel crunch on dirt, a hiss on ice, a low road rumble
    this.surf = loop(); this.surfF = filt('bandpass', 300, 0.9); this.surfG = gain(0); this.surf.connect(this.surfF); this.surfF.connect(this.surfG); this.surfG.connect(this.master);
    this.lastGear = 0; this.lastThr = 0; this.popT = 0;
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
  /* x: { use: share of the tyre grip limit in use (0-1+), boost: 0/1/1.9, surface: road|dirt|ice|water|grass, speed m/s } */
  update(speedN, throttle, slip, grounded, active, x = {}) {
    const c = this.ctx; if (!c) return; const t = c.currentTime, set = (p, v, k = 0.05) => p.setTargetAtTime(v, t, k);
    const s = clamp(speedN, 0, 1.5), gears = 6, gf = s * gears, g = Math.min(gears - 1, Math.floor(gf));
    let rpm = s >= 1 ? 1 : 0.3 + 0.7 * (gf - g);
    if (s < 0.03) rpm = 0.22 + throttle * 0.25;
    if (!grounded) rpm = throttle ? Math.max(rpm, 0.95) : rpm * 0.92;
    const f = 34 + rpm * 120 + g * 6, load = throttle ? 1 : 0.25;
    set(this.oBody.frequency, f * 0.5, 0.03); set(this.oCrank.frequency, f, 0.03); set(this.oCrank2.frequency, f, 0.03); set(this.oWhine.frequency, f * 4, 0.03);
    set(this.fBody.frequency, 160 + rpm * 260); set(this.fCrank.frequency, 420 + rpm * (throttle ? 2300 : 900)); set(this.fCrank.Q, throttle ? 2.2 : 1.2);
    set(this.gWhine.gain, 0.04 + rpm * rpm * 0.16 * load); set(this.gCrank.gain, 0.32 + 0.38 * load);
    set(this.engGain.gain, active ? 0.07 + 0.07 * load + 0.03 * rpm : 0.035, 0.07);
    // upshift: a short dip and a click as the rpm falls back
    if (active && throttle && g > this.lastGear && s > 0.05) { this.engGain.gain.setValueAtTime(0.05, t); this.engGain.gain.setTargetAtTime(0.16, t + 0.06, 0.05); this.noise(0.05, 'bandpass', 1800, 900, 0.08, 3); }
    this.lastGear = g;
    // lift-off at high rpm: turbo blow-off and a few exhaust pops
    if (active && this.lastThr && !throttle && rpm > 0.7 && s > 0.3) { this.noise(0.45, 'highpass', 3000, 6500, 0.12, 0.7); this.popT = 0.5; }
    this.lastThr = throttle;
    if (this.popT > 0) { this.popT -= 1 / 60; if (Math.random() < 0.09) this.noise(0.06, 'lowpass', 900, 200, 0.14 + Math.random() * 0.1, 1); }
    this.spool += ((throttle && active ? rpm * (x.boost ? 1.2 : 0.8) : 0) - this.spool) * (throttle ? 0.04 : 0.12);
    set(this.oTurbo.frequency, 1800 + this.spool * 2600 + (x.boost ? 900 : 0), 0.08); set(this.gTurbo.gain, this.spool * this.spool * (x.boost ? 0.05 : 0.022), 0.08);
    // tyres
    const use = grounded ? x.use || 0 : 0, sq = clamp((use - 0.78) / 0.22, 0, 1) * clamp((x.speed || 0) / 12, 0, 1) * (x.surface === 'road' ? 1 : x.surface === 'ice' ? 0.35 : 0.15);
    set(this.sqGain.gain, sq * 0.11, 0.04); set(this.sqF[0].frequency, 1150 + sq * 250); set(this.sqF[1].frequency, 1520 + sq * 300);
    const sc = grounded && speedN > 0.1 ? clamp((slip - 3.5) / 9, 0, 1) : 0;
    set(this.scrGain.gain, sc * 0.16); set(this.scrBP.frequency, 1500 + sc * 900, 0.1);
    // wind and surface
    const v = x.speed || 0, w = clamp(v / 80, 0, 1.4);
    set(this.windG.gain, active ? w * w * 0.09 : 0, 0.15); set(this.windF.frequency, 300 + w * 1500, 0.15);
    const sf = x.surface, sv = grounded && active ? clamp(v / 40, 0, 1) : 0;
    set(this.surfG.gain, sv * (sf === 'dirt' ? 0.16 : sf === 'grass' ? 0.12 : sf === 'ice' ? 0.05 : 0.025), 0.08);
    set(this.surfF.frequency, sf === 'dirt' ? 650 : sf === 'grass' ? 380 : sf === 'ice' ? 4200 : 140, 0.1); set(this.surfF.Q, sf === 'ice' ? 3 : 0.9);
  }
  // landing: a low body thud scaled by the impact, plus the suspension knocking
  land(k) {
    const c = this.ctx; if (!c) return; k = clamp(k, 0, 1);
    this.tone(78, 0.28, { type: 'sine', vol: 0.18 + 0.3 * k, slide: 38 });
    this.noise(0.22, 'lowpass', 600, 80, 0.2 + 0.4 * k, 0.8);
    if (k > 0.4) this.noise(0.08, 'bandpass', 1400, 700, 0.12, 2);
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

