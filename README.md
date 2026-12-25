# Apex Stadium

Trackmania-style 3D time-trial racer for the browser and Android (installable PWA). Three.js, procedural everything: no image or sound files except the app icons.

Play: https://alecfleurs.github.io/apex-stadium/

## Features
- Arcade surface-snapping physics on a fixed 60 Hz step: drift, banked curves, boost pads, air control
- Three built-in tracks (two circuits, one sprint) plus a **seeded track generator** (easy / medium / hard, short / medium / long). Same seed gives the same track; every generated track is test-driven by the autopilot before you get it
- Loops (need ~110 km/h at entry or you fall off the top), wall-rides (slide down if slow), dirt surfaces, boost and turbo pads
- Lap mode on closed circuits (1 / 3 / 5 laps, records kept per lap count), lap times on the finish screen
- Replay of your last run with trackside TV cameras and your PB ghost alongside
- Generator builds **sprints or circuits** (circuits close with an A* search back into the start line)
- **Ghost links**: share your PB as a link (`#g=APXG1…`, ~4 KB for a 3-lap run). Opening it loads the same track (built-in, generated from its seed, or custom) and races you against an orange rival ghost
- Respawn at a checkpoint keeps the speed you crossed it with
- Three camera modes: chase, far chase and **cockpit** (T-cam above the driver, follows pitch and roll through loops)
- **Themes**: Stadium, Rooftops (track on building tops, jumps over open streets) and Harbor (quays, arched bridges, open water). Falling off a roof or into the sea respawns you at the last checkpoint; the clock keeps running
- **Water** puddles: an elliptical patch on one side of the road (alternating sides); drive around it to keep your speed
- Physically based materials with sky reflections, clear-coat paint, analytic surface normals for smooth curves and banks
- Drifting clouds, distant hill ranges, tree belt, varied skyline
- **Track editor** (Settings → New track / Edit this track): tap pieces to lay them at the cursor arrow, which then moves to the piece's exit; tap the map to move the cursor, drag to pan, pinch to zoom; turn, levels, erase, undo, curve size, road/dirt/water; test-drive, save with name, theme and laps
- **Sharing**: share the game link, share any track as a short link (`#t=APXT1…`), share PB ghosts (`#g=APXG1…`)
- Animated splash screen, then a **main menu**: Play, Daily challenge, Tracks (card browser by category with PB and medal), Generate, Track editor, Records & medals, Tutorial, Settings, Share game, Exit
- **Pause menu** on the settings button (and the Android back gesture): Resume, Restart, Respawn, Edit / Share track, Settings, Main menu. Auto-pause when the app is switched away or the phone is turned upright
- **Campaign**: 25 tracks in five tiers (White, Green, Blue, Red, Black). A tier opens once you hold medals on 4 of the 5 tracks before it; campaign circuits race a fixed lap count. The finish screen offers the next track
- **Campaign Season 2**: 25 more tracks, each tier built around one idea: Dirt School, Ice Rink, Coast Mode (engine-off), Loop Lab, Grand Tour. Seasons unlock independently
- **Tier runs**: drive a tier's five tracks back to back for a total time; finishing all five with medals earns a run medal (the lowest of the five)
- **Special blocks**: ice (very little grip, long slides), engine off (no throttle until the next checkpoint or a reset pad), slow-motion (the car runs at half speed for 5 s while the clock keeps going), reset (cancels engine off, slow-motion and boosts)
- **Three car classes**: Stadium (fastest on asphalt, the medal reference), Rally (unlocks at 5 campaign medals; grips on dirt and grass, lower top speed), Snow (unlocks at 10; studded tyres hold on ice, slower elsewhere). Each has its own bodywork; the PB ghost is drawn in the class it was set with
- **Liveries**: ten colour schemes and a race number (1-99) shown on the sidepods and nose
- **Weather**: Clear, Rain or Random. Rain brings an overcast sky, falling rain, wet glossy asphalt, wheel spray, a rain sound and about 20% less grip on asphalt
- **Replay controls**: pause, scrub along a timeline, 0.25×-2× speed, and three cameras (TV trackside, chase, free orbit with drag and pinch). Keys: Space pause, ← → jump 2 s, C camera
- **Bloom glow** (Graphics, on by default with the Quality preset): lamps, headlights, lit windows and boost/effect pads glow, stronger at night
- **Landing assist** (Controls, on by default): in the air the nose lines up with the direction of travel and the car drifts gently toward the middle of a straight below
- **Handling**: tyres have a sideways grip limit, so taking a corner too fast makes the car slide wide; turning keeps the car's energy but never adds speed, and sliding scrubs speed off; steering winds on more slowly at high speed and self-centres; hard landings cost a little speed. The body pitches under power and braking, rolls in corners and bounces on landings (visual only)
- **City and skyline**: rooftop streets line up with the building grid (pavements, lane markings, crossings); distant towers have procedural windows that light up at night
- **Sound**: three-layer engine with gear changes, turbo spool and blow-off, exhaust pops on lift-off, tyre squeal when the grip limit is reached, wind, gravel/ice surface noise, landing thuds; race music changes with the theme
- **Scenery**: crowds in the stadium stands, roof clutter and blinking antenna beacons in the city, boats and gulls in the harbor
- **Editor extras**: practice from the arrow (not saved), three camera angles, lay a piece up to 8 times in a row
- **Gold-pace splits**: without a PB, checkpoint splits compare with gold-medal pace
- **Live gap to your PB**: a bar under the timer shows how far ahead or behind your best run you are, updated as you drive, alongside the split at every checkpoint
- **Daily challenge**: one seeded track per day (difficulty, theme and sprint/circuit rotate), personal history and streak
- **Tutorial**: 7 interactive steps on a practice track
- Settings in tabs: Controls (camera, touch, auto-accelerate, **tilt steering** with sensitivity and invert, **vibration**), Graphics (Performance / Balanced / Quality presets, **time of day** Auto / Day / Sunset / Night, shadows, effects, FPS), Audio (master, **music**, effects), Car tuning
- Procedural synth soundtrack (menu and race), no audio files
- Editor extras: Pick (continue from any block), building onto a block replaces it, Select + Copy / Paste segments with rotation, Move start
- Tablets: HUD scales up on large screens, render resolution capped at ~2.6 MP; gamepads supported (stick/d-pad steer, RT/A gas, LT/B brake, X respawn, Y restart, Back camera); phones in portrait get a rotate hint
- Minimal HUD: analogue + digital speedometer top right, toolbar tucks to the left edge while racing (tap to slide it out), track picker and generator in Settings
- Real-time shadows, drift smoke, dirt dust, sparks, exhaust flames, skid marks, checkpoint flash, speed streaks and camera shake (Shadows / Effects toggles in Settings)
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
Types: `straight, curve_left, curve_right, ramp_up, ramp_down, boost, turbo, checkpoint, start, finish, loop_left, loop_right, wallride_left, wallride_right, engine_off, slowmo, reset`. One cell is 20 m, one level is 4 m. Curves take an optional `size` (1-4 cells, size ≥ 2 is banked). Any flat block can take `"surface": "dirt"`, `"water"` or `"ice"`. Top-level `"theme"`: `stadium` (default), `rooftop`, `harbor`. Loops are 2 cells long and exit one cell to the side; wall-rides turn like a size-2 curve. A track whose last block leads back into the start is a circuit: the start line becomes the lap line, `finish` is optional and the top-level `laps` sets the default lap count. Built-in tracks live in `src/tracks/`.

## Code layout
| File | Role |
|---|---|
| `src/GameController.js` | scene, HUD, race flow, camera |
| `src/PhysicsEngine.js` | car physics |
| `src/TrackBuilder.js`, `src/Block.js` | track loading, meshes, surface queries |
| `src/TrackGenerator.js` | seeded procedural tracks |
| `src/Autopilot.js` | robot driver for validation, medal times and debug recordings |
| `src/GhostRecorder.js`, `src/AudioEngine.js`, `src/InputManager.js` | ghosts, Web Audio synth, input |
| `src/GhostShare.js` | compact ghost share codes |
| `src/Effects.js` | particles, skid marks, speed streaks, camera shake |
| `src/Editor.js` | touch track editor |
| `src/Cars.js` | car classes (per-surface handling) and liveries |
| `src/Bloom.js` | optional bloom post-processing |
| `src/Rain.js` | GPU rain streaks around the camera |
| `src/LiveGap.js` | live time gap to the PB ghost |
| `src/tracks/campaign.json`, `campaign2.json` | the frozen campaign tracks (seasons 1 and 2) |
| `src/Menu.js` | main menu, track browser, records, pause menu, tutorial, daily challenge |
| `src/Music.js` | procedural soundtrack |
| `src/TimeOfDay.js` | day / sunset / night presets |
| `src/themes.js` | stadium / rooftop / harbor settings |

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
