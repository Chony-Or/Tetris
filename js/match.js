/**
 * match.js
 * =====================================================================
 * Match-level state: modes, countdown, main loop, win conditions, best-of
 * series, and the pause / results overlays.
 *
 * Modes:
 *   battle - last player standing (1 player = endless marathon)
 *   teams  - 2v2, last team standing
 *   sprint - solo, clear 40 lines as fast as possible
 *   ultra  - solo, highest score in 2 minutes
 * =====================================================================
 */
"use strict";

const SPRINT_LINES = 40;
const ULTRA_MS = 120000;
const TEAM_NAMES = { A: 'TEAM A', B: 'TEAM B' };

const MatchManager = {
  state: 'waiting', // 'waiting' | 'countdown' | 'playing' | 'paused' | 'finished'
  countdownVal: 3,
  countdownTime: 0,
  countdownHeld: false, // true while a menu is open over the countdown
  matchStartTime: 0,
  elapsed: 0,
  playerCount: 2,
  players: [],
  assignments: [],
  eliminationOrder: [],
  itemsEnabled: false,

  mode: 'battle',
  rounds: 1,            // best of 1 / 3 / 5
  demo: false,          // bots playing behind the menus
  series: { round: 1, wins: {}, over: false },
  _timers: [],

  speed: 'shared',      // 'shared' (leader sets it) or 'own'
  suddenDeath: true,
  sdStage: 0,
  nextRiseAt: 0,

  // Shared gravity: driven by whoever has cleared the most lines.
  sharedLevel: 1,
  linesPerLevel: 10,

  init() {
    this.lastTime = performance.now();
    this.loadGameplaySettings();
    requestAnimationFrame(this.loop.bind(this));
  },

  loadGameplaySettings() {
    const s = Store.load('tetrisai.gameplaySettings', {});
    if (Number.isFinite(s.linesPerLevel)) this.linesPerLevel = this._clampLinesPerLevel(s.linesPerLevel);
  },
  _clampLinesPerLevel(n) { return Math.max(1, Math.min(30, Math.round(n))); },
  setLinesPerLevel(n) {
    this.linesPerLevel = this._clampLinesPerLevel(n);
    Store.save('tetrisai.gameplaySettings', { linesPerLevel: this.linesPerLevel });
    this._updateSharedLevel();
  },

  _updateSharedLevel() {
    if (this.speed === 'own' && this.mode !== 'sprint') {
      this.players.forEach(p => {
        const level = 1 + Math.floor(p.lines / this.linesPerLevel);
        if (level > p.level && this.state === 'playing') Effects.floatText(p.id, `LEVEL ${level}`, '255,210,95');
        p.level = level; p.gravityInterval = gravityForLevel(level);
      });
      return;
    }
    const maxLines = this.players.reduce((m, p) => Math.max(m, p.lines), 0);
    // Sprint is a speed run: gravity stays put.
    const level = this.mode === 'sprint' ? 1 : 1 + Math.floor(maxLines / this.linesPerLevel);
    if (level !== this.sharedLevel) {
      const up = level > this.sharedLevel;
      this.sharedLevel = level;
      if (up && this.state === 'playing') this._onSharedLevelUp(level);
    }
    const interval = gravityForLevel(level);
    this.players.forEach(p => { p.level = level; p.gravityInterval = interval; });
  },

  _onSharedLevelUp(level) {
    const isOverdrive = level % 5 === 0;
    const color = isOverdrive ? '255,84,112' : '255,210,95';
    Effects.showDramaBanner(isOverdrive ? `OVERDRIVE! LV ${level}` : `LEVEL ${level}!`,
      { color, duration: isOverdrive ? 1500 : 1100, big: isOverdrive });
    Effects.flashScreen(color, isOverdrive ? 0.22 : 0.12);
    if (isOverdrive) Effects.camShake();
    AudioManager.levelUp(isOverdrive);
    this.players.forEach(p => {
      if (p.alive) vibrationManager.rumblePlayer(p.id, isOverdrive ? RUMBLE_PROFILES.ATTACK.TETRIS : RUMBLE_PROFILES.CONTROLLER_ASSIGNED);
    });
  },

  _label(assignment, id, team) {
    let label = assignment.type === 'bot'
      ? `P${id} · BOT ${DIFFICULTY_PROFILES[assignment.difficulty].label.toUpperCase()}`
      : `PLAYER ${id}`;
    if (this.mode === 'teams') label += ` · ${TEAM_NAMES[team]}`;
    return label;
  },

  /**
   * Called with the confirmed roster.
   * options: { mode, rounds, teams:['A','B',...], items, speed, suddenDeath }
   */
  setupPlayers(n, assignments, options) {
    const opts = Object.assign({ mode: 'battle', rounds: 1, teams: null, items: false, speed: 'shared', suddenDeath: true }, options);
    this._clearTimers();
    this._setDemo(false);
    this.state = 'waiting';
    this.playerCount = n;
    this.assignments = assignments;
    this.mode = opts.mode;
    this.speed = n > 1 ? opts.speed : 'shared';
    this.suddenDeath = !!opts.suddenDeath;
    this.sdStage = 0;
    this.rounds = n > 1 ? opts.rounds : 1;
    this.itemsEnabled = !!opts.items && opts.mode !== 'sprint' && opts.mode !== 'ultra';
    this.series = { round: 1, wins: {}, over: false };
    this.eliminationOrder = [];
    this.sharedLevel = 1;
    this.elapsed = 0;

    const teamOf = i => this.mode === 'teams' ? opts.teams[i] : i + 1;
    const { refs, cell } = buildArena(n, assignments.map((a, i) => this._label(a, i + 1, teamOf(i))));
    this.players = [];
    vibrationManager.clearAssignments();
    assignments.slice(0, n).forEach((assignment, i) => {
      const p = new Player(i + 1, refs[i], assignment, cell);
      p.team = teamOf(i);
      this.players.push(p);
      if (assignment.type === 'gamepad') vibrationManager.assignController(p.id, assignment.gamepadIndex);
      if (assignment.type === 'bot') AIController.resetPlayer(p.id);
    });
    updateControllerStatusUI();
    ItemsSystem.init(this.players, this.itemsEnabled);
    GamepadSystem.sync(this.players);
    updateTimerDisplay(this.mode === 'ultra' ? ULTRA_MS : 0);
    this._renderPips();
  },

  _setDemo(on) {
    this.demo = on;
    AudioManager.sfxMuted = on;
    Effects.enabled = !on;
  },

  /** Four bots play silently behind the start screen. They never score records or attack. */
  startDemo() {
    this.setupPlayers(4, ['normal', 'hard', 'normal', 'hard'].map(difficulty => ({ type: 'bot', difficulty, label: 'BOT' })));
    this._setDemo(true);
    document.getElementById('matchState').textContent = 'WAITING';
  },

  _tickDemo(dt) {
    GameClock.advance(dt);
    AIController.update(dt, this.players);
    this.players.forEach(p => {
      updatePlayerPhysics(p, dt);
      p.pendingAttackOut = 0;
      // Start over before the stack gets ugly.
      if (!p.alive || p.grid[HIDDEN + 6].some(c => c)) { p.reset(); AIController.resetPlayer(p.id); }
    });
  },

  winsNeeded() { return Math.floor(this.rounds / 2) + 1; },

  _renderPips() {
    if (this.playerCount === 2) {
      const [a, b] = this.players;
      setText('vsSeries', this.rounds > 1 ? `${this.series.wins[a.team] || 0} : ${this.series.wins[b.team] || 0}` : 'VS');
      setText('vsGoal', this.rounds > 1 ? `FIRST TO ${this.winsNeeded()}` : '');
    }
    this.players.forEach(p => {
      const el = document.getElementById('pips' + p.id);
      if (!el) return;
      const won = this.series.wins[p.team] || 0;
      el.textContent = this.rounds > 1 ? ' ' + '●'.repeat(won) + '○'.repeat(Math.max(0, this.winsNeeded() - won)) : '';
    });
  },

  _later(fn, ms) { this._timers.push(setTimeout(fn, ms)); },
  _clearTimers() { this._timers.forEach(clearTimeout); this._timers = []; },

  _hideCenter() {
    document.getElementById('centerMsgOverlay').classList.add('hidden');
    document.getElementById('centerMsgZone').replaceChildren();
  },

  changePlayers() {
    this._clearTimers();
    document.getElementById('resultsOverlay').classList.add('hidden');
    FocusNav.reset();
    this.state = 'waiting';
    ControllerSetup.show();
  },

  _modeName() {
    return { sprint: '40-LINE SPRINT', ultra: 'SCORE ATTACK', teams: 'TEAM BATTLE' }[this.mode]
      || (this.playerCount === 1 ? 'MARATHON' : 'BATTLE');
  },
  _stateText() {
    return this.rounds > 1 ? `ROUND ${this.series.round} · BEST OF ${this.rounds}` : this._modeName();
  },

  /* ===================== COUNTDOWN ===================== */
  // Driven by the main loop (not timers), so it can be held by a menu.
  startCountdown() {
    this.state = 'countdown';
    this.sdStage = 0;
    this.countdownVal = 3;
    this.countdownTime = 0;
    this.countdownHeld = false;
    document.getElementById('matchState').textContent = 'GET READY';
    document.getElementById('centerMsgOverlay').classList.remove('hidden');
    this._showCountdown(3);
    AudioManager.countdown();
    Effects.clearWinnerSpotlight(); Effects.countdownPulse(); Effects.camShake();
  },

  _showCountdown(val) {
    document.getElementById('centerMsgZone').innerHTML = `<div class="countdown-num">${val}</div>`;
  },

  _updateCountdown(dt) {
    if (this.countdownHeld) return;
    this.countdownTime += dt;
    if (this.countdownVal > 0) {
      if (this.countdownTime < 800) return;
      this.countdownTime = 0;
      this.countdownVal--;
      if (this.countdownVal > 0) {
        this._showCountdown(this.countdownVal); AudioManager.countdown(); Effects.countdownPulse();
      } else {
        this._showCountdown('GO'); AudioManager.go(); Effects.goFlash();
      }
    } else if (this.countdownTime >= 500) this.beginPlay();
  },

  beginPlay() {
    this.state = 'playing';
    document.getElementById('matchState').textContent = this._stateText();
    this._hideCenter();
    this.matchStartTime = GameClock.now();
    this.elapsed = 0;
    document.getElementById('hintBar').classList.remove('show');
    this.players.forEach(p => {
      p.reset();
      vibrationManager.rumblePlayer(p.id, RUMBLE_PROFILES.GAME_START);
      if (p.assignment.type === 'bot') AIController.resetPlayer(p.id);
    });
    Effects.clearAll();
    ItemsSystem.resetMatch(this.players);
    GamepadSystem.sync(this.players);
    this._updateSharedLevel();
    AudioManager.playMusic('gameplay');
  },

  /* ===================== PAUSE ===================== */
  pause() {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    document.getElementById('matchState').textContent = 'PAUSED';
    ItemsSystem.onPause(this.players);
    this.showPauseMenu();
    this.players.forEach(p => vibrationManager.rumblePlayer(p.id, RUMBLE_PROFILES.PAUSE));
    AudioManager.pauseSound();
  },

  /* ===================== TARGETING / SUDDEN DEATH ===================== */
  opponentsOf(p) { return this.players.filter(t => t.alive && t.team !== p.team); },

  cycleTarget(p) {
    if (this.state !== 'playing' || !p.alive || this.opponentsOf(p).length < 2) return;
    p.targetMode = TARGET_MODES[(TARGET_MODES.indexOf(p.targetMode) + 1) % TARGET_MODES.length];
    AudioManager.navMove();
    Effects.floatText(p.id, 'TARGET: ' + TARGET_LABELS[p.targetMode], '255,255,255');
  },

  attackScale() { return [1, 1.5, 2][this.sdStage]; },

  _updateSuddenDeath() {
    if (!this.suddenDeath || this.playerCount < 2) return;
    const stage = suddenDeathStage(this.elapsed);
    if (stage > this.sdStage) {
      this.sdStage = stage;
      this.nextRiseAt = this.elapsed + SUDDEN_DEATH.RISE_EVERY_MS;
      Effects.showDramaBanner(stage === 1 ? 'SUDDEN DEATH — ATTACKS x1.5' : 'ATTACKS x2 — THE FLOOR IS RISING',
        { color: '255,45,85', big: true, duration: 2200 });
      Effects.flashScreen('255,45,85', 0.2);
      AudioManager.suddenDeath();
    }
    if (this.sdStage === 2 && this.elapsed >= this.nextRiseAt) {
      this.nextRiseAt += SUDDEN_DEATH.RISE_EVERY_MS;
      this.players.forEach(p => { if (p.alive) p.receiveGarbage(1, null); });
      AudioManager.garbageWarn();
    }
  },

  /** True when the pause menu itself (not one of its sub-screens) is in front. */
  isPauseMenuOpen() {
    return this.state === 'paused' && FocusNav.container === document.getElementById('centerMsgOverlay');
  },

  togglePause() {
    if (this.state === 'playing') this.pause();
    else if (this.isPauseMenuOpen()) this.resumeFromPause();
  },

  showPauseMenu() {
    const overlay = document.getElementById('centerMsgOverlay');
    overlay.classList.remove('hidden');
    document.getElementById('centerMsgZone').innerHTML = `
      <div class="winner-card">
        <div class="winner-title">GAME PAUSED</div>
        <button class="btn primary" id="pmResumeBtn">Resume</button>
        <button class="btn" id="pmRestartBtn">Restart</button>
        <button class="btn" id="pmSettingsBtn">Settings</button>
        <button class="btn" id="pmControlsBtn">Controls</button>
        <button class="btn" id="pmManualBtn">Game Manual</button>
        <button class="btn" id="pmMenuBtn">Exit to Main Menu</button>
      </div>`;
    const on = (id, fn) => document.getElementById(id).addEventListener('click', fn);
    const openSub = (menu) => {
      overlay.classList.add('hidden');
      menu.open(() => this.showPauseMenu());
    };
    on('pmResumeBtn', () => this.resumeFromPause());
    on('pmRestartBtn', () => this.restart());
    on('pmSettingsBtn', () => openSub(SettingsMenu));
    on('pmControlsBtn', () => openSub(ControlsMenu));
    on('pmManualBtn', () => ManualGuide.open());
    on('pmMenuBtn', () => this.returnToMainMenu());
    FocusNav.reset();
    FocusNav.activate(overlay, () => this.resumeFromPause());
    document.getElementById('hintBar').classList.add('show');
  },

  resumeFromPause() {
    if (this.state !== 'paused') return;
    this.state = 'playing';
    document.getElementById('matchState').textContent = this._stateText();
    this._hideCenter();
    FocusNav.reset();
    document.getElementById('hintBar').classList.remove('show');
    GamepadSystem.sync(this.players);
    ItemsSystem.onResume(this.players);
    this.players.forEach(p => vibrationManager.rumblePlayer(p.id, RUMBLE_PROFILES.RESUME));
    AudioManager.resume(); AudioManager.resumeSound(); AudioManager.playMusic('gameplay');
  },

  returnToMainMenu() {
    this._clearTimers();
    this.state = 'waiting';
    this._hideCenter();
    document.getElementById('resultsOverlay').classList.add('hidden');
    document.getElementById('startOverlay').classList.remove('hidden');
    document.getElementById('matchState').textContent = 'WAITING';
    ItemsSystem.resetMatch(this.players);
    Effects.clearAll(); Effects.clearWinnerSpotlight();
    AudioManager.playMusic('menu');
    this.startDemo();
    FocusNav.reset();
    FocusNav.activate(document.getElementById('startOverlay'));
    document.getElementById('hintBar').classList.add('show');
  },

  /* ===================== END CONDITIONS ===================== */
  checkEndConditions() {
    const solo = this.players[0];
    if (this.mode === 'sprint') {
      if (solo.lines >= SPRINT_LINES) this.endSolo(true);
      else if (!solo.alive) this.endSolo(false);
      return;
    }
    if (this.mode === 'ultra') {
      if (this.elapsed >= ULTRA_MS || !solo.alive) this.endSolo(true);
      return;
    }
    if (this.playerCount === 1) {
      if (!solo.alive) this.endSolo(true);
      return;
    }
    this.players.forEach(p => { if (!p.alive && !p.eliminated) this.handleElimination(p); });
    const teamsAlive = new Set(this.players.filter(p => p.alive).map(p => p.team));
    if (teamsAlive.size <= 1) {
      // If the last players topped out on the same frame, the last one processed wins.
      const team = teamsAlive.size ? [...teamsAlive][0]
        : this.players.find(p => p.id === this.eliminationOrder[this.eliminationOrder.length - 1]).team;
      this.endRound(team);
    }
  },

  /** Fired once per player, the instant they top out in a versus match. */
  handleElimination(p) {
    p.eliminated = true;
    p.timeSurvivedMs = GameClock.now() - this.matchStartTime;
    p.placement = this.players.filter(x => x.alive || x.id === p.id).length;
    this.eliminationOrder.push(p.id);

    const frame = document.getElementById('frame' + p.id);
    if (frame) {
      frame.classList.add('eliminated');
      const tag = document.createElement('div');
      tag.className = 'eliminated-tag';
      tag.textContent = 'ELIMINATED';
      frame.appendChild(tag);
    }

    AudioManager.elimination();
    vibrationManager.rumblePlayer(p.id, RUMBLE_PROFILES.GAME_OVER);
    Effects.eliminate(p.id);

    // Credit the knock-out to whoever sent garbage in the last 15 seconds.
    const killer = GameClock.now() - p.lastAttackedAt < 15000 && this.players.find(x => x.id === p.lastAttackerId && x.team !== p.team);
    let credit = '';
    if (killer) {
      killer.kos++;
      credit = `P${killer.id} KNOCKED OUT P${p.id}`;
      Effects.floatText(killer.id, 'K.O. +1', '255,210,95', 1.5);
    }

    if (this.mode === 'teams') {
      if (credit) Effects.showDramaBanner(credit, { color: '255,210,95', duration: 1500 });
      return;
    }
    const alive = this.players.filter(x => x.alive);
    if (alive.length === 2) {
      alive.forEach(x => document.getElementById('frame' + x.id).classList.add('final-glow'));
      Effects.showDramaBanner((credit ? credit + ' — ' : '') + 'FINAL SHOWDOWN', { color: '255,210,95', big: true, duration: 2200 });
      AudioManager.finalShowdown();
    } else if (alive.length > 1) {
      Effects.showDramaBanner((credit ? credit + ' — ' : '') + `${alive.length} PLAYERS REMAIN`, { color: '107,214,255', duration: 1500 });
    }
  },

  endSolo(completed) {
    this.state = 'finished';
    document.getElementById('matchState').textContent = 'GAME OVER';
    const p = this.players[0];
    p.timeSurvivedMs = GameClock.now() - this.matchStartTime;
    p.placement = 1;

    let title = 'GAME OVER', record = false;
    const human = p.assignment.type !== 'bot';
    if (human) Records.recordRound([p]);
    if (this.mode === 'sprint') {
      title = completed ? `SPRINT CLEAR · ${formatTime(p.timeSurvivedMs, true)}` : `TOPPED OUT · ${p.lines}/${SPRINT_LINES} LINES`;
      if (completed && human) record = Records.recordSolo('sprint', Math.round(p.timeSurvivedMs));
    } else {
      if (this.mode === 'ultra') title = `SCORE ATTACK · ${p.score.toLocaleString()}`;
      if (human) record = Records.recordSolo(this.mode === 'ultra' ? 'ultra' : 'marathon', p.score);
    }

    vibrationManager.rumblePlayer(p.id, RUMBLE_PROFILES.GAME_OVER);
    if (completed && this.mode === 'sprint') { AudioManager.victory(); AudioManager.playMusic('victory'); }
    else { AudioManager.lose(); AudioManager.playMusic('gameover'); }
    this.showResults([p], { title, note: record ? '★ NEW RECORD ★' : '', winners: [p.id], again: 'Play Again' });
  },

  endRound(team) {
    this.state = 'finished';
    const winners = this.players.filter(p => p.team === team);
    winners.forEach(p => {
      if (p.alive) { p.placement = 1; p.timeSurvivedMs = GameClock.now() - this.matchStartTime; }
    });
    this.series.wins[team] = (this.series.wins[team] || 0) + 1;
    this.series.over = this.series.wins[team] >= this.winsNeeded();
    this._renderPips();

    const winnerIds = winners.map(p => p.id);
    const humans = this.players.filter(p => p.assignment.type !== 'bot');
    Records.recordRound(humans);
    if (this.series.over) Records.recordMatch(humans, winnerIds);

    const lead = winners[0];
    const name = this.mode === 'teams' ? TEAM_NAMES[team] : `PLAYER ${lead.id}`;
    const color = PLAYER_COLORS[lead.id - 1];

    AudioManager.victory();
    AudioManager.playMusic('victory');
    document.getElementById('matchState').textContent = this.series.over ? 'MATCH OVER' : 'ROUND OVER';
    this.players.forEach(p => vibrationManager.rumblePlayer(p.id, winnerIds.includes(p.id) ? RUMBLE_PROFILES.VICTORY : RUMBLE_PROFILES.GAME_OVER));
    document.querySelectorAll('.final-glow').forEach(el => el.classList.remove('final-glow'));
    if (this.series.over) winners.forEach(p => Effects.victory(document.getElementById('frame' + p.id)));
    Effects.showDramaBanner(`${name} WINS${this.series.over ? '' : ' THE ROUND'}`,
      { color: color.slice(1).match(/.{2}/g).map(h => parseInt(h, 16)).join(','), big: true, duration: 2000 });

    // Winners first, then everyone else with the most recent knock-out ranked highest.
    const knockedOut = this.eliminationOrder.slice().reverse().map(id => this.players.find(p => p.id === id));
    const ranking = [...winners, ...knockedOut.filter(p => p.team !== team)];

    let score = '';
    if (this.rounds > 1) {
      const sides = [...new Set(this.players.map(p => p.team))];
      score = sides.map(s => `${this.mode === 'teams' ? TEAM_NAMES[s] : 'P' + s} ${this.series.wins[s] || 0}`).join('  ·  ');
    }
    const title = this.rounds > 1
      ? `${name} WINS ${this.series.over ? 'THE MATCH' : 'ROUND ' + this.series.round}`
      : `${name} WINS`;
    this._later(() => this.showResults(ranking, {
      title, note: score, winners: winnerIds, again: this.series.over ? 'Rematch' : 'Next Round'
    }), 1800);
  },

  showResults(ranking, info) {
    this._hideCenter();
    const overlay = document.getElementById('resultsOverlay');
    document.getElementById('resultsTitle').textContent = info.title;
    document.getElementById('resultsNote').textContent = info.note;
    document.getElementById('resRematchBtn').textContent = info.again;
    // One award per category, only when someone actually earned it.
    const awards = {};
    if (ranking.length > 1) {
      [['Top Attacker', p => p.attacksSent, 1], ['Best Defender', p => p.linesBlocked, 1],
        ['Combo King', p => p.highestCombo, 2], ['KO King', p => p.kos, 1]].forEach(([title, value, minimum]) => {
        const best = Math.max(...ranking.map(value));
        if (best >= minimum) ranking.forEach(p => { if (value(p) === best) (awards[p.id] = awards[p.id] || []).push(title); });
      });
    }
    document.getElementById('resultsPanel').innerHTML = ranking.map((p, i) => {
      const color = PLAYER_COLORS[p.id - 1];
      const won = info.winners.includes(p.id);
      const badges = (awards[p.id] || []).map(a => `<span class="award">★ ${a}</span>`).join('');
      return `<div class="results-row ${won ? 'winner-row' : ''}">
        <div class="rr-rank" style="color:${color};">#${i + 1}</div>
        <div class="rr-name" style="color:${color};">${this._label(p.assignment, p.id, p.team)}</div>
        <div class="rr-stats">
          <span>Score ${p.score.toLocaleString()}</span>
          <span>Lines ${p.lines}</span>
          <span>Sent ${p.attacksSent}</span>
          <span>Blocked ${p.linesBlocked}</span>
          <span>KOs ${p.kos}</span>
          <span>Received ${p.garbageReceived}</span>
          <span>Best Combo ${p.highestCombo}</span>
          <span>Survived ${formatTime(p.timeSurvivedMs)}</span>
        </div>
        ${badges ? `<div class="rr-awards">${badges}</div>` : ''}
      </div>`;
    }).join('');
    overlay.classList.remove('hidden');
    FocusNav.reset();
    FocusNav.activate(overlay);
    document.getElementById('hintBar').classList.add('show');
  },

  /** Restart the current round, start the next one, or rematch once a series is decided. */
  restart() {
    this._clearTimers();
    if (this.series.over) this.series = { round: 1, wins: {}, over: false };
    else if (this.state === 'finished' && this.rounds > 1) this.series.round++;
    document.getElementById('resultsOverlay').classList.add('hidden');
    this._hideCenter();
    document.querySelectorAll('.final-glow').forEach(el => el.classList.remove('final-glow'));
    document.querySelectorAll('.eliminated-tag').forEach(el => el.remove());
    document.querySelectorAll('.board-frame.eliminated').forEach(el => el.classList.remove('eliminated'));
    this.eliminationOrder = [];
    this.sharedLevel = 1;
    this.elapsed = 0;
    this.players.forEach(p => {
      p.reset();
      if (p.assignment.type === 'bot') AIController.resetPlayer(p.id);
    });
    ItemsSystem.resetMatch(this.players);
    updateTimerDisplay(this.mode === 'ultra' ? ULTRA_MS : 0);
    this._renderPips();
    FocusNav.reset();
    document.getElementById('hintBar').classList.remove('show');
    this.startCountdown();
  },

  /* ===================== MAIN LOOP ===================== */
  loop(now) {
    const dt = Math.max(0, Math.min(now - this.lastTime, 100));
    this.lastTime = now;
    requestAnimationFrame(this.loop.bind(this));
    this.tick(dt);
  },

  tick(dt) {
    GamepadSystem.pollPause(this.players);
    if (this.state === 'countdown') this._updateCountdown(dt);
    if (this.demo && this.state === 'waiting') this._tickDemo(dt);

    // Physics, input, items and garbage only advance while playing, so Pause freezes everything.
    if (this.state === 'playing') {
      GameClock.advance(dt);
      this.elapsed = GameClock.now() - this.matchStartTime;
      updateTimerDisplay(this.mode === 'ultra' ? Math.max(0, ULTRA_MS - this.elapsed) : this.elapsed);
      InputSystem.update(dt, this.players);
      AIController.update(dt, this.players);
      this._updateSharedLevel();
      this._updateSuddenDeath();
      ItemsSystem.update(dt, this.players);
      this.players.forEach(p => updatePlayerPhysics(p, dt));
      if (this.playerCount > 1) handleGarbageTransfer(this.players);
      this.checkEndConditions();
    }

    let danger = false;
    this.players.forEach(p => {
      p.render();
      if (renderSidePanels(p, this.state === 'playing')) danger = true;
      if (this.playerCount === 2) setText('vsPoints' + p.id, p.score.toLocaleString());
      fadeEffects(p, dt);
    });
    updateGarbageBars(this.players);
    updateControllerStatusUI();

    if (this.state === 'playing') AudioManager.playMusic(danger ? 'danger' : 'gameplay');

    Effects.update(dt); Effects.render();
  }
};

function updateTimerDisplay(ms) { setText('matchTimer', formatTime(ms)); }

/**
 * Routes each player's pending attack. An attack first cancels the
 * attacker's own queued garbage; the rest goes to the opposing side,
 * round-robin when there are several rivals.
 */
function handleGarbageTransfer(players) {
  players.forEach(p => {
    let atk = p.pendingAttackOut;
    p.pendingAttackOut = 0;
    if (atk <= 0) return;
    atk = Math.round(atk * MatchManager.attackScale());
    const total = atk;
    atk = cancelGarbage(p.garbageQueue, atk);
    if (total > atk) {
      p.linesBlocked += total - atk;
      Effects.counter(p.id, total - atk);
      AudioManager.fromPlayer(p.id, () => AudioManager.counter());
    }
    if (atk <= 0) return;
    const target = pickTarget(p, MatchManager.opponentsOf(p));
    if (!target) return;
    const sent = target.receiveGarbage(atk, p.id);
    if (sent) announceIncomingGarbage(p, target, sent);
  });
}

/** Warning (colored after the attacker) fired the instant garbage is queued. */
function announceIncomingGarbage(source, target, amount) {
  showAttackWarning(target.id, amount, source && source.id);
  triggerShake(target.id);
  AudioManager.garbageWarn();
  vibrationManager.rumbleGarbageWarning(target.id);
  Effects.incomingWarning(target.id);
  if (source && source.id !== target.id) {
    Effects.attackOrb(source.id, target.id, amount);
    AudioManager.attackLaunch(amount, source.id);
  }
}

function showAttackWarning(playerId, amount, fromId) {
  const warn = document.getElementById('warn' + playerId);
  const amountEl = document.getElementById('garbageAmount' + playerId);
  if (!warn || !amountEl) return;
  const color = fromId ? PLAYER_COLORS[fromId - 1] : '';
  warn.textContent = fromId ? `INCOMING FROM P${fromId}!` : 'INCOMING!';
  amountEl.textContent = `+${amount}`;
  [warn, amountEl].forEach(el => {
    el.style.color = color;
    el.classList.add('show'); clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove('show'), 900);
  });
}

function triggerShake(playerId) {
  const frame = document.getElementById('frame' + playerId);
  if (!frame) return;
  frame.classList.remove('shake'); void frame.offsetWidth; frame.classList.add('shake');
}
