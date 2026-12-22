import * as THREE from 'three';
import { CELL, LEVEL, Store } from './constants.js';
import { applyToken } from './TrackGenerator.js';
import { TrackBuilder } from './TrackBuilder.js';
import { Block } from './Block.js';
import { THEMES } from './themes.js';

/* ===================== Track editor =====================
   Turtle-style building for touch: a cursor (cell, level, heading) marks where the next piece goes.
   Tapping a palette piece places it at the cursor and moves the cursor to the piece's exit, so a track
   is built by tapping pieces in sequence. Tapping the map moves the cursor (or erases, in erase mode). */

const ico = d => `<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const PALETTE = [
  { tok: 'S', label: 'Straight', icon: ico('<path d="M11 4v24M21 4v24"/><path d="M16 7v4M16 15v4M16 23v3" stroke-width="1.6"/>') },
  { tok: 'L*', label: 'Curve L', icon: ico('<path d="M22 28V18a8 8 0 0 0-8-8H4"/><path d="M12 28v-6a2 2 0 0 0-2-2H4" stroke-width="1.6"/>') },
  { tok: 'R*', label: 'Curve R', icon: ico('<path d="M10 28V18a8 8 0 0 1 8-8h10"/><path d="M20 28v-6a2 2 0 0 1 2-2h6" stroke-width="1.6"/>') },
  { tok: 'U', label: 'Ramp up', icon: ico('<path d="M4 26h24L4 26 28 10v16"/>') },
  { tok: 'D', label: 'Ramp down', icon: ico('<path d="M4 10l24 16H4z"/>') },
  { tok: 'G', label: 'Gap', icon: ico('<path d="M4 20h7M21 20h7"/><path d="M13 14c2-4 4-4 6 0" stroke-dasharray="2 3"/>') },
  { tok: 'B', label: 'Boost', icon: ico('<path d="M9 18l7-6 7 6M9 25l7-6 7 6"/>') },
  { tok: 'T', label: 'Turbo', icon: ico('<path d="M9 13l7-6 7 6M9 20l7-6 7 6M9 27l7-6 7 6"/>') },
  { tok: 'C', label: 'Checkpoint', icon: ico('<path d="M7 28V8h18v20M7 13h18"/>') },
  { tok: 'F', label: 'Finish', icon: ico('<rect x="5" y="8" width="22" height="16"/><path d="M5 16h22M12 8v16M19 8v16" stroke-width="1.6"/>') },
  { tok: 'OL', label: 'Loop L', icon: ico('<path d="M6 26h8a8 8 0 1 0-8-8"/><path d="M6 18v8"/>') },
  { tok: 'OR', label: 'Loop R', icon: ico('<path d="M26 26h-8a8 8 0 1 1 8-8"/><path d="M26 18v8"/>') },
  { tok: 'WL', label: 'Wall L', icon: ico('<path d="M24 28V20C24 12 18 6 8 6"/><path d="M28 28V18" stroke-width="1.6"/>') },
  { tok: 'WR', label: 'Wall R', icon: ico('<path d="M8 28V20C8 12 14 6 24 6"/><path d="M4 28V18" stroke-width="1.6"/>') },
  { tok: 'ST', label: 'Start', icon: ico('<path d="M8 28V5"/><path d="M8 6h16l-4 5 4 5H8"/>') }
];
const SURF = { road: '', dirt: 'd', water: 'w' };
const DIRS = [[0, 1], [1, 0], [0, -1], [-1, 0]];

export class TrackEditor {
  constructor(game) {
    this.g = game; this.active = false;
    this.ray = new THREE.Raycaster(); this.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.cam = { tx: 0, tz: 0, ty: 0, dist: 110, yaw: Math.PI * 0.85, follow: true };
    this.ptrs = new Map(); this.surface = 'road'; this.size = 2; this.tool = 'build';
    this._buildUI(); this._buildCursor();
  }
  /* ---------- UI ---------- */
  _buildUI() {
    const $ = id => document.getElementById(id); this.$ = $;
    $('edPalette').innerHTML = PALETTE.map((p, i) => `<button class="edp" data-i="${i}">${p.icon}<span>${p.label}</span></button>`).join('');
    $('edPalette').addEventListener('click', e => { const b = e.target.closest('.edp'); if (b) this.place(PALETTE[+b.dataset.i].tok); });
    const on = (id, f) => $(id).addEventListener('click', e => { e.stopPropagation(); f(); });
    on('edRotate', () => { this.cursor.d = (this.cursor.d + 1) % 4; this._cursorMoved(); });
    on('edUp', () => this.level(1)); on('edDown', () => this.level(-1));
    on('edErase', () => { this.tool = this.tool === 'erase' ? 'build' : 'erase'; this._sync(); });
    on('edSurface', () => { const k = Object.keys(SURF); this.surface = k[(k.indexOf(this.surface) + 1) % k.length]; this._sync(); });
    on('edSize', () => { this.size = this.size % 3 + 1; this._sync(); });
    on('edUndo', () => this.undo());
    on('edView', () => { this.cam.yaw += Math.PI / 2; });
    on('edExit', () => this.close());
    on('edTest', () => this.test());
    on('edSave', () => this.openSave());
    on('edSaveCancel', () => $('edSaveModal').classList.add('hidden'));
    on('edSaveOk', () => { this.save(); $('edSaveModal').classList.add('hidden'); });
    on('edShare', () => this.share());
    $('edTheme').innerHTML = Object.entries(THEMES).map(([k, v]) => `<button type="button" data-v="${k}">${v.label}</button>`).join('');
    $('edTheme').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; this.meta.theme = b.dataset.v; this._syncSave(); this._rebuild(true); });
    $('edLaps').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; this.meta.laps = +b.dataset.v; this._syncSave(); });
  }
  _sync() {
    const $ = this.$;
    $('edErase').classList.toggle('active', this.tool === 'erase');
    $('edSurface').querySelector('b').textContent = { road: 'Road', dirt: 'Dirt', water: 'Water' }[this.surface];
    $('edSize').querySelector('b').textContent = 'Size ' + this.size;
    $('edLevel').textContent = 'L' + this.cursor.y;
    $('edUndo').disabled = !this.hist.length;
    document.body.classList.toggle('erasing', this.tool === 'erase');
  }
  _status() {
    const blocks = this.blocks, hasStart = blocks.some(b => b.type === 'start'), hasFinish = blocks.some(b => b.type === 'finish');
    const closed = this.g.track.closed, cps = blocks.filter(b => b.type === 'checkpoint').length;
    let s = `${blocks.length} blocks · ${cps} CP · `;
    s += !hasStart ? '⚠ needs a start' : closed ? '✓ circuit' : hasFinish ? '✓ sprint' : '⚠ needs a finish or a closed loop';
    this.$('edStatus').textContent = s;
    this.ready = hasStart && (closed || hasFinish);
    this.$('edTest').disabled = !this.ready;
  }
  /* ---------- open / close ---------- */
  // def: track to edit (null = new). id: existing editable id to overwrite, or null to create a new one.
  open(def, id) {
    const g = this.g;
    this.prevTrack = g.trackId;
    this.meta = { id: id || 'edit-' + Date.now().toString(36), name: def ? def.name : 'My track', theme: (def && def.theme) || 'stadium', laps: (def && def.laps) || 3 };
    this.blocks = def ? JSON.parse(JSON.stringify(TrackBuilder.orderBlocks(def.blocks))) : [{ type: 'start', gridPos: [0, 0, 0], rotation: 0 }];
    this.hist = [];
    this.cursor = this._cursorFromEnd();
    this.active = true; g.state = 'editor'; g.$('drawer').classList.remove('open');
    document.body.classList.add('editing'); this.$('editor').classList.remove('hidden');
    this.cam.follow = true; this.cam.tx = this.cursor.x * CELL; this.cam.tz = this.cursor.z * CELL;
    this._bindPointers(true);
    this._rebuild(true); this._sync();
    g._msg('');
  }
  close(loadPrev = true) {
    this.active = false; this._bindPointers(false);
    document.body.classList.remove('editing', 'erasing'); this.$('editor').classList.add('hidden');
    this.cursorG.visible = false; this.grid.visible = false;
    if (loadPrev) this.g.loadTrack(this.g.findTrack(this.prevTrack) ? this.prevTrack : 'stadium-loop', false);
  }
  _cursorFromEnd() {
    const last = this.blocks[this.blocks.length - 1];
    if (!last) return { x: 0, y: 0, z: 0, d: 0 };
    const b = new Block(last, 0), e = b.endPoint(true);
    const t = b.isPath ? b.pathPos(b.len - 0.5, 0) : null, [ax, az] = b.isPath ? b.toWorld(t[0], t[2]) : b.toWorld(...b.pointAt(0.97, 0));
    let hx = e[0] - ax, hz = e[2] - az; const L = Math.hypot(hx, hz) || 1; hx /= L; hz /= L;
    const d = DIRS.findIndex(([fx, fz]) => fx * hx + fz * hz > 0.7);
    return { x: Math.round((e[0] + hx * CELL / 2) / CELL), y: Math.max(0, Math.round(e[1] / LEVEL)), z: Math.round((e[2] + hz * CELL / 2) / CELL), d: Math.max(0, d) };
  }
  /* ---------- editing ---------- */
  _snapshot() { this.hist.push(JSON.stringify({ blocks: this.blocks, cursor: this.cursor })); if (this.hist.length > 200) this.hist.shift(); }
  undo() {
    const h = this.hist.pop(); if (!h) return;
    const s = JSON.parse(h); this.blocks = s.blocks; this.cursor = s.cursor; this.cam.follow = true; this._rebuild(); this._sync();
  }
  // Cells and level span a block occupies, for overlap checks (same rule as the generator: 2 levels clear).
  _spans(def) {
    const b = new Block(def, 0), lo = b.gy + (def.type === 'ramp_down' ? -1 : 0), hi = b.gy + (def.type === 'ramp_up' ? 1 : 0) + (b.isLoop ? 4 : b.isWall ? 3 : 0);
    return b.cells().map(([x, z]) => ({ x, z, lo, hi }));
  }
  place(rawTok) {
    let tok = rawTok.replace('*', String(this.size));
    if (this.surface !== 'road' && (/^[SC]$/.test(tok) || /^[RL]\d$/.test(tok))) tok += SURF[this.surface];
    const st = { ...this.cursor }, out = { blocks: [], cells: [] };
    applyToken(st, tok, out);
    if (out.blocks.some(b => b.gridPos[1] < 0) || st.y < 0) { this.g._msg('Can\u2019t build below ground level', 1.6); return; }
    let blocks = this.blocks;
    if (tok === 'ST') blocks = blocks.filter(b => b.type !== 'start'); // only one start
    const taken = [];
    for (const b of blocks) taken.push(...this._spans(b));
    for (const nb of out.blocks) for (const c of this._spans(nb)) {
      if (taken.some(o => o.x === c.x && o.z === c.z && !(o.hi + 2 <= c.lo || c.hi + 2 <= o.lo))) { this.g._msg('That space is taken: erase first, or change level', 1.8); this._flash(); return; }
    }
    this._snapshot();
    this.blocks = [...blocks, ...out.blocks]; this.cursor = st; this.cam.follow = true;
    if (navigator.vibrate) navigator.vibrate(8);
    this.g.audio.tone(660, 0.05, { type: 'triangle', vol: 0.06 });
    this._rebuild(); this._sync();
  }
  eraseAt(cx, cz) {
    let best = -1, bd = Infinity;
    this.blocks.forEach((def, i) => {
      if (!this._spans(def).some(c => c.x === cx && c.z === cz)) return;
      const d = Math.abs(def.gridPos[1] - this.cursor.y); if (d < bd) { bd = d; best = i; }
    });
    if (best < 0) return;
    this._snapshot(); this.blocks.splice(best, 1);
    this.g.audio.tone(330, 0.06, { type: 'triangle', vol: 0.06 });
    this._rebuild(); this._sync();
  }
  level(k) { this.cursor.y = Math.max(0, Math.min(8, this.cursor.y + k)); this._cursorMoved(); }
  _cursorMoved() { this.cam.follow = true; this._placeCursor(); this._sync(); }
  _flash() { this.cursorMat.color.setHex(0xff4d4d); setTimeout(() => this.cursorMat.color.setHex(0x29d3ff), 350); }
  def() {
    const d = { name: this.meta.name, blocks: TrackBuilder.orderBlocks(this.blocks) };
    if (this.meta.theme !== 'stadium') d.theme = this.meta.theme;
    if (this.g.track.closed) d.laps = this.meta.laps;
    return d;
  }
  _rebuild(env = false) {
    const g = this.g, prevTheme = g.track.def && g.track.def.theme;
    g.track.load({ name: this.meta.name, theme: this.meta.theme, blocks: this.blocks.length ? TrackBuilder.orderBlocks(this.blocks) : [{ type: 'start', gridPos: [0, 0, 0], rotation: 0 }] }, { loose: true });
    if (env || prevTheme !== g.track.def.theme || !this._envT || performance.now() - this._envT > 1500) { g._buildEnvironment(g.track.bounds); this._envT = performance.now(); }
    else clearTimeout(this._envTimer), this._envTimer = setTimeout(() => { if (this.active) { g._buildEnvironment(g.track.bounds); this._envT = performance.now(); } }, 600);
    g._cams = null;
    if (g.track.startBlock) { const sp = g.track.spawn(); g.physics.reset(sp.pos, sp.yaw); g.car.root.visible = true; }
    else g.car.root.visible = false;
    this._placeCursor(); this._status();
  }
  /* ---------- test, save, share ---------- */
  _persist() {
    const g = this.g, def = this.def();
    TrackBuilder.validate(def);
    const old = g.customTracks.find(t => t.id === this.meta.id);
    if (old && JSON.stringify(old.def.blocks) !== JSON.stringify(def.blocks)) { // the track changed: old records no longer apply
      for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i); if (k && (k.startsWith('apex.pb.' + this.meta.id) || k.startsWith('apex.rival.' + this.meta.id) || k.startsWith('apex.laps.' + this.meta.id))) localStorage.removeItem(k); }
    }
    g.customTracks = g.customTracks.filter(t => t.id !== this.meta.id);
    g.customTracks.push({ id: this.meta.id, def, edited: true });
    g._capCustom(); Store.set('apex.custom', g.customTracks);
    return def;
  }
  test() {
    if (!this.ready) return;
    try { this._persist(); } catch (e) { this.g._msg(e.message, 2.5); return; }
    this.close(false);
    this.g.loadTrack(this.meta.id, false);
    this.g._msg('Test drive · Settings → Edit to keep building', 2.5);
  }
  openSave() {
    const $ = this.$; $('edName').value = this.meta.name; this._syncSave(); $('edSaveErr').textContent = '';
    $('edSaveModal').classList.remove('hidden');
  }
  _syncSave() {
    const $ = this.$;
    $('edTheme').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === this.meta.theme));
    $('edLapsRow').classList.toggle('hidden', !this.g.track.closed);
    $('edLaps').querySelectorAll('button').forEach(b => b.classList.toggle('on', +b.dataset.v === this.meta.laps));
  }
  save() {
    this.meta.name = (this.$('edName').value || 'My track').trim().slice(0, 40) || 'My track';
    try { this._persist(); this.g._msg('Saved: ' + this.meta.name, 1.6); }
    catch (e) { this.g._msg(e.message, 2.5); }
  }
  async share() {
    this.meta.name = (this.$('edName').value || this.meta.name).trim().slice(0, 40);
    try { TrackBuilder.validate(this.def()); } catch (e) { this.$('edSaveErr').textContent = e.message; return; }
    this.save(); await this.g.shareTrack(this.def());
  }
  /* ---------- cursor, camera, input ---------- */
  _buildCursor() {
    const g = this.g, grp = this.cursorG = new THREE.Group();
    this.cursorMat = new THREE.MeshBasicMaterial({ color: 0x29d3ff, transparent: true, opacity: 0.85, depthTest: false });
    const sq = new THREE.Mesh(new THREE.RingGeometry(CELL * 0.62, CELL * 0.7, 4, 1, Math.PI / 4), this.cursorMat); sq.rotation.x = -Math.PI / 2; sq.scale.set(1, 1, 1);
    const shape = new THREE.Shape(); shape.moveTo(0, 6); shape.lineTo(5, -3); shape.lineTo(0, -0.5); shape.lineTo(-5, -3); shape.closePath();
    const arrow = new THREE.Mesh(new THREE.ShapeGeometry(shape), this.cursorMat); arrow.rotation.x = -Math.PI / 2;
    grp.add(sq, arrow); grp.renderOrder = 20; grp.visible = false; g.scene.add(grp);
    this.grid = new THREE.GridHelper(CELL * 40, 40, 0x29d3ff, 0x6fa8c8); this.grid.material.transparent = true; this.grid.material.opacity = 0.35; this.grid.visible = false;
    g.scene.add(this.grid);
  }
  _placeCursor() {
    const c = this.cursor, y = c.y * LEVEL + 0.4;
    this.cursorG.position.set(c.x * CELL, y, c.z * CELL); this.cursorG.rotation.y = c.d * Math.PI / 2; this.cursorG.visible = this.active;
    this.grid.position.set(Math.round(c.x / 2) * 2 * CELL + CELL / 2, c.y * LEVEL + 0.08, Math.round(c.z / 2) * 2 * CELL + CELL / 2); this.grid.visible = this.active;
    this.plane.constant = -(c.y * LEVEL);
  }
  frame(dt) {
    const cam = this.g.camera, C = this.cam, c = this.cursor;
    if (C.follow) { const k = 1 - Math.exp(-5 * dt); C.tx += (c.x * CELL - C.tx) * k; C.tz += (c.z * CELL - C.tz) * k; }
    C.ty += (c.y * LEVEL - C.ty) * (1 - Math.exp(-5 * dt));
    cam.position.set(C.tx + Math.sin(C.yaw) * C.dist * 0.72, C.ty + C.dist, C.tz + Math.cos(C.yaw) * C.dist * 0.72);
    cam.up.set(0, 1, 0); cam.lookAt(C.tx, C.ty, C.tz);
    if (cam.fov !== 50 || cam.near !== 0.5) { cam.fov = 50; cam.near = 0.5; cam.updateProjectionMatrix(); }
    this.g.sky.position.copy(cam.position);
    this.cursorMat.opacity = 0.6 + 0.3 * Math.sin(performance.now() / 220);
  }
  _bindPointers(on) {
    const cv = this.g.canvas;
    if (!this._h) this._h = {
      down: e => { cv.setPointerCapture(e.pointerId); this.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY }); this.moved = false; if (this.ptrs.size === 2) this.pinch = this._pinchDist(); },
      move: e => {
        const p = this.ptrs.get(e.pointerId); if (!p) return;
        const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
        if (Math.hypot(e.clientX - p.sx, e.clientY - p.sy) > 8) this.moved = true;
        if (this.ptrs.size === 2) { const d = this._pinchDist(); if (this.pinch) this.cam.dist = Math.max(30, Math.min(420, this.cam.dist * this.pinch / d)); this.pinch = d; return; }
        if (!this.moved) return;
        const s = this.cam.dist / innerHeight * 1.6, cy = Math.cos(this.cam.yaw), sy = Math.sin(this.cam.yaw);
        this.cam.tx -= (dx * cy + dy * sy) * s; this.cam.tz -= (-dx * sy + dy * cy) * s; this.cam.follow = false;
      },
      up: e => {
        const p = this.ptrs.get(e.pointerId); this.ptrs.delete(e.pointerId); if (this.ptrs.size < 2) this.pinch = null;
        if (!p || this.moved || this.ptrs.size) return;
        const cell = this._pick(e.clientX, e.clientY); if (!cell) return;
        if (this.tool === 'erase') this.eraseAt(cell[0], cell[1]);
        else { this.cursor.x = cell[0]; this.cursor.z = cell[1]; this._cursorMoved(); }
      },
      wheel: e => { e.preventDefault(); this.cam.dist = Math.max(30, Math.min(420, this.cam.dist * (e.deltaY > 0 ? 1.12 : 0.9))); }
    };
    const f = on ? 'addEventListener' : 'removeEventListener';
    cv[f]('pointerdown', this._h.down); cv[f]('pointermove', this._h.move); cv[f]('pointerup', this._h.up); cv[f]('pointercancel', this._h.up); cv[f]('wheel', this._h.wheel, { passive: false });
    this.ptrs.clear();
  }
  _pinchDist() { const [a, b] = [...this.ptrs.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; }
  _pick(x, y) {
    const r = this.g.canvas.getBoundingClientRect(), v = new THREE.Vector2((x - r.left) / r.width * 2 - 1, -(y - r.top) / r.height * 2 + 1);
    this.ray.setFromCamera(v, this.g.camera); const hit = new THREE.Vector3();
    if (!this.ray.ray.intersectPlane(this.plane, hit)) return null;
    return [Math.round(hit.x / CELL), Math.round(hit.z / CELL)];
  }
}
