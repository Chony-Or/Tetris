/**
 * arena.js
 * =====================================================================
 * Builds and scales the DOM for the player boards (1-4), always in one row.
 *
 *   1-2 players : hold/stats beside the board, next queue on the other
 *                 side; two players also get a score panel in the middle.
 *   3-4 players : compact columns - hold and next above the board, stats
 *                 below - so every board can use the full screen height.
 *
 * BASE_CELL : internal canvas resolution per block (px). Boards are scaled
 *             with CSS, so bigger = crisper.
 * FILL      : fraction (0-1) of each column the board may use.
 * MAX_SCALE : zoom ceiling per player count.
 * =====================================================================
 */
"use strict";

const ARENA_LAYOUT = {
  BASE_CELL: 32,
  FILL: 0.98,
  MAX_SCALE: { 1: 2.4, 2: 2.0, 3: 1.8, 4: 1.7 }
};

/** Scales every player card to fill its column, whatever the viewport. */
function fitArena() {
  const arena = document.getElementById('arena');
  if (!arena) return;
  const maxScale = ARENA_LAYOUT.MAX_SCALE[arena.dataset.players] || 1.5;
  arena.querySelectorAll('.pcard').forEach(card => {
    const inner = card.firstElementChild;
    if (!inner) return;
    const cw = card.clientWidth, ch = card.clientHeight;
    const iw = inner.offsetWidth, ih = inner.offsetHeight; // layout size: unaffected by transform
    if (!cw || !ch || !iw || !ih) return;
    const s = Math.min(Math.min(cw / iw, ch / ih) * ARENA_LAYOUT.FILL, maxScale);
    inner.style.setProperty('--fit', s.toFixed(4));
  });
}
window.addEventListener('resize', fitArena);
document.addEventListener('fullscreenchange', () => { fitArena(); setTimeout(fitArena, 150); });
window.addEventListener('orientationchange', () => setTimeout(fitArena, 200));
const arenaResizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => fitArena()) : null;
if (arenaResizeObserver) arenaResizeObserver.observe(document.getElementById('arena'));

function cardHtml(i, label, compact, reversed) {
  const cell = ARENA_LAYOUT.BASE_CELL;
  const bw = COLS * cell, bh = ROWS * cell;
  const color = PLAYER_COLORS[i - 1];

  const tag = `<div class="player-tag" style="color:${color}; text-shadow:0 0 14px ${color}88;"><span id="tag${i}">${label}</span><span class="series-pips" id="pips${i}"></span></div>`;
  const hold = (w, h) => `<div class="mini-box hold-box"><div class="mini-label">Hold</div>
    <canvas class="mini-canvas" id="holdCanvas${i}" width="${w}" height="${h}"></canvas></div>`;
  const next = (w, h) => `<div class="mini-box next-box"><div class="mini-label">Next</div>
    <canvas class="mini-canvas" id="nextCanvas${i}" width="${w}" height="${h}"></canvas></div>`;
  const item = `<div class="mini-box item-box hidden" id="itemBox${i}"><div class="mini-label">Item</div>
    <div class="item-slot" id="itemSlot${i}"><div class="item-slot-icon" id="itemIcon${i}"></div></div>
    <div class="item-name" id="itemName${i}"></div></div>`;
  const stats = `<div class="stats-box">
    <div class="row score-row"><span>Score</span><b id="score${i}">0</b></div>
    <div class="row"><span>Lines</span><b id="lines${i}">0</b></div>
    <div class="row"><span>Level</span><b id="level${i}">1</b></div>
    <div class="row pps-row"><span>PPS</span><b id="pps${i}">0.0</b></div>
  </div>`;
  const board = `<div class="board-frame" id="frame${i}" style="--pc:${color}">
    <canvas class="boardCanvas" id="boardCanvas${i}" width="${bw}" height="${bh}"></canvas>
    <div class="attack-warning" id="warn${i}">INCOMING!</div>
    <div class="garbage-amount" id="garbageAmount${i}"></div>
  </div>`;
  const pills = `<div class="b2b-combo"><div class="pill b2b" id="b2bPill${i}">B2B</div><div class="pill combo" id="comboPill${i}">COMBO x0</div></div>
    <div class="item-badges" id="itemBadges${i}"></div>`;
  // As tall as the board frame (canvas + 5px padding each side), not the whole row.
  const garbage = `<div class="garbage-col" style="align-self:flex-start;height:${bh + 10}px"><div class="garbage-fill" id="garbageFill${i}" style="height:0%"></div></div>`;

  if (compact) {
    return `<div class="pcard-inner compact">
      ${tag}
      <div class="top-strip">${hold(66, 46)}${next(248, 46)}</div>
      <div class="playrow">${board}${garbage}</div>
      <div class="status-line">${pills}</div>
      <div class="bottom-strip">${item}${stats}</div>
    </div>`;
  }
  return `<div class="pcard-inner">
    ${tag}
    <div class="playrow ${reversed ? 'rev' : ''}">
      <div class="side-panel">${hold(80, Math.round(bh * 0.14))}${item}${stats}</div>
      <div class="board-col">${board}${pills}</div>
      ${garbage}
      <div class="side-panel">${next(80, Math.round(bh * 0.5))}</div>
    </div>
  </div>`;
}

/** Middle column of a two-player match: series score and large point totals. */
function versusPanel() {
  const side = i => `<div class="vs-player" style="color:${PLAYER_COLORS[i - 1]}">
    <div class="vs-name">P${i}</div><div class="vs-points" id="vsPoints${i}">0</div></div>`;
  const panel = document.createElement('div');
  panel.className = 'vs-panel';
  panel.innerHTML = `${side(1)}<div class="vs-mid"><div class="vs-series" id="vsSeries">VS</div><div class="vs-goal" id="vsGoal"></div></div>${side(2)}`;
  return panel;
}

/** labels[i]: heading text for player i+1. */
function buildArena(n, labels) {
  const arena = document.getElementById('arena');
  arena.className = 'n' + n;
  arena.dataset.players = n;
  arena.innerHTML = '';
  if (typeof Effects !== 'undefined') Effects.boards = {};
  const cell = ARENA_LAYOUT.BASE_CELL;

  const refs = [];
  for (let i = 1; i <= n; i++) {
    const card = document.createElement('div');
    card.className = 'pcard';
    card.innerHTML = cardHtml(i, (labels && labels[i - 1]) || 'PLAYER ' + i, n > 2, n === 2 && i === 2);
    if (n === 2 && i === 2) arena.appendChild(versusPanel());
    arena.appendChild(card);
    const boardCanvasEl = card.querySelector('#boardCanvas' + i);
    refs.push({
      canvas: boardCanvasEl,
      holdCanvas: card.querySelector('#holdCanvas' + i),
      nextCanvas: card.querySelector('#nextCanvas' + i)
    });
    if (typeof Effects !== 'undefined') Effects.registerBoard(i, card.querySelector('#frame' + i), boardCanvasEl, cell);
  }
  fitArena();
  requestAnimationFrame(fitArena);
  if (arenaResizeObserver) arena.querySelectorAll('.pcard-inner').forEach(el => arenaResizeObserver.observe(el));
  return { refs, cell };
}
