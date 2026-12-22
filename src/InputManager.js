import { Store } from './constants.js';

/* ===================== InputManager ===================== */
export class InputManager {
  constructor() {
    this.keys = new Set(); this.touch = { left: false, right: false, gas: false, brake: false };
    this.autoAccel = !!Store.get('apex.auto', false); this.h = {};
    this.tilt = { on: !!Store.get('apex.tilt', false), sens: Store.get('apex.tiltSens', 22), inv: !!Store.get('apex.tiltInv', false), v: 0 };
    this._motion = e => this._onMotion(e);
    if (this.tilt.on) window.addEventListener('devicemotion', this._motion);
    const typing = e => e.target && e.target.closest && e.target.closest('input,textarea,select');
    window.addEventListener('keydown', e => {
      if (typing(e)) return;
      const k = e.code;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Backspace'].includes(k)) e.preventDefault();
      this.emit('any');
      if (!e.repeat) { if (k === 'KeyR') this.emit('restart'); if (k === 'KeyC') this.emit('camera'); if (k === 'Space') this.emit('space'); if (k === 'ArrowLeft' || k === 'ArrowRight') this.emit('seek', k === 'ArrowLeft' ? -2 : 2); if (k === 'Enter' || k === 'Backspace') this.emit('respawn'); }
      this.keys.add(k);
    });
    window.addEventListener('keyup', e => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); for (const k in this.touch) this.touch[k] = false; });
  }
  /* Tilt steering: gravity projected onto the screen's horizontal axis (accounts for screen rotation). */
  async setTilt(on) {
    if (on && typeof DeviceMotionEvent !== 'undefined' && DeviceMotionEvent.requestPermission) {
      try { if (await DeviceMotionEvent.requestPermission() !== 'granted') on = false; } catch (e) { on = false; }
    }
    this.tilt.on = on; Store.set('apex.tilt', on);
    window.removeEventListener('devicemotion', this._motion); if (on) window.addEventListener('devicemotion', this._motion);
    return on;
  }
  _onMotion(e) {
    const g = e.accelerationIncludingGravity; if (!g || g.x == null) return;
    const ang = ((screen.orientation && screen.orientation.angle) ?? window.orientation ?? 0) * Math.PI / 180;
    const sx = g.x * Math.cos(ang) - g.y * Math.sin(ang), n = Math.hypot(g.x, g.y, g.z) || 9.81;
    let v = -(sx / n) / Math.sin(this.tilt.sens * Math.PI / 180); if (this.tilt.inv) v = -v;
    if (Math.abs(v) < 0.06) v = 0;
    this.tilt.v += (Math.max(-1, Math.min(1, v)) - this.tilt.v) * 0.5;
  }
  on(n, f) { (this.h[n] = this.h[n] || []).push(f); }
  emit(n, ...a) { (this.h[n] || []).forEach(f => f(...a)); }
  bindTouch(map) {
    const els = Object.values(map);
    const update = e => {
      const st = { left: false, right: false, gas: false, brake: false };
      for (const t of e.touches) for (const k in map) {
        const r = map[k].getBoundingClientRect();
        if (t.clientX >= r.left && t.clientX <= r.right && t.clientY >= r.top && t.clientY <= r.bottom) st[k] = true;
      }
      for (const k in map) { this.touch[k] = st[k]; map[k].classList.toggle('on', st[k]); }
    };
    for (const ev of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) window.addEventListener(ev, e => {
      const onZone = els.some(el => el.contains(e.target));
      update(e);
      if (onZone) { if (e.cancelable) e.preventDefault(); if (ev === 'touchstart') this.emit('any'); }
    }, { passive: false });
  }
  /* Standard-mapping gamepads (tablets, TV boxes): left stick / d-pad steer, RT or A gas, LT or B brake,
     X respawn, Y restart, Back/Select camera, Start begins from the splash. */
  _pad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [], gp = [...pads].find(p => p && p.connected);
    if (!gp) return null;
    const b = i => (gp.buttons[i] ? gp.buttons[i].value || (gp.buttons[i].pressed ? 1 : 0) : 0);
    let steer = gp.axes[0] || 0; if (Math.abs(steer) < 0.15) steer = 0;
    if (b(14)) steer = -1; if (b(15)) steer = 1;
    const st = { throttle: b(7) > 0.25 || b(0) > 0.5, brake: b(6) > 0.25 || b(1) > 0.5, steer: Math.max(-1, Math.min(1, steer)) };
    const prev = this._padPrev || {}, now = { x: b(2) > 0.5, y: b(3) > 0.5, sel: b(8) > 0.5, start: b(9) > 0.5 };
    if (now.x && !prev.x) this.emit('respawn');
    if (now.y && !prev.y) this.emit('restart');
    if (now.sel && !prev.sel) this.emit('camera');
    if ((now.start && !prev.start) || ((st.throttle || st.brake) && !this._padActive)) this.emit('any');
    this._padPrev = now; this._padActive = st.throttle || st.brake;
    return st;
  }
  sample(touchMode) {
    const k = this.keys, t = this.touch, pad = this._pad();
    const brake = k.has('KeyS') || k.has('ArrowDown') || k.has('Space') || t.brake || !!(pad && pad.brake);
    let throttle = k.has('KeyW') || k.has('ArrowUp') || t.gas || !!(pad && pad.throttle);
    if (touchMode && this.autoAccel && !brake) throttle = true;
    let steer = ((k.has('KeyD') || k.has('ArrowRight') || t.right) ? 1 : 0) - ((k.has('KeyA') || k.has('ArrowLeft') || t.left) ? 1 : 0);
    if (!steer && pad) steer = pad.steer;
    if (!steer && touchMode && this.tilt.on) steer = this.tilt.v;
    return { throttle, brake, steer };
  }
}

