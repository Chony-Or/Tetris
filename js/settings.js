/**
 * settings.js
 * =====================================================================
 * Settings (Audio / Gameplay / Display / Controls tabs), keyboard
 * remapping, the controls reference and the records screen.
 * =====================================================================
 */
"use strict";

/** Builds a hidden full-screen menu the first time it is needed. */
function createOverlay(id, html) {
  const overlay = document.createElement('div');
  overlay.className = 'overlay hidden';
  overlay.id = id;
  overlay.innerHTML = html;
  document.body.appendChild(overlay);
  return overlay;
}

/** Shared open/close behaviour for stacked menus. */
const MenuBase = {
  overlay: null,
  returnTo: null,
  isOpen() { return !!this.overlay && !this.overlay.classList.contains('hidden'); },
  open(returnTo) {
    if (!this.overlay) this.build();
    this.returnTo = returnTo || null;
    if (this.sync) this.sync();
    this.overlay.classList.remove('hidden');
    FocusNav.push(this.overlay, () => this.back());
  },
  back() { this.close(); },
  close() {
    this.overlay.classList.add('hidden');
    FocusNav.pop();
    const done = this.returnTo;
    this.returnTo = null;
    if (done) done();
  }
};

/* ===================== SETTINGS ===================== */
// get() returns the stored value; set() applies and saves it.
const SETTING_TABS = [
  {
    id: 'audio', label: 'Audio', rows: [
      ...[['master', 'Master Volume'], ['music', 'Music Volume'], ['sfx', 'Effects Volume'], ['ui', 'UI Volume']].map(([bus, label]) => ({
        id: bus, label, min: 0, max: 100, step: 5, unit: '%',
        get: () => Math.round(AudioManager.volumes[bus] * 100),
        set: v => AudioManager.setVolume(bus, v / 100)
      })),
      { id: 'mute', label: 'Mute All', check: true, get: () => AudioManager.muted, set: v => { AudioManager.setMuted(v); syncMuteButton(); } }
    ]
  },
  {
    id: 'gameplay', label: 'Gameplay', rows: [
      {
        id: 'linesPerLevel', label: 'Lines Per Level', min: 1, max: 30, step: 1,
        get: () => MatchManager.linesPerLevel, set: v => MatchManager.setLinesPerLevel(v),
        hint: 'Lines the leader clears to raise everyone’s speed one level. Applies mid-game.'
      },
      {
        id: 'itemDrop', label: 'Item Drop Chance', min: 0, max: 100, step: 5, unit: '%',
        get: () => Math.round(ItemsSystem.ACQUIRE_CHANCE * 100), set: v => ItemsSystem.setAcquireChance(v),
        hint: '100% = default drop rates, 0% = no random drops.'
      },
      {
        id: 'itemLines', label: 'Min Rows for Item', min: 1, max: 4, step: 1,
        get: () => ItemsSystem.LINES_TO_QUALIFY, set: v => ItemsSystem.setLinesToQualify(v),
        hint: 'Smallest clear that can roll for a power-up. A T-spin counts as +1 row.'
      }
    ]
  },
  {
    id: 'display', label: 'Display', rows: [
      { id: 'brightTheme', label: 'Bright Theme (off = classic dark)', check: true, pref: true },
      { id: 'screenShake', label: 'Screen Shake', check: true, pref: true },
      { id: 'fogWaves', label: 'Wavy Fog Power-Up (off = plain fog)', check: true, pref: true },
      { id: 'reduceFlashing', label: 'Reduce Flashing', check: true, pref: true },
      { id: 'colorblind', label: 'Colorblind-Friendly Pieces', check: true, pref: true },
      { id: 'showPps', label: 'Show Pieces Per Second', check: true, pref: true },
      {
        id: 'lowPerf', label: 'Low-Performance Visuals', check: true,
        get: () => Effects.lowPerf,
        set: v => { Effects.lowPerf = v; try { localStorage.setItem('tetrisai.lowPerf', v ? '1' : '0'); } catch (e) { /* ignore */ } }
      }
    ]
  },
  {
    id: 'controls', label: 'Controls', rows: [
      { id: 'das', label: 'Move Delay', min: 50, max: 400, step: 10, unit: ' ms', pref: true, hint: 'How long a direction is held before it repeats.' },
      { id: 'arr', label: 'Repeat Interval', min: 0, max: 100, step: 5, unit: ' ms', pref: true, hint: 'Time between repeats. 0 = jump straight to the wall.' },
      { id: 'sdf', label: 'Soft Drop Speed', min: 4, max: 40, step: 2, unit: '×', pref: true }
    ]
  }
];

const SettingsMenu = Object.assign({}, MenuBase, {
  tab: 'audio',

  _rows() { return SETTING_TABS.reduce((all, t) => all.concat(t.rows), []); },
  _get(row) { return row.pref ? Prefs.get(row.id) : row.get(); },
  _set(row, value) { if (row.pref) Prefs.set(row.id, value); else row.set(value); },

  build() {
    const rowHtml = row => row.check
      ? `<div class="settings-row"><label class="settings-check"><input type="checkbox" id="st_${row.id}"> ${row.label}</label></div>`
      : `<div class="settings-row">
           <span class="settings-label">${row.label}</span>
           <input type="range" class="settings-slider" id="st_${row.id}" min="${row.min}" max="${row.max}" step="${row.step}">
           <span class="settings-val" id="stVal_${row.id}"></span>
         </div>${row.hint ? `<div class="settings-hint">${row.hint}</div>` : ''}`;

    this.overlay = createOverlay('settingsOverlay', `
      <div class="logo" style="font-size:26px;">SETTINGS</div>
      <div class="settings-tabs">${SETTING_TABS.map(t => `<button class="btn tab-btn" data-tab="${t.id}">${t.label}</button>`).join('')}</div>
      <div class="settings-panel">
        ${SETTING_TABS.map(t => `<div class="settings-page" data-page="${t.id}">${t.rows.map(rowHtml).join('')}
          ${t.id === 'controls' ? '<div class="settings-btns"><button class="btn" id="stKeysBtn">Remap Keys</button><button class="btn" id="stRefBtn">Controls Guide</button></div>' : ''}
        </div>`).join('')}
        <div class="settings-btns">
          <button class="btn" id="stResetBtn">Reset to Default</button>
          <button class="btn primary" id="stCloseBtn">Done</button>
        </div>
      </div>`);

    this._rows().forEach(row => {
      const el = this.overlay.querySelector('#st_' + row.id);
      el.addEventListener(row.check ? 'change' : 'input', () => {
        const value = row.check ? el.checked : Number(el.value);
        this._set(row, value);
        if (!row.check) this._showValue(row, value);
      });
      el.addEventListener('change', () => AudioManager.buttonClick());
    });
    this.overlay.querySelectorAll('.tab-btn').forEach(btn => btn.addEventListener('click', () => this.showTab(btn.dataset.tab)));
    this.overlay.querySelector('#stCloseBtn').addEventListener('click', () => this.close());
    this.overlay.querySelector('#stKeysBtn').addEventListener('click', () => KeysMenu.open());
    this.overlay.querySelector('#stRefBtn').addEventListener('click', () => ControlsMenu.open());
    this.overlay.querySelector('#stResetBtn').addEventListener('click', () => {
      AudioManager.resetToDefaults();
      MatchManager.setLinesPerLevel(10);
      ItemsSystem.setAcquireChance(100);
      ItemsSystem.setLinesToQualify(1);
      Prefs.reset();
      this._set(this._rows().find(r => r.id === 'lowPerf'), false);
      syncMuteButton();
      this.sync();
      AudioManager.buttonClick();
    });
  },

  _showValue(row, value) {
    this.overlay.querySelector('#stVal_' + row.id).textContent = value + (row.unit || '');
  },

  sync() {
    ItemsSystem.loadSettings();
    this._rows().forEach(row => {
      const el = this.overlay.querySelector('#st_' + row.id);
      const value = this._get(row);
      if (row.check) el.checked = !!value;
      else { el.value = value; this._showValue(row, value); }
    });
    this.showTab(this.tab);
  },

  showTab(id) {
    this.tab = id;
    this.overlay.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('selected', b.dataset.tab === id));
    this.overlay.querySelectorAll('.settings-page').forEach(p => p.classList.toggle('hidden', p.dataset.page !== id));
    if (FocusNav.container === this.overlay) FocusNav.refresh(true);
  }
});

/* ===================== KEY REMAPPING ===================== */
const KeysMenu = Object.assign({}, MenuBase, {
  _capture: null,

  build() {
    this.overlay = createOverlay('keysOverlay', `
      <div class="logo" style="font-size:26px;">REMAP KEYS</div>
      <div class="overlay-sub" id="keysMsg"></div>
      <div class="keys-grid" id="keysGrid"></div>
      <div class="settings-btns">
        <button class="btn" id="keysResetBtn">Reset Keys</button>
        <button class="btn primary" id="keysCloseBtn">Done</button>
      </div>`);
    this.overlay.querySelector('#keysCloseBtn').addEventListener('click', () => this.close());
    this.overlay.querySelector('#keysResetBtn').addEventListener('click', () => { this.stopCapture(); resetKeyboardMaps(); this.sync(); });
    this.overlay.querySelector('#keysGrid').addEventListener('click', e => {
      const btn = e.target.closest('.key-btn');
      if (btn) this.startCapture(btn.dataset.kb, btn.dataset.action);
    });
  },

  sync(message) {
    this.overlay.querySelector('#keysMsg').textContent = message ||
      'Select an action, then press its new key. A key already in use is swapped. Esc cancels.';
    this.overlay.querySelector('#keysGrid').innerHTML = Object.entries(KEYBOARD_MAPS).map(([kb, map]) => `
      <div class="controls-card">
        <div class="controls-card-title">${map.label}</div>
        ${KEY_ACTIONS.map(a => `<div class="keys-row"><span>${KEY_ACTION_LABELS[a]}</span><button class="btn key-btn" data-kb="${kb}" data-action="${a}">${keyName(map[a])}</button></div>`).join('')}
      </div>`).join('');
    if (FocusNav.container === this.overlay) FocusNav.refresh(true);
  },

  startCapture(kb, action) {
    this.stopCapture();
    const btn = this.overlay.querySelector(`.key-btn[data-kb="${kb}"][data-action="${action}"]`);
    btn.textContent = 'Press a key…';
    // Capture phase so the key is not also treated as menu navigation.
    this._capture = (e) => {
      e.preventDefault(); e.stopImmediatePropagation();
      this.stopCapture();
      if (e.code === 'Escape') this.sync();
      else if (bindKey(kb, action, e.code)) this.sync();
      else this.sync(`${keyName(e.code)} is reserved for menus. Choose another key.`);
    };
    window.addEventListener('keydown', this._capture, true);
  },

  stopCapture() {
    if (this._capture) window.removeEventListener('keydown', this._capture, true);
    this._capture = null;
  },

  back() {
    if (this._capture) { this.stopCapture(); this.sync(); }
    else this.close();
  },

  close() {
    this.stopCapture();
    MenuBase.close.call(this);
  }
});

/* ===================== CONTROLS GUIDE ===================== */
/** Short description lines of one keyboard layout, from the live bindings. */
function keyboardLines(kb) {
  const k = {};
  KEY_ACTIONS.forEach(a => { k[a] = `<strong>${keyName(KEYBOARD_MAPS[kb][a])}</strong>`; });
  return [
    `${k.left} / ${k.right} move`,
    `${k.soft} soft drop, ${k.hard} hard drop`,
    `${k.ccw} / ${k.cw} rotate, ${k.r180} rotate 180`,
    `${k.hold} hold piece, ${k.item} use item`,
    `${k.target} change target (3–4 players)`
  ];
}
const GAMEPAD_LINES = [
  '<strong>D-pad / stick</strong> move',
  '<strong>D-pad up / stick up</strong> hard drop, <strong>down</strong> soft drop',
  '<strong>A / B</strong> rotate, <strong>stick click</strong> rotate 180',
  '<strong>LB / RB / triggers</strong> hold, <strong>Y</strong> use item',
  '<strong>Back / Select</strong> change target (3–4 players)',
  '<strong>Start</strong> pause'
];

const ControlsMenu = Object.assign({}, MenuBase, {
  build() {
    this.overlay = createOverlay('controlsOverlay', `
      <div class="logo" style="font-size:26px;">CONTROLS</div>
      <div class="overlay-sub" style="max-width:900px;"><img src="img/controller.png" alt="Controller button layout"></div>
      <div class="controls-grid" id="ctlGrid"></div>
      <button class="btn primary" id="ctlCloseBtn">Done</button>`);
    this.overlay.querySelector('#ctlCloseBtn').addEventListener('click', () => this.close());
  },
  sync() {
    const card = (title, lines) => `<div class="controls-card"><div class="controls-card-title">${title}</div>${lines.map(l => `<div>${l}</div>`).join('')}</div>`;
    this.overlay.querySelector('#ctlGrid').innerHTML =
      Object.keys(KEYBOARD_MAPS).map(kb => card(KEYBOARD_MAPS[kb].label, keyboardLines(kb))).join('') +
      card('Gamepad', GAMEPAD_LINES);
  }
});

/* ===================== RECORDS ===================== */
const RecordsMenu = Object.assign({}, MenuBase, {
  _confirmReset: false,

  build() {
    this.overlay = createOverlay('recordsOverlay', `
      <div class="logo" style="font-size:26px;">RECORDS</div>
      <div class="settings-panel records-panel" id="recordsBody"></div>
      <div class="settings-btns">
        <button class="btn" id="recResetBtn">Reset Records</button>
        <button class="btn primary" id="recCloseBtn">Done</button>
      </div>`);
    this.overlay.querySelector('#recCloseBtn').addEventListener('click', () => this.close());
    this.overlay.querySelector('#recResetBtn').addEventListener('click', e => {
      if (!this._confirmReset) { this._confirmReset = true; e.target.textContent = 'Press again to erase'; return; }
      Records.reset();
      this.sync();
    });
  },

  sync() {
    this._confirmReset = false;
    this.overlay.querySelector('#recResetBtn').textContent = 'Reset Records';
    const r = Records.get();
    const row = (label, value) => `<div class="records-row"><span>${label}</span><b>${value}</b></div>`;
    const players = Object.keys(r.players).sort().map(key => {
      const p = r.players[key];
      return row(`Player ${key.slice(1)}`, `${p.wins} wins / ${p.matches} matches · best ${p.bestScore.toLocaleString()} · combo ${p.longestCombo}`);
    }).join('');
    this.overlay.querySelector('#recordsBody').innerHTML =
      row('40-Line Sprint', r.sprintMs === null ? '—' : formatTime(r.sprintMs, true)) +
      row('2-Minute Score Attack', r.ultraScore ? r.ultraScore.toLocaleString() : '—') +
      row('Marathon', r.marathonScore ? r.marathonScore.toLocaleString() : '—') +
      row('Longest Combo', r.longestCombo || '—') +
      '<div class="controls-card-title" style="margin-top:8px;">Players</div>' +
      (players || '<div class="records-row"><span>No matches yet.</span></div>');
  }
});
