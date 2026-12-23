import * as THREE from 'three';

/* ===================== Time of day =====================
   Each preset sets the sky shader, sun (or moon) light, hemisphere light, fog, hills tint, stars,
   car headlights, stadium floodlights and lit windows. "auto" follows the device clock. */
export const TODS = {
  day:    { label: 'Day', top: '#2c7be0', hor: '#cfe6f7', bot: '#b7d2e6', sun: [0.45, 0.78, 0.32], sunCol: 0xfff3df, sunI: 2.4, hemiSky: 0xeaf4ff, hemiGnd: 0x6a8f4a, hemiI: 1.9, fog: [170, 1250], cloud: [1, 1, 1], stars: 0, glow: 1, hills: 1, lights: 0, windows: 0, env: 0x55703f },
  sunset: { label: 'Sunset', top: '#33477f', hor: '#f3a56d', bot: '#b97f68', sun: [0.86, 0.17, 0.33], sunCol: 0xffb27a, sunI: 2.1, hemiSky: 0xffd2b0, hemiGnd: 0x544838, hemiI: 1.25, fog: [150, 1100], cloud: [1, 0.76, 0.62], stars: 0, glow: 1.4, hills: 0.75, lights: 0.55, windows: 0.45, env: 0x4c3e30 },
  night:  { label: 'Night', top: '#030713', hor: '#16233d', bot: '#0b1322', sun: [-0.35, 0.72, -0.42], sunCol: 0x9fb6ff, sunI: 0.5, hemiSky: 0x4a5f8f, hemiGnd: 0x1a2230, hemiI: 0.75, fog: [120, 950], cloud: [0.2, 0.24, 0.34], stars: 1, glow: 0.25, hills: 0.3, lights: 1, windows: 1, env: 0x161c26 }
};
export const TOD_KEYS = ['auto', 'day', 'sunset', 'night'];

export function resolveTod(key, date = new Date()) {
  if (key !== 'auto') return TODS[key] ? key : 'day';
  const h = date.getHours() + date.getMinutes() / 60;
  return h >= 7.5 && h < 17 ? 'day' : (h >= 17 && h < 19) || (h >= 6 && h < 7.5) ? 'sunset' : 'night';
}

const hexVec = h => { const n = parseInt(h.slice(1), 16); return new THREE.Vector3((n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255); };

/* Rain: grey the sky toward an overcast tone (darker at sunset and night), hide stars and sun glow,
   dim the sun, pull the fog in and switch on the lights. */
function overcast(T, name) {
  const k = { day: 1, sunset: 0.62, night: 0.22 }[name], mix = (h, grey) => '#' + new THREE.Color(h).lerp(new THREE.Color(grey).multiplyScalar(k), 0.75).getHexString();
  return { ...T, top: mix(T.top, 0x5d6672), hor: mix(T.hor, 0x9aa3ad), bot: mix(T.bot, 0x7f8892), cloud: T.cloud.map(c => c * 0.55), stars: 0, glow: T.glow * 0.15,
    sunI: T.sunI * 0.35, hemiI: T.hemiI * 0.85, fog: [T.fog[0] * 0.45, T.fog[1] * 0.5], lights: Math.max(T.lights, 0.4), windows: Math.max(T.windows, 0.25), hills: T.hills * 0.8 };
}
export function applyTod(game, key) {
  const name = resolveTod(key), s = game.scene, u = game.sky.material.uniforms;
  let T = TODS[name];
  if (game.rain) T = overcast(T, name);
  game.todName = name;
  u.top.value.copy(hexVec(T.top)); u.hor.value.copy(hexVec(T.hor)); u.bot.value.copy(hexVec(T.bot));
  u.cloud.value.set(...T.cloud); u.stars.value = T.stars; u.glow.value = T.glow;
  const sunDir = new THREE.Vector3(...T.sun).normalize(); u.sun.value.copy(sunDir); game.sunDir.copy(sunDir);
  game.sun.color.setHex(T.sunCol); game.sun.intensity = T.sunI;
  game.hemi.color.setHex(T.hemiSky); game.hemi.groundColor.setHex(T.hemiGnd); game.hemi.intensity = T.hemiI;
  const hor = new THREE.Color(T.hor);
  s.fog.color.copy(hor); s.fog.near = T.fog[0]; s.fog.far = T.fog[1]; s.background.copy(hor);
  for (const h of game.hillMeshes) h.mesh.material.color.set(h.color).lerp(hor, h.haze).multiplyScalar(T.hills);
  // headlights and floodlights
  game.headlights.forEach(l => { l.intensity = 90 * T.lights; l.visible = T.lights > 0.01; });
  game.car.lampMat.emissiveIntensity = 0.3 + 3 * T.lights;
  (game.floods || []).forEach(l => { l.intensity = 2.2 * T.lights; l.visible = T.lights > 0.01; });
  (game.floodLamps || []).forEach(m => { m.material.color.setScalar(0.6 + 0.4 * T.lights); });
  const M = game.A.M; M.building.emissiveIntensity = 1.25 * T.windows; if (game.skyLit) game.skyLit.value = 1.4 * T.windows;
  // wet asphalt: darker, glossier, more reflective
  if (!game._dry) game._dry = { r: M.road.roughness, e: M.road.envMapIntensity, c: M.road.color.clone(), cr: M.curb.roughness };
  const D = game._dry, wet = !!game.rain;
  M.road.roughness = wet ? 0.28 : D.r; M.road.envMapIntensity = wet ? 1.0 : D.e; M.road.color.copy(D.c).multiplyScalar(wet ? 0.72 : 1); M.curb.roughness = wet ? 0.3 : D.cr;
  if (game.rainFx) game.rainFx.set(wet, name !== 'day');
  if (game.bloom) game.bloom.strength(name !== 'day');
  // re-bake image-based lighting from the new sky
  game.envGround.material.color.setHex(T.env);
  const old = s.environment, pm = new THREE.PMREMGenerator(game.renderer);
  s.environment = pm.fromScene(game.envScene, 0.02).texture; pm.dispose(); if (old) old.dispose();
}
