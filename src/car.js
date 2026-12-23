import * as THREE from 'three';
import { liveryOf } from './Cars.js';

// race number on a white roundel, cached per number
const numTex = {};
function numberTexture(n) {
  if (numTex[n]) return numTex[n];
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.beginPath(); g.arc(64, 64, 60, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#111'; g.font = '900 italic 76px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(n), 62, 68);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return (numTex[n] = t);
}

/* ===================== Car model ===================== */
export function taperBox(w, h, l, fx = 1, fy = 1, bx = 1, by = 1, dropF = 0) {
  const g = new THREE.BoxGeometry(w, h, l); const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    if (p.getZ(i) > 0) { p.setX(i, p.getX(i) * fx); p.setY(i, p.getY(i) * fy + dropF); }
    else { p.setX(i, p.getX(i) * bx); p.setY(i, p.getY(i) * by); }
  }
  g.computeVertexNormals(); return g;
}
/* opts: { cls: 'stadium' | 'rally' | 'snow', livery: id, num: 1-99 } */
export function buildCar(A, ghost = false, ghostColor = 0x40e8ff, opts = {}) {
  const cls = opts.cls || 'stadium', L = liveryOf(opts.livery);
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const lift = cls === 'rally' ? 0.2 : cls === 'snow' ? 0.12 : 0; body.position.y = lift;
  const gm = ghost ? new THREE.MeshBasicMaterial({ color: ghostColor, transparent: true, opacity: 0.33, depthWrite: false }) : null;
  // clear-coated paint for the bright parts, satin for the rest; reflections come from scene.environment
  const mk = (c, sh = 70) => ghost ? gm : sh >= 70 ? new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.32, metalness: 0.15, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 1.1 }) : new THREE.MeshStandardMaterial({ color: c, roughness: sh > 35 ? 0.45 : 0.6, metalness: 0.2, envMapIntensity: 0.7 });
  const red = mk(L.p, 90), white = mk(L.s), dark = mk(0x17191d, 30), carbon = mk(0x2b2f36, 40), yellow = mk(L.h), teal = mk(L.a);
  const brake = ghost ? gm : new THREE.MeshStandardMaterial({ color: 0x3a0000, emissive: 0xff1a1a, emissiveIntensity: 0.22, roughness: 0.4 });
  const add = (geo, m, x, y, z, rx = 0) => { const me = new THREE.Mesh(geo, m); me.position.set(x, y, z); me.rotation.x = rx; body.add(me); return me; };
  add(taperBox(0.82, 0.42, 2.5, 0.85, 0.9), red, 0, 0.5, 0.2);
  add(taperBox(0.64, 0.34, 1.6, 0.32, 0.5, 1, 1, -0.06), red, 0, 0.42, 2.2);
  add(new THREE.BoxGeometry(0.16, 0.02, 1.2), white, 0, 0.6, 1.75);
  for (const s of [-1, 1]) {
    add(taperBox(0.5, 0.4, 1.5, 0.75, 0.7, 0.9, 0.8), red, s * 0.62, 0.44, -0.2);
    add(new THREE.BoxGeometry(0.4, 0.24, 0.05), dark, s * 0.62, 0.46, 0.56);
  }
  add(taperBox(0.6, 0.52, 1.7, 1, 1, 0.4, 0.45), white, 0, 0.66, -1.05);
  add(new THREE.BoxGeometry(0.3, 0.26, 0.36), dark, 0, 1.0, -0.28);
  add(new THREE.BoxGeometry(0.5, 0.06, 0.85), dark, 0, 0.72, 0.45);
  const helmet = add(new THREE.SphereGeometry(0.17, 14, 10), yellow, 0, 0.86, 0.28);
  add(new THREE.BoxGeometry(1.7, 0.05, 3.3), carbon, 0, 0.2, -0.05);
  add(new THREE.BoxGeometry(2.05, 0.05, 0.5), dark, 0, 0.17, 2.72);
  add(new THREE.BoxGeometry(2.0, 0.04, 0.24), teal, 0, 0.25, 2.64, -0.35);
  for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.05, 0.24, 0.6), red, s * 1.03, 0.22, 2.7);
  add(new THREE.BoxGeometry(1.7, 0.06, 0.5), red, 0, 1.03, -2.05);
  add(new THREE.BoxGeometry(1.7, 0.05, 0.28), teal, 0, 1.16, -1.98, 0.35);
  for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.05, 0.6, 0.72), dark, s * 0.87, 0.86, -2.02);
  add(new THREE.BoxGeometry(0.08, 0.5, 0.2), dark, 0, 0.76, -1.95);
  add(new THREE.BoxGeometry(1.0, 0.2, 0.4), dark, 0, 0.27, -1.95);
  add(new THREE.BoxGeometry(0.34, 0.11, 0.05), brake, 0, 0.42, -2.18);
  for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.06, 0.13, 0.04), brake, s * 0.87, 1.02, -2.39);
  for (const z of [1.45, -1.35]) for (const s of [-1, 1]) {
    add(new THREE.BoxGeometry(0.62, 0.04, 0.06), carbon, s * 0.62, 0.45, z + 0.08);
    add(new THREE.BoxGeometry(0.62, 0.04, 0.06), carbon, s * 0.62, 0.3, z - 0.08);
  }
  // class bodywork: rally gets a closed canopy, roof light bar and mudflaps; snow a canopy and a front plough
  if (cls !== 'stadium') {
    const glass = ghost ? gm : new THREE.MeshPhysicalMaterial({ color: 0x0b1220, roughness: 0.05, metalness: 0.4, clearcoat: 1, envMapIntensity: 1.4 });
    add(taperBox(0.78, 0.36, 1.25, 0.7, 0.75, 1, 1), glass, 0, 0.98, 0.3);
    add(new THREE.BoxGeometry(0.66, 0.05, 0.9), red, 0, 1.17, 0.18);
  }
  if (cls === 'rally') {
    add(new THREE.BoxGeometry(0.7, 0.07, 0.12), dark, 0, 1.19, 0.5);
    const lampR = ghost ? gm : new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4dc, emissiveIntensity: 0.6 });
    for (const x of [-0.25, -0.08, 0.08, 0.25]) add(new THREE.CylinderGeometry(0.06, 0.06, 0.05, 12), lampR, x, 1.22, 0.57, Math.PI / 2);
    for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.42, 0.3, 0.03), dark, s * 0.92, 0.18 - lift, -1.95);
  }
  if (cls === 'snow') {
    const blade = add(new THREE.BoxGeometry(2.3, 0.34, 0.08), teal, 0, 0.12 - lift, 3.22, -0.45);
    for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.06, 0.06, 0.5), dark, s * 0.55, 0.2 - lift, 2.95);
    blade.castShadow = true;
  }
  // race numbers on both sidepods and the nose
  if (!ghost && opts.num) {
    const nm = new THREE.MeshStandardMaterial({ map: numberTexture(opts.num), transparent: true, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -2 });
    for (const s of [-1, 1]) { const m = add(new THREE.PlaneGeometry(0.34, 0.34), nm, s * 0.875, 0.47, -0.25); m.rotation.y = s * Math.PI / 2; }
    const nose = add(new THREE.PlaneGeometry(0.26, 0.26), nm, 0, 0.6, 1.25); nose.rotation.x = -Math.PI / 2 + 0.12; nose.rotation.z = Math.PI;
  }
  const wheels = [];
  const rimM = new THREE.MeshStandardMaterial({ map: A.T.rim, roughness: 0.35, metalness: 0.6 });
  const tireMats = ghost ? gm : [new THREE.MeshStandardMaterial({ map: cls === 'snow' ? A.T.treadSnow : A.T.tread, roughness: 0.95 }), rimM, rimM];
  const mkWheel = (x, z, r, w, front) => {
    const pivot = new THREE.Group(); pivot.position.set(x, r, z);
    const geo = new THREE.CylinderGeometry(r, r, w, 22, 1); geo.rotateZ(Math.PI / 2);
    const m = new THREE.Mesh(geo, tireMats); pivot.add(m); root.add(pivot); wheels.push({ pivot, mesh: m, front });
  };
  const W = cls === 'rally' ? [0.47, 0.4, 0.48, 0.44] : cls === 'snow' ? [0.43, 0.48, 0.45, 0.54] : [0.36, 0.34, 0.39, 0.46]; // front r, w, rear r, w
  const wx = cls === 'stadium' ? 0 : 0.06;
  mkWheel(0.94 + wx, 1.45, W[0], W[1], true); mkWheel(-0.94 - wx, 1.45, W[0], W[1], true);
  mkWheel(0.92 + wx, -1.35, W[2], W[3], false); mkWheel(-0.92 - wx, -1.35, W[2], W[3], false);
  if (ghost) root.traverse(o => { if (o.isMesh) o.renderOrder = 2; });
  // LED running lights on the front wing endplates (they glow brighter at sunset / night)
  const lamp = ghost ? gm : new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4dc, emissiveIntensity: 0.3 });
  for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.06, 0.08, 0.04), lamp, s * 1.03, 0.28, 3.0);
  return { root, body, lift, wheels, helmet, brakeMat: ghost ? null : brake, lampMat: lamp };
}

