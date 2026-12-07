/**
 * render.js
 * =====================================================================
 * Drawing for one player: board canvas, hold/next previews, side-panel
 * stats and incoming-garbage bar.
 * =====================================================================
 */
"use strict";

function pieceColor(type) {
  if (type === 'G' && Prefs.get('brightTheme')) return '#8088b0';
  return (Prefs.get('colorblind') ? COLORBLIND_COLORS : COLORS)[type];
}

Player.prototype.render = function () {
  const ctx = this.ctx, CELL = this.cell;
  const bright = Prefs.get('brightTheme');
  ctx.fillStyle = bright ? '#161c3d' : '#0b0a12'; ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
  ctx.strokeStyle = bright ? 'rgba(255,255,255,0.09)' : 'rgba(255,255,255,0.035)'; ctx.lineWidth = 1;
  ctx.beginPath();
  for (let c = 0; c <= COLS; c++) { ctx.moveTo(c * CELL, 0); ctx.lineTo(c * CELL, ROWS * CELL); }
  for (let r = 0; r <= ROWS; r++) { ctx.moveTo(0, r * CELL); ctx.lineTo(COLS * CELL, r * CELL); }
  ctx.stroke();

  for (let r = HIDDEN; r < TOTAL_ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (this.grid[r][c]) this.drawCell(ctx, c, r - HIDDEN, this.grid[r][c]);
    }
  }

  if (this.clearFlashTimer > 0) {
    ctx.globalAlpha = this.clearFlashTimer * (Prefs.get('reduceFlashing') ? 0.2 : 1);
    ctx.fillStyle = '#ffffff';
    this.clearFlashRows.forEach(r => { const vr = r - HIDDEN; if (vr >= 0) ctx.fillRect(0, vr * CELL, COLS * CELL, CELL); });
    ctx.globalAlpha = 1;
  }

  if (this.alive && this.current) {
    this.cellsFor(this.current, this.rotState, this.ghostY, this.py)
      .forEach(([r, c]) => { const vr = r - HIDDEN; if (vr >= 0) this.drawGhost(ctx, c, vr); });
    this.cellsFor(this.current, this.rotState, this.px, this.py)
      .forEach(([r, c]) => { const vr = r - HIDDEN; if (vr >= 0) this.drawCell(ctx, c, vr, this.current, this.isLocking); });
  }

  if (!this.alive) { ctx.fillStyle = 'rgba(6,5,10,0.7)'; ctx.fillRect(0, 0, this.canvas.width, this.canvas.height); }

  this.renderPreviews();
};

Player.prototype.drawCell = function (ctx, col, row, type, locking) {
  const CELL = this.cell; const x = col * CELL, y = row * CELL;
  ctx.fillStyle = pieceColor(type); ctx.fillRect(x + 1, y + 1, CELL - 2, CELL - 2);
  if (type === 'G') {
    ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(255,255,255,0.08)'; ctx.strokeRect(x + 3, y + 3, CELL - 6, CELL - 6);
  } else {
    ctx.fillStyle = 'rgba(255,255,255,0.28)'; ctx.fillRect(x + 1, y + 1, CELL - 2, 4);
    ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.fillRect(x + 1, y + CELL - 6, CELL - 2, 5);
    // Letter marks so pieces can be told apart without relying on color.
    if (Prefs.get('colorblind')) {
      ctx.fillStyle = 'rgba(0,0,0,0.7)'; ctx.font = `700 ${Math.round(CELL * 0.5)}px sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(type, x + CELL / 2, y + CELL / 2 + 1);
    }
  }
  if (locking) { ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 2; ctx.strokeRect(x + 2, y + 2, CELL - 4, CELL - 4); }
};

Player.prototype.drawGhost = function (ctx, col, row) {
  const CELL = this.cell; const x = col * CELL, y = row * CELL;
  ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 2; ctx.strokeRect(x + 2, y + 2, CELL - 4, CELL - 4);
};

// Draws a spawn-orientation piece centred at (cx, cy).
function drawPreviewPiece(ctx, type, size, cx, cy) {
  const shape = SHAPES[type][0];
  const rs = shape.map(c => c[0]), cs = shape.map(c => c[1]);
  const minR = Math.min(...rs), minC = Math.min(...cs);
  const w = (Math.max(...cs) - minC + 1) * size, h = (Math.max(...rs) - minR + 1) * size;
  const ox = cx - w / 2, oy = cy - h / 2;
  ctx.fillStyle = pieceColor(type);
  shape.forEach(([r, c]) => ctx.fillRect(ox + (c - minC) * size + 1, oy + (r - minR) * size + 1, size - 2, size - 2));
}

Player.prototype.renderPreviews = function () {
  const hidden = typeof ItemsSystem !== 'undefined' && ItemsSystem.isBlackedOut(this);
  // Side layout stacks the queue downwards; compact (3-4P) lays it out left to right.
  const draw = (ctx, canvas, types, size) => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const across = types.length > 1 && canvas.width > canvas.height;
    const slot = (across ? canvas.width : canvas.height) / types.length;
    types.forEach((type, i) => {
      const cx = across ? i * slot + slot / 2 : canvas.width / 2;
      const cy = across ? canvas.height / 2 : i * slot + slot / 2;
      if (hidden) {
        ctx.fillStyle = '#8b87a0'; ctx.font = '700 22px sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('?', cx, cy);
      } else if (type) drawPreviewPiece(ctx, type, size, cx, cy);
    });
  };
  const compact = this.nextCanvas.width > this.nextCanvas.height;
  draw(this.holdCtx, this.holdCanvas, [this.holdPiece], compact ? 14 : Math.round(this.cell * 0.56));
  draw(this.nextCtx, this.nextCanvas, this.bag.peek(compact ? 4 : 5), compact ? 14 : Math.round(this.cell * 0.5));
};

function fadeEffects(p, dt) {
  if (p.clearFlashTimer > 0) {
    p.clearFlashTimer = Math.max(0, p.clearFlashTimer - dt * 0.0072);
    if (p.clearFlashTimer === 0) p.clearFlashRows = [];
  }
}

function setText(id, value) {
  const el = document.getElementById(id);
  if (el && el.textContent !== String(value)) el.textContent = value;
}

/** Updates a player's stats and frame state. Returns true if the stack is near the top. */
function renderSidePanels(p, playing) {
  const id = p.id;
  const frame = document.getElementById('frame' + id);
  if (!frame) return false;
  setText('score' + id, p.score.toLocaleString());
  setText('lines' + id, p.lines);
  setText('level' + id, p.level);
  const secs = (GameClock.now() - p.startTime) / 1000;
  setText('pps' + id, p.piecesPlaced > 0 && secs > 0 ? (p.piecesPlaced / secs).toFixed(1) : '0.0');

  const b2bPill = document.getElementById('b2bPill' + id);
  if (p.b2b > 1) setText('b2bPill' + id, 'B2B x' + (p.b2b - 1));
  b2bPill.classList.toggle('show', p.b2b > 1);
  if (p.combo > 0) setText('comboPill' + id, 'COMBO x' + p.combo);
  document.getElementById('comboPill' + id).classList.toggle('show', p.combo > 0);

  const aiming = playing && p.alive && MatchManager.opponentsOf(p).length > 1;
  setText('target' + id, aiming ? '🎯 ' + TARGET_LABELS[p.targetMode] : '');

  let stackTop = TOTAL_ROWS;
  for (let r = HIDDEN; r < TOTAL_ROWS; r++) { if (p.grid[r].some(c => c)) { stackTop = r; break; } }
  const inDanger = p.alive && (stackTop - HIDDEN) < 4;
  frame.classList.toggle('danger', inDanger);
  frame.classList.toggle('dead', !p.alive);
  frame.classList.toggle('afk', p.alive && playing && (GameClock.now() - p.lastActionAt) > 20000);
  return inDanger;
}

function updateGarbageBars(players) {
  players.forEach(p => {
    const fill = document.getElementById('garbageFill' + p.id);
    if (fill) fill.style.height = Math.min(100, (p.pendingGarbageTotal / ROWS) * 100) + '%';
  });
}
