import * as THREE from 'three';
import { mulberry32 } from './constants.js';

/* ===================== Procedural assets ===================== */
export function createAssets(renderer) {
  const aniso = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 1;
  const tex = (w, h, draw, rep = true) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso;
    if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  };
  const rnd = mulberry32(1337);
  const T = {};
  T.asphalt = tex(512, 512, (g, w, h) => {
    g.fillStyle = '#464a51'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 16000; i++) { const v = rnd(); g.fillStyle = v < .5 ? `rgba(255,255,255,${0.02 + rnd() * 0.05})` : `rgba(0,0,0,${0.03 + rnd() * 0.09})`; g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2, 1 + rnd() * 2); }
    g.fillStyle = 'rgba(255,255,255,.92)'; g.fillRect(w * 0.115, 0, 6, h); g.fillRect(w * 0.885 - 6, 0, 6, h);
    g.fillStyle = 'rgba(255,255,255,.08)'; g.fillRect(0, 0, w, 3);
  });
  T.curb = tex(64, 128, (g, w, h) => {
    g.fillStyle = '#e0262b'; g.fillRect(0, 0, w, h / 2); g.fillStyle = '#f4f4f4'; g.fillRect(0, h / 2, w, h / 2);
    g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(0, 0, w, 2); g.fillRect(0, h / 2, w, 2);
  });
  T.wall = tex(256, 64, (g, w, h) => {
    g.fillStyle = '#f3f5f8'; g.fillRect(0, 0, w, h); g.fillStyle = '#1e6fe0'; g.fillRect(0, 24, w, 22);
    g.fillStyle = '#3b4250'; g.fillRect(0, 0, w, 5); g.fillStyle = 'rgba(255,255,255,.85)';
    for (let x = 10; x < w; x += 64) { g.beginPath(); g.moveTo(x, 28); g.lineTo(x + 14, 35); g.lineTo(x, 42); g.lineTo(x + 6, 35); g.fill(); }
  });
  T.boost = tex(256, 256, (g, w, h) => {
    g.fillStyle = 'rgba(255,110,0,0.32)'; g.fillRect(0, 0, w, h);
    g.lineWidth = 26; g.lineJoin = 'miter'; g.strokeStyle = '#ffd21a'; g.shadowColor = '#ff7a00'; g.shadowBlur = 18;
    for (const y of [40, 168]) { g.beginPath(); g.moveTo(w * 0.14, y + 64); g.lineTo(w * 0.5, y); g.lineTo(w * 0.86, y + 64); g.stroke(); }
  });
  T.turbo = tex(256, 256, (g, w, h) => {
    g.fillStyle = 'rgba(230,0,90,0.38)'; g.fillRect(0, 0, w, h);
    g.lineWidth = 20; g.lineJoin = 'miter'; g.strokeStyle = '#ff4fd8'; g.shadowColor = '#ff0066'; g.shadowBlur = 22;
    for (const y of [20, 84, 148, 212]) { g.beginPath(); g.moveTo(w * 0.18, y + 46); g.lineTo(w * 0.5, y); g.lineTo(w * 0.82, y + 46); g.stroke(); }
  });
  // Effect pads: tinted glass panel with a bold symbol (drawn pointing along travel)
  const padTex = (bg, fg, glow, draw) => tex(256, 256, (g, w, h) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.strokeStyle = fg; g.fillStyle = fg; g.lineWidth = 7; g.strokeRect(10, 10, w - 20, h - 20);
    g.shadowColor = glow; g.shadowBlur = 16; g.lineCap = 'round'; g.lineJoin = 'round'; draw(g, w, h);
  });
  T.engineOff = padTex('rgba(200,20,30,0.42)', '#ff4d4d', '#ff0000', (g, w, h) => { // power symbol, crossed
    g.lineWidth = 16; g.beginPath(); g.arc(w / 2, h / 2, 62, -Math.PI * 0.32, Math.PI * 1.32); g.stroke();
    g.beginPath(); g.moveTo(w / 2, h / 2 - 82); g.lineTo(w / 2, h / 2 - 10); g.stroke();
  });
  T.slowmo = padTex('rgba(40,170,190,0.38)', '#7ff3ff', '#00d0ff', (g, w, h) => { // hourglass
    g.lineWidth = 14; g.beginPath(); g.moveTo(w * 0.3, h * 0.22); g.lineTo(w * 0.7, h * 0.22); g.lineTo(w * 0.3, h * 0.78); g.lineTo(w * 0.7, h * 0.78); g.closePath(); g.stroke();
    g.beginPath(); g.moveTo(w * 0.41, h * 0.7); g.lineTo(w * 0.59, h * 0.7); g.lineTo(w / 2, h * 0.56); g.fill();
  });
  T.resetPad = padTex('rgba(20,170,80,0.4)', '#7dff9e', '#00ff66', (g, w, h) => { // circular arrows
    g.lineWidth = 15;
    for (const a0 of [0, Math.PI]) {
      g.beginPath(); g.arc(w / 2, h / 2, 64, a0 + 0.3, a0 + Math.PI - 0.3); g.stroke();
      const ax = w / 2 + Math.cos(a0 + Math.PI - 0.3) * 64, ay = h / 2 + Math.sin(a0 + Math.PI - 0.3) * 64, d = a0 ? 1 : -1;
      g.beginPath(); g.moveTo(ax - 26, ay + d * 4); g.lineTo(ax, ay); g.lineTo(ax + 4 * d, ay - 26 * d); g.stroke();
    }
  });
  T.ice = tex(512, 512, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#cfeaf7'); gr.addColorStop(0.5, '#b4dbef'); gr.addColorStop(1, '#d9f1fb');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 1.5;
    for (let i = 0; i < 70; i++) { let x = rnd() * w, y = rnd() * h; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 4; k++) { x += (rnd() - 0.5) * 60; y += (rnd() - 0.5) * 60; g.lineTo(x, y); } g.stroke(); }
    for (let i = 0; i < 3000; i++) { g.fillStyle = rnd() < .5 ? 'rgba(255,255,255,.25)' : 'rgba(90,150,190,.12)'; g.fillRect(rnd() * w, rnd() * h, 2, 2); }
  });
  T.dirt = tex(512, 512, (g, w, h) => {
    g.fillStyle = '#8a6440'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) { const v = rnd(); g.fillStyle = v < .4 ? `rgba(255,220,170,${0.04 + rnd() * 0.08})` : v < .8 ? `rgba(60,35,15,${0.05 + rnd() * 0.12})` : `rgba(120,120,110,${0.15 + rnd() * 0.2})`; const s = 1 + rnd() * 3; g.fillRect(rnd() * w, rnd() * h, s, s); }
    g.strokeStyle = 'rgba(60,35,15,.25)'; g.lineWidth = 10; for (const x of [0.33, 0.67]) { g.beginPath(); g.moveTo(w * x, 0); g.lineTo(w * x, h); g.stroke(); }
  });
  T.checker = tex(256, 64, (g, w, h) => {
    for (let i = 0; i < 8; i++) for (let j = 0; j < 2; j++) { g.fillStyle = (i + j) % 2 ? '#111' : '#fafafa'; g.fillRect(i * 32, j * 32, 32, 32); }
  });
  T.grass = tex(256, 256, (g, w, h) => {
    g.fillStyle = '#5c9b3a'; g.fillRect(0, 0, w, h / 2); g.fillStyle = '#66a743'; g.fillRect(0, h / 2, w, h / 2);
    for (let i = 0; i < 5000; i++) { g.fillStyle = rnd() < .5 ? 'rgba(255,255,160,.05)' : 'rgba(0,40,0,.07)'; g.fillRect(rnd() * w, rnd() * h, 1.5, 1.5); }
  });
  T.treadSnow = tex(64, 16, (g, w, h) => { g.fillStyle = '#1a1c20'; g.fillRect(0, 0, w, h); g.fillStyle = '#3b3e45'; for (let x = 0; x < w; x += 8) { g.fillRect(x, 0, 3, h); } g.fillStyle = '#d8dde4'; for (let x = 2; x < w; x += 6) for (let y = 2; y < h; y += 6) g.fillRect(x + (y % 12 ? 2 : 0), y, 1.5, 1.5); });
  T.tread = tex(64, 16, (g, w, h) => { g.fillStyle = '#16171a'; g.fillRect(0, 0, w, h); g.fillStyle = '#34363b'; for (let x = 0; x < w; x += 8) g.fillRect(x, 0, 3, h); });
  T.rim = tex(128, 128, (g, w, h) => {
    g.fillStyle = '#141517'; g.beginPath(); g.arc(64, 64, 64, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#c3cad2'; g.beginPath(); g.arc(64, 64, 42, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#3a3f47'; g.lineWidth = 9; for (let i = 0; i < 5; i++) { const a = i * Math.PI * 2 / 5; g.beginPath(); g.moveTo(64, 64); g.lineTo(64 + Math.cos(a) * 40, 64 + Math.sin(a) * 40); g.stroke(); }
    g.fillStyle = '#e3141f'; g.beginPath(); g.arc(64, 64, 10, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#ffcf1a'; g.lineWidth = 3; g.beginPath(); g.arc(64, 64, 43, 0, Math.PI * 2); g.stroke();
  }, false);
  T.blob = tex(128, 256, (g, w, h) => {
    g.save(); g.translate(w / 2, h / 2); g.scale(1, 2);
    const gr = g.createRadialGradient(0, 0, 4, 0, 0, 62); gr.addColorStop(0, 'rgba(0,0,0,.85)'); gr.addColorStop(0.55, 'rgba(0,0,0,.5)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 63, 0, Math.PI * 2); g.fill(); g.restore();
  }, false);
  T.board = tex(512, 64, (g, w, h) => {
    const cols = ['#1e6fe0', '#e3141f', '#111827', '#16c1d8'];
    for (let i = 0; i < 4; i++) { g.fillStyle = cols[i]; g.fillRect(i * 128, 0, 128, h); g.fillStyle = '#fff'; g.font = 'italic 900 30px system-ui,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(['APEX', 'STADIUM', 'TIME', 'ATTACK'][i], i * 128 + 64, 34); }
  });
  T.seats = tex(128, 64, (g, w, h) => { g.fillStyle = '#4867c2'; g.fillRect(0, 0, w, h); g.fillStyle = '#3a55a8'; for (let y = 0; y < h; y += 8) g.fillRect(0, y, w, 3); g.fillStyle = 'rgba(255,255,255,.25)'; for (let i = 0; i < 60; i++) g.fillRect(rnd() * w, Math.floor(rnd() * 8) * 8 + 4, 3, 3); });
  // Normal map from a grey height canvas (Sobel), used for asphalt grain and water ripples.
  const normalTex = (w, h, drawHeight, strength) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); drawHeight(g, w, h);
    const src = g.getImageData(0, 0, w, h).data, out = g.createImageData(w, h), H = (x, y) => src[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const dx = (H(x + 1, y) - H(x - 1, y)) * strength, dy = (H(x, y + 1) - H(x, y - 1)) * strength, L = Math.hypot(dx, dy, 1), o = (y * w + x) * 4;
      out.data[o] = (-dx / L * 0.5 + 0.5) * 255; out.data[o + 1] = (dy / L * 0.5 + 0.5) * 255; out.data[o + 2] = (1 / L * 0.5 + 0.5) * 255; out.data[o + 3] = 255;
    }
    g.putImageData(out, 0, 0);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; return t;
  };
  T.asphaltN = normalTex(256, 256, (g, w, h) => { g.fillStyle = '#808080'; g.fillRect(0, 0, w, h); for (let i = 0; i < 7000; i++) { const v = Math.floor(90 + rnd() * 90); g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2.5, 1 + rnd() * 2.5); } }, 2.2);
  T.waterN = normalTex(256, 256, (g, w, h) => {
    const img = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = 0.5 + 0.18 * Math.sin((x / w) * Math.PI * 6 + Math.sin(y / h * Math.PI * 4) * 1.5) + 0.14 * Math.sin((y / h) * Math.PI * 10 + (x / w) * Math.PI * 4) + 0.08 * Math.sin((x + y) / w * Math.PI * 14);
      const o = (y * w + x) * 4, c = Math.max(0, Math.min(255, v * 255)); img.data[o] = img.data[o + 1] = img.data[o + 2] = c; img.data[o + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }, 3.5);
  T.seaN = T.waterN.clone(); T.seaN.needsUpdate = true; T.seaN.repeat.set(450, 450);
  const litWin = [];
  T.building = tex(128, 256, (g, w, h) => {
    g.fillStyle = '#7d8896'; g.fillRect(0, 0, w, h);
    for (let y = 6; y < h; y += 16) for (let x = 6; x < w; x += 16) { const lit = rnd(); if (lit < 0.3) litWin.push([x, y, lit < 0.12]); g.fillStyle = lit < 0.12 ? '#ffe7a8' : lit < 0.55 ? '#33475e' : '#4c6580'; g.fillRect(x, y, 10, 10); }
    g.fillStyle = 'rgba(0,0,0,.12)'; for (let x = 0; x < w; x += 32) g.fillRect(x, 0, 2, h);
  });
  // Night: only lit windows glow (warm, with a few cooler office lights)
  T.buildingE = tex(128, 256, (g, w, h) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    for (const [x, y, warm] of litWin) { g.fillStyle = warm ? '#ffd889' : '#9fc4ff'; g.fillRect(x, y, 10, 10); }
  });
  T.quay = tex(128, 128, (g, w, h) => {
    g.fillStyle = '#9ea4a8'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 1500; i++) { g.fillStyle = rnd() < .5 ? 'rgba(255,255,255,.08)' : 'rgba(0,0,0,.1)'; g.fillRect(rnd() * w, rnd() * h, 2, 2); }
    g.fillStyle = '#e8c547'; g.fillRect(0, 0, w, 6); g.fillStyle = '#2b2f33'; for (let x = 0; x < w; x += 16) g.fillRect(x, 0, 8, 6);
    g.strokeStyle = 'rgba(0,0,0,.18)'; g.lineWidth = 2; for (let y = 32; y < h; y += 32) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
  });
  // One city block (104 m): concrete lots with a 26 m street cross through the middle, kerbs, pavement,
  // lane dashes, zebra crossings. The ground plane offsets it so the streets line up with the building grid.
  T.street = tex(512, 512, (g, w, h) => {
    g.fillStyle = '#5a5e64'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 6000; i++) { g.fillStyle = rnd() < .5 ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.07)'; g.fillRect(rnd() * w, rnd() * h, 2, 2); }
    const s0 = w * 0.375, s1 = w * 0.625, pv = w * 0.03;
    g.fillStyle = '#8d9096'; g.fillRect(s0 - pv, 0, s1 - s0 + 2 * pv, h); g.fillRect(0, s0 - pv, w, s1 - s0 + 2 * pv); // pavements
    g.fillStyle = '#34373c'; g.fillRect(s0, 0, s1 - s0, h); g.fillRect(0, s0, w, s1 - s0);                         // asphalt
    for (let i = 0; i < 2500; i++) { g.fillStyle = 'rgba(0,0,0,.12)'; const t = rnd() * w; if (rnd() < .5) g.fillRect(s0 + rnd() * (s1 - s0), t, 2, 2); else g.fillRect(t, s0 + rnd() * (s1 - s0), 2, 2); }
    g.fillStyle = '#e8d25a';
    for (let y = 0; y < h; y += 28) if (y + 14 < s0 - 30 || y > s1 + 30) g.fillRect(w / 2 - 2, y, 4, 14);
    for (let x = 0; x < w; x += 28) if (x + 14 < s0 - 30 || x > s1 + 30) g.fillRect(x, h / 2 - 2, 14, 4);
    g.fillStyle = '#e6e6e0';
    for (let k = s0 + 6; k < s1 - 6; k += 12) { g.fillRect(k, s0 - 26, 7, 20); g.fillRect(k, s1 + 6, 7, 20); g.fillRect(s0 - 26, k, 20, 7); g.fillRect(s1 + 6, k, 20, 7); }
  });
  const po = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 };
  const std = o => new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, envMapIntensity: 0.35, ...o });
  const M = {
    road: std({ map: T.asphalt, normalMap: T.asphaltN, normalScale: new THREE.Vector2(0.35, 0.35), roughness: 0.82, side: THREE.DoubleSide }),
    curb: std({ map: T.curb, roughness: 0.6, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }),
    wall: std({ map: T.wall, roughness: 0.55, side: THREE.DoubleSide }),
    conc: std({ color: 0xaab3be, roughness: 0.85, side: THREE.DoubleSide }),
    boost: new THREE.MeshBasicMaterial({ map: T.boost, transparent: true, depthWrite: false, ...po }),
    turbo: new THREE.MeshBasicMaterial({ map: T.turbo, transparent: true, depthWrite: false, ...po }),
    dirt: std({ map: T.dirt, roughness: 1, side: THREE.DoubleSide }),
    ice: std({ map: T.ice, roughness: 0.12, metalness: 0.05, envMapIntensity: 1.1, side: THREE.DoubleSide }),
    engineOff: new THREE.MeshBasicMaterial({ map: T.engineOff, transparent: true, depthWrite: false, ...po }),
    slowmo: new THREE.MeshBasicMaterial({ map: T.slowmo, transparent: true, depthWrite: false, ...po }),
    resetPad: new THREE.MeshBasicMaterial({ map: T.resetPad, transparent: true, depthWrite: false, ...po }),
    water: std({ color: 0x2c6c96, normalMap: T.waterN, normalScale: new THREE.Vector2(0.25, 0.25), roughness: 0.08, metalness: 0.1, envMapIntensity: 0.6, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }),
    wet: std({ color: 0x2a2d31, roughness: 0.25, metalness: 0.05, envMapIntensity: 0.6, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }),
    checker: new THREE.MeshBasicMaterial({ map: T.checker, ...po }),
    line: new THREE.MeshBasicMaterial({ color: 0xffffff, ...po }),
    cpLine: new THREE.MeshBasicMaterial({ color: 0x6fd3ff, transparent: true, opacity: 0.6, depthWrite: false, ...po }),
    grass: std({ map: T.grass, roughness: 1, envMapIntensity: 0.2 }),
    street: std({ map: T.street, roughness: 0.9 }),
    sea: std({ color: 0x1e5f86, normalMap: T.seaN, normalScale: new THREE.Vector2(0.5, 0.5), roughness: 0.04, metalness: 0.1, envMapIntensity: 1.25 }),
    building: std({ map: T.building, emissive: 0xffffff, emissiveMap: T.buildingE, emissiveIntensity: 0, roughness: 0.6, envMapIntensity: 0.6 }),
    quay: std({ map: T.quay, roughness: 0.9 }),
    steel: std({ color: 0xe9edf2, roughness: 0.35, metalness: 0.6, envMapIntensity: 0.9, side: THREE.DoubleSide })
  };
  return { T, M };
}

export function labelTexture(text, bg, fg, checker) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 128; const g = c.getContext('2d');
  if (checker) { for (let i = 0; i < 32; i++) for (let j = 0; j < 4; j++) { g.fillStyle = (i + j) % 2 ? '#111' : '#f5f5f5'; g.fillRect(i * 32, j * 32, 32, 32); } g.fillStyle = 'rgba(0,0,0,.85)'; g.fillRect(300, 18, 424, 92); }
  else { g.fillStyle = bg; g.fillRect(0, 0, 1024, 128); g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(0, 0, 1024, 8); g.fillRect(0, 120, 1024, 8); }
  g.fillStyle = fg; g.font = 'italic 900 76px system-ui,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 512, 68);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

