import * as THREE from 'three';
import { CELL, ROAD_W, HALF_W, CURB_W, WALL_H, GROUND_Y, UP, BLOCK_TYPES } from './constants.js';
import { labelTexture } from './assets.js';
import { Block } from './Block.js';

/* ===================== TrackBuilder ===================== */
export class GeoBuf {
  constructor() { this.p = []; this.uv = []; this.ix = []; }
  grid(nI, nJ, fn) {
    const base = this.p.length / 3;
    for (let i = 0; i <= nI; i++) for (let j = 0; j <= nJ; j++) { const v = fn(i, j); this.p.push(v[0], v[1], v[2]); this.uv.push(v[3], v[4]); }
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
    g.setIndex(this.ix); g.computeVertexNormals(); g.computeBoundingSphere(); return g;
  }
}

export class TrackBuilder {
  constructor(scene, assets) { this.scene = scene; this.A = assets; this.group = null; this.blocks = []; this.hash = new Map(); this.gates = []; this.gateVis = new Map(); this.cpCount = 0; }
  static validate(def) {
    if (!def || !Array.isArray(def.blocks) || !def.blocks.length) throw new Error('Track has no blocks.');
    if (def.blocks.length > 3000) throw new Error('Track is too large (max 3000 blocks).');
    def.blocks.forEach((b, i) => {
      if (!b || !BLOCK_TYPES.includes(b.type)) throw new Error(`Block ${i}: unknown type "${b && b.type}".`);
      if (!Array.isArray(b.gridPos) || b.gridPos.length !== 3 || b.gridPos.some(v => !Number.isFinite(v))) throw new Error(`Block ${i}: gridPos must be [x, y, z].`);
      const r = (((b.rotation ?? 0) % 360) + 360) % 360; if (![0, 90, 180, 270].includes(r)) throw new Error(`Block ${i}: rotation must be 0, 90, 180 or 270.`);
    });
    if (def.blocks.filter(b => b.type === 'start').length !== 1) throw new Error('Track needs exactly one start block.');
    if (!def.blocks.some(b => b.type === 'finish')) throw new Error('Track needs a finish block.');
  }
  // opts.build === false loads collision data only (no meshes), used by the generator and autopilot.
  load(def, opts = {}) {
    TrackBuilder.validate(def); this.dispose();
    this.def = { name: String(def.name || 'Custom Track').slice(0, 40), blocks: def.blocks.map(b => { const o = { type: b.type, gridPos: b.gridPos.map(Math.round), rotation: (((b.rotation || 0) % 360) + 360) % 360 }; if ((b.type === 'curve_left' || b.type === 'curve_right') && b.size > 1) o.size = Math.round(b.size); return o; }) };
    this.blocks = this.def.blocks.map((b, i) => new Block(b, i));
    this.hash = new Map();
    for (const b of this.blocks) for (const [x, z] of b.cells()) { const k = x + ',' + z; let l = this.hash.get(k); if (!l) this.hash.set(k, l = []); l.push(b); }
    this.gates = []; let ci = 0;
    for (const b of this.blocks) { if (b.type === 'checkpoint') { b.cpIndex = ci++; this.gates.push(b); } else if (b.type === 'finish') this.gates.push(b); }
    this.cpCount = ci; this.startBlock = this.blocks.find(b => b.type === 'start');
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
    if (!best) return GROUND_Y <= y + stepUp ? { h: GROUND_Y, block: null, n: UP } : null;
    const e = 0.3, hx = best.hW(x + e, z) - best.hW(x - e, z), hz = best.hW(x, z + e) - best.hW(x, z - e);
    return { h: bh, block: best, n: new THREE.Vector3(-hx / (2 * e), 1, -hz / (2 * e)).normalize() };
  }
  spawn() { const b = this.startBlock, [x, z] = b.toWorld(0, -6); return { pos: new THREE.Vector3(x, b.by, z), yaw: b.ang }; }
  _hasLowerAt(b, x, z) { return this.blocksAt(x, z).some(o => o !== b && o.by + o.minH < b.by + b.minH - 1); }
  _build() {
    const M = this.A.M, B = { road: new GeoBuf(), curb: new GeoBuf(), wall: new GeoBuf(), conc: new GeoBuf() };
    for (const b of this.blocks) {
      const nT = b.isCurve ? 8 * b.size : 2;
      const H = (t, off) => { const [lx, lz] = b.pointAt(t, off); return [lx, lz, b.by + b.heightL(lx, lz)]; };
      const bottom = b.by + b.minH - 1.4;
      B.road.grid(nT, 2, (i, j) => { const t = i / nT, a = j / 2, [lx, lz, y] = H(t, -HALF_W + a * ROAD_W), [x, z] = b.toWorld(lx, lz); return [x, y, z, a, t * b.len / ROAD_W]; });
      for (const sg of [-1, 1]) {
        B.curb.grid(nT, 1, (i, j) => { const t = i / nT, [lx, lz, y] = H(t, sg * (HALF_W - CURB_W + j * CURB_W)), [x, z] = b.toWorld(lx, lz); return [x, y + 0.03, z, j, t * b.len / 3.5]; });
        B.wall.grid(nT, 1, (i, j) => { const t = i / nT, [lx, lz, y] = H(t, sg * HALF_W), [x, z] = b.toWorld(lx, lz); return [x, y + j * WALL_H, z, t * b.len / 8, j]; });
        B.conc.grid(nT, 1, (i, j) => { const t = i / nT, [lx, lz, y] = H(t, sg * HALF_W), [x, z] = b.toWorld(lx, lz); return [x, j ? bottom : y - 0.02, z, t * b.len / 8, j]; });
      }
      B.conc.grid(nT, 1, (i, j) => { const t = i / nT, [lx, lz] = b.pointAt(t, -HALF_W + j * ROAD_W), [x, z] = b.toWorld(lx, lz); return [x, bottom, z, j, t]; });
      for (const t of [0, 1]) B.conc.grid(2, 1, (i, j) => { const [lx, lz, y] = H(t, -HALF_W + i / 2 * ROAD_W), [x, z] = b.toWorld(lx, lz); return [x, j ? bottom : y - 0.02, z, i / 2, j]; });
      if (bottom > 0.3) {
        const [lx, lz] = b.pointAt(0.5, 0), [x, z] = b.toWorld(lx, lz);
        if (!this._hasLowerAt(b, x, z)) B.conc.box(x, (bottom + GROUND_Y) / 2, z, 2.6, bottom - GROUND_Y, 2.6);
      }
      this._decorate(b);
    }
    for (const k of ['road', 'curb', 'wall', 'conc']) { const g = B[k].build(); if (g) this.group.add(new THREE.Mesh(g, M[k])); }
  }
  _overlay(b, w, l, mat, lz = 0, geoFlip = false) {
    const g = new THREE.PlaneGeometry(w, l); g.rotateX(-Math.PI / 2); if (geoFlip) g.rotateY(Math.PI);
    const m = new THREE.Mesh(g, mat); const [x, z] = b.toWorld(0, lz);
    m.position.set(x, b.by + 0.025, z); m.rotation.y = b.ang; this.group.add(m); return m;
  }
  _decorate(b) {
    const M = this.A.M;
    if (b.type === 'boost') { const m = this._overlay(b, ROAD_W - 2 * CURB_W - 0.6, CELL, M.boost, 0, true); m.geometry.attributes.uv.array.forEach((v, i, a) => { if (i % 2) a[i] = v * 2; }); m.geometry.attributes.uv.needsUpdate = true; }
    if (b.type === 'finish') this._overlay(b, ROAD_W, 3.5, M.checker);
    if (b.type === 'start') this._overlay(b, ROAD_W, 0.6, M.line);
    if (b.type === 'checkpoint') this._overlay(b, ROAD_W, 0.5, M.cpLine);
    if (b.type === 'checkpoint' || b.type === 'start' || b.type === 'finish') this._gate(b);
  }
  _gate(b) {
    const kind = b.type, grp = new THREE.Group();
    const col = kind === 'start' ? 0x18b34a : kind === 'finish' ? 0x1a1d24 : 0x1e7bff;
    const mat = new THREE.MeshLambertMaterial({ color: col });
    const label = kind === 'start' ? labelTexture('START', '#18b34a', '#fff') : kind === 'finish' ? labelTexture('FINISH', '#000', '#fff', true) : labelTexture('CHECKPOINT', '#1e7bff', '#fff');
    const lm = new THREE.MeshBasicMaterial({ map: label }); lm.userData.ownTex = true;
    for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.9, 7.2, 0.9), mat); p.position.set(s * (HALF_W + 0.9), 3.6, 0); p.userData.ownMat = true; grp.add(p); }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(ROAD_W + 2.7, 1.8, 0.8), [mat, mat, mat, mat, lm, lm]); beam.position.y = 6.6; beam.userData.ownMat = true; grp.add(beam);
    grp.position.set(b.cx, b.by, b.cz); grp.rotation.y = b.ang; this.group.add(grp);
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

