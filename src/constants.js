import * as THREE from 'three';

/* ===================== Constants & utilities ===================== */
export const CELL = 20;          // block footprint (m)
export const LEVEL = 4;          // height of one grid level (m)
export const ROAD_W = 14;
export const HALF_W = 7;
export const CURB_W = 1.3;
export const WALL_H = 0.9;
export const BANK = 0.3;         // bank slope for curves of size >= 2
export const GROUND_Y = -0.3;
export const CAR_HALF = 1.05;    // half track width used for wall contact
export const DT = 1 / 60;        // fixed physics step
export const GHOST_EVERY = 3;    // 3 ticks = 50 ms
export const UP = new THREE.Vector3(0, 1, 0);
export const SUN_DIR = new THREE.Vector3(0.45, 0.78, 0.32).normalize();
export const SKY = { top: '#2c7be0', horizon: '#cfe6f7', bottom: '#b7d2e6' };
export const BLOCK_TYPES = ['straight', 'curve_left', 'curve_right', 'ramp_up', 'ramp_down', 'boost', 'turbo', 'checkpoint', 'start', 'finish', 'loop_left', 'loop_right', 'wallride_left', 'wallride_right', 'engine_off', 'slowmo', 'reset'];
export const SURFACES = ['road', 'dirt', 'water', 'ice'];
export const SLOWMO = { time: 5, scale: 0.5 }; // slow-motion pad: physics runs at half speed for 5 s; the race clock does not
export const PAD_TYPES = { boost: { time: 1.1, mul: 1 }, turbo: { time: 1.6, mul: 1.9 } };

export const clamp = (v, a, b) => v < a ? a : (v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
export function fmtTime(t) {
  if (t == null || !isFinite(t)) return '--:--.---';
  const ms = Math.max(0, Math.round(t * 1000));
  const m = Math.floor(ms / 60000), s = Math.floor(ms / 1000) % 60, r = ms % 1000;
  return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0') + '.' + String(r).padStart(3, '0');
}
export function fmtDelta(d) {
  const sg = d < 0 ? '-' : '+';
  const ms = Math.round(Math.abs(d) * 1000), s = Math.floor(ms / 1000), r = String(ms % 1000).padStart(3, '0');
  return s >= 60 ? `${sg}${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}.${r}` : `${sg}${s}.${r}`;
}
export function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
export const b64enc = s => { const by = new TextEncoder().encode(s); let bin = ''; for (const b of by) bin += String.fromCharCode(b); return btoa(bin); };
export const b64dec = b => new TextDecoder().decode(Uint8Array.from(atob(b), c => c.charCodeAt(0)));
export const Store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
};

export const TUNING_SPEC = [
  { k: 'maxSpeed', label: 'Max Speed', min: 30, max: 120, step: 1, def: 70, fmt: v => Math.round(v * 3.6) + ' km/h' },
  { k: 'accel', label: 'Acceleration', min: 6, max: 60, step: 0.5, def: 24 },
  { k: 'brake', label: 'Braking Force', min: 10, max: 90, step: 1, def: 42 },
  { k: 'reverseSpeed', label: 'Reverse Speed', min: 4, max: 30, step: 0.5, def: 14, fmt: v => Math.round(v * 3.6) + ' km/h' },
  { k: 'steerSpeed', label: 'Base Steering Speed', min: 0.8, max: 5, step: 0.05, def: 2.6 },
  { k: 'steerDamp', label: 'High-Speed Steering Dampening', min: 0, max: 5, step: 0.05, def: 1.6 },
  { k: 'grip', label: 'Lateral Grip', min: 1, max: 25, step: 0.25, def: 9 },
  { k: 'driftGrip', label: 'Drift Grip (power-slide)', min: 0.2, max: 8, step: 0.1, def: 1.6 },
  { k: 'gravity', label: 'Gravity', min: 8, max: 60, step: 0.5, def: 30 },
  { k: 'downforce', label: 'Downforce', min: 0, max: 3, step: 0.05, def: 1 },
  { k: 'boostForce', label: 'Boost Force', min: 0, max: 100, step: 1, def: 45 },
  { k: 'airControl', label: 'Air Control', min: 0, max: 2.5, step: 0.05, def: 1 }
];
export const DEFAULT_TUNING = Object.fromEntries(TUNING_SPEC.map(s => [s.k, s.def]));

export const ICON = {
  restart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 12a8.5 8.5 0 1 0 2.8-6.3"/><path d="M3.5 3.5v5h5"/></svg>',
  ghost: '<svg viewBox="0 0 24 24" fill="currentColor"><path fill-rule="evenodd" d="M12 2a8 8 0 0 0-8 8v11.5l2.7-1.8 2.6 1.8 2.7-1.8 2.7 1.8 2.6-1.8 2.7 1.8V10a8 8 0 0 0-8-8zM9 8.4a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2zm6 0a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2z"/></svg>',
  sound: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/></svg>',
  mute: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16.5 9.5l5 5M21.5 9.5l-5 5"/></svg>',
  tune: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/></svg>',
  code: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 7l-5 5 5 5M16 7l5 5-5 5"/></svg>',
  cam: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="2.5" y="7" width="13" height="10" rx="2"/><path d="M15.5 10.5l6-3v9l-6-3z"/></svg>',
  shadow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="9" cy="9" r="5"/><ellipse cx="14" cy="19" rx="7" ry="2.2" fill="currentColor" opacity=".45" stroke="none"/></svg>',
  fx: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8"/></svg>',
  touch: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="2" y="6" width="20" height="12" rx="4"/><path d="M7 10v4M5 12h4"/><circle cx="16" cy="11" r="1" fill="currentColor"/><circle cx="18" cy="13.5" r="1" fill="currentColor"/></svg>'
};


/* Tyre model: lateral force limit (m/s², scaled by downforce, surface grip and rain), the share of sideways
   kinetic energy that turns into forward speed as the car straightens, and drag while sliding (per m/s sideways). */
export const TYRE = { mu: 48, carry: 0.9, carryDrift: 0.75, slideDrag: 0.9 };
