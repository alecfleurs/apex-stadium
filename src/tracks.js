import stadiumLoop from './tracks/stadium-loop.json';
import skylineDrop from './tracks/skyline-drop.json';

/* Built-in tracks live as plain JSON block arrays in src/tracks/.
   Each block: { type, gridPos: [x, y, z], rotation: 0|90|180|270, size? (curves only, 1-4) } */
export const BUILTIN_TRACKS = [
  { id: 'stadium-loop', label: 'Stadium Loop · Beginner', def: stadiumLoop },
  { id: 'skyline-drop', label: 'Skyline Drop · Intermediate', def: skylineDrop }
];
