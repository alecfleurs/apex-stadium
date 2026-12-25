import { Store, fmtTime, hashStr } from './constants.js';
import { BUILTIN_TRACKS, CAMPAIGN, TIERS, SEASONS, UNLOCK_NEED } from './tracks.js';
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
const kindOf = t => t.id.startsWith('camp-') || t.id.startsWith('s2-') ? 'camp' : t.id.startsWith('daily-') ? 'daily' : t.id.startsWith('edit-') ? 'mine' : t.id.startsWith('gen-') ? 'gen' : BUILTIN_TRACKS.some(b => b.id === t.id) ? 'builtin' : 'imp';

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
    $('cpgTiers').addEventListener('click', e => {
      const r = e.target.closest('.cpg-run'); if (r) { e.stopPropagation(); game.audio.init(); this.startTierRun(this.season, +r.dataset.run); return; }
      const t = e.target.closest('.cpg-t'); if (!t || t.classList.contains('locked')) return; e.stopPropagation(); game.audio.init(); this.run = null; this.play(t.dataset.id);
    });
    $('cpgSeasons').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; e.stopPropagation(); Store.set('apex.cpgSeason', +b.dataset.s); this.renderCampaign(); });
    on('ftNext', () => this.ftNext());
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
    this.run = null;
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
    $('mnCampInfo').textContent = `${this.allMedals()}/${CAMPAIGN.length} medals · ${SEASONS.length} seasons`;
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
  get season() { return Store.get('apex.cpgSeason', 1); }
  allMedals() { return CAMPAIGN.reduce((a, t) => a + (this._pbFor(t).medal ? 1 : 0), 0); }
  campaignState(season = this.season) {
    const list = CAMPAIGN.filter(t => t.campaign.season === season);
    const tiers = TIERS.map(() => ({ open: false, medals: 0, golds: 0 })); let medals = 0;
    const info = list.map(t => { const i = this._pbFor(t); const s = tiers[t.campaign.tier]; if (i.medal) { s.medals++; medals++; if (i.medal === 'gold' || i.medal === 'author') s.golds++; } return i; });
    tiers.forEach((s, k) => { s.open = k === 0 || (tiers[k - 1].open && tiers[k - 1].medals >= UNLOCK_NEED); });
    return { tiers, info, medals, list };
  }
  nextCampaign(entry) {
    if (!entry || !entry.campaign) return null;
    const { season, n } = entry.campaign, nx = CAMPAIGN.find(t => t.campaign.season === season && t.campaign.n === n + 1);
    if (!nx) return null;
    return this.campaignState(season).tiers[nx.campaign.tier].open ? nx : null;
  }
  /* Tier run: the five tracks of a tier back to back. Retries are free, the last finish on each track counts;
     the total is kept as a record, and finishing all five with medals earns the lowest of those medals. */
  startTierRun(season, tier) {
    const ids = CAMPAIGN.filter(t => t.campaign.season === season && t.campaign.tier === tier).map(t => t.id);
    this.run = { season, tier, ids, i: 0, times: [], medals: [] };
    this.play(ids[0]); this._runMsg();
  }
  _runMsg() { const r = this.run; if (r) this.g._msg(`TIER RUN ${r.i + 1}/5` + (r.i ? ` · total ${fmtTime(r.times.slice(0, r.i).reduce((a, b) => a + b, 0))}` : ''), 2.2); }
  _runKey(r) { return `apex.tierrun.${r.season}.${r.tier}`; }
  // finish screen: offer the next campaign track, advance a tier run, and say when a tier opened
  finishCampaign(entry, medal) {
    const $ = this.$, btn = $('ftNext'); btn.classList.add('hidden'); btn.textContent = 'Next track ›';
    if (!entry || !entry.campaign) return;
    const r = this.run;
    if (r && entry.id === r.ids[r.i]) {
      r.times[r.i] = this.g.finalTime; r.medals[r.i] = medal || null;
      const total = r.times.reduce((a, b) => a + b, 0);
      if (r.i < 4) { btn.textContent = `Run: next ${r.i + 2}/5 ›`; btn.classList.remove('hidden'); $('ftLaps').innerHTML = `<span>Tier run · ${r.i + 1}/5 · total ${fmtTime(total)}</span>`; }
      else {
        const order = ['bronze', 'silver', 'gold', 'author'], worst = r.medals.every(Boolean) ? r.medals.reduce((a, b) => order.indexOf(b) < order.indexOf(a) ? b : a) : null;
        const old = Store.get(this._runKey(r), null), best = !old || total < old.time;
        if (best) Store.set(this._runKey(r), { time: total, medal: worst });
        $('ftLaps').innerHTML = `<span class="best">Tier run complete · ${fmtTime(total)}${best ? ' · new best' : ''}${worst ? ` · ${worst.toUpperCase()} RUN` : ''}</span>`;
        this.g._msg(best ? 'TIER RUN RECORD' : 'TIER RUN COMPLETE', 2.4); this.run = null;
      }
      return;
    }
    const next = this.nextCampaign(entry);
    btn.classList.toggle('hidden', !next);
    const season = entry.campaign.season, cs = this.campaignState(season), key = 'apex.tiersOpen' + (season > 1 ? '.' + season : ''), was = Store.get(key, 1), now = cs.tiers.filter(t => t.open).length;
    if (now > was) { Store.set(key, now); this.g._msg(`${SEASONS[season - 1].tiers[now - 1].toUpperCase()} TIER UNLOCKED`, 2.6); }
  }
  ftNext() {
    const r = this.run, g = this.g;
    if (r && g.entry && g.entry.id === r.ids[r.i]) { r.i++; g.el.finish.classList.add('hidden'); this.play(r.ids[r.i]); this._runMsg(); return; }
    const n = this.nextCampaign(g.entry); if (n) { g.el.finish.classList.add('hidden'); this.play(n.id); }
  }
  renderCampaign() {
    const $ = this.$, season = this.season, S = SEASONS[season - 1], cs = this.campaignState(season);
    $('cpgSeasons').innerHTML = SEASONS.map(x => `<button type="button" data-s="${x.id}" class="${x.id === season ? 'on' : ''}">${x.name}</button>`).join('');
    $('cpgSum').textContent = `${cs.medals}/25 medals · ${cs.tiers.reduce((a, t) => a + t.golds, 0)} gold or better`;
    $('cpgTiers').innerHTML = TIERS.map((T, k) => {
      const s = cs.tiers[k], need = k ? Math.max(0, UNLOCK_NEED - cs.tiers[k - 1].medals) : 0;
      const tiles = cs.list.filter(t => t.campaign.tier === k).map(t => {
        const i = cs.info[t.campaign.n - 1];
        return `<button class="cpg-t${s.open ? '' : ' locked'}${t.id === this.g.trackId ? ' cur' : ''}" data-id="${t.id}" style="--tc:${T.col}"><i class="k"></i>
          <span class="n">${String(t.campaign.n).padStart(2, '0')}</span><span class="nm">${t.def.name}</span>
          <span class="pb">${i.pb ? fmtTime(i.pb) : i.closed ? i.laps + ' laps' : 'sprint'}</span>${i.medal ? `<i class="dot m-${i.medal}"></i>` : ''}</button>`;
      }).join('');
      const runRec = Store.get(`apex.tierrun.${season}.${k}`, null);
      const sub = s.open ? `${s.medals}/5 medals` : `🔒 ${need} more ${S.tiers[k - 1]}`;
      const run = s.open ? `<button type="button" class="cpg-run" data-run="${k}" title="Drive all five back to back">▶ Run${runRec ? ' ' + fmtTime(runRec.time).replace(/^00:/, '') : ''}${runRec && runRec.medal ? ` <i class="dot m-${runRec.medal}"></i>` : ''}</button>` : '';
      return `<div class="cpg-tier"><div class="cpg-lab" style="--tc:${T.col}"><b>${S.tiers[k]}</b><small>${sub}</small>${run}</div>${tiles}</div>`;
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
