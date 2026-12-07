/**
 * matchSetup.js
 * =====================================================================
 * MATCH SETUP: mode, match size, rounds, teams, items and AI bots.
 *
 * Runs after the join lobby. It never changes who the humans are; it only
 * decides how the match is played and which extra slots are bots. Unused
 * slots never become Player objects. Choices persist in localStorage.
 * =====================================================================
 */
"use strict";

const MATCH_MODES = [
  { id: 'battle', label: 'Battle', desc: 'Last player standing. One player = endless marathon.' },
  { id: 'teams', label: '2v2 Teams', desc: 'Attacks only hit the other team. Last team standing wins.' },
  { id: 'sprint', label: '40-Line Sprint', desc: 'Solo: clear 40 lines as fast as you can.', solo: true },
  { id: 'ultra', label: '2-Min Score Attack', desc: 'Solo: score as much as you can in 2 minutes.', solo: true }
];
const TEAM_SETUPS = [
  { label: '1+2 vs 3+4', teams: ['A', 'A', 'B', 'B'] },
  { label: '1+3 vs 2+4', teams: ['A', 'B', 'A', 'B'] },
  { label: '1+4 vs 2+3', teams: ['A', 'B', 'B', 'A'] }
];
const ROUND_CHOICES = [{ n: 1, label: 'Single Match' }, { n: 3, label: 'Best of 3' }, { n: 5, label: 'Best of 5' }];

const MatchSetupMenu = {
  MAX_SLOTS: 4,
  DIFFICULTIES: ['easy', 'normal', 'hard', 'expert'],
  STORAGE_KEY: 'tetrisai.matchSetup',

  overlay: null,
  humanAssignments: [],
  mode: 'battle',
  matchSize: 2,
  rounds: 1,
  teamSetup: 0,
  botDifficulty: {}, // 0-based slot index -> difficulty
  itemsEnabled: false,
  speed: 'shared',
  suddenDeath: true,
  help: {}, // 0-based slot index -> HELP_LEVELS index, for humans
  onComplete: null,

  init() {
    if (this.overlay) return;
    this.overlay = createOverlay('matchSetupOverlay', `
      <div class="logo" style="font-size:30px;">MATCH SETUP</div>
      <div class="ms-panel">
        <div class="ms-field"><span class="ms-label">Mode</span><div class="ms-options" id="msModes"></div></div>
        <div class="ms-field"><span class="ms-label"></span><div class="overlay-sub" id="msSub"></div></div>
        <div class="ms-field"><span class="ms-label">Players</span><div class="player-count-select" id="msSizeSelect"></div></div>
        <div class="ms-field"><span class="ms-label">Rounds</span><div class="ms-options" id="msRounds"></div></div>
        <div class="ms-field"><span class="ms-label">Teams</span><div class="ms-options" id="msTeams"></div></div>
        <div class="ms-field"><span class="ms-label">Speed</span><div class="ms-options" id="msSpeed"></div></div>
        <div class="ms-field" id="msItemsRow"><span class="ms-label">Extras</span><label class="settings-check"><input type="checkbox" id="msItemsToggle"> Items &amp; Power-ups</label><label class="settings-check"><input type="checkbox" id="msSuddenToggle"> Sudden death after 3 min</label></div>
      </div>
      <div class="cs-list ms-slot-list" id="msSlotList"></div>
      <button class="btn primary" id="msStartBtn">Start Match</button>`);
    this.overlay.querySelector('#msStartBtn').addEventListener('click', () => this._finish());
    this.overlay.querySelector('#msItemsToggle').addEventListener('change', (e) => {
      this.itemsEnabled = e.target.checked;
      AudioManager.buttonClick();
    });
    this.overlay.querySelector('#msSuddenToggle').addEventListener('change', (e) => {
      this.suddenDeath = e.target.checked;
      AudioManager.buttonClick();
    });
    this.overlay.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-set]');
      if (!btn || btn.disabled) return;
      const { set, value, slot } = btn.dataset;
      if (set === 'mode') this.mode = value;
      else if (set === 'size') this.matchSize = Number(value);
      else if (set === 'rounds') this.rounds = Number(value);
      else if (set === 'teams') this.teamSetup = Number(value);
      else if (set === 'diff') this.botDifficulty[slot] = value;
      else if (set === 'speed') this.speed = value;
      else if (set === 'help') this.help[slot] = Number(value);
      AudioManager.buttonClick();
      this._render();
    });
  },

  _humans() { return this.humanAssignments.length; },
  _modeInfo() { return MATCH_MODES.find(m => m.id === this.mode); },
  size() {
    if (this._modeInfo().solo) return 1;
    return this.mode === 'teams' ? this.MAX_SLOTS : this.matchSize;
  },

  show(humanAssignments, onComplete) {
    this.init();
    this.humanAssignments = humanAssignments;
    this.onComplete = onComplete;
    const humans = this._humans();
    const saved = Store.load(this.STORAGE_KEY, {});
    const mode = MATCH_MODES.find(m => m.id === saved.mode);
    this.mode = mode && !(mode.solo && humans > 1) ? mode.id : 'battle';
    this.matchSize = Math.max(humans, Math.min(this.MAX_SLOTS, saved.matchSize || humans));
    this.rounds = ROUND_CHOICES.some(r => r.n === saved.rounds) ? saved.rounds : 1;
    this.teamSetup = TEAM_SETUPS[saved.teamSetup] ? saved.teamSetup : 0;
    this.botDifficulty = {};
    for (let i = 0; i < this.MAX_SLOTS; i++) {
      this.botDifficulty[i] = (saved.botDifficulty && saved.botDifficulty[i]) || 'normal';
    }
    this.itemsEnabled = !!saved.itemsEnabled;
    this.overlay.querySelector('#msItemsToggle').checked = this.itemsEnabled;
    this.speed = saved.speed === 'own' ? 'own' : 'shared';
    this.suddenDeath = saved.suddenDeath !== false;
    this.overlay.querySelector('#msSuddenToggle').checked = this.suddenDeath;
    this.help = {};
    for (let i = 0; i < this.MAX_SLOTS; i++) this.help[i] = HELP_LEVELS[saved.help && saved.help[i]] ? saved.help[i] : 0;
    this._render();
    this.overlay.classList.remove('hidden');
    FocusNav.reset();
    FocusNav.activate(this.overlay, () => {
      // Back returns to the lobby so humans can add or remove devices.
      this.overlay.classList.add('hidden');
      FocusNav.reset();
      ControllerSetup.show();
    });
    FocusNav.focus(this.overlay.querySelector('#msStartBtn'));
    document.getElementById('hintBar').classList.add('show');
  },

  _render() {
    const humans = this._humans();
    const size = this.size();
    const solo = !!this._modeInfo().solo;
    const button = (set, value, label, active, disabled, extra) =>
      `<button class="btn ms-diff-btn ${active ? 'selected' : ''}" data-set="${set}" data-value="${value}" ${disabled ? 'disabled' : ''} ${extra || ''}>${label}</button>`;
    const el = id => this.overlay.querySelector(id);

    el('#msModes').innerHTML = MATCH_MODES.map(m =>
      button('mode', m.id, m.label, m.id === this.mode, m.solo && humans > 1)).join('');
    el('#msSub').textContent = this._modeInfo().desc;

    el('#msSizeSelect').parentElement.classList.toggle('hidden', this.mode !== 'battle');
    el('#msSizeSelect').innerHTML = [1, 2, 3, 4].map(n =>
      `<button class="count-btn ${n === this.matchSize ? 'active' : ''}" data-set="size" data-value="${n}" ${n < humans ? 'disabled' : ''}>${n}</button>`).join('');

    el('#msRounds').parentElement.classList.toggle('hidden', size === 1);
    el('#msRounds').innerHTML = ROUND_CHOICES.map(r => button('rounds', r.n, r.label, r.n === this.rounds)).join('');

    el('#msTeams').parentElement.classList.toggle('hidden', this.mode !== 'teams');
    el('#msTeams').innerHTML = TEAM_SETUPS.map((t, i) => button('teams', i, t.label, i === this.teamSetup)).join('');

    el('#msSpeed').parentElement.classList.toggle('hidden', size === 1);
    el('#msSpeed').innerHTML = button('speed', 'shared', 'Shared (leader sets it)', this.speed === 'shared') +
      button('speed', 'own', 'Own (each player)', this.speed === 'own');

    el('#msItemsRow').classList.toggle('hidden', solo);

    let rows = '';
    for (let i = 0; i < size; i++) {
      const color = PLAYER_COLORS[i];
      const team = this.mode === 'teams' ? ` · ${TEAM_NAMES[TEAM_SETUPS[this.teamSetup].teams[i]]}` : '';
      if (i < humans) {
        const help = size === 1 ? '' : `<div class="ms-diff-group"><span class="ms-slot-type">HELP</span>${HELP_LEVELS.map((h, n) =>
          button('help', n, h.label, n === this.help[i], false, `data-slot="${i}"`)).join('')}</div>`;
        rows += `<div class="cs-row cs-row-final ms-slot-row ms-bot-row">
          <span class="ms-slot-name" style="color:${color}">PLAYER ${i + 1}</span>
          <span class="ms-slot-type">${this.humanAssignments[i].label}${team}</span>
          ${help}
        </div>`;
      } else {
        const diffs = this.DIFFICULTIES.map(d =>
          button('diff', d, d[0].toUpperCase() + d.slice(1), d === this.botDifficulty[i], false, `data-slot="${i}"`)).join('');
        rows += `<div class="cs-row cs-row-final ms-slot-row ms-bot-row">
          <span class="ms-slot-name" style="color:${color}">PLAYER ${i + 1}</span>
          <span class="ms-slot-type">BOT${team}</span>
          <div class="ms-diff-group">${diffs}</div>
        </div>`;
      }
    }
    el('#msSlotList').innerHTML = rows;
    if (FocusNav.container === this.overlay) FocusNav.refresh(true);
  },

  _finish() {
    const size = this.size();
    const assignments = this.humanAssignments.slice(0, size)
      .map((a, i) => Object.assign({}, a, { help: size > 1 ? this.help[i] : 0 }));
    for (let i = assignments.length; i < size; i++) {
      const diff = this.botDifficulty[i];
      assignments.push({ type: 'bot', difficulty: diff, label: 'BOT (' + diff[0].toUpperCase() + diff.slice(1) + ')' });
    }
    Store.save(this.STORAGE_KEY, {
      mode: this.mode, matchSize: this.matchSize, rounds: this.rounds, teamSetup: this.teamSetup,
      botDifficulty: this.botDifficulty, itemsEnabled: this.itemsEnabled,
      speed: this.speed, suddenDeath: this.suddenDeath, help: this.help
    });
    AudioManager.buttonClick();
    this.overlay.classList.add('hidden');
    FocusNav.reset();
    document.getElementById('hintBar').classList.remove('show');
    const complete = this.onComplete;
    this.onComplete = null;
    if (complete) complete(size, assignments, {
      mode: this.mode, rounds: this.rounds, teams: TEAM_SETUPS[this.teamSetup].teams, items: this.itemsEnabled,
      speed: this.speed, suddenDeath: this.suddenDeath
    });
  }
};
