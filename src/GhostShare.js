/* ===================== Ghost share codes =====================
   A code carries the track reference, lap count, time and a compact ghost:
   frames every 100 ms, positions as centimetre deltas (int16) from the reconstructed previous frame
   (so rounding never drifts), rotation as 4 x int8. The binary payload is deflated and base64url'd.
   Format: "APXG1." + base64url(deflate-raw(payload)) */

const PREFIX = 'APXG1.';

async function deflate(bytes) {
  const cs = new CompressionStream('deflate-raw'), w = cs.writable.getWriter(); w.write(bytes).catch(() => {}); w.close().catch(() => {});
  return new Uint8Array(await new Response(cs.readable).arrayBuffer());
}
async function inflate(bytes) {
  const ds = new DecompressionStream('deflate-raw'), w = ds.writable.getWriter(); w.write(bytes).catch(() => {}); w.close().catch(() => {});
  return new Uint8Array(await new Response(ds.readable).arrayBuffer());
}
const toB64url = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const fromB64url = s => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return Uint8Array.from(atob(s), c => c.charCodeAt(0)); };

/* trackRef: {k:'b', id} built-in | {k:'g', seed, diff, len, type} generated | {k:'c', def} custom.
   frames: ghost-format array [t, x, y, z, qx, qy, qz, qw]*n (50 ms spacing). */
export async function encodeGhost({ trackRef, laps, time, frames }) {
  const n = frames.length / 8 | 0, idx = [];
  for (let i = 0; i < n; i += 2) idx.push(i);
  if (idx[idx.length - 1] !== n - 1) idx.push(n - 1);
  const ref = new TextEncoder().encode(JSON.stringify(trackRef));
  const buf = new ArrayBuffer(2 + ref.length + 1 + 4 + 2 + 12 + idx.length * 10), dv = new DataView(buf), u8 = new Uint8Array(buf);
  let o = 0;
  dv.setUint16(o, ref.length); o += 2; u8.set(ref, o); o += ref.length;
  dv.setUint8(o, laps || 1); o += 1;
  dv.setUint32(o, Math.round(time * 1000)); o += 4;
  dv.setUint16(o, idx.length); o += 2;
  const f0 = idx[0] * 8;
  let px = Math.round(frames[f0 + 1] * 100), py = Math.round(frames[f0 + 2] * 100), pz = Math.round(frames[f0 + 3] * 100);
  dv.setInt32(o, px); dv.setInt32(o + 4, py); dv.setInt32(o + 8, pz); o += 12;
  for (let k = 0; k < idx.length; k++) {
    const a = idx[k] * 8;
    if (k > 0) {
      const cx = Math.round(frames[a + 1] * 100), cy = Math.round(frames[a + 2] * 100), cz = Math.round(frames[a + 3] * 100);
      const dx = Math.max(-32767, Math.min(32767, cx - px)), dy = Math.max(-32767, Math.min(32767, cy - py)), dz = Math.max(-32767, Math.min(32767, cz - pz));
      dv.setInt16(o, dx); dv.setInt16(o + 2, dy); dv.setInt16(o + 4, dz); px += dx; py += dy; pz += dz;
    }
    o += 6;
    for (let j = 0; j < 4; j++) dv.setInt8(o + j, Math.round(Math.max(-1, Math.min(1, frames[a + 4 + j])) * 127));
    o += 4;
  }
  return PREFIX + toB64url(await deflate(u8));
}

export async function decodeGhost(code) {
  let s = String(code || '').trim();
  const h = s.indexOf('#g='); if (h >= 0) s = s.slice(h + 3);
  if (!s.startsWith(PREFIX)) throw new Error('Not a ghost code.');
  let u8;
  try { u8 = await inflate(fromB64url(s.slice(PREFIX.length))); } catch (e) { throw new Error('Ghost code is damaged or incomplete.'); }
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let o = 0;
  const rl = dv.getUint16(o); o += 2;
  const trackRef = JSON.parse(new TextDecoder().decode(u8.subarray(o, o + rl))); o += rl;
  const laps = dv.getUint8(o); o += 1;
  const time = dv.getUint32(o) / 1000; o += 4;
  const n = dv.getUint16(o); o += 2;
  let px = dv.getInt32(o), py = dv.getInt32(o + 4), pz = dv.getInt32(o + 8); o += 12;
  const frames = [];
  for (let k = 0; k < n; k++) {
    if (k > 0) { px += dv.getInt16(o); py += dv.getInt16(o + 2); pz += dv.getInt16(o + 4); }
    o += 6;
    let q = [0, 1, 2, 3].map(j => dv.getInt8(o + j) / 127); o += 4;
    const ql = Math.hypot(...q) || 1; q = q.map(v => v / ql);
    frames.push(k === n - 1 ? time : Math.min(time, k * 0.1), px / 100, py / 100, pz / 100, q[0], q[1], q[2], q[3]);
  }
  return { trackRef, laps, time, frames };
}

/* Track links: "APXT1." + base64url(deflate-raw(JSON of the track definition)). */
const TPREFIX = 'APXT1.';
export async function encodeTrack(def) { return TPREFIX + toB64url(await deflate(new TextEncoder().encode(JSON.stringify(def)))); }
export async function decodeTrack(code) {
  let s = String(code || '').trim(); const h = s.indexOf('#t='); if (h >= 0) s = s.slice(h + 3);
  if (!s.startsWith(TPREFIX)) throw new Error('Not a track link.');
  try { return JSON.parse(new TextDecoder().decode(await inflate(fromB64url(s.slice(TPREFIX.length))))); }
  catch (e) { throw new Error('Track link is damaged or incomplete.'); }
}
