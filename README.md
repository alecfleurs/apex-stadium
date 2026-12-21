# Apex Stadium

Trackmania-style 3D time-trial racer for the browser and Android (installable PWA). Three.js, procedural everything: no image or sound files except the app icons.

Play: https://alecfleurs.github.io/apex-stadium/

## Features
- Arcade surface-snapping physics on a fixed 60 Hz step: drift, banked curves, boost pads, air control
- Two built-in tracks plus a **seeded track generator** (easy / medium / hard, short / medium / long). Same seed gives the same track; every generated track is test-driven by the autopilot before you get it
- Ghost of your personal best, checkpoint split deltas, millisecond timing
- Medals (Author / Gold / Silver / Bronze) from the autopilot's time on default tuning
- Track codes: export / import any track as Base64 (raw JSON also accepted)
- Live tuning drawer, touch controls with auto-accelerate, keyboard on desktop

## Controls
W/↑ gas · S/↓ brake (+steer to drift) · A/D steer · R restart · Enter respawn at last checkpoint · C camera

## Track format
```json
{ "name": "My Track", "blocks": [
  { "type": "start", "gridPos": [0, 0, 0], "rotation": 0 },
  { "type": "curve_right", "gridPos": [0, 0, 1], "rotation": 0, "size": 2 }
]}
```
Types: `straight, curve_left, curve_right, ramp_up, ramp_down, boost, checkpoint, start, finish`. One cell is 20 m, one level is 4 m. Curves take an optional `size` (1-4 cells, size ≥ 2 is banked). Built-in tracks live in `src/tracks/`.

## Code layout
| File | Role |
|---|---|
| `src/GameController.js` | scene, HUD, race flow, camera |
| `src/PhysicsEngine.js` | car physics |
| `src/TrackBuilder.js`, `src/Block.js` | track loading, meshes, surface queries |
| `src/TrackGenerator.js` | seeded procedural tracks |
| `src/Autopilot.js` | robot driver for validation and medal times |
| `src/GhostRecorder.js`, `src/AudioEngine.js`, `src/InputManager.js` | ghosts, Web Audio synth, input |

## Develop
```
npm install
npm run dev      # local dev server
npm test         # validates built-in tracks and the generator
npm run build    # production build in dist/
```
Pushing to `main` runs tests, builds and deploys to GitHub Pages (Settings → Pages → Source: GitHub Actions).

Releasing: bump `src/version.js`, `package.json` version and `CACHE` in `public/sw.js`.

Idea by Aleksandar Cvetković. Built together by him and Claude (Anthropic).
