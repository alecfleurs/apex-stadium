import stadiumLoop from './tracks/stadium-loop.json';
import skylineDrop from './tracks/skyline-drop.json';
import velocityRing from './tracks/velocity-ring.json';
import rooftopRush from './tracks/rooftop-rush.json';
import harborBridge from './tracks/harbor-bridge.json';

/* Built-in tracks live as plain JSON in src/tracks/.
   Track: { name, theme? (stadium | rooftop | harbor), laps? (default lap count for closed circuits), blocks: [...] }
   Block: { type, gridPos: [x, y, z], rotation: 0|90|180|270, size? (curves 1-4), surface? ("dirt" | "water") } */
export const BUILTIN_TRACKS = [
  { id: 'stadium-loop', label: 'Stadium Loop · Beginner circuit', def: stadiumLoop },
  { id: 'skyline-drop', label: 'Skyline Drop · Intermediate sprint', def: skylineDrop },
  { id: 'velocity-ring', label: 'Velocity Ring · Advanced circuit', def: velocityRing },
  { id: 'rooftop-rush', label: 'Rooftop Rush · Rooftop sprint', def: rooftopRush },
  { id: 'harbor-bridge', label: 'Harbor Bridge · Harbor circuit', def: harborBridge }
];

/* Campaign: 25 generated-then-frozen tracks in five tiers. A tier opens with medals on 4 of the 5 tracks before it. */
import campaign from './tracks/campaign.json';
export const TIERS = [
  { name: 'White', col: '#e9eef5' }, { name: 'Green', col: '#3ddc84' }, { name: 'Blue', col: '#3b8bff' }, { name: 'Red', col: '#ff4d5e' }, { name: 'Black', col: '#1b1f27' }
];
export const UNLOCK_NEED = 4;
export const CAMPAIGN = campaign.map((t, i) => ({ id: t.id, def: t.def, author: t.def.laps ? undefined : t.author, campaign: { tier: t.tier, n: i + 1 }, label: `${String(i + 1).padStart(2, '0')} ${t.def.name}` }));
