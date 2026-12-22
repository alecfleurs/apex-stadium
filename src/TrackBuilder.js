import * as THREE from 'three';
import { CELL, ROAD_W, HALF_W, CURB_W, WALL_H, GROUND_Y, LEVEL, UP, BLOCK_TYPES } from './constants.js';
import { THEMES, themeOf } from './themes.js';
import { labelTexture } from './assets.js';
import { Block } from './Block.js';

/* ===================== TrackBuilder ===================== */
export class GeoBuf {
  constructor() { this.p = []; this.uv = []; this.ix = []; this.n = []; }
  grid(nI, nJ, fn) {
    const base = this.p.length / 3;
    for (let i = 0; i <= nI; i++) for (let j = 0; j <= nJ; j++) { const v = fn(i, j); this.p.push(v[0], v[1], v[2]); this.uv.push(v[3], v[4]); if (v.length > 5) this.n.push(v[5], v[6], v[7]); }
    for (let i = 0; i < nI; i++) for (let j = 0; j < nJ; j++) { const a = base + i * (nJ + 1) + j, b = a + 1, c = a + nJ + 1, d = c + 1; this.ix.push(a, c, b, b, c, d); }
  }
  quad(p0, p1, p2, p3, us = 1, vs = 1) { this.grid(1, 1, (i, j) => { const q = i ? (j ? p2 : p1) : (j ? p3 : p0); return [q[0], q[1], q[2], i * us, j * vs]; }); }
  box(cx, cy, cz, sx, sy, sz) {
    const x0 = cx - sx / 2, x1 = cx + sx / 2, y0 = cy - sy / 2, y1 = cy + sy / 2, z0 = cz - sz / 2, z1 = cz + sz / 2;
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]);
  }
  build() {
    if (!this.p.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.ix);
    // analytic normals (continuous across block seams) when every vertex supplied one
    if (this.n.length === this.p.length) {
      // make every triangle face the way its supplied normal points (grids can be wound either way)
      const P = this.p, N = this.n;
      for (let i = 0; i < this.ix.length; i += 3) {
        const a = this.ix[i] * 3, b = this.ix[i + 1] * 3, c = this.ix[i + 2] * 3;
        const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
        const gx = uy * vz - uz * vy, gy = uz * vx - ux * vz, gz = ux * vy - uy * vx;
        if (gx * N[a] + gy * N[a + 1] + gz * N[a + 2] < 0) { const t = this.ix[i + 1]; this.ix[i + 1] = this.ix[i + 2]; this.ix[i + 2] = t; }
      }
      g.setIndex(this.ix); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    } else g.computeVertexNormals();
    g.computeBoundingSphere(); return g;
  }
}

export class TrackBuilder {
  constructor(scene, assets) { this.scene = scene; this.A = assets; this.group = null; this.blocks = []; this.hash = new Map(); this.gates = []; this.gateVis = new Map(); this.cpCount = 0; }
  // opts.loose skips the start/finish rules (used while a track is being edited)
  static validate(def, opts = {}) {
    if (!def || !Array.isArray(def.blocks) || !def.blocks.length) throw new Error('Track has no blocks.');
    if (def.blocks.length > 3000) throw new Error('Track is too large (max 3000 blocks).');
    def.blocks.forEach((b, i) => {
      if (!b || !BLOCK_TYPES.includes(b.type)) throw new Error(`Block ${i}: unknown type "${b && b.type}".`);
      if (!Array.isArray(b.gridPos) || b.gridPos.length !== 3 || b.gridPos.some(v => !Number.isFinite(v))) throw new Error(`Block ${i}: gridPos must be [x, y, z].`);
      const r = (((b.rotation ?? 0) % 360) + 360) % 360; if (![0, 90, 180, 270].includes(r)) throw new Error(`Block ${i}: rotation must be 0, 90, 180 or 270.`);
      if (b.surface != null && !['road', 'dirt', 'water', 'ice'].includes(b.surface)) throw new Error(`Block ${i}: surface must be "road", "dirt", "water" or "ice".`);
    });
    if (def.theme != null && !THEMES[def.theme]) throw new Error(`Unknown theme "${def.theme}" (use ${Object.keys(THEMES).join(', ')}).`);
    if (opts.loose) return;
    if (def.blocks.filter(b => b.type === 'start').length !== 1) throw new Error('Track needs exactly one start block.');
    if (!def.blocks.some(b => b.type === 'finish') && !TrackBuilder.isClosed(def.blocks.map((b, i) => new Block(b, i)))) throw new Error('Track needs a finish block, or must be a closed circuit (last block leads back into the start).');
  }
  // opts.build === false loads collision data only (no meshes), used by the generator and autopilot.
  /* Put blocks into driving order (start first, then each block whose entry meets the previous exit;
     gaps for jumps are bridged by the nearest block ahead within 4 cells and 3 levels). Order matters for
     checkpoint sequence, circuit detection and the autopilot. Unreached blocks keep their order at the end. */
  static orderBlocks(defBlocks) {
    const blocks = defBlocks.map((b, i) => new Block(b, i)), start = blocks.find(b => b.type === 'start');
    if (!start) return defBlocks.slice();
    const used = new Set([start]), out = [start];
    let cur = start;
    for (;;) {
      const e = cur.endPoint(true), t0 = cur.isPath ? cur.pathPos(cur.len - 0.5, 0) : null;
      const [ax, az] = cur.isPath ? cur.toWorld(t0[0], t0[2]) : cur.toWorld(...cur.pointAt(0.97, 0));
      let hx = e[0] - ax, hz = e[2] - az; const hl = Math.hypot(hx, hz) || 1; hx /= hl; hz /= hl;
      let best = null, bd = Infinity;
      for (const b of blocks) {
        if (used.has(b)) continue;
        const s = b.endPoint(false), dx = s[0] - e[0], dz = s[2] - e[2], dy = s[1] - e[1];
        const fwd = dx * hx + dz * hz, lat = Math.abs(dx * hz - dz * hx), head = b.s * hx + b.c * hz;
        if (head < 0.9) continue;                                   // must point the same way we leave
        if (Math.hypot(dx, dz) < 1 && Math.abs(dy) < 0.6) { best = b; break; } // seamless join
        if (fwd > -0.5 && fwd <= 80.5 && lat < 1 && Math.abs(dy) <= 12.1) { const d = fwd + Math.abs(dy); if (d < bd) { bd = d; best = b; } }
      }
      if (!best) break;
      used.add(best); out.push(best); cur = best;
    }
    for (const b of blocks) if (!used.has(b)) out.push(b);
    return out.map(b => defBlocks[b.idx]);
  }
  // Closed circuit: the last block's exit meets the start block's entry at the same height.
  static isClosed(blocks) {
    const start = blocks.find(b => b.type === 'start'), last = blocks[blocks.length - 1];
    if (!start || !last || last === start || blocks.length < 4) return false;
    const a = last.endPoint(true), b = start.endPoint(false);
    return Math.hypot(a[0] - b[0], a[2] - b[2]) < 1 && Math.abs(a[1] - b[1]) < 0.5;
  }
  load(def, opts = {}) {
    TrackBuilder.validate(def, { loose: opts.loose }); this.dispose();
    this.def = { name: String(def.name || 'Custom Track').slice(0, 40), blocks: def.blocks.map(b => { const o = { type: b.type, gridPos: b.gridPos.map(Math.round), rotation: (((b.rotation || 0) % 360) + 360) % 360 }; if ((b.type === 'curve_left' || b.type === 'curve_right') && b.size > 1) o.size = Math.round(b.size); if (['dirt', 'water', 'ice'].includes(b.surface)) o.surface = b.surface; return o; }) };
    if (def.theme && def.theme !== 'stadium') this.def.theme = def.theme;
    this.theme = themeOf(def); this.groundY = this.theme.groundY;
    if (def.laps > 1) this.def.laps = Math.min(9, Math.round(def.laps));
    this.blocks = this.def.blocks.map((b, i) => new Block(b, i));
    this.hash = new Map();
    for (const b of this.blocks) for (const [x, z] of b.cells()) { const k = x + ',' + z; let l = this.hash.get(k); if (!l) this.hash.set(k, l = []); l.push(b); }
    this.startBlock = this.blocks.find(b => b.type === 'start');
    this.closed = TrackBuilder.isClosed(this.blocks);
    this.gates = []; let ci = 0;
    for (const b of this.blocks) {
      if (b.type === 'checkpoint') { b.cpIndex = ci++; this.gates.push(b); }
      else if (b.type === 'finish' && !this.closed) this.gates.push(b);
    }
    if (this.closed) this.gates.push(this.startBlock); // start line doubles as the lap / finish line
    this.cpCount = ci;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const b of this.blocks) for (const [x, z] of b.cells()) { minX = Math.min(minX, x * CELL - CELL / 2); maxX = Math.max(maxX, x * CELL + CELL / 2); minZ = Math.min(minZ, z * CELL - CELL / 2); maxZ = Math.max(maxZ, z * CELL + CELL / 2); }
    this.bounds = { minX, maxX, minZ, maxZ };
    if (opts.build === false) return this;
    this.group = new THREE.Group(); this.scene.add(this.group); this._build(); return this;
  }
  dispose() {
    if (!this.group) return;
    this.scene.remove(this.group);
    this.group.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      if (o.userData.ownMat) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { if (m.map && m.userData.ownTex) m.map.dispose(); m.dispose(); });
    });
    this.group = null; this.gateVis.clear();
  }
  blocksAt(x, z) { return this.hash.get(Math.round(x / CELL) + ',' + Math.round(z / CELL)) || []; }
  // Highest road surface at (x,z) that is not more than stepUp above y; grass as fallback.
  query(x, z, y, stepUp) {
    const l = this.hash.get(Math.round(x / CELL) + ',' + Math.round(z / CELL));
    let best = null, bh = -Infinity;
    if (l) for (const b of l) {
      const [lx, lz] = b.toLocal(x, z), fr = b.frame(lx, lz);
      if (!fr[0] || Math.abs(fr[1]) > HALF_W + 0.02) continue;
      const h = b.by + b.heightL(lx, lz);
      if (h <= y + stepUp && h > bh) { bh = h; best = b; }
    }
    const gy = this.groundY ?? GROUND_Y;
    if (!best) return gy <= y + stepUp ? { h: gy, block: null, n: UP } : null;
    const e = 0.3, hx = best.hW(x + e, z) - best.hW(x - e, z), hz = best.hW(x, z + e) - best.hW(x, z - e);
    return { h: bh, block: best, n: new THREE.Vector3(-hx / (2 * e), 1, -hz / (2 * e)).normalize() };
  }
  spawn() { const b = this.startBlock, [x, z] = b.toWorld(0, -6); return { pos: new THREE.Vector3(x, b.by, z), yaw: b.ang }; }
  _hasLowerAt(b, x, z) { return this.blocksAt(x, z).some(o => o !== b && o.by + o.minH < b.by + b.minH - 1); }
  _build() {
    const M = this.A.M, B = { road: new GeoBuf(), dirt: new GeoBuf(), ice: new GeoBuf(), wet: new GeoBuf(), water: new GeoBuf(), curb: new GeoBuf(), wall: new GeoBuf(), conc: new GeoBuf(), building: new GeoBuf(), quay: new GeoBuf(), steel: new GeoBuf() };
    const gy = this.groundY, theme = this.def.theme || 'stadium';
    for (const b of this.blocks) {
      if (b.isPath) { this._buildPath(b, B); this._decorate(b); continue; }
      const nT = b.isCurve ? 16 * b.size : 2;
      const R = b.surface === 'dirt' ? B.dirt : b.surface === 'ice' ? B.ice : B.road;
      const H = (t, off) => { const [lx, lz] = b.pointAt(t, off); return [lx, lz, b.by + b.heightL(lx, lz)]; };
      const bottom = b.by + b.minH - 1.4;
      const surf = (t, off, lift, u, v) => { const [lx, lz, y] = H(t, off), [x, z] = b.toWorld(lx, lz), n = b.normalL(lx, lz); return [x, y + lift, z, u, v, n[0], n[1], n[2]]; };
      R.grid(nT, 2, (i, j) => surf(i / nT, -HALF_W + j / 2 * ROAD_W, 0, j / 2, i / nT * b.len / ROAD_W));
      if (b.puddle) { // dark wet rim, then the water itself, as polar grids over the ellipse in (offset, t) space
        const p = b.puddle, ell = (buf, k, lift) => buf.grid(4, 28, (i, j) => { const r = i / 4 * k, th = j / 28 * Math.PI * 2; return surf(0.5 + Math.sin(th) * r * p.b / b.len, p.o + Math.cos(th) * r * p.a, lift, Math.cos(th) * r * 0.5 + 0.5, Math.sin(th) * r * 0.5 + 0.5); });
        ell(B.wet, 1.18, 0.02); ell(B.water, 1, 0.04);
      }
      for (const sg of [-1, 1]) {
        B.curb.grid(nT, 1, (i, j) => surf(i / nT, sg * (HALF_W - CURB_W + j * CURB_W), 0.03, j, i / nT * b.len / 3.5));
        B.wall.grid(nT, 1, (i, j) => { const t = i / nT, [lx, lz, y] = H(t, sg * HALF_W), [x, z] = b.toWorld(lx, lz); return [x, y + j * WALL_H, z, t * b.len / 8, j]; });
        B.conc.grid(nT, 1, (i, j) => { const t = i / nT, [lx, lz, y] = H(t, sg * HALF_W), [x, z] = b.toWorld(lx, lz); return [x, j ? bottom : y - 0.02, z, t * b.len / 8, j]; });
      }
      B.conc.grid(nT, 1, (i, j) => { const t = i / nT, [lx, lz] = b.pointAt(t, -HALF_W + j * ROAD_W), [x, z] = b.toWorld(lx, lz); return [x, bottom, z, j, t]; });
      for (const t of [0, 1]) B.conc.grid(2, 1, (i, j) => { const [lx, lz, y] = H(t, -HALF_W + i / 2 * ROAD_W), [x, z] = b.toWorld(lx, lz); return [x, j ? bottom : y - 0.02, z, i / 2, j]; });
      if (theme === 'stadium' && bottom > 0.3) {
        const [lx, lz] = b.pointAt(0.5, 0), [x, z] = b.toWorld(lx, lz);
        if (!this._hasLowerAt(b, x, z)) B.conc.box(x, (bottom + gy) / 2, z, 2.6, bottom - gy, 2.6);
      }
      if (theme === 'harbor' && !b.isCurve && b.by >= LEVEL && b.type !== 'ramp_up' && b.type !== 'ramp_down') this._arches(b, B.steel);
      this._decorate(b);
    }
    if (theme !== 'stadium') this._foundations(B, theme);
    const shiny = { road: 1, dirt: 1, ice: 1, wet: 1, water: 1, curb: 1 };
    for (const k of Object.keys(B)) {
      const g = B[k].build(); if (!g) continue;
      const m = new THREE.Mesh(g, M[k]); m.receiveShadow = true; m.castShadow = !shiny[k];
      this.group.add(m);
    }
  }
  /* Rooftops: a building under every track cell, from the street up to the lowest slab in that cell.
     Harbor: quay blocks under level-0 cells, bridge piers under raised ones. */
  _foundations(B, theme) {
    const gy = this.groundY, seen = new Map();
    for (const b of this.blocks) for (const [cx, cz] of b.cells()) {
      const k = cx + ',' + cz, bot = b.by + b.minH - 1.4, cur = seen.get(k);
      if (cur == null || bot < cur) seen.set(k, bot);
    }
    const rnd = (x, z) => { const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453; return s - Math.floor(s); };
    for (const [k, bot] of seen) {
      const [cx, cz] = k.split(',').map(Number), x = cx * CELL, z = cz * CELL;
      if (theme === 'rooftop') {
        const w = CELL - 0.4 - rnd(cx, cz) * 1.2;
        B.building.box(x, (bot + gy) / 2, z, w, bot - gy, w);
      } else if (bot < 1) B.quay.box(x, (bot + gy - 1.5) / 2, z, CELL, bot - gy + 1.5, CELL);
      else B.conc.box(x, (bot + gy) / 2, z, 3, bot - gy, 3);
    }
  }
  // Harbor bridges: a steel arch over each side of raised straights, with hangers down to the deck.
  _arches(b, S) {
    const N = 12, rise = 7, deck = b.by + WALL_H;
    for (const sg of [-1, 1]) {
      const pt = t => { const [lx, lz] = b.pointAt(t, sg * (HALF_W + 0.35)); const [x, z] = b.toWorld(lx, lz); return [x, deck + rise * Math.sin(Math.PI * t), z]; };
      S.grid(N, 1, (i, j) => { const p = pt(i / N); return [p[0], p[1] - j * 0.7, p[2], i / N, j]; });
      for (let h = 1; h < 6; h++) { const p = pt(h / 6); S.grid(1, 1, (i, j) => [p[0] + (i ? 0.12 : -0.12) * b.c, j ? p[1] - 0.7 : deck, p[2] - (i ? 0.12 : -0.12) * b.s, i, j]); }
    }
  }
  // Ribbon mesh for loops and wall-rides: road, curbs, walls along the surface normal, and an underside slab.
  _buildPath(b, B) {
    const nD = b.isLoop ? 120 : 56, f = {}, R = B[b.surface] || B.road;
    const F = (i, off) => b.pathFrame(Math.min(b.len - 0.3, Math.max(0.3, i / nD * b.len)), off, f);
    const at = (i, off, h) => { F(i, off); return [f.p[0] + f.n[0] * h, f.p[1] + f.n[1] * h, f.p[2] + f.n[2] * h]; };
    R.grid(nD, 2, (i, j) => { const p = at(i, -HALF_W + j * HALF_W, 0); return [p[0], p[1], p[2], j / 2, i / nD * b.len / ROAD_W, f.n[0], f.n[1], f.n[2]]; });
    for (const sg of [-1, 1]) {
      B.curb.grid(nD, 1, (i, j) => { const p = at(i, sg * (HALF_W - CURB_W + j * CURB_W), 0.03); return [p[0], p[1], p[2], j, i / nD * b.len / 3.5, f.n[0], f.n[1], f.n[2]]; });
      B.wall.grid(nD, 1, (i, j) => { const p = at(i, sg * HALF_W, j * WALL_H); return [p[0], p[1], p[2], i / nD * b.len / 8, j]; });
      B.conc.grid(nD, 1, (i, j) => { const p = at(i, sg * HALF_W, -j * 0.9); return [p[0], p[1], p[2], i / nD, j]; });
    }
    B.conc.grid(nD, 1, (i, j) => { const p = at(i, -HALF_W + j * ROAD_W, -0.9); return [p[0], p[1], p[2], j, i / nD]; });
    if (b.isLoop) { // two struts holding the top of the loop
      const gy = this.groundY;
      for (const sg of [-1, 1]) { const p = at(nD / 2, sg * (HALF_W + 1.2), 0); B.conc.box(p[0], (p[1] + gy) / 2 + 0.4, p[2], 0.9, p[1] - gy + 0.8, 0.9); }
    }
  }
  _overlay(b, w, l, mat, lz = 0, geoFlip = false) {
    const g = new THREE.PlaneGeometry(w, l); g.rotateX(-Math.PI / 2); if (geoFlip) g.rotateY(Math.PI);
    const m = new THREE.Mesh(g, mat); const [x, z] = b.toWorld(0, lz);
    m.position.set(x, b.by + 0.025, z); m.rotation.y = b.ang; this.group.add(m); return m;
  }
  _decorate(b) {
    const M = this.A.M;
    if (b.type === 'boost' || b.type === 'turbo') { const m = this._overlay(b, ROAD_W - 2 * CURB_W - 0.6, CELL, b.type === 'turbo' ? M.turbo : M.boost, 0, true); m.geometry.attributes.uv.array.forEach((v, i, a) => { if (i % 2) a[i] = v * 2; }); m.geometry.attributes.uv.needsUpdate = true; }
    if (b.type === 'engine_off' || b.type === 'slowmo' || b.type === 'reset') this._overlay(b, ROAD_W - 2 * CURB_W - 0.6, CELL * 0.8, M[{ engine_off: 'engineOff', slowmo: 'slowmo', reset: 'resetPad' }[b.type]], 0, true);
    if (b.type === 'finish') this._overlay(b, ROAD_W, 3.5, M.checker);
    if (b.type === 'start') this._overlay(b, ROAD_W, this.closed ? 3.5 : 0.6, this.closed ? M.checker : M.line);
    if (b.type === 'checkpoint') this._overlay(b, ROAD_W, 0.5, M.cpLine);
    if (b.type === 'checkpoint' || b.type === 'start' || b.type === 'finish') this._gate(b);
  }
  _gate(b) {
    const kind = b.type, grp = new THREE.Group();
    const col = kind === 'start' ? 0x18b34a : kind === 'finish' ? 0x1a1d24 : 0x1e7bff;
    const mat = new THREE.MeshLambertMaterial({ color: col });
    const label = kind === 'start' && this.closed ? labelTexture('START · FINISH', '#000', '#fff', true) : kind === 'start' ? labelTexture('START', '#18b34a', '#fff') : kind === 'finish' ? labelTexture('FINISH', '#000', '#fff', true) : labelTexture('CHECKPOINT', '#1e7bff', '#fff');
    const lm = new THREE.MeshBasicMaterial({ map: label }); lm.userData.ownTex = true;
    for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.9, 7.2, 0.9), mat); p.position.set(s * (HALF_W + 0.9), 3.6, 0); p.userData.ownMat = true; grp.add(p); }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(ROAD_W + 2.7, 1.8, 0.8), [mat, mat, mat, mat, lm, lm]); beam.position.y = 6.6; beam.userData.ownMat = true; grp.add(beam);
    grp.position.set(b.cx, b.by, b.cz); grp.rotation.y = b.ang; grp.traverse(o => { if (o.isMesh) o.castShadow = true; }); this.group.add(grp);
    this.gateVis.set(b, { mat, base: col });
  }
  setGatePassed(b, passed) { const g = this.gateVis.get(b); if (g && b.type === 'checkpoint') g.mat.color.setHex(passed ? 0x22c55e : g.base); }
  resetGates() { for (const b of this.gates) this.setGatePassed(b, false); }
}

export function detectGateCrossings(track, prev, cur, cb) {
  for (const b of track.gates) {
    const [px, pz] = b.toLocal(prev.x, prev.z); if (pz >= 0) continue;
    const [cx, cz] = b.toLocal(cur.x, cur.z); if (cz < 0) continue;
    const f = -pz / (cz - pz), lx = px + (cx - px) * f, y = prev.y + (cur.y - prev.y) * f - b.by;
    if (Math.abs(lx) <= HALF_W + 0.5 && y > -2.5 && y < 9) cb(b, f);
  }
}

