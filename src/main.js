import './style.css';
import { GameController } from './GameController.js';
import { APP_VERSION } from './version.js';
import { runAutopilot } from './Autopilot.js';

document.getElementById('appVersion').textContent = `Apex Stadium v${APP_VERSION} · Idea by Aleksandar Cvetković. Built together by him and Claude (Anthropic).`;
const game = new GameController();
// debug hook (console / automated tests): window.__apex.game, window.__apex.runAutopilot
window.__apex = { game, runAutopilot };

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {}));
}
