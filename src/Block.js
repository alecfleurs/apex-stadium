import { CELL, LEVEL, ROAD_W, HALF_W, BANK, clamp } from './constants.js';

/* ===================== Track blocks =====================
   Heightfield blocks (straights, ramps, curves, pads) are driven with surface-snapping physics.
   Path blocks (loops, wall-rides) can't be heightfields, so the car follows a parametric ribbon:
   pathPos(d, off) gives the local point at distance d along the centreline and lateral offset off. */
export function bankProfile(phi) { const e = 0.38; let k = Math.min(1, phi / e, (Math.PI / 2 - phi) / e); k = clamp(k, 0, 1); return k * k * (3 - 2 * k); }

export const LOOP_R = 9;            // loop radius (m)
export const WALL_TILT = 82 * Math.PI / 180; // max wall-ride roll
const LOOP_LC = Math.hypot(2 * Math.PI * LOOP_R, CELL); // helix length

export class Block {
  constructor(def, idx) {
    this.idx = idx; this.type = def.type;
    this.surface = def.surface === 'dirt' || def.surface === 'water' ? def.surface : 'road';
    this.gx = Math.round(def.gridPos[0]); this.gy = Math.round(def.gridPos[1]); this.gz = Math.round(def.gridPos[2]);
    this.rot = ((Math.round(def.rotation || 0) % 360) + 360) % 360;
    this.ang = this.rot * Math.PI / 180; this.c = Math.round(Math.cos(this.ang)); this.s = Math.round(Math.sin(this.ang));
    this.cx = this.gx * CELL; this.cz = this.gz * CELL; this.by = this.gy * LEVEL;
    this.isCurve = this.type === 'curve_left' || this.type === 'curve_right';
    this.isLoop = this.type === 'loop_left' || this.type === 'loop_right';
    this.isWall = this.type === 'wallride_left' || this.type === 'wallride_right';
    this.isPath = this.isLoop || this.isWall;
    this.side = /_left$/.test(this.type) ? 1 : -1;
    this.size = this.isCurve ? clamp(Math.round(def.size || 1), 1, 4) : (this.isPath ? 2 : 1);
    if (this.isCurve || this.isWall) {
      this.Rc = CELL * (this.size - 0.5); this.ox = this.side * this.Rc; this.oz = -CELL / 2;
      this.bank = this.isCurve && this.size >= 2 ? BANK : 0; this.len = this.Rc * Math.PI / 2;
    } else if (this.isLoop) {
      this.len = CELL + LOOP_LC + CELL; this.shift = this.side * CELL;
    } else this.len = CELL;
    this.minH = this.type === 'ramp_down' ? -LEVEL : 0;
    // water blocks hold an elliptical puddle on one side of the road (alternating), so it can be driven around
    if (this.surface === 'water') this.puddle = { o: (idx % 2 ? 1 : -1) * 3.2, a: 4.2, b: 7.5 };
  }
  inPuddle(lx, lz) {
    const p = this.puddle; if (!p) return false;
    const fr = this.frame(lx, lz), u = (fr[1] - p.o) / p.a, v = (fr[2] - 0.5) * this.len / p.b;
    return u * u + v * v <= 1;
  }
  toLocal(x, z) { const dx = x - this.cx, dz = z - this.cz; return [dx * this.c - dz * this.s, dx * this.s + dz * this.c]; }
  toWorld(lx, lz) { return [this.cx + lx * this.c + lz * this.s, this.cz - lx * this.s + lz * this.c]; }
  vecToWorld(vx, vz) { return [vx * this.c + vz * this.s, -vx * this.s + vz * this.c]; }
  cells() {
    if (this.size === 1) return [[this.gx, this.gz]];
    const out = [];
    for (let a = 0; a < this.size; a++) for (let j = 0; j < this.size; j++) { const i = a * this.side; out.push([this.gx + i * this.c + j * this.s, this.gz - i * this.s + j * this.c]); }
    return out;
  }
  // [inLength, lateral offset (+ = right of travel), t along block]. Path blocks have no heightfield.
  frame(lx, lz) {
    if (this.isPath) return [false, 0, 0];
    if (!this.isCurve) return [Math.abs(lz) <= CELL / 2 + 1e-3, -lx, (lz + CELL / 2) / CELL];
    const dx = lx - this.ox, dz = lz - this.oz, r = Math.hypot(dx, dz), phi = Math.atan2(dz, -this.side * dx);
    return [phi >= -1e-3 && phi <= Math.PI / 2 + 1e-3, this.side * (r - this.Rc), phi / (Math.PI / 2)];
  }
  heightL(lx, lz) {
    if (this.type === 'ramp_up') return (lz + CELL / 2) / CELL * LEVEL;
    if (this.type === 'ramp_down') return -(lz + CELL / 2) / CELL * LEVEL;
    if (this.isCurve && this.bank) {
      const dx = lx - this.ox, dz = lz - this.oz, r = Math.hypot(dx, dz);
      const phi = clamp(Math.atan2(dz, -this.side * dx), 0, Math.PI / 2);
      return this.bank * bankProfile(phi) * clamp(r - this.Rc + HALF_W, 0, ROAD_W + 4);
    }
    return 0;
  }
  // World-space surface normal of a heightfield block at local (lx, lz), from the same height function physics uses.
  normalL(lx, lz) {
    const e = 0.25, hx = this.heightL(lx + e, lz) - this.heightL(lx - e, lz), hz = this.heightL(lx, lz + e) - this.heightL(lx, lz - e);
    let nx = -hx / (2 * e), nz = -hz / (2 * e); const [wx, wz] = this.vecToWorld(nx, nz), L = Math.hypot(wx, 1, wz);
    return [wx / L, 1 / L, wz / L];
  }
  hW(x, z) { const [lx, lz] = this.toLocal(x, z); return this.by + this.heightL(lx, lz); }
  latRawW(x, z) { const [lx, lz] = this.toLocal(x, z); return HALF_W - Math.abs(this.frame(lx, lz)[1]); }
  // Horizontal centreline point (local) at fraction t; used for meshes and the autopilot.
  pointAt(t, off) {
    if (this.isPath) { const p = this.pathPos(t * this.len, off); return [p[0], p[2]]; }
    if (!this.isCurve) return [-off, -CELL / 2 + t * CELL];
    const phi = t * Math.PI / 2, r = this.Rc + this.side * off;
    return [this.ox - this.side * r * Math.cos(phi), this.oz + r * Math.sin(phi)];
  }
  // Local [x, y(relative to by), z] on a path block.
  pathPos(d, off) {
    if (this.isLoop) {
      if (d <= CELL) return [-off, 0, -CELL / 2 + d];
      if (d >= CELL + LOOP_LC) return [this.shift - off, 0, CELL / 2 + (d - CELL - LOOP_LC)];
      const u = (d - CELL) / LOOP_LC, th = u * 2 * Math.PI;
      // lateral is kept horizontal; the helix slides sideways by one cell over the full turn
      return [this.shift * u - off, LOOP_R * (1 - Math.cos(th)), CELL / 2 + LOOP_R * Math.sin(th)];
    }
    // wall-ride: the cross-section rolls up around its inner edge
    const phi = clamp(d / this.Rc, 0, Math.PI / 2), alpha = WALL_TILT * bankProfile(phi);
    const rx = -this.side * Math.cos(phi), rz = Math.sin(phi);           // outward unit vector
    const rin = this.Rc - HALF_W, w = HALF_W + this.side * off;           // distance from inner edge
    const ca = Math.cos(alpha), sa = Math.sin(alpha);
    return [this.ox + rx * (rin + w * ca), w * sa, this.oz + rz * (rin + w * ca)];
  }
  /* World-space frame on a path block: position, tangent T, lateral C (right), normal n, metric m (|dP/dd|), curvature vector k. */
  pathFrame(d, off, out) {
    const e = 0.25, P = (dd, oo) => { const p = this.pathPos(dd, oo), [x, z] = this.toWorld(p[0], p[2]); return [x, this.by + p[1], z]; };
    const p = P(d, off), a = P(d - e, off), b = P(d + e, off), l = P(d, off - e), r = P(d, off + e);
    const sub = (u, v) => [u[0] - v[0], u[1] - v[1], u[2] - v[2]], len = v => Math.hypot(v[0], v[1], v[2]), nrm = v => { const L = len(v) || 1; return [v[0] / L, v[1] / L, v[2] / L]; };
    const dP = sub(b, a), m = len(dP) / (2 * e), T = nrm(dP), C = nrm(sub(r, l));
    const n = nrm([C[1] * T[2] - C[2] * T[1], C[2] * T[0] - C[0] * T[2], C[0] * T[1] - C[1] * T[0]]);
    const a2 = P(d - 2 * e, off), b2 = P(d + 2 * e, off), T1 = nrm(sub(p, a2)), T2 = nrm(sub(b2, p));
    const ds = Math.max(1e-4, m * 2 * e), k = [(T2[0] - T1[0]) / ds, (T2[1] - T1[1]) / ds, (T2[2] - T1[2]) / ds];
    out.p = p; out.T = T; out.C = C; out.n = n; out.m = m; out.k = k;
    return out;
  }
  // World entry and exit points of the centreline (used for closed-circuit detection).
  endPoint(atEnd) {
    let lx, ly, lz;
    if (this.isPath) [lx, ly, lz] = this.pathPos(atEnd ? this.len : 0, 0);
    else if (!atEnd) { lx = 0; lz = -CELL / 2; ly = this.heightL(0, lz + 0.01); }
    else { [lx, lz] = this.pointAt(1, 0); ly = this.heightL(lx * 0.999, lz - 0.01 * Math.sign(lz || 1)); }
    const [x, z] = this.toWorld(lx, lz);
    return [x, this.by + ly, z];
  }
}
