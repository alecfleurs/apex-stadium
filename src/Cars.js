/* ===================== Car classes and liveries =====================
   A class scales the base tuning and sets per-surface factors. Stadium matches the original handling exactly,
   so medal times (set by the autopilot in the Stadium car) stay valid. */
// top/acc/grip/brake are factors; ca + cb*speed is the coasting drag (m/s²); drag is grass resistance per m/s
const S = (top, acc, grip, extra = {}) => ({ top, acc, grip, brake: 1, ...extra });
export const CAR_CLASSES = {
  stadium: {
    label: 'Stadium', blurb: 'Fastest on asphalt. Nervous on dirt and ice.', unlock: 0, top: 1, accel: 1,
    surf: { road: S(1, 1, 1), grass: S(0.4, 0.5, 0.45), dirt: S(0.82, 0.85, 0.42), water: S(0.55, 0.6, 0.6), ice: S(1, 0.7, 0.14, { brake: 0.35, ca: 0.8, cb: 0.01 }) }
  },
  rally: {
    label: 'Rally', blurb: 'Lower top speed, plants itself on dirt and grass.', unlock: 5, top: 0.92, accel: 1.06,
    surf: { road: S(1, 1, 0.92), grass: S(0.62, 0.75, 0.7, { drag: 0.5 }), dirt: S(1.02, 1, 0.95), water: S(0.72, 0.75, 0.75), ice: S(1, 0.75, 0.24, { brake: 0.45, ca: 0.9, cb: 0.012 }) }
  },
  snow: {
    label: 'Snow', blurb: 'Studded tyres: grips on ice, slower everywhere else.', unlock: 10, top: 0.9, accel: 0.97,
    surf: { road: S(1, 1, 0.95), grass: S(0.5, 0.6, 0.55, { drag: 0.75 }), dirt: S(0.85, 0.85, 0.55), water: S(0.66, 0.7, 0.72), ice: S(1.02, 0.98, 0.72, { brake: 0.85, ca: 2, cb: 0.03 }) }
  }
};
export const CAR_KEYS = Object.keys(CAR_CLASSES);

/* Liveries: primary body, secondary (cover, nose stripe), accent (wing elements), helmet. */
export const LIVERIES = [
  { id: 'apex', label: 'Apex Red', p: 0xe3141f, s: 0xf3f4f6, a: 0x16c1d8, h: 0xffcf1a },
  { id: 'midnight', label: 'Midnight', p: 0x1b2a6b, s: 0xd9dee8, a: 0xff3d7f, h: 0xf3f4f6 },
  { id: 'papaya', label: 'Papaya', p: 0xff8a00, s: 0x1d63ff, a: 0x101418, h: 0xff8a00 },
  { id: 'green', label: 'Racing Green', p: 0x0c5a3a, s: 0xe8d9a8, a: 0xd4af37, h: 0xe8d9a8 },
  { id: 'ice', label: 'Ice Blue', p: 0x8fd8ff, s: 0x0f2a44, a: 0xffffff, h: 0x0f2a44 },
  { id: 'gold', label: 'Gold Leaf', p: 0x111111, s: 0xd4af37, a: 0xd4af37, h: 0xd4af37 },
  { id: 'pink', label: 'Pink Panther', p: 0xff4fb0, s: 0xffffff, a: 0x2b2f36, h: 0xffffff },
  { id: 'stealth', label: 'Stealth', p: 0x2c3037, s: 0x4a505a, a: 0x9dff3a, h: 0x9dff3a },
  { id: 'lime', label: 'Lime Rush', p: 0x8cff2e, s: 0x101418, a: 0x101418, h: 0x101418 },
  { id: 'purple', label: 'Ultraviolet', p: 0x6c2bd9, s: 0xffd400, a: 0xffd400, h: 0xffffff }
];
export const liveryOf = id => LIVERIES.find(l => l.id === id) || LIVERIES[0];
export const DEFAULT_CAR = { cls: 'stadium', livery: 'apex', num: 7 };
