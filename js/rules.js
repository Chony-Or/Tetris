/**
 * rules.js
 * =====================================================================
 * Pure game rules: board constants, pieces, rotation, T-spins, line
 * clears, scoring, attacks, garbage and auto-shift timing. Nothing here
 * touches the DOM, audio or a live Player, so it is unit tested directly
 * (see tests/rules.test.js) and shared with the AI.
 * =====================================================================
 */
"use strict";

/* ===================== BOARD / PIECE CONSTANTS ===================== */
const COLS = 10;
const ROWS = 20;
const HIDDEN = 4; // hidden rows above the visible playfield, used for spawn/rotation headroom
const TOTAL_ROWS = ROWS + HIDDEN;

const PIECES = ['I', 'O', 'T', 'S', 'Z', 'J', 'L'];
const COLORS = {
  I: '#3ee6d9', O: '#ffd25f', T: '#c46bff', S: '#5fff8f',
  Z: '#ff5470', J: '#4d8dff', L: '#ff9d3d', G: '#4a4658'
};
// Okabe-Ito palette, used when "Colorblind-friendly pieces" is on.
const COLORBLIND_COLORS = {
  I: '#56b4e9', O: '#f0e442', T: '#cc79a7', S: '#009e73',
  Z: '#d55e00', J: '#0072b2', L: '#e69f00', G: '#6b6b6b'
};
const PLAYER_COLORS = ['#ff5470', '#3ee6d9', '#ffd25f', '#c46bff'];

// Rotation states 0-3 for each piece, expressed as [row,col] offsets from a local origin.
const SHAPES = {
  I: [[[1, 0], [1, 1], [1, 2], [1, 3]], [[0, 2], [1, 2], [2, 2], [3, 2]], [[2, 0], [2, 1], [2, 2], [2, 3]], [[0, 1], [1, 1], [2, 1], [3, 1]]],
  O: [[[0, 1], [0, 2], [1, 1], [1, 2]], [[0, 1], [0, 2], [1, 1], [1, 2]], [[0, 1], [0, 2], [1, 1], [1, 2]], [[0, 1], [0, 2], [1, 1], [1, 2]]],
  T: [[[0, 1], [1, 0], [1, 1], [1, 2]], [[0, 1], [1, 1], [1, 2], [2, 1]], [[1, 0], [1, 1], [1, 2], [2, 1]], [[0, 1], [1, 0], [1, 1], [2, 1]]],
  S: [[[0, 1], [0, 2], [1, 0], [1, 1]], [[0, 1], [1, 1], [1, 2], [2, 2]], [[1, 1], [1, 2], [2, 0], [2, 1]], [[0, 0], [1, 0], [1, 1], [2, 1]]],
  Z: [[[0, 0], [0, 1], [1, 1], [1, 2]], [[0, 2], [1, 1], [1, 2], [2, 1]], [[1, 0], [1, 1], [2, 1], [2, 2]], [[0, 1], [1, 0], [1, 1], [2, 0]]],
  J: [[[0, 0], [1, 0], [1, 1], [1, 2]], [[0, 1], [0, 2], [1, 1], [2, 1]], [[1, 0], [1, 1], [1, 2], [2, 2]], [[0, 1], [1, 1], [2, 0], [2, 1]]],
  L: [[[0, 2], [1, 0], [1, 1], [1, 2]], [[0, 1], [1, 1], [2, 1], [2, 2]], [[1, 0], [1, 1], [1, 2], [2, 0]], [[0, 0], [0, 1], [1, 1], [2, 1]]]
};

// SRS wall-kick offsets, keyed by "fromState>toState". Each pair is [x, y]
// with x = columns to the right and y = rows UP, as in the published tables.
const KICKS_JLSTZ = {
  '0>1': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]], '1>0': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
  '1>2': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]], '2>1': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
  '2>3': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]], '3>2': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
  '3>0': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]], '0>3': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]]
};
const KICKS_I = {
  '0>1': [[0, 0], [-2, 0], [1, 0], [-2, -1], [1, 2]], '1>0': [[0, 0], [2, 0], [-1, 0], [2, 1], [-1, -2]],
  '1>2': [[0, 0], [-1, 0], [2, 0], [-1, 2], [2, -1]], '2>1': [[0, 0], [1, 0], [-2, 0], [1, -2], [-2, 1]],
  '2>3': [[0, 0], [2, 0], [-1, 0], [2, 1], [-1, -2]], '3>2': [[0, 0], [-2, 0], [1, 0], [-2, -1], [1, 2]],
  '3>0': [[0, 0], [1, 0], [-2, 0], [1, -2], [-2, 1]], '0>3': [[0, 0], [-1, 0], [2, 0], [-1, 2], [2, -1]]
};
const KICKS_180 = [[0, 0], [1, 0], [-1, 0], [0, -1], [0, 1]];

/* ===================== TIMING ===================== */
const GARBAGE_DELAY_MS = 1000; // warning window before queued garbage can land

/**
 * Match clock. Only advances while a match is being played, so every timed
 * effect (items, garbage delay, match timer) freezes with the pause menu.
 */
const GameClock = {
  t: 0,
  now() { return this.t; },
  advance(ms) { this.t += ms; }
};

/* ===================== GRID HELPERS ===================== */
function emptyGrid() {
  const grid = [];
  for (let r = 0; r < TOTAL_ROWS; r++) grid.push(new Array(COLS).fill(null));
  return grid;
}
function cellsForShape(type, rot, px, py) {
  return SHAPES[type][rot].map(([r, c]) => [px + r, py + c]);
}
// px = row, py = column of the piece's local origin.
function gridCollides(grid, type, rot, px, py) {
  for (const [dr, dc] of SHAPES[type][rot]) {
    const r = px + dr, c = py + dc;
    if (c < 0 || c >= COLS) return true;
    if (r >= TOTAL_ROWS) return true;
    if (r >= 0 && grid[r][c]) return true;
  }
  return false;
}

/** SRS rotation with wall kicks. dir: 1 = CW, -1 = CCW, 2 = 180. Returns null if blocked. */
function tryRotation(grid, type, rot, px, py, dir) {
  const to = dir === 2 ? (rot + 2) % 4 : (rot + (dir === 1 ? 1 : 3)) % 4;
  let kicks;
  if (type === 'O') kicks = [[0, 0]];
  else if (dir === 2) kicks = KICKS_180;
  else kicks = (type === 'I' ? KICKS_I : KICKS_JLSTZ)[`${rot}>${to}`];
  for (let i = 0; i < kicks.length; i++) {
    const [x, y] = kicks[i];
    const nr = px - y, nc = py + x;
    if (!gridCollides(grid, type, to, nr, nc)) return { rot: to, px: nr, py: nc, kickIndex: i };
  }
  return null;
}

/**
 * Three-corner T-spin test, run right after a successful rotation.
 * 'full' when both corners on the side the T points to are filled (or the
 * last SRS kick was needed), otherwise 'mini'.
 */
function detectTspin(grid, rot, px, py, kickIndex) {
  const r = px + 1, c = py + 1; // centre of the T
  const filled = ([y, x]) => (y < 0 || y >= TOTAL_ROWS || x < 0 || x >= COLS) ? true : !!grid[y][x];
  const corners = [[r - 1, c - 1], [r - 1, c + 1], [r + 1, c - 1], [r + 1, c + 1]];
  if (corners.filter(filled).length < 3) return null;
  const front = [
    [[r - 1, c - 1], [r - 1, c + 1]], // pointing up
    [[r - 1, c + 1], [r + 1, c + 1]], // pointing right
    [[r + 1, c - 1], [r + 1, c + 1]], // pointing down
    [[r - 1, c - 1], [r + 1, c - 1]]  // pointing left
  ][rot];
  return (front.every(filled) || kickIndex === 4) ? 'full' : 'mini';
}

/** True when every cell of a locked piece sits above the visible field. */
function isLockOut(cells) { return cells.every(([r]) => r < HIDDEN); }

/** Removes full rows in place; returns the indices they had. */
function clearFullRows(grid) {
  const cleared = [];
  for (let r = 0; r < grid.length; r++) if (grid[r].every(cell => cell !== null)) cleared.push(r);
  cleared.forEach(r => { grid.splice(r, 1); grid.unshift(new Array(COLS).fill(null)); });
  return cleared;
}

/* ===================== 7-BAG RANDOMIZER ===================== */
// Shuffles one of each of the 7 pieces at a time.
function Bag() { this.queue = []; this.refill(); }
Bag.prototype.refill = function () {
  const bag = PIECES.slice();
  for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1));[bag[i], bag[j]] = [bag[j], bag[i]]; }
  this.queue.push(...bag);
};
Bag.prototype.next = function () { if (this.queue.length <= 7) this.refill(); return this.queue.shift(); };
Bag.prototype.peek = function (n) { while (this.queue.length < n + 7) this.refill(); return this.queue.slice(0, n); };

/* ===================== SCORING / ATTACK ===================== */
function clearScore(numCleared, isTspin, isMini) {
  if (!isTspin) return [0, 100, 300, 500, 800][numCleared] || 0;
  if (isMini) return [100, 200, 400][numCleared] || 400;
  return [400, 800, 1200, 1600][numCleared] || 1600;
}

// Garbage lines a clear sends to opponents (before combo/B2B bonuses).
function baseAttack(numCleared, isTspin, isMini) {
  if (isTspin) {
    if (isMini) return numCleared === 1 ? 1 : 2;
    return [0, 2, 4, 6][numCleared] || 0;
  }
  return [0, 0, 1, 2, 4][numCleared] || 0;
}
const COMBO_TABLE = [0, 0, 1, 1, 1, 2, 2, 3, 3, 4, 4, 4, 5];
function comboBonus(combo) { return COMBO_TABLE[Math.max(0, Math.min(combo, COMBO_TABLE.length - 1))]; }

/* ===================== GARBAGE ===================== */
/**
 * Spends `amount` outgoing attack lines against a queue of incoming
 * entries ({lines, ...}), oldest first. Mutates the queue and returns the
 * attack left over to send.
 */
function cancelGarbage(queue, amount) {
  while (amount > 0 && queue.length) {
    const used = Math.min(amount, queue[0].lines);
    queue[0].lines -= used;
    amount -= used;
    if (queue[0].lines <= 0) queue.shift();
  }
  return amount;
}

/** Pushes `lines` garbage rows (one shared hole column) in from the bottom. */
function insertGarbage(grid, lines, hole) {
  for (let i = 0; i < lines; i++) {
    grid.shift();
    const row = new Array(COLS).fill('G'); row[hole] = null;
    grid.push(row);
  }
}

/* ===================== TARGETING ===================== */
// Who your garbage goes to when there is more than one opponent.
const TARGET_MODES = ['rotate', 'leader', 'payback', 'random'];
const TARGET_LABELS = { rotate: 'ROTATE', leader: 'LEADER', payback: 'PAYBACK', random: 'RANDOM' };

/** `targets` = living opponents. Payback = whoever hit you last. */
function pickTarget(attacker, targets) {
  if (!targets.length) return null;
  const mode = attacker.targetMode;
  if (mode === 'leader') return targets.reduce((a, b) => (b.lines - a.lines || b.score - a.score) > 0 ? b : a);
  if (mode === 'random') return targets[Math.floor(Math.random() * targets.length)];
  if (mode === 'payback') {
    const last = targets.find(t => t.id === attacker.lastAttackerId);
    if (last) return last;
  }
  attacker.targetCursor %= targets.length;
  return targets[attacker.targetCursor++];
}

/* ===================== HANDICAP / SUDDEN DEATH ===================== */
// Per-player help: share of incoming garbage received, and how much slower pieces fall.
const HELP_LEVELS = [
  { label: 'Off', garbage: 1, gravity: 1 },
  { label: 'Some', garbage: 2 / 3, gravity: 1.3 },
  { label: 'Lots', garbage: 0.5, gravity: 1.7 }
];
const SUDDEN_DEATH = { START_MS: 180000, STAGE2_MS: 240000, RISE_EVERY_MS: 12000 };
/** 0 = normal play, 1 = attacks x1.5, 2 = attacks x2 and the floor rises. */
function suddenDeathStage(elapsed) {
  return elapsed >= SUDDEN_DEATH.STAGE2_MS ? 2 : elapsed >= SUDDEN_DEATH.START_MS ? 1 : 0;
}

/* ===================== GRAVITY / AUTO-SHIFT ===================== */
function gravityForLevel(level) { return Math.max(80, 800 - (level - 1) * 60); }

/**
 * Delayed auto-shift / auto-repeat, independent of frame rate.
 * state: {dir, t, charged}. Returns how many moves to make this frame
 * (Infinity = slide to the wall, when arr is 0). A change of direction
 * returns 1 immediately.
 */
function autoShift(state, dir, dt, das, arr) {
  if (!dir) { state.dir = 0; state.t = 0; state.charged = false; return 0; }
  if (state.dir !== dir) { state.dir = dir; state.t = 0; state.charged = false; return 1; }
  state.t += dt;
  let moves = 0;
  if (!state.charged) {
    if (state.t < das) return 0;
    state.charged = true; state.t -= das; moves = 1;
  }
  if (arr <= 0) { state.t = 0; return Infinity; }
  while (state.t >= arr) { state.t -= arr; moves++; }
  return moves;
}

if (typeof module !== 'undefined') {
  module.exports = {
    COLS, ROWS, HIDDEN, TOTAL_ROWS, PIECES, SHAPES, GameClock, Bag,
    emptyGrid, cellsForShape, gridCollides, tryRotation, detectTspin, isLockOut, clearFullRows,
    clearScore, baseAttack, comboBonus, cancelGarbage, insertGarbage, gravityForLevel, autoShift,
    TARGET_MODES, pickTarget, HELP_LEVELS, SUDDEN_DEATH, suddenDeathStage
  };
}
