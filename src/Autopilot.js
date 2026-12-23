import { DT, DEFAULT_TUNING } from './constants.js';
import { TrackBuilder, detectGateCrossings } from './TrackBuilder.js';
import { PhysicsEngine } from './PhysicsEngine.js';

/* A deliberately cautious robot driver. It follows the centreline of the block sequence and slows for curves.
   Used to prove generated tracks are drivable and to set the Author medal time (beatable by a human). */
export const AUTOPILOT_VERSION = 6;
const CURVE_SPEED = [0, 23, 36, 46, 55];

export function runAutopilot(def, opts = {}) {
  const maxTime = opts.maxTime || 240;
  const track = def instanceof TrackBuilder ? def : new TrackBuilder(null, null).load(def, { build: false });
  const P = new PhysicsEngine(track, { ...DEFAULT_TUNING, ...(opts.tuning || {}) }, opts.carClass); P.wet = !!opts.wet;
  const sp = track.spawn(); P.reset(sp.pos, sp.yaw);
  const blocks = track.blocks;
  const laps = track.closed ? Math.max(1, opts.laps || 1) : 1;
  let next = 0, lap = 1, tick = 0, lastB = track.startBlock, stuck = 0, finished = null, reason = 'timeout';
  const nextBlock = i => blocks[i + 1] || (track.closed ? blocks[0] : blocks[i]);
  const splits = [], frames = opts.record ? [] : null;
  // optional ghost-format recording (every 3 ticks = 50 ms), used for debugging and demo replays
  const rec = k => { const q = P.quat; frames.push(k * DT, P.pos.x, P.pos.y, P.pos.z, q.x, q.y, q.z, q.w); };
  if (frames) rec(0);
  function cross() {
    detectGateCrossings(track, P.prevPos, P.pos, (gb, f) => {
      const t = (tick + f) * DT;
      if (gb.type === 'checkpoint' && gb.cpIndex === next) { next++; splits.push(t); P.clearEffects(false); }
      else if (gb.type === 'finish' && next === track.cpCount) finished = t;
      else if (gb.type === 'start' && track.closed && next === track.cpCount && t > 3) {
        splits.push(t); P.clearEffects(false);
        if (lap >= laps) finished = t; else { lap++; next = 0; }
      }
    });
  }
  while (tick < maxTime * 60 && finished == null) {
    if (P.path) {
      lastB = P.path.b;
      P.step({ throttle: true, brake: false, steer: Math.max(-1, Math.min(1, -P.path.off * 0.25)) }, DT);
      cross(); if (frames && tick % 3 === 2) rec(tick + 1); tick++; continue;
    }
    if (track.theme.trapBelow != null && P.pos.y < track.theme.trapBelow && !P.path) { reason = 'fell'; break; }
    const g = track.query(P.pos.x, P.pos.z, P.pos.y, 1.2);
    if (g.block) lastB = g.block;
    else if (P.grounded) { reason = 'off-track'; break; }
    const b = lastB, [lx, lz] = b.toLocal(P.pos.x, P.pos.z), tt = Math.max(0, Math.min(1, b.frame(lx, lz)[2]));
    const look = Math.max(8, Math.abs(P.vf) * 0.45), rem = (1 - tt) * b.len;
    let bb = b, ta;
    if (look < rem) ta = tt + look / b.len; else { bb = nextBlock(b.idx); ta = Math.min(1, (look - rem) / bb.len); }
    const [px, pz] = bb.pointAt(ta, 0), [wx, wz] = bb.toWorld(px, pz);
    let err = Math.atan2(wx - P.pos.x, wz - P.pos.z) - P.yaw;
    while (err > Math.PI) err -= 2 * Math.PI; while (err < -Math.PI) err += 2 * Math.PI;
    let vt = 999;
    for (let k = 0, i = b.idx; k < 3; k++, i = nextBlock(i).idx) { const nb = blocks[i]; if (nb && nb.isCurve) vt = Math.min(vt, CURVE_SPEED[nb.size] * (nb.surface === 'dirt' ? 0.8 : nb.surface === 'ice' ? 0.62 : 1)); }
    const inp = { throttle: P.vf < vt, brake: P.vf > vt + 3, steer: Math.max(-1, Math.min(1, -err * 2.5)) };
    P.step(inp, DT);
    cross();
    if (frames && tick % 3 === 2) rec(tick + 1);
    stuck = Math.abs(P.vf) < 2 ? stuck + 1 : 0;
    if (stuck > 180) { reason = 'stuck'; break; }
    tick++;
  }
  return finished != null ? { ok: true, time: finished, splits, frames } : { ok: false, reason, cp: next, lap };
}

/* Medal thresholds derived from the author (autopilot) time. */
export function medalTimes(author) {
  return { author, gold: author * 1.08, silver: author * 1.25, bronze: author * 1.5 };
}
export function medalFor(time, m) {
  if (!m || time == null) return null;
  return time <= m.author ? 'author' : time <= m.gold ? 'gold' : time <= m.silver ? 'silver' : time <= m.bronze ? 'bronze' : null;
}
