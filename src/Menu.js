import { Store, fmtTime, hashStr } from './constants.js';
import { BUILTIN_TRACKS, CAMPAIGN, TIERS, UNLOCK_NEED } from './tracks.js';
import { THEMES } from './themes.js';
import { compileTokens, generateTrack, GEN_DIFFICULTIES } from './TrackGenerator.js';
import { medalFor, medalTimes, AUTOPILOT_VERSION } from './Autopilot.js';
import { TrackBuilder } from './TrackBuilder.js';
import { Block } from './Block.js';

const closedCache = new Map();
export function isClosedDef(def) {
  const k = JSON.stringify(def.blocks); if (closedCache.has(k)) return closedCache.get(k);
  const v = TrackBuilder.isClosed(TrackBuilder.orderBlocks(def.blocks).map((b, i) => new Block(b, i))); closedCache.set(k, v); return v;
}

/* ===================== Daily challenge ===================== */
const DIFFS = ['easy', 'medium', 'medium', 'hard', 'medium', 'hard', 'easy'];
export function dailyInfo(date = new Date()) {
  const key = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;
  const dow = date.getDay(), dayNo = Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 864e5);
  return { key, seed: 'D' + key, diff: DIFFS[dow], len: 'medium', type: dow === 0 || dow === 6 ? 'circuit' : 'sprint', theme: ['stadium', 'rooftop', 'harbor'][dayNo % 3],
    label: date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) };
}

/* ===================== Tutorial ===================== */
export const TUTORIAL_DEF = compileTokens('Tutorial', 'ST S S S S R2 S S C S S U v L L L L2 S Sd Sd Sd S S F S S');
const STEPS = [
  { text: 'Hold <b>GAS</b> (W / ↑) to accelerate.', done: g => g.physics.vel.length() > 16 },
  { text: 'Steer with <b>◀ ▶</b> (A / D) through the corner. The banked turn helps you round.', done: g => g._tutBlock() >= 6 },
  { text: 'Pass the <b>checkpoint</b>. Splits compare you with your best run.', done: g => g.nextCp >= 1 },
  { text: 'Tap <b>BRAKE</b> while steering to <b>drift</b>. Try it now, or keep going.', done: (g, t) => g.physics.drifting || t > 7 },
  { text: 'Ramp ahead: keep the gas down and <b>fly</b>. In the air, gas tips the nose down, brake lifts it.', done: (g, t) => g._tutLanded || t > 9 },
  { text: 'Crashed or stuck? <b>CP</b> (Enter) respawns you at the last checkpoint, at the speed you passed it.', done: (g, t) => t > 4.5 },
  { text: 'Dirt is slippery and slower. Cross the <b>finish</b>!', done: g => g.state === 'finished' }
];
export class Tutorial {
  constructor(game) { this.g = game; this.active = false; this.$ = id => document.getElementById(id); this.$('tutSkip').addEventListener('click', e => { e.stopPropagation(); this.end(false); }); }
  start() { this.active = true; this.i = 0; this.t = 0; this.g._tutLanded = false; this._show(); this.$('tut').classList.remove('hidden'); }
  _show() {
    const s = STEPS[this.i];
    this.$('tutStep').textContent = `Tutorial ${this.i + 1}/${STEPS.length}`; this.$('tutText').innerHTML = s.text;
    this.$('tut').classList.remove('pop'); void this.$('tut').offsetWidth; this.$('tut').classList.add('pop');
  }
  update(dt) {
    if (!this.active) return;
    const g = this.g; if (g.state !== 'running' && g.state !== 'finished') return;
    this.t += dt;
    if (STEPS[this.i].done(g, this.t)) {
      g.haptic(12); g.audio.tone(990, 0.08, { type: 'triangle', vol: 0.08 });
      if (++this.i >= STEPS.length) { this.end(true); return; }
      this.t = 0; this._show();
    }
  }
  end(done) {
    this.active = false; this.$('tut').classList.add('hidden'); Store.set('apex.tutorialDone', true);
    if (done) this.g._msg('Tutorial complete! Beat the robot\u2019s Author time for every medal.', 3.5);
  }
}

/* ===================== Menus ===================== */
const KIND_TABS = [['builtin', 'Built-in'], ['daily', 'Daily'], ['mine', 'My tracks'], ['gen', 'Generated'], ['imp', 'Imported']];
const kindOf = t => t.id.startsWith('camp-') ? 'camp' : t.id.startsWith('daily-') ? 'daily' : t.id.startsWith('edit-') ? 'mine' : t.id.startsWith('gen-') ? 'gen' : BUILTIN_TRACKS.some(b => b.id === t.id) ? 'builtin' : 'imp';

export class Menus {
  constructor(game) {
    this.g = game; this.$ = id => document.getElementById(id); this.tab = 'builtin';
    const $ = this.$, on = (id, f) => $(id).addEventListener('click', e => { e.stopPropagation(); game.audio.init(); f(e); });
    document.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', e => { e.stopPropagation(); this.show(b.dataset.go); }));
    on('mnPlay', () => this.play(game.trackId));
    on('mnDaily', () => this.playDaily());
    on('mnTutorial', () => this.startTutorial());
    on('mnFirstGo', () => this.startTutorial());
    on('mnFirstSkip', () => { Store.set('apex.tutorialDone', true); $('mnFirst').classList.add('hidden'); });
    on('mnSettings', () => game.openSettings());
    on('mnGen', () => game.openGenerator());
    on('mnExit', () => this.exitToTitle());
    on('pzResume', () => game.resume());
    on('pzRestart', () => { this.closePause(); game.restart(false); });
    on('pzRespawn', () => { game.resume(); game.respawn(); });
    on('pzSettings', () => game.openSettings());
    on('pzMenu', () => { this.closePause(); this.showHome(); });
    on('ftMenu', () => this.showHome());
    $('trTabs').innerHTML = KIND_TABS.map(([k, l]) => `<button data-t="${k}">${l}</button>`).join('');
    $('trTabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { this.tab = b.dataset.t; this.renderTracks(); } });
    $('trCards').addEventListener('click', e => this._cardClick(e));
    $('cpgTiers').addEventListener('click', e => { const t = e.target.closest('.cpg-t'); if (!t || t.classList.contains('locked')) return; e.stopPropagation(); game.audio.init(); this.play(t.dataset.id); });
    on('ftNext', () => { const n = this.nextCampaign(game.entry); if (n) { game.el.finish.classList.add('hidden'); this.play(n.id); } });
  }
  /* ----- navigation ----- */
  visible() { return !this.$('menu').classList.contains('hidden'); }
  show(pane) {
    const $ = this.$; $('menu').classList.remove('hidden'); document.body.classList.add('inmenu');
    $('menu').querySelectorAll('.pane').forEach(p => p.classList.toggle('hidden', p.dataset.p !== pane));
    if (pane === 'tracks') this.renderTracks();
    if (pane === 'records') this.renderRecords();
    if (pane === 'campaign') this.renderCampaign();
    if (pane === 'home') this.renderHome();
    this.pane = pane;
  }
  showHome() {
    const g = this.g;
    g.tutorial.active && g.tutorial.end(false);
    if (g.editor.active) g.editor.close(false);
    g.state = 'menu'; g.el.finish.classList.add('hidden'); g.$('replayBar').classList.add('hidden'); g._msg(''); g._count('');
    g.$('drawer').classList.remove('open');
    g.music.play('menu');
    this.show('home');
  }
  hide() { this.$('menu').classList.add('hidden'); document.body.classList.remove('inmenu'); }
  exitToTitle() {
    const g = this.g; this.hide(); g.state = 'intro';
    document.body.classList.add('onsplash'); g.$('splash').classList.remove('out');
    g.music.play('menu');
  }
  play(id, countdown = true) { this.hide(); const g = this.g; if (id && g.findTrack(id)) g.loadTrack(id, countdown); else g.loadTrack('stadium-loop', countdown); }
  playDaily() { const id = this.g.ensureDaily(); this.play(id); }
  startTutorial() { this.hide(); this.$('mnFirst').classList.add('hidden'); this.g.loadTrack('tutorial', true); this.g.tutorial.start(); }
  renderHome() {
    const g = this.g, $ = this.$, d = dailyInfo(), hist = Store.get('apex.daily', {});
    const cur = g.findTrack(g.trackId);
    $('mnPlayTrack').textContent = cur ? cur.def.name : 'Stadium Loop';
    const best = hist[d.key];
    $('mnDailyInfo').innerHTML = `${d.label} · ${GEN_DIFFICULTIES[d.diff].label} ${THEMES[d.theme].label} ${d.type === 'circuit' ? 'circuit' : 'sprint'}` +
      (best ? ` · <b>${fmtTime(best.time)}</b>` : '') + (this.streak() > 1 ? ` · 🔥 ${this.streak()} days` : '');
    $('mnFirst').classList.toggle('hidden', !!Store.get('apex.tutorialDone', false));
    const cs = this.campaignState(), open = cs.tiers.filter(t => t.open).length;
    $('mnCampInfo').textContent = `${cs.medals}/${CAMPAIGN.length} medals · ${TIERS[open - 1].name} open`;
  }
  streak() {
    const hist = Store.get('apex.daily', {}); let n = 0; const d = new Date();
    if (!hist[dailyInfo(d).key]) d.setDate(d.getDate() - 1);
    while (hist[dailyInfo(d).key]) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }
  /* ----- pause ----- */
  openPause() {
    const g = this.g, $ = this.$;
    $('pause').classList.remove('hidden'); document.body.classList.add('paused');
    $('pzInfo').textContent = g.track.def.name + (g.track.closed ? ` · ${g.laps} lap${g.laps > 1 ? 's' : ''}` : '');
    $('pzRespawn').classList.toggle('hidden', !(g.prevState === 'running' && g.lastCp));
  }
  closePause() { this.$('pause').classList.add('hidden'); document.body.classList.remove('paused'); }
  pauseOpen() { return !this.$('pause').classList.contains('hidden'); }
  /* ----- tracks browser ----- */
  entries() { return [...BUILTIN_TRACKS, ...CAMPAIGN, ...this.g.customTracks]; }
  _pbFor(t) {
    const def = t.def, closed = isClosedDef(def);
    const laps = closed ? Store.get('apex.laps.' + t.id, def.laps || 3) : 1;
    const pb = Store.get('apex.pb.' + t.id + (closed ? '.L' + laps : ''), null);
    const author = this._author(t, laps, closed);
    return { closed, laps, pb: pb && pb.time > 0 ? pb.time : null, medal: pb && author ? medalFor(pb.time, medalTimes(author)) : null, author };
  }
  _author(t, laps, closed) {
    if (t.author && !closed) return t.author;
    const v = Store.get(`apex.author.${t.id}.${AUTOPILOT_VERSION}.L${laps}.${hashStr(JSON.stringify(t.def.blocks))}`, null);
    return v > 0 ? v : null;
  }
  renderTracks() {
    const $ = this.$, list = this.entries().filter(t => kindOf(t) === this.tab);
    $('trTabs').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.t === this.tab));
    const extra = this.tab === 'gen' ? `<button class="tcard add" data-act="gen"><b>＋</b><span>Generate a track</span></button>`
      : this.tab === 'mine' ? `<button class="tcard add" data-act="new"><b>＋</b><span>Build a new track</span></button>`
      : this.tab === 'daily' ? `<button class="tcard add" data-act="daily"><b>▶</b><span>Today\u2019s challenge</span></button>` : '';
    $('trCards').innerHTML = extra + list.slice().reverse().map(t => {
      const i = this._pbFor(t), th = t.def.theme || 'stadium', canDel = kindOf(t) !== 'builtin';
      return `<div class="tcard th-${th}${t.id === this.g.trackId ? ' cur' : ''}" data-id="${t.id}">
        <div class="tc-top"><span class="tc-theme">${THEMES[th].label}</span><span>${i.closed ? `circuit · ${i.laps}L` : 'sprint'}</span></div>
        <b class="tc-name">${t.def.name.replace(/</g, '&lt;')}</b>
        <div class="tc-pb">${i.pb ? `PB ${fmtTime(i.pb)}` : 'No time yet'} ${i.medal ? `<i class="dot m-${i.medal}"></i>` : ''}</div>
        <div class="tc-act"><button data-act="edit" title="Edit">✎</button><button data-act="share" title="Share">⤴</button>${canDel ? '<button data-act="del" title="Delete">🗑</button>' : ''}</div>
      </div>`;
    }).join('') + (list.length || extra ? '' : '<p class="note">Nothing here yet.</p>');
  }
  _cardClick(e) {
    const g = this.g, act = e.target.closest('[data-act]'), card = e.target.closest('.tcard');
    if (!card) return; e.stopPropagation(); g.audio.init();
    const id = card.dataset.id, a = act && act.dataset.act;
    if (a === 'gen') { g.openGenerator(); return; }
    if (a === 'new') { this.hide(); g.editor.open(null, null); return; }
    if (a === 'daily') { this.playDaily(); return; }
    const t = g.findTrack(id); if (!t) return;
    if (a === 'edit') { this.hide(); g.loadTrack(id, false); g.editCurrent(); return; }
    if (a === 'share') { g.shareTrack(t.def); return; }
    if (a === 'del') {
      if (act.dataset.armed) {
        g.customTracks = g.customTracks.filter(x => x.id !== id); g._capCustom(); Store.set('apex.custom', g.customTracks);
        if (g.trackId === id) g.trackId = 'stadium-loop';
        this.renderTracks(); return;
      }
      act.dataset.armed = '1'; act.textContent = 'Delete?'; act.classList.add('armed'); setTimeout(() => { if (act.isConnected) { delete act.dataset.armed; act.textContent = '🗑'; act.classList.remove('armed'); } }, 2500);
      return;
    }
    this.play(id);
  }
  /* ----- campaign ----- */
  campaignState() {
    const tiers = TIERS.map(() => ({ open: false, medals: 0, golds: 0 })); let medals = 0;
    const info = CAMPAIGN.map(t => { const i = this._pbFor(t); const s = tiers[t.campaign.tier]; if (i.medal) { s.medals++; medals++; if (i.medal === 'gold' || i.medal === 'author') s.golds++; } return i; });
    tiers.forEach((s, k) => { s.open = k === 0 || (tiers[k - 1].open && tiers[k - 1].medals >= UNLOCK_NEED); });
    return { tiers, info, medals };
  }
  nextCampaign(entry) {
    if (!entry || !entry.campaign) return null;
    const n = CAMPAIGN[entry.campaign.n]; if (!n) return null;
    return this.campaignState().tiers[n.campaign.tier].open ? n : null;
  }
  // finish screen: offer the next campaign track, and say when a tier opened
  finishCampaign(entry, medal) {
    const btn = this.$('ftNext'); btn.classList.add('hidden');
    if (!entry || !entry.campaign) return;
    const next = this.nextCampaign(entry);
    btn.classList.toggle('hidden', !next);
    const cs = this.campaignState(), key = 'apex.tiersOpen', was = Store.get(key, 1), now = cs.tiers.filter(t => t.open).length;
    if (now > was) { Store.set(key, now); this.g._msg(`${TIERS[now - 1].name.toUpperCase()} TIER UNLOCKED`, 2.6); }
  }
  renderCampaign() {
    const $ = this.$, cs = this.campaignState();
    $('cpgSum').textContent = `${cs.medals}/${CAMPAIGN.length} medals · ${cs.tiers.reduce((a, t) => a + t.golds, 0)} gold or better`;
    $('cpgTiers').innerHTML = TIERS.map((T, k) => {
      const s = cs.tiers[k], need = k ? Math.max(0, UNLOCK_NEED - cs.tiers[k - 1].medals) : 0;
      const tiles = CAMPAIGN.filter(t => t.campaign.tier === k).map(t => {
        const i = cs.info[t.campaign.n - 1];
        return `<button class="cpg-t${s.open ? '' : ' locked'}${t.id === this.g.trackId ? ' cur' : ''}" data-id="${t.id}" style="--tc:${T.col}"><i class="k"></i>
          <span class="n">${String(t.campaign.n).padStart(2, '0')}</span><span class="nm">${t.def.name}</span>
          <span class="pb">${i.pb ? fmtTime(i.pb) : i.closed ? i.laps + ' laps' : 'sprint'}</span>${i.medal ? `<i class="dot m-${i.medal}"></i>` : ''}</button>`;
      }).join('');
      const sub = s.open ? `${s.medals}/5 medals` : `🔒 ${need} more ${TIERS[k - 1].name}`;
      return `<div class="cpg-tier"><div class="cpg-lab" style="--tc:${T.col}"><b>${T.name}</b><small>${sub}</small></div>${tiles}</div>`;
    }).join('');
  }
  /* ----- records and medals ----- */
  renderRecords() {
    const $ = this.$, counts = { author: 0, gold: 0, silver: 0, bronze: 0 }, rows = [];
    let earned = 0, possible = 0;
    for (const t of this.entries()) {
      const i = this._pbFor(t); possible += 4;
      if (i.medal) { counts[i.medal]++; earned += { bronze: 1, silver: 2, gold: 3, author: 4 }[i.medal]; }
      if (i.pb) rows.push({ t, i });
    }
    const pct = possible ? Math.round(earned / possible * 100) : 0;
    $('recSummary').innerHTML = `<div class="rec-medals">${['author', 'gold', 'silver', 'bronze'].map(m => `<div><i class="dot m-${m}"></i><b>${counts[m]}</b><span>${m}</span></div>`).join('')}</div>
      <div class="rec-bar"><i style="width:${pct}%"></i></div><div class="note">Medal progress ${pct}% · ${rows.length} of ${this.entries().length} tracks with a time · daily streak ${this.streak()}</div>`;
    $('recList').innerHTML = rows.length ? rows.sort((a, b) => a.t.def.name.localeCompare(b.t.def.name)).map(({ t, i }) => `<div class="rec-row" data-id="${t.id}">
      <span class="rec-name">${t.def.name.replace(/</g, '&lt;')}</span><span class="rec-meta">${i.closed ? i.laps + ' laps' : 'sprint'}</span>
      <span class="rec-time">${fmtTime(i.pb)}</span><span>${i.medal ? `<i class="dot m-${i.medal}"></i>` : '<i class="dot none"></i>'}</span>
      <span class="rec-next">${i.author ? `author ${fmtTime(i.author)}` : 'medals after a run'}</span></div>`).join('')
      : '<p class="note">Finish any track to start your collection.</p>';
    $('recList').onclick = e => { const r = e.target.closest('.rec-row'); if (r) this.play(r.dataset.id); };
  }
}
