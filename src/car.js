import * as THREE from 'three';

/* ===================== Car model ===================== */
export function taperBox(w, h, l, fx = 1, fy = 1, bx = 1, by = 1, dropF = 0) {
  const g = new THREE.BoxGeometry(w, h, l); const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    if (p.getZ(i) > 0) { p.setX(i, p.getX(i) * fx); p.setY(i, p.getY(i) * fy + dropF); }
    else { p.setX(i, p.getX(i) * bx); p.setY(i, p.getY(i) * by); }
  }
  g.computeVertexNormals(); return g;
}
export function buildCar(A, ghost = false, ghostColor = 0x40e8ff) {
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const gm = ghost ? new THREE.MeshBasicMaterial({ color: ghostColor, transparent: true, opacity: 0.33, depthWrite: false }) : null;
  // clear-coated paint for the bright parts, satin for the rest; reflections come from scene.environment
  const mk = (c, sh = 70) => ghost ? gm : sh >= 70 ? new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.32, metalness: 0.15, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 1.1 }) : new THREE.MeshStandardMaterial({ color: c, roughness: sh > 35 ? 0.45 : 0.6, metalness: 0.2, envMapIntensity: 0.7 });
  const red = mk(0xe3141f, 90, 0x888888), white = mk(0xf3f4f6), dark = mk(0x17191d, 30, 0x222222), carbon = mk(0x2b2f36, 40), yellow = mk(0xffcf1a), teal = mk(0x16c1d8);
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
  const wheels = [];
  const rimM = new THREE.MeshStandardMaterial({ map: A.T.rim, roughness: 0.35, metalness: 0.6 });
  const tireMats = ghost ? gm : [new THREE.MeshStandardMaterial({ map: A.T.tread, roughness: 0.95 }), rimM, rimM];
  const mkWheel = (x, z, r, w, front) => {
    const pivot = new THREE.Group(); pivot.position.set(x, r, z);
    const geo = new THREE.CylinderGeometry(r, r, w, 22, 1); geo.rotateZ(Math.PI / 2);
    const m = new THREE.Mesh(geo, tireMats); pivot.add(m); root.add(pivot); wheels.push({ pivot, mesh: m, front });
  };
  mkWheel(0.94, 1.45, 0.36, 0.34, true); mkWheel(-0.94, 1.45, 0.36, 0.34, true);
  mkWheel(0.92, -1.35, 0.39, 0.46, false); mkWheel(-0.92, -1.35, 0.39, 0.46, false);
  if (ghost) root.traverse(o => { if (o.isMesh) o.renderOrder = 2; });
  // LED running lights on the front wing endplates (they glow brighter at sunset / night)
  const lamp = ghost ? gm : new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4dc, emissiveIntensity: 0.3 });
  for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.06, 0.08, 0.04), lamp, s * 1.03, 0.28, 3.0);
  return { root, body, wheels, helmet, brakeMat: ghost ? null : brake, lampMat: lamp };
}

