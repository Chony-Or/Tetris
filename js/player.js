/**
 * player.js
 * =====================================================================
 * One player's board: current/held/next pieces, movement, locking,
 * scoring, incoming garbage and gravity. Rules come from rules.js; the
 * drawing code is in render.js.
 * =====================================================================
 */
"use strict";

const LOCK_DELAY_MS = 500;
const MAX_LOCK_RESETS = 15;

function Player(id, els, assignment, cell) {
  this.id = id;
  this.els = els; // {canvas, holdCanvas, nextCanvas}
  this.assignment = assignment; // { type:'keyboard'|'gamepad'|'bot', ... }
  this.cell = cell;
  this.team = id; // same number = same side; MatchManager overrides this in team mode
  this.targetCursor = 0; // round-robin cursor used when choosing an attack target

  this.canvas = els.canvas; this.ctx = this.canvas.getContext('2d');
  this.holdCanvas = els.holdCanvas; this.holdCtx = this.holdCanvas.getContext('2d');
  this.nextCanvas = els.nextCanvas; this.nextCtx = this.nextCanvas.getContext('2d');

  this.reset();
}

Player.prototype.reset = function () {
  this.grid = emptyGrid();
  this.bag = new Bag();
  this.current = null; this.holdPiece = null; this.canHold = true;
  this.rotState = 0; this.px = 0; this.py = 0;
  // Bumped every time `current` becomes a new piece to act on (spawn or
  // hold swap). aiController.js watches this to know when to re-plan.
  this.spawnSeq = 0;

  this.score = 0; this.lines = 0; this.level = 1; this.combo = -1; this.b2b = 0;
  this.piecesPlaced = 0; this.attacksSent = 0; this.keysPressed = 0;
  this.garbageReceived = 0; this.highestCombo = 0;
  this.linesBlocked = 0; this.kos = 0;
  this.targetMode = this.targetMode || 'rotate'; // kept between rounds
  this.lastAttackerId = null; this.lastAttackedAt = 0;
  this.helpCarry = 0; // fractions of garbage saved up under a handicap
  this.eliminated = false; this.placement = null; this.timeSurvivedMs = 0;

  this.garbageQueue = []; // [{lines, hole, readyAt, fromId}]
  this.pendingAttackOut = 0;

  this.gravityTimer = 0; this.gravityInterval = gravityForLevel(1);
  this.lockTimer = 0; this.lockResets = 0; this.isLocking = false; this.softDropping = false;
  this.shift = { dir: 0, t: 0, charged: false };

  this.tspinCandidate = null;
  this.topOut = false; this.alive = true;

  this.ghostY = 0;
  this.startTime = GameClock.now();
  this.lastActionAt = GameClock.now();

  this.clearFlashRows = []; this.clearFlashTimer = 0;

  if (typeof ItemsSystem !== 'undefined') ItemsSystem.resetPlayerState(this.id);

  this.spawnNext();
};

Object.defineProperty(Player.prototype, 'help', {
  get() { return HELP_LEVELS[(this.assignment && this.assignment.help) || 0]; }
});

Object.defineProperty(Player.prototype, 'pendingGarbageTotal', {
  get() { return this.garbageQueue.reduce((a, g) => a + g.lines, 0); }
});

Player.prototype.die = function () { this.topOut = true; this.alive = false; };

// Puts `current` at the spawn point, nudging up one row if blocked. Tops out if there is no room.
Player.prototype._placeAtSpawn = function () {
  this.rotState = 0; this.px = HIDDEN - 1; this.py = 3;
  this.lockTimer = 0; this.isLocking = false; this.lockResets = 0; this.gravityTimer = 0;
  this.tspinCandidate = null;
  this.spawnSeq++;
  if (this.checkCollision(this.px, this.py, this.rotState)) {
    if (!this.checkCollision(this.px - 1, this.py, this.rotState)) this.px -= 1;
    else this.die();
  }
  this.updateGhost();
};

Player.prototype.spawnNext = function () {
  this.current = this.bag.next();
  this.canHold = true;
  this._placeAtSpawn();
};

Player.prototype.cellsFor = function (type, rot, px, py) { return cellsForShape(type, rot, px, py); };
Player.prototype.checkCollision = function (px, py, rot) { return gridCollides(this.grid, this.current, rot, px, py); };

// Recomputes the ghost-piece landing row.
Player.prototype.updateGhost = function () {
  let gy = this.px;
  while (!this.checkCollision(gy + 1, this.py, this.rotState)) gy++;
  this.ghostY = gy;
};

Player.prototype.move = function (dx) {
  if (!this.alive) return false;
  this.lastActionAt = GameClock.now();
  if (this.checkCollision(this.px, this.py + dx, this.rotState)) return false;
  this.py += dx;
  this.tspinCandidate = null; // a T-spin only counts if rotation was the last movement
  this.updateGhost(); this.resetLockIfGrounded(); AudioManager.move();
  return true;
};

// Moving or rotating while resting on a surface restarts the lock delay (limited).
Player.prototype.resetLockIfGrounded = function () {
  if (this.checkCollision(this.px + 1, this.py, this.rotState) && this.lockResets < MAX_LOCK_RESETS) {
    this.lockTimer = 0; this.lockResets++;
  }
};

/** One row of gravity or soft drop. */
Player.prototype.stepDown = function (soft) {
  if (this.checkCollision(this.px + 1, this.py, this.rotState)) return false;
  this.px++;
  this.tspinCandidate = null;
  if (soft) { this.score += 1; AudioManager.softdrop(); }
  return true;
};

Player.prototype.hardDrop = function () {
  if (!this.alive) return;
  // While the power-up picker is open, "up" selects the previous option instead.
  if (typeof ItemsSystem !== 'undefined' && ItemsSystem.interceptPickerVertical(this, -1)) return;
  this.lastActionAt = GameClock.now();
  const startRow = this.px;
  let dist = 0;
  while (!this.checkCollision(this.px + 1, this.py, this.rotState)) { this.px++; dist++; }
  if (dist > 0) this.tspinCandidate = null;
  this.score += dist * 2; AudioManager.harddrop();
  if (typeof Effects !== 'undefined' && dist > 0) Effects.hardDrop(this.id, startRow, this.px, this.py, this.cell);
  this.lockPiece();
};

// dir: 1 = CW, -1 = CCW, 2 = 180.
Player.prototype.tryRotate = function (dir) {
  if (!this.alive) return false;
  if (typeof ItemsSystem !== 'undefined' &&
      (ItemsSystem.interceptRotate(this) || ItemsSystem.isRotationLocked(this))) return false;
  this.lastActionAt = GameClock.now();
  const result = tryRotation(this.grid, this.current, this.rotState, this.px, this.py, dir);
  if (!result) return false;
  this.px = result.px; this.py = result.py; this.rotState = result.rot;
  this.tspinCandidate = this.current === 'T'
    ? detectTspin(this.grid, this.rotState, this.px, this.py, result.kickIndex) : null;
  this.updateGhost(); this.resetLockIfGrounded(); AudioManager.rotate();
  return true;
};

Player.prototype.hold = function () {
  if (!this.alive) return;
  // 4-row power-up picker: HOLD confirms the highlighted choice.
  if (typeof ItemsSystem !== 'undefined' && ItemsSystem.interceptHold(this)) return;
  if (!this.canHold) return;
  this.lastActionAt = GameClock.now();
  AudioManager.hold();
  if (typeof Effects !== 'undefined') Effects.holdPulse(this.id);
  const cur = this.current;
  if (this.holdPiece === null) { this.holdPiece = cur; this.spawnNext(); }
  else {
    this.current = this.holdPiece; this.holdPiece = cur;
    this._placeAtSpawn();
  }
  this.canHold = false;
};

/**
 * Locks the current piece, clears lines, scores the result and sets
 * `pendingAttackOut` for handleGarbageTransfer(). Queued garbage lands
 * here, after a lock that cleared nothing.
 */
Player.prototype.lockPiece = function () {
  if (!this.alive) return;
  const cells = this.cellsFor(this.current, this.rotState, this.px, this.py);
  for (const [r, c] of cells) { if (r >= 0 && r < TOTAL_ROWS) this.grid[r][c] = this.current; }

  const isTspin = this.current === 'T' && !!this.tspinCandidate;
  const isMini = isTspin && this.tspinCandidate === 'mini';
  const clearedRows = clearFullRows(this.grid);
  const numCleared = clearedRows.length;

  AudioManager.lock();
  if (typeof Effects !== 'undefined') Effects.pieceLock(this.id, cells, this.cell);

  if (numCleared > 0) {
    this.clearFlashRows = clearedRows; this.clearFlashTimer = 1;
    this.lines += numCleared;
    AudioManager.clear(numCleared);
    if (typeof Effects !== 'undefined') Effects.lineClear(this.id, clearedRows, numCleared);
  }
  if (isTspin) AudioManager.tspin();

  const base = clearScore(numCleared, isTspin, isMini);
  const isDifficult = isTspin || numCleared === 4;
  let b2bBonus = 0, wasB2BChain = false;
  if (numCleared > 0) {
    if (isDifficult) { if (this.b2b > 0) { b2bBonus = Math.floor(base * 0.5); wasB2BChain = true; } this.b2b++; }
    else this.b2b = 0;
    this.combo++;
  } else this.combo = -1;
  this.score += (base + b2bBonus) * this.level;
  if (this.combo > 0) {
    this.score += 50 * this.combo * this.level;
    this.highestCombo = Math.max(this.highestCombo, this.combo);
    AudioManager.combo(this.combo);
    if (typeof Effects !== 'undefined') Effects.combo(this.id, this.combo);
  }
  if (wasB2BChain) {
    AudioManager.backToBack();
    if (typeof Effects !== 'undefined') Effects.backToBack(this.id, this.b2b - 1);
  }

  this.piecesPlaced++;

  if (numCleared > 0) {
    const isPerfectClear = this.grid.every(row => row.every(c => c === null));
    if (isPerfectClear) {
      this.score += ([0, 800, 1200, 1800, 2000][numCleared] || 800) * this.level;
      AudioManager.perfectClear();
    }
    let atk = baseAttack(numCleared, isTspin, isMini) + comboBonus(this.combo);
    if (isDifficult && this.b2b > 1) atk += 1;
    if (isPerfectClear) atk += 10;
    if (atk > 0) { this.pendingAttackOut += atk; this.attacksSent += atk; }

    vibrationManager.rumbleAttack(this.id, numCleared, numCleared === 4 && wasB2BChain);
    if (this.combo > 1) vibrationManager.rumbleCombo(this.id);
    if (typeof ItemsSystem !== 'undefined') ItemsSystem.onLineClear(this, { numCleared, isTspin, combo: this.combo });
  } else {
    if (isLockOut(cells)) { this.die(); return; }
    this.applyGarbage();
  }

  this.spawnNext();
};

/**
 * Queues incoming garbage. It waits GARBAGE_DELAY_MS (the warning window),
 * can be cancelled by your own attacks, and lands on a later lock.
 * Returns the number of lines queued: 0 if a Shield/Reflect or the
 * player's handicap absorbed it.
 */
Player.prototype.receiveGarbage = function (amount, fromId, reflected) {
  if (amount <= 0) return 0;
  if (typeof ItemsSystem !== 'undefined' && ItemsSystem.interceptGarbage(this, amount, fromId, reflected)) return 0;
  this.helpCarry += amount * this.help.garbage;
  const lines = Math.floor(this.helpCarry + 1e-9);
  this.helpCarry -= lines;
  if (!lines) return 0;
  if (fromId && fromId !== this.id) { this.lastAttackerId = fromId; this.lastAttackedAt = GameClock.now(); }
  this.garbageQueue.push({
    lines, hole: Math.floor(Math.random() * COLS),
    readyAt: GameClock.now() + GARBAGE_DELAY_MS, fromId: fromId || null
  });
  return lines;
};

Player.prototype.applyGarbage = function () {
  // Invincibility holds garbage back until it ends.
  if (typeof ItemsSystem !== 'undefined' && ItemsSystem.isInvincible(this)) return;
  const now = GameClock.now();
  let total = 0;
  this.garbageQueue = this.garbageQueue.filter(g => {
    if (g.readyAt > now || total >= ROWS) return true;
    const lines = Math.min(g.lines, ROWS - total);
    insertGarbage(this.grid, lines, g.hole);
    total += lines;
    return false;
  });
  if (!total) return;
  this.garbageReceived += total;
  vibrationManager.rumbleGarbageImpact(this.id, total);
  AudioManager.garbageImpact();
  if (typeof Effects !== 'undefined') Effects.garbageImpact(this.id, total);
};

// A player's own actions sound from that player's side of the screen.
['move', 'tryRotate', 'hold', 'hardDrop', 'lockPiece', 'stepDown', 'applyGarbage'].forEach(name => {
  const action = Player.prototype[name];
  Player.prototype[name] = function (...args) {
    return AudioManager.fromPlayer(this.id, () => action.apply(this, args));
  };
});

/** Advances gravity and lock delay by dt ms. Only called while the match is playing. */
function updatePlayerPhysics(p, dt) {
  if (!p.alive) return;
  // The power-up picker freezes this player's gravity and lock delay.
  if (typeof ItemsSystem !== 'undefined' && ItemsSystem.isPickerOpen(p)) return;

  if (p.checkCollision(p.px + 1, p.py, p.rotState)) {
    p.isLocking = true; p.lockTimer += dt;
    if (p.lockTimer >= LOCK_DELAY_MS) { p.lockPiece(); p.isLocking = false; p.lockTimer = 0; }
    return;
  }
  p.isLocking = false; p.lockTimer = 0;
  const mult = (typeof ItemsSystem !== 'undefined') ? ItemsSystem.gravityMultiplier(p) : 1;
  let interval = p.gravityInterval * mult * p.help.gravity;
  if (p.softDropping) interval /= Prefs.get('sdf');
  // Time saved up at a slower speed (before soft drop or Heavy) must not turn into a jump.
  p.gravityTimer = Math.min(p.gravityTimer, interval) + dt;
  while (p.gravityTimer >= interval) {
    p.gravityTimer -= interval;
    if (!p.stepDown(p.softDropping)) { p.gravityTimer = 0; break; }
  }
}
