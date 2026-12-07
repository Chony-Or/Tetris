/**
 * store.js
 * =====================================================================
 * localStorage helpers, player preferences (display + handling) and saved
 * records. Every read/write is guarded so a blocked or corrupt store only
 * means defaults are used.
 * =====================================================================
 */
"use strict";

const Store = {
  load(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  },
  save(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage unavailable */ }
  }
};

/* ===================== PREFERENCES ===================== */
const PREF_DEFAULTS = {
  brightTheme: true,
  screenShake: true,
  reduceFlashing: false,
  colorblind: false,
  showPps: false,
  fogWaves: true, // false = the Fog power-up is a still haze: no ripple, no shake
  das: 200,  // ms a direction is held before it repeats
  arr: 40,   // ms between repeats (0 = instant)
  sdf: 18    // soft drop speed multiplier
};

const Prefs = {
  KEY: 'tetrisai.prefs',
  values: Object.assign({}, PREF_DEFAULTS),

  load() {
    const saved = Store.load(this.KEY, {});
    Object.keys(PREF_DEFAULTS).forEach(k => {
      if (typeof saved[k] === typeof PREF_DEFAULTS[k]) this.values[k] = saved[k];
    });
    this.apply();
  },
  get(key) { return this.values[key]; },
  set(key, value) { this.values[key] = value; Store.save(this.KEY, this.values); this.apply(); },
  reset() { this.values = Object.assign({}, PREF_DEFAULTS); Store.save(this.KEY, this.values); this.apply(); },
  apply() {
    if (typeof document === 'undefined' || !document.body) return;
    document.body.classList.toggle('no-shake', !this.values.screenShake);
    document.body.classList.toggle('reduce-flash', this.values.reduceFlashing);
    document.body.classList.toggle('show-pps', this.values.showPps);
    document.body.classList.toggle('theme-bright', this.values.brightTheme);
    document.body.classList.toggle('plain-fog', !this.values.fogWaves);
  }
};

/* ===================== RECORDS ===================== */
const Records = {
  KEY: 'tetrisai.records',

  _blank() { return { sprintMs: null, ultraScore: 0, marathonScore: 0, longestCombo: 0, players: {} }; },
  get() { return Object.assign(this._blank(), Store.load(this.KEY, {})); },
  reset() { Store.save(this.KEY, this._blank()); },

  /** Per-slot stats for a human player ("P1".."P4"). */
  _player(data, id) {
    const key = 'P' + id;
    if (!data.players[key]) data.players[key] = { wins: 0, matches: 0, bestScore: 0, longestCombo: 0 };
    return data.players[key];
  },

  /** Call at the end of every round with the human players that took part. */
  recordRound(players) {
    const data = this.get();
    players.forEach(p => {
      const s = this._player(data, p.id);
      s.bestScore = Math.max(s.bestScore, p.score);
      s.longestCombo = Math.max(s.longestCombo, p.highestCombo);
      data.longestCombo = Math.max(data.longestCombo, p.highestCombo);
    });
    Store.save(this.KEY, data);
  },

  /** Call once when a versus match (or series) is decided. */
  recordMatch(players, winnerIds) {
    const data = this.get();
    players.forEach(p => {
      const s = this._player(data, p.id);
      s.matches++;
      if (winnerIds.includes(p.id)) s.wins++;
    });
    Store.save(this.KEY, data);
  },

  /** Solo results. Returns true when this run set a new record. */
  recordSolo(mode, value) {
    const data = this.get();
    let isRecord = false;
    if (mode === 'sprint') {
      if (data.sprintMs === null || value < data.sprintMs) { data.sprintMs = value; isRecord = true; }
    } else {
      const key = mode === 'ultra' ? 'ultraScore' : 'marathonScore';
      if (value > data[key]) { data[key] = value; isRecord = true; }
    }
    Store.save(this.KEY, data);
    return isRecord;
  }
};

function formatTime(ms, withTenths) {
  const total = Math.max(0, ms) / 1000;
  const m = String(Math.floor(total / 60)).padStart(2, '0');
  const s = String(Math.floor(total % 60)).padStart(2, '0');
  return withTenths ? `${m}:${s}.${Math.floor((total * 10) % 10)}` : `${m}:${s}`;
}
