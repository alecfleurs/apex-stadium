import { CELL, LEVEL, ROAD_W, HALF_W, BANK, clamp } from './constants.js';

/* ===================== Track blocks ===================== */
export function bankProfile(phi) { const e = 0.38; let k = Math.min(1, phi / e, (Math.PI / 2 - phi) / e); k = clamp(k, 0, 1); return k * k * (3 - 2 * k); }

export class Block {
  constructor(def, idx) {
    this.idx = idx; this.type = def.type;
    this.gx = Math.round(def.gridPos[0]); this.gy = Math.round(def.gridPos[1]); this.gz = Math.round(def.gridPos[2]);
    this.rot = ((Math.round(def.rotation || 0) % 360) + 360) % 360;
    this.ang = this.rot * Math.PI / 180; this.c = Math.round(Math.cos(this.ang)); this.s = Math.round(Math.sin(this.ang));
    this.cx = this.gx * CELL; this.cz = this.gz * CELL; this.by = this.gy * LEVEL;
    this.isCurve = this.type === 'curve_left' || this.type === 'curve_right';
    this.size = this.isCurve ? clamp(Math.round(def.size || 1), 1, 4) : 1;
    if (this.isCurve) {
      this.side = this.type === 'curve_left' ? 1 : -1;
      this.Rc = CELL * (this.size - 0.5); this.ox = this.side * this.Rc; this.oz = -CELL / 2;
      this.bank = this.size >= 2 ? BANK : 0; this.len = this.Rc * Math.PI / 2;
    } else this.len = CELL;
    this.minH = this.type === 'ramp_down' ? -LEVEL : 0;
  }
  toLocal(x, z) { const dx = x - this.cx, dz = z - this.cz; return [dx * this.c - dz * this.s, dx * this.s + dz * this.c]; }
  toWorld(lx, lz) { return [this.cx + lx * this.c + lz * this.s, this.cz - lx * this.s + lz * this.c]; }
  cells() {
    if (!this.isCurve) return [[this.gx, this.gz]];
    const out = [];
    for (let a = 0; a < this.size; a++) for (let j = 0; j < this.size; j++) { const i = a * this.side; out.push([this.gx + i * this.c + j * this.s, this.gz - i * this.s + j * this.c]); }
    return out;
  }
  // [inLength, lateral offset (+ = right of travel), t along block]
  frame(lx, lz) {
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
  hW(x, z) { const [lx, lz] = this.toLocal(x, z); return this.by + this.heightL(lx, lz); }
  latRawW(x, z) { const [lx, lz] = this.toLocal(x, z); return HALF_W - Math.abs(this.frame(lx, lz)[1]); }
  pointAt(t, off) {
    if (!this.isCurve) return [-off, -CELL / 2 + t * CELL];
    const phi = t * Math.PI / 2, r = this.Rc + this.side * off;
    return [this.ox - this.side * r * Math.cos(phi), this.oz + r * Math.sin(phi)];
  }
}

