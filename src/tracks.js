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
