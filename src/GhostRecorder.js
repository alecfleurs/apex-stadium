import * as THREE from 'three';
import { lerp } from './constants.js';

/* ===================== GhostRecorder ===================== */
const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion();
export class GhostRecorder {
  constructor() { this.frames = []; this.playback = null; }
  start() { this.frames = []; }
  record(t, p, q) { const r2 = v => Math.round(v * 100) / 100, r4 = v => Math.round(v * 10000) / 10000; this.frames.push(Math.round(t * 1000) / 1000, r2(p.x), r2(p.y), r2(p.z), r4(q.x), r4(q.y), r4(q.z), r4(q.w)); }
  setPlayback(arr) { this.playback = Array.isArray(arr) && arr.length >= 16 ? arr : null; }
  sample(t, outP, outQ) {
    const f = this.playback; if (!f) return false;
    const n = f.length / 8 | 0;
    const set = i => { const a = i * 8; outP.set(f[a + 1], f[a + 2], f[a + 3]); outQ.set(f[a + 4], f[a + 5], f[a + 6], f[a + 7]).normalize(); };
    if (t <= f[0]) { set(0); return true; }
    if (t >= f[(n - 1) * 8]) { set(n - 1); return true; }
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (f[mid * 8] <= t) lo = mid; else hi = mid; }
    const a = lo * 8, b = hi * 8, k = (t - f[a]) / Math.max(1e-6, f[b] - f[a]);
    outP.set(lerp(f[a + 1], f[b + 1], k), lerp(f[a + 2], f[b + 2], k), lerp(f[a + 3], f[b + 3], k));
    _qa.set(f[a + 4], f[a + 5], f[a + 6], f[a + 7]).normalize(); _qb.set(f[b + 4], f[b + 5], f[b + 6], f[b + 7]).normalize();
    outQ.slerpQuaternions(_qa, _qb, k); return true;
  }
}

