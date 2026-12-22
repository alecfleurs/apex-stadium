/* ===================== LiveGap =====================
   Continuous time gap to a reference run (the PB ghost): find where the reference car was closest to the
   current position, interpolate the time it passed that point, and compare with the current race time.
   The search window moves forward with the run, so crossings, bridges and later laps don't confuse it. */
export class LiveGap {
  constructor() { this.f = null; this.i = 0; this.n = 0; }
  setRef(frames) { this.f = Array.isArray(frames) && frames.length >= 16 ? frames : null; this.n = this.f ? this.f.length / 8 | 0 : 0; this.i = 0; }
  reset() { this.i = 0; }
  // Call after a respawn: re-find the reference with a wide search around the new position.
  resync() { this.wide = true; }
  update(p, t) {
    const f = this.f; if (!f) return null;
    const back = this.wide ? this.n : 6, fwd = this.wide ? this.n : 60;
    let best = -1, bd = Infinity;
    for (let k = Math.max(0, this.i - back), e = Math.min(this.n - 1, this.i + fwd); k <= e; k++) {
      const a = k * 8, dx = f[a + 1] - p.x, dy = f[a + 2] - p.y, dz = f[a + 3] - p.z, d = dx * dx + dy * dy * 4 + dz * dz;
      if (d < bd) { bd = d; best = k; }
    }
    this.wide = false;
    if (best < 0 || bd > 30 * 30) return null; // off the reference line (shortcut, respawn, crash)
    this.i = best;
    // project onto the neighbouring segment for a sub-frame time
    const j = best < this.n - 1 ? best : best - 1, a = j * 8, b = a + 8;
    const sx = f[b + 1] - f[a + 1], sy = f[b + 2] - f[a + 2], sz = f[b + 3] - f[a + 3], L2 = sx * sx + sy * sy + sz * sz;
    let u = L2 > 1e-6 ? ((p.x - f[a + 1]) * sx + (p.y - f[a + 2]) * sy + (p.z - f[a + 3]) * sz) / L2 : 0;
    u = Math.max(0, Math.min(1, u));
    return t - (f[a] + (f[b] - f[a]) * u);
  }
}
