import { mulberry32 } from './constants.js';
import { runAutopilot } from './Autopilot.js';

/* ===================== TrackGenerator =====================
   Seeded procedural tracks. A turtle lays down "pieces" (short block sequences) on the grid with
   backtracking, never letting two blocks share a cell unless they are at least two levels apart
   (which produces bridges / split elevation). Every candidate is then driven by the autopilot;
   only tracks it can finish are accepted, and its time becomes the Author medal. */

export const GEN_DIFFICULTIES = {
  easy:   { label: 'Easy',   sizes: [[2, 4], [3, 5]],          w: { run: 5, curve: 5, boost: 2, jump: 1.2, bigdrop: 0,   climb: 1,   descend: 1,   hairpin: 0,   chicane: 0,   loop: 0.5, wallride: 0.6, turbo: 0.6, dirt: 0.7 } },
  medium: { label: 'Medium', sizes: [[1, 3], [2, 4], [3, 3]],  w: { run: 4, curve: 6, boost: 2, jump: 1.6, bigdrop: 0.8, climb: 1.4, descend: 1.2, hairpin: 0.8, chicane: 0.5, loop: 0.9, wallride: 0.9, turbo: 1,   dirt: 1.2 } },
  hard:   { label: 'Hard',   sizes: [[1, 6], [2, 3], [3, 1]],  w: { run: 3, curve: 7, boost: 2, jump: 2,   bigdrop: 1.4, climb: 1.6, descend: 1.4, hairpin: 1.4, chicane: 1.2, loop: 1.2, wallride: 1.2, turbo: 1.3, dirt: 1.5 } }
};
export const GEN_LENGTHS = { short: { label: 'Short', blocks: 26, cps: 2 }, medium: { label: 'Medium', blocks: 40, cps: 3 }, long: { label: 'Long', blocks: 58, cps: 4 } };
const MAX_LEVEL = 3;
const DIRS = [[0, 1], [1, 0], [0, -1], [-1, 0]];

export function seedToInt(s) { let h = 2166136261; s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
export function randomSeed() { const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = ''; for (let i = 0; i < 5; i++) s += a[Math.floor(Math.random() * a.length)]; return s; }

/* Apply one token to a turtle state. Returns the blocks and the cells they reserve. */
function applyToken(st, tok, out) {
  const [fx, fz] = DIRS[st.d];
  let surface = null;
  if (tok.length > 1 && tok.endsWith('d')) { surface = 'dirt'; tok = tok.slice(0, -1); } // e.g. "Sd", "R2d" = dirt surface
  const put = (type, extra) => out.blocks.push(Object.assign({ type, gridPos: [st.x, st.y, st.z], rotation: st.d * 90 }, extra || {}, surface ? { surface } : {}));
  const reserve = (x, z, lo, hi) => out.cells.push({ x, z, lo, hi });
  const simple = { ST: 'start', S: 'straight', B: 'boost', T: 'turbo', C: 'checkpoint', F: 'finish', L: 'straight' };
  if (simple[tok]) {
    put(simple[tok]);
    // 'L' = landing straight: keeps the air above it clear for the jump arriving over it
    reserve(st.x, st.z, st.y, tok === 'L' ? st.y + 2 : st.y);
    st.x += fx; st.z += fz;
  } else if (tok === 'U') { put('ramp_up'); reserve(st.x, st.z, st.y, st.y + 1); st.x += fx; st.z += fz; st.y++; }
  else if (tok === 'D') { put('ramp_down'); reserve(st.x, st.z, st.y - 1, st.y); st.x += fx; st.z += fz; st.y--; }
  else if (tok === 'v') st.y--;
  else if (tok === 'OR' || tok === 'OL') { // loop: two cells long, exits one cell to the side, same heading
    const right = tok === 'OR', sx = right ? -fz : fz, sz = right ? fx : -fx;
    put(right ? 'loop_right' : 'loop_left');
    for (let a = 0; a < 2; a++) for (let j = 0; j < 2; j++) reserve(st.x + sx * a + fx * j, st.z + sz * a + fz * j, st.y, st.y + 5);
    st.x += fx * 2 + sx; st.z += fz * 2 + sz;
  } else if (tok === 'WR' || tok === 'WL') { // wall-ride: turns like a size-2 curve
    const right = tok === 'WR', sx = right ? -fz : fz, sz = right ? fx : -fx;
    put(right ? 'wallride_right' : 'wallride_left');
    for (let a = 0; a < 2; a++) for (let j = 0; j < 2; j++) reserve(st.x + sx * a + fx * j, st.z + sz * a + fz * j, st.y, st.y + 4);
    st.x += fx + sx * 2; st.z += fz + sz * 2; st.d = right ? (st.d + 3) % 4 : (st.d + 1) % 4;
  }
  else if (/^[RL]\d$/.test(tok)) {
    const n = +tok[1], right = tok[0] === 'R';
    put(right ? 'curve_right' : 'curve_left', { size: n });
    const sx = right ? -fz : fz, sz = right ? fx : -fx; // unit vector toward the turn side
    for (let a = 0; a < n; a++) for (let j = 0; j < n; j++) reserve(st.x + sx * a + fx * j, st.z + sz * a + fz * j, st.y, st.y + (n >= 2 ? 1 : 0));
    st.x += fx * (n - 1) + sx * n; st.z += fz * (n - 1) + sz * n; st.d = right ? (st.d + 3) % 4 : (st.d + 1) % 4;
  } else throw new Error('bad token ' + tok);
}

/* Compile a path-notation string into a track definition (used for built-in tracks and tests).
   ST start · S straight · B boost · T turbo · C checkpoint · F finish · U/D ramp up/down · v drop a level
   Rn/Ln curve size n · OR/OL loop · WR/WL wall-ride · suffix d = dirt surface (Sd, R2d). */
export function compileTokens(name, prog, extra = {}) {
  const st = { x: 0, y: 0, z: 0, d: 0 }, out = { blocks: [], cells: [] };
  for (const t of prog.trim().split(/\s+/)) applyToken(st, t, out);
  return { name, ...extra, blocks: out.blocks };
}

class Occupancy {
  constructor() { this.m = new Map(); }
  fits(c) { const l = this.m.get(c.x + ',' + c.z); return !l || l.every(o => o.hi + 2 <= c.lo || c.hi + 2 <= o.lo); }
  add(c) { const k = c.x + ',' + c.z; let l = this.m.get(k); if (!l) this.m.set(k, l = []); l.push(c); }
  remove(c) { const l = this.m.get(c.x + ',' + c.z); l.splice(l.indexOf(c), 1); }
}

function pickWeighted(rng, entries) {
  const tot = entries.reduce((s, e) => s + e[1], 0); let r = rng() * tot;
  for (const e of entries) { if ((r -= e[1]) <= 0) return e[0]; }
  return entries[entries.length - 1][0];
}

/* Candidate pieces for the current state, in random weighted order. */
function candidates(rng, st, diff, prev, sinceCurve) {
  const W = diff.w, opts = [];
  const turnBias = 1 + Math.max(0, sinceCurve - 3) / 2; // long straights increasingly want to turn
  const curveSize = () => pickWeighted(rng, diff.sizes);
  const side = () => (rng() < 0.5 ? 'R' : 'L');
  opts.push(['run', W.run, () => Array(1 + Math.floor(rng() * 3)).fill('S')]);
  if (prev !== 'curve') opts.push(['curve', W.curve * turnBias, () => { const n = curveSize(); return [side() + n, 'S']; }]);
  else opts.push(['curve', W.curve * 0.5, () => { const n = curveSize(); return [side() + n, 'S']; }]);
  opts.push(['boost', W.boost, () => ['S', 'B', 'B', 'S', 'S']]);
  if (st.y < MAX_LEVEL) opts.push(['jump', W.jump, () => ['S', 'S', 'U', 'v', 'L', 'L', 'L', 'L']]);
  if (st.y >= 1 && st.y < MAX_LEVEL) opts.push(['bigdrop', W.bigdrop, () => ['S', 'U', 'v', 'v', 'L', 'L', 'L', 'L']]);
  if (st.y < MAX_LEVEL) opts.push(['climb', W.climb, () => (st.y < MAX_LEVEL - 1 && rng() < 0.4 ? ['U', 'U', 'S'] : ['U', 'S'])]);
  if (st.y >= 1) opts.push(['descend', W.descend, () => ['D', 'S']]);
  if (W.hairpin) opts.push(['hairpin', W.hairpin * turnBias, () => { const s = side(); return ['S', s + '1', 'S', s + '1', 'S']; }]);
  opts.push(['loop', W.loop, () => ['S', 'B', 'S', side() === 'R' ? 'OR' : 'OL', 'S']]);
  opts.push(['wallride', W.wallride * turnBias, () => ['S', side() === 'R' ? 'WR' : 'WL', 'S']]);
  opts.push(['turbo', W.turbo, () => ['S', 'T', 'S', 'S', 'S']]);
  opts.push(['dirt', W.dirt, () => { const n = curveSize(); return ['Sd', 'Sd', side() + n + 'd', 'Sd']; }]);
  if (W.chicane) opts.push(['chicane', W.chicane * turnBias, () => { const s = side(); return [s + '1', (s === 'R' ? 'L' : 'R') + '1', 'S']; }]);
  const order = [];
  while (opts.length) { const tot = opts.reduce((a, o) => a + o[1], 0); let r = rng() * tot, i = 0; for (; i < opts.length - 1; i++) if ((r -= opts[i][1]) <= 0) break; order.push(opts.splice(i, 1)[0]); }
  return order.filter(o => o[1] > 0).map(o => ({ kind: o[0], tokens: o[2]() }));
}

function tryPlace(occ, st, tokens) {
  const s2 = { ...st }, out = { blocks: [], cells: [] };
  for (const t of tokens) applyToken(s2, t, out);
  if (s2.y < 0) return null;
  // a cell may be listed twice within one piece only at clearly different levels; check against map and self
  const tmp = new Occupancy();
  for (const c of out.cells) { if (!occ.fits(c) || !tmp.fits(c)) return null; tmp.add(c); }
  // keep the head of the track free so the next piece has somewhere to go
  if (!occ.fits({ x: s2.x, z: s2.z, lo: s2.y, hi: s2.y }) || !tmp.fits({ x: s2.x, z: s2.z, lo: s2.y, hi: s2.y })) return null;
  return { st: s2, out };
}

function layout(rng, diff, len) {
  const occ = new Occupancy(), blocks = [];
  const start = tryPlace(occ, { x: 0, y: 0, z: 0, d: 0 }, ['ST', 'S', 'S']);
  start.out.cells.forEach(c => occ.add(c)); blocks.push(...start.out.blocks);
  const sinceCurve = () => { let n = 0; for (let i = blocks.length - 1; i >= 0 && !/^(curve|wallride)/.test(blocks[i].type); i--) n++; return n; };
  const minCurves = Math.floor(len.blocks / 9);
  const frame = (st, prev) => ({ st, opts: candidates(rng, st, diff, prev, sinceCurve()), placed: null });
  const stack = [frame(start.st, 'run')];
  let budget = 5000;
  // Depth-first: each frame tries its options in order; a dead end pops back and the parent tries its next option.
  while (stack.length) {
    if (--budget <= 0) return null;
    const fr = stack[stack.length - 1];
    if (fr.placed) { fr.placed.out.cells.forEach(c => occ.remove(c)); blocks.length -= fr.placed.out.blocks.length; fr.placed = null; }
    while (fr.opts.length) {
      const c = fr.opts.shift(), r = tryPlace(occ, fr.st, c.tokens);
      if (!r) continue;
      r.out.cells.forEach(x => occ.add(x)); blocks.push(...r.out.blocks);
      fr.placed = { out: r.out, kind: c.kind, st: r.st }; break;
    }
    if (!fr.placed) { stack.pop(); continue; }
    if (blocks.length >= len.blocks) {
      if (blocks.filter(b => /^(curve|wallride)/.test(b.type)).length < minCurves) return null;
      const fin = tryPlace(occ, fr.placed.st, ['S', 'S', 'F', 'S', 'S']);
      if (fin) { blocks.push(...fin.out.blocks); return blocks; }
      continue; // undo this piece and try the next option
    }
    stack.push(frame(fr.placed.st, fr.placed.kind));
  }
  return null;
}

function placeCheckpoints(blocks, count) {
  const ok = i => blocks[i].type === 'straight' && i > 3 && i < blocks.length - 6;
  const n = blocks.length;
  for (let k = 1; k <= count; k++) {
    const want = Math.round(n * k / (count + 1));
    for (let off = 0; off < n; off++) {
      for (const i of [want + off, want - off]) if (i >= 0 && i < n && ok(i)) { blocks[i].type = 'checkpoint'; off = n; break; }
    }
  }
}

/* Generate a track. Deterministic for a given seed/difficulty/length. */
export function generateTrack(seed, difficulty = 'medium', length = 'medium') {
  const diff = GEN_DIFFICULTIES[difficulty] || GEN_DIFFICULTIES.medium, len = GEN_LENGTHS[length] || GEN_LENGTHS.medium;
  const base = seedToInt(`${seed}|${difficulty}|${length}`);
  for (let attempt = 0; attempt < 40; attempt++) {
    const rng = mulberry32(base + attempt * 7919);
    const blocks = layout(rng, diff, len);
    if (!blocks) continue;
    placeCheckpoints(blocks, len.cps);
    const def = { name: `${seed} · ${diff.label}`, blocks };
    const run = runAutopilot(def, { maxTime: 180 });
    if (run.ok) return { def, author: run.time, attempt };
  }
  throw new Error('Could not build a drivable track from this seed. Try another one.');
}
