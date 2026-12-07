/**
 * audio.js
 * =====================================================================
 * FULL AUDIO MANAGER
 * ---------------------------------------------------------------------
 * Replaces the old inline AudioManager in game.js with a bus-based
 * mixer (Master -> Music / SFX / UI), voice pooling so rapid repeated
 * SFX (e.g. DAS-repeated move sounds) never stack into a wall of noise,
 * smooth fade in/out for music transitions, and procedural background
 * music per game state (menu / gameplay / danger / victory / game over)
 * so no external audio assets are required.
 *
 * All volumes are 0-1 and persisted via SettingsManager (localStorage).
 * =====================================================================
 */
"use strict";

const AudioManager = {
  ctx: null,
  muted: false,
  sfxMuted: false, // true while the start-screen demo bots play
  buses: {}, // master, music, sfx, ui
  volumes: { master: 0.8, music: 0.5, sfx: 0.8, ui: 0.7 },

  // Voice pooling: caps how many of the *same* short SFX can overlap in a
  // short window, so e.g. rapid-fire "move" sounds during DAS don't turn
  // into a buzzing mess. Each key tracks the last-played timestamp.
  _voiceLastPlayed: {},
  _voiceMinGapMs: { move: 28, rotate: 40, softdrop: 40 },

  _music: { track: null, timer: null, gain: null },

  init() {
    if (this.ctx) return;
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.buses.master = this.ctx.createGain();
      this.buses.master.connect(this.ctx.destination);

      this.buses.music = this.ctx.createGain();
      this.buses.music.connect(this.buses.master);
      this.buses.sfx = this.ctx.createGain();
      this.buses.sfx.connect(this.buses.master);
      this.buses.ui = this.ctx.createGain();
      this.buses.ui.connect(this.buses.master);

      this.loadSettings();
      this.applyVolumes();
    } catch (e) { this.ctx = null; }
  },

  resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); },

  loadSettings() {
    try {
      const raw = localStorage.getItem('tetrisai.audioSettings');
      if (raw) {
        const s = JSON.parse(raw);
        this.volumes = Object.assign(this.volumes, s.volumes || {});
        this.muted = !!s.muted;
      }
    } catch (e) { /* ignore corrupt settings */ }
  },

  saveSettings() {
    try {
      localStorage.setItem('tetrisai.audioSettings', JSON.stringify({ volumes: this.volumes, muted: this.muted }));
    } catch (e) { /* storage unavailable — ignore */ }
  },

  setVolume(bus, value) {
    this.volumes[bus] = Math.max(0, Math.min(1, value));
    this.applyVolumes();
    this.saveSettings();
  },

  setMuted(m) {
    this.muted = m;
    this.applyVolumes();
    this.saveSettings();
  },

  applyVolumes() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const mv = this.muted ? 0 : this.volumes.master;
    this.buses.master.gain.setTargetAtTime(mv, t, 0.05);
    this.buses.music.gain.setTargetAtTime(this.volumes.music, t, 0.05);
    this.buses.sfx.gain.setTargetAtTime(this.volumes.sfx, t, 0.05);
    this.buses.ui.gain.setTargetAtTime(this.volumes.ui, t, 0.05);
  },

  resetToDefaults() {
    this.volumes = { master: 0.8, music: 0.5, sfx: 0.8, ui: 0.7 };
    this.muted = false;
    this.applyVolumes();
    this.saveSettings();
  },

  /* =================== LOW-LEVEL TONE (SFX bus) =================== */
  _tone(bus, freq, dur, type, vol, glideTo, at) {
    if (!this.ctx || (this.sfxMuted && bus === this.buses.sfx)) return;
    const t0 = at || this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (glideTo) osc.frequency.exponentialRampToValueAtTime(glideTo, t0 + dur);
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(gain); this._route(gain, bus);
    osc.start(t0); osc.stop(t0 + dur + 0.02);
  },

  // Effects are panned toward the board of the player they belong to.
  _pan: 0,
  _route(node, bus) {
    if (!this._pan || bus !== this.buses.sfx || !this.ctx.createStereoPanner) { node.connect(bus); return; }
    const panner = this.ctx.createStereoPanner();
    panner.pan.value = this._pan;
    node.connect(panner); panner.connect(bus);
  },
  panFor(playerId) {
    const n = typeof MatchManager !== 'undefined' ? MatchManager.playerCount : 1;
    return n < 2 ? 0 : ((playerId - 1) / (n - 1) * 2 - 1) * 0.7;
  },
  fromPlayer(playerId, play) {
    const before = this._pan;
    this._pan = this.panFor(playerId);
    try { return play(); } finally { this._pan = before; }
  },

  // Notes in quick succession, timed on the audio clock.
  _run(bus, freqs, step, dur, type, vol) {
    if (!this.ctx) return;
    freqs.forEach((f, i) => this._tone(bus, f, dur, type, vol, 0, this.ctx.currentTime + i * step));
  },
  _burst(dur, vol, freq, type) {
    if (!this.ctx || this.sfxMuted) return;
    this._noise(this.buses.sfx, this.ctx.currentTime, dur, vol, freq, type);
  },

  _pooledTone(key, bus, freq, dur, type, vol, glideTo) {
    if (!this.ctx) return;
    const minGap = this._voiceMinGapMs[key] || 0;
    const now = performance.now();
    const last = this._voiceLastPlayed[key] || 0;
    if (minGap && now - last < minGap) return; // dropped — pool at capacity for this voice
    this._voiceLastPlayed[key] = now;
    this._tone(bus, freq, dur, type, vol, glideTo);
  },

  /* =================== GAMEPLAY SFX =================== */
  move() { this._pooledTone('move', this.buses.sfx, 220, 0.03, 'square', 0.13); },
  rotate() { this._pooledTone('rotate', this.buses.sfx, 330, 0.05, 'square', 0.18); },
  hold() { this._tone(this.buses.sfx, 180, 0.08, 'triangle', 0.22); },
  lock() { this._tone(this.buses.sfx, 140, 0.07, 'square', 0.2); this._burst(0.04, 0.12, 900, 'lowpass'); },
  softdrop() { this._pooledTone('softdrop', this.buses.sfx, 110, 0.02, 'square', 0.07); },
  harddrop() { this._tone(this.buses.sfx, 120, 0.12, 'sine', 0.35, 45); this._burst(0.07, 0.2, 1400, 'lowpass'); },
  // A rising chord: one more note for each extra row, plus a crash for a Tetris.
  clear(n) {
    const notes = [523, 659, 784, 1047, 1319];
    this._run(this.buses.sfx, notes.slice(0, Math.min(n, 4) + 1), 0.045, 0.16, 'square', 0.22);
    if (n >= 4) { this._burst(0.35, 0.16, 3000); this._tone(this.buses.sfx, 131, 0.4, 'triangle', 0.3); }
  },
  // Climbs one semitone per combo step.
  combo(count) { this._tone(this.buses.sfx, this._freq(72 + Math.min(count, 14)), 0.12, 'triangle', 0.26); },
  attackLaunch(amount, playerId) {
    this.fromPlayer(playerId, () => this._tone(this.buses.sfx, 300, 0.18, 'sawtooth', 0.14 + Math.min(amount, 8) * 0.015, 900 + amount * 60));
  },
  attackLand(amount, playerId) {
    this.fromPlayer(playerId, () => {
      this._tone(this.buses.sfx, 200, 0.18, 'square', 0.2 + Math.min(amount, 8) * 0.02, 60);
      this._burst(0.1, 0.18, 2000, 'lowpass');
    });
  },
  counter() { this._run(this.buses.sfx, [988, 1319], 0.05, 0.1, 'triangle', 0.24); },
  suddenDeath() { this._run(this.buses.ui, [880, 622, 880, 622, 880], 0.16, 0.15, 'sawtooth', 0.26); },
  backToBack() { this._tone(this.buses.sfx, 620, 0.12, 'sawtooth', 0.24, 950); },
  tspin() { this._tone(this.buses.sfx, 700, 0.15, 'sawtooth', 0.28, 1200); this._run(this.buses.sfx, [932, 1397], 0.07, 0.12, 'square', 0.16); },
  perfectClear() { this._run(this.buses.sfx, [660, 880, 1100, 1320, 1760], 0.09, 0.25, 'square', 0.3); },
  garbageSent() { this._tone(this.buses.sfx, 320, 0.1, 'sawtooth', 0.22, 200); },
  garbageWarn() { this._tone(this.buses.sfx, 160, 0.2, 'sawtooth', 0.18); },
  garbageImpact() { this._tone(this.buses.sfx, 80, 0.25, 'square', 0.3, 40); this._burst(0.18, 0.22, 600, 'lowpass'); },
  countdown() { this._tone(this.buses.ui, 400, 0.1, 'square', 0.28); },
  go() { this._tone(this.buses.ui, 800, 0.25, 'square', 0.36); },
  pauseSound() { this._tone(this.buses.ui, 300, 0.08, 'triangle', 0.2); },
  resumeSound() { this._tone(this.buses.ui, 380, 0.08, 'triangle', 0.2); },
  win() { [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => this._tone(this.buses.sfx, f, 0.3, 'triangle', 0.28), i * 130)); },
  lose() { [330, 294, 262, 220].forEach((f, i) => setTimeout(() => this._tone(this.buses.sfx, f, 0.35, 'sawtooth', 0.22), i * 150)); },
  victory() { this.win(); },

  /* =================== UI SFX =================== */
  buttonHover() { this._tone(this.buses.ui, 700, 0.03, 'sine', 0.08); },
  buttonClick() { this._tone(this.buses.ui, 500, 0.05, 'square', 0.16); },
  navMove() { this._pooledTone('navMove', this.buses.ui, 560, 0.025, 'sine', 0.1); },
  navConfirm() { this._tone(this.buses.ui, 660, 0.06, 'square', 0.2); },
  navBack() { this._tone(this.buses.ui, 260, 0.06, 'square', 0.16); },
  playerJoin() { this._tone(this.buses.ui, 440, 0.06, 'triangle', 0.22); this._tone(this.buses.ui, 660, 0.08, 'triangle', 0.18, 880); },
  playerLeave() { this._tone(this.buses.ui, 440, 0.08, 'triangle', 0.18, 220); },

  /* =================== ELIMINATION / MATCH DRAMA =================== */
  elimination() {
    this._tone(this.buses.sfx, 300, 0.08, 'sawtooth', 0.3);
    this._burst(0.5, 0.3, 800, 'lowpass');
    setTimeout(() => this._tone(this.buses.sfx, 160, 0.45, 'sawtooth', 0.32, 40), 90);
  },
  finalShowdown() { [392, 466, 523].forEach((f, i) => setTimeout(() => this._tone(this.buses.sfx, f, 0.3, 'sawtooth', 0.28), i * 140)); },
  controllerWarn() { this._tone(this.buses.ui, 220, 0.15, 'square', 0.2, 140); },
  controllerReconnect() { this._tone(this.buses.ui, 440, 0.1, 'triangle', 0.2, 660); },

  /* =================== ITEMS / POWER-UPS =================== */
  itemPickup() { [520, 740, 980].forEach((f, i) => setTimeout(() => this._tone(this.buses.ui, f, 0.1, 'triangle', 0.22), i * 60)); },
  itemWasted() { this._tone(this.buses.ui, 300, 0.1, 'square', 0.14, 180); },
  itemUseSelf() { this._tone(this.buses.sfx, 600, 0.12, 'triangle', 0.26, 900); },
  itemUseOffense() { this._tone(this.buses.sfx, 240, 0.1, 'sawtooth', 0.26); this._tone(this.buses.sfx, 480, 0.14, 'sawtooth', 0.22, 760); },
  itemReceived() { this._tone(this.buses.sfx, 180, 0.22, 'sawtooth', 0.28, 90); },
  itemBlocked() { this._tone(this.buses.ui, 880, 0.08, 'square', 0.3); this._tone(this.buses.ui, 1100, 0.1, 'square', 0.24); },

  levelUp(big) {
    this._tone(this.buses.ui, 660, 0.12, 'square', 0.3, 1100);
    if (big) setTimeout(() => this._tone(this.buses.ui, 880, 0.2, 'sawtooth', 0.32, 1500), 100);
  },

  /* =================== PROCEDURAL MUSIC =================== */
  // Each track: a chord progression (one chord per bar, MIDI root + minor/major),
  // a melody of eighth notes (MIDI numbers, 0 = rest) and a drum switch.
  // Notes are scheduled ahead on the audio clock, so the beat stays steady.
  _tracks: {
    menu: {
      bpm: 88, wave: 'triangle', vol: 0.10, drums: false, loop: true,
      chords: [[45, 'm'], [41, 'M'], [48, 'M'], [43, 'M']],
      melody: [
        69, 0, 72, 0, 76, 0, 74, 72, 69, 0, 72, 0, 77, 0, 76, 0,
        72, 0, 76, 0, 79, 0, 76, 74, 71, 0, 74, 0, 79, 0, 74, 0
      ]
    },
    gameplay: {
      bpm: 132, wave: 'square', vol: 0.055, drums: true, loop: true,
      chords: [[45, 'm'], [45, 'm'], [41, 'M'], [43, 'M'], [45, 'm'], [38, 'm'], [40, 'M'], [45, 'm']],
      melody: [
        69, 72, 76, 72, 81, 0, 76, 72, 69, 72, 76, 79, 76, 0, 74, 72,
        69, 0, 72, 77, 76, 74, 72, 0, 71, 74, 79, 74, 83, 0, 79, 74,
        81, 0, 79, 76, 72, 76, 69, 0, 74, 77, 81, 77, 74, 0, 72, 74,
        76, 0, 80, 83, 80, 76, 71, 0, 69, 72, 76, 81, 69, 0, 0, 0
      ]
    },
    danger: {
      bpm: 168, wave: 'sawtooth', vol: 0.05, drums: true, loop: true,
      chords: [[40, 'm'], [41, 'M'], [40, 'm'], [39, 'M']],
      melody: [
        76, 0, 76, 79, 76, 0, 75, 76, 77, 0, 77, 81, 77, 0, 76, 77,
        76, 0, 76, 83, 79, 0, 76, 79, 75, 0, 79, 82, 79, 75, 78, 75
      ]
    },
    victory: {
      bpm: 138, wave: 'triangle', vol: 0.12, drums: true, loop: true,
      chords: [[48, 'M'], [41, 'M'], [43, 'M'], [48, 'M']],
      melody: [
        72, 76, 79, 84, 0, 79, 84, 0, 77, 81, 84, 89, 0, 84, 81, 0,
        79, 83, 86, 91, 0, 86, 83, 0, 84, 0, 79, 76, 72, 0, 0, 0
      ]
    },
    gameover: {
      bpm: 76, wave: 'triangle', vol: 0.11, drums: false, loop: false,
      chords: [[45, 'm'], [40, 'M']],
      melody: [76, 0, 72, 0, 69, 0, 65, 0, 64, 0, 68, 0, 64, 0, 0, 0]
    }
  },

  _freq(midi) { return 440 * Math.pow(2, (midi - 69) / 12); },

  _noise(bus, at, dur, vol, cutoff, filterType) {
    if (!this._noiseBuffer) {
      this._noiseBuffer = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
      const data = this._noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    const src = this.ctx.createBufferSource();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    src.buffer = this._noiseBuffer;
    filter.type = filterType || 'highpass'; filter.frequency.value = cutoff;
    gain.gain.setValueAtTime(vol, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + dur);
    src.connect(filter); filter.connect(gain); this._route(gain, bus);
    src.start(at); src.stop(at + dur);
  },

  // Schedules eighth note number `i` of a track at audio time `at`.
  _scheduleStep(cfg, bus, i, at, eighth) {
    const [root, quality] = cfg.chords[Math.floor(i / 8) % cfg.chords.length];
    const beat = i % 8;
    const note = cfg.melody[i % cfg.melody.length];
    if (note) this._tone(bus, this._freq(note), eighth * 0.9, cfg.wave, cfg.vol, 0, at);
    // Bass: root on the downbeats, fifth between them.
    if (beat % 2 === 0) this._tone(bus, this._freq(root + (beat % 4 === 2 ? 7 : 0)), eighth * 1.8, 'triangle', 0.11, 0, at);
    // Soft chord pad once per bar.
    if (beat === 0) [0, quality === 'm' ? 3 : 4, 7].forEach(step =>
      this._tone(bus, this._freq(root + 12 + step), eighth * 7, 'sine', 0.035, 0, at));
    if (!cfg.drums) return;
    if (beat === 0 || beat === 4) this._tone(bus, 130, 0.1, 'sine', 0.22, 45, at);
    if (beat === 2 || beat === 6) this._noise(bus, at, 0.09, 0.07, 1500);
    this._noise(bus, at, 0.03, 0.025, 7000);
  },

  playMusic(trackName) {
    if (!this.ctx) return;
    if (this._music.track === trackName) return;
    this.stopMusic(true);
    const cfg = this._tracks[trackName];
    if (!cfg) return;
    this._music.track = trackName;

    const trackGain = this.ctx.createGain();
    trackGain.gain.setValueAtTime(0, this.ctx.currentTime);
    trackGain.gain.linearRampToValueAtTime(1, this.ctx.currentTime + 0.4);
    trackGain.connect(this.buses.music);
    this._music.gain = trackGain;

    const eighth = 30 / cfg.bpm;
    let i = 0;
    let next = this.ctx.currentTime + 0.05;
    const schedule = () => {
      if (this._music.track !== trackName) return;
      if (next < this.ctx.currentTime) next = this.ctx.currentTime + 0.05; // after a stall, don't burst
      while (next < this.ctx.currentTime + 0.25) {
        if (!cfg.loop && i >= cfg.melody.length) return;
        this._scheduleStep(cfg, trackGain, i++, next, eighth);
        next += eighth;
      }
      this._music.timer = setTimeout(schedule, 60);
    };
    schedule();
  },

  stopMusic(immediate) {
    if (this._music.timer) clearTimeout(this._music.timer);
    this._music.timer = null;
    this._music.track = null;
    const gain = this._music.gain;
    this._music.gain = null;
    if (!gain || !this.ctx) return;
    gain.gain.cancelScheduledValues(this.ctx.currentTime);
    gain.gain.setTargetAtTime(0, this.ctx.currentTime, immediate ? 0.02 : 0.15);
    setTimeout(() => gain.disconnect(), 1000);
  }
};

// Other modules check `window.AudioManager`; a top-level const is not a window property.
window.AudioManager = AudioManager;
