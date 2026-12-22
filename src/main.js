import './style.css';
import { GameController } from './GameController.js';
import { APP_VERSION } from './version.js';
import { runAutopilot } from './Autopilot.js';

document.getElementById('appVersion') && (document.getElementById('appVersion').textContent = `Apex Stadium v${APP_VERSION} · Idea by Aleksandar Cvetković. Built together by him and Claude (Anthropic).`);
const game = new GameController();
// debug hook (console / automated tests): window.__apex.game, window.__apex.runAutopilot
window.__apex = { game, runAutopilot };

// Opened from a shared ghost link: load the track and the rival ghost, then tidy the URL.
if (location.hash.startsWith('#t=')) { // shared track link
  const code = location.hash;
  history.replaceState(null, '', location.pathname + location.search);
  game.importTrackLink(code).catch(e => game._msg('Track link failed: ' + e.message, 3));
}
if (location.hash.startsWith('#g=')) {
  const code = location.hash;
  history.replaceState(null, '', location.pathname + location.search);
  game.importGhost(code).catch(e => game._msg('Ghost link failed: ' + e.message, 3));
}

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {}));
}
