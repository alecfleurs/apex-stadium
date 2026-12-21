import './style.css';
import { GameController } from './GameController.js';
import { APP_VERSION } from './version.js';

document.getElementById('appVersion').textContent = `Apex Stadium v${APP_VERSION} · Idea by Aleksandar Cvetković. Built together by him and Claude (Anthropic).`;
new GameController();

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {}));
}
