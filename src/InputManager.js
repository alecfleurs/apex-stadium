import { Store } from './constants.js';

/* ===================== InputManager ===================== */
export class InputManager {
  constructor() {
    this.keys = new Set(); this.touch = { left: false, right: false, gas: false, brake: false };
    this.autoAccel = !!Store.get('apex.auto', false); this.h = {};
    const typing = e => e.target && e.target.closest && e.target.closest('input,textarea,select');
    window.addEventListener('keydown', e => {
      if (typing(e)) return;
      const k = e.code;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Backspace'].includes(k)) e.preventDefault();
      this.emit('any');
      if (!e.repeat) { if (k === 'KeyR') this.emit('restart'); if (k === 'KeyC') this.emit('camera'); if (k === 'Enter' || k === 'Backspace') this.emit('respawn'); }
      this.keys.add(k);
    });
    window.addEventListener('keyup', e => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); for (const k in this.touch) this.touch[k] = false; });
  }
  on(n, f) { (this.h[n] = this.h[n] || []).push(f); }
  emit(n) { (this.h[n] || []).forEach(f => f()); }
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
  sample(touchMode) {
    const k = this.keys, t = this.touch;
    const brake = k.has('KeyS') || k.has('ArrowDown') || k.has('Space') || t.brake;
    let throttle = k.has('KeyW') || k.has('ArrowUp') || t.gas;
    if (touchMode && this.autoAccel && !brake) throttle = true;
    const steer = ((k.has('KeyD') || k.has('ArrowRight') || t.right) ? 1 : 0) - ((k.has('KeyA') || k.has('ArrowLeft') || t.left) ? 1 : 0);
    return { throttle, brake, steer };
  }
}

