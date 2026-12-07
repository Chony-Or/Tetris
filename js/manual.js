"use strict";

const ManualGuide = {
  overlay: null,
  activeTab: 'play',
  selectedItem: 'SHIELD',
  demoTimers: [],
  tabPollFrame: 0,
  previousBumpers: {},
  practice: null,
  pieceIndex: 0,

  PIECES: [
    { name: 'T', color: '196,107,255', cells: [[0, 1], [1, 0], [1, 1], [1, 2]] },
    { name: 'I', color: '107,214,255', cells: [[1, 0], [1, 1], [1, 2], [1, 3]] },
    { name: 'L', color: '255,157,61', cells: [[0, 2], [1, 0], [1, 1], [1, 2]] },
    { name: 'O', color: '255,210,95', cells: [[0, 1], [0, 2], [1, 1], [1, 2]] },
    { name: 'S', color: '95,255,143', cells: [[0, 1], [0, 2], [1, 0], [1, 1]] },
    { name: 'J', color: '62,230,217', cells: [[0, 0], [1, 0], [1, 1], [1, 2]] },
    { name: 'Z', color: '255,84,112', cells: [[0, 0], [0, 1], [1, 1], [1, 2]] }
  ],

  init() {
    if (this.overlay) return;
    this.overlay = document.createElement('section');
    this.overlay.id = 'manualOverlay';
    this.overlay.className = 'manual-overlay hidden';
    this.overlay.setAttribute('aria-label', 'Game manual');
    this.overlay.innerHTML = `
      <div class="manual-window">
        <header class="manual-head">
          <div><div class="manual-kicker">FIELD GUIDE / TETRIS AI</div><div class="manual-title">Game Manual</div><div class="manual-subtitle">Rules, controls, power-ups, and a practice board</div></div>
          <span class="manual-kicker">01 / PLAY</span>
        </header>
        <nav class="manual-nav" aria-label="Manual sections">
          <button class="manual-tab tab-btn active" data-tab="play">How to Play</button>
          <button class="manual-tab tab-btn" data-tab="items">Power-ups</button>
          <button class="manual-tab tab-btn" data-tab="practice">Practice</button>
        </nav>
        <main class="manual-content" id="manualContent"></main>
        <footer class="manual-footer"><span>LB / RB: CHANGE PAGE &nbsp; ARROWS: NAVIGATE &nbsp; A / ENTER: SELECT &nbsp; B / ESC: CLOSE</span><button class="btn manual-close" data-action="close">Close</button></footer>
      </div>`;
    document.body.appendChild(this.overlay);
    this.overlay.addEventListener('click', (event) => this._onClick(event));
  },

  open() {
    this.init();
    this._render();
    this.overlay.classList.remove('hidden');
    this.previousBumpers = {};
    this.tabPollFrame = requestAnimationFrame(this._pollPageTabs.bind(this));
    FocusNav.push(this.overlay, () => this.close());
  },

  close() {
    if (!this.overlay || this.overlay.classList.contains('hidden')) return;
    this.overlay.classList.add('hidden');
    this.demoTimers.forEach(clearTimeout);
    this.demoTimers = [];
    cancelAnimationFrame(this.tabPollFrame);
    this.tabPollFrame = 0;
    this.previousBumpers = {};
    FocusNav.pop();
  },

  _pollPageTabs() {
    if (!this.overlay || this.overlay.classList.contains('hidden')) return;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let direction = 0;
    for (let i = 0; i < pads.length; i++) {
      const pad = pads[i];
      if (!pad) continue;
      const previous = this.previousBumpers[i] || {};
      const lb = !!(pad.buttons[4] && pad.buttons[4].pressed);
      const rb = !!(pad.buttons[5] && pad.buttons[5].pressed);
      if (!direction && lb && !previous.lb) direction = -1;
      if (!direction && rb && !previous.rb) direction = 1;
      this.previousBumpers[i] = { lb, rb };
    }
    if (direction) this._cycleTab(direction);
    this.tabPollFrame = requestAnimationFrame(this._pollPageTabs.bind(this));
  },

  _cycleTab(direction) {
    const tabs = ['play', 'items', 'practice'];
    const index = tabs.indexOf(this.activeTab);
    this.activeTab = tabs[(index + direction + tabs.length) % tabs.length];
    if (window.AudioManager) AudioManager.navMove();
    this._render();
  },

  _render() {
    this.overlay.querySelectorAll('.manual-tab').forEach((tab) => {
      const active = tab.dataset.tab === this.activeTab;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', String(active));
    });
    const subtitle = this.overlay.querySelector('.manual-head .manual-kicker:last-child');
    subtitle.textContent = this.activeTab === 'play' ? '01 / PLAY' : this.activeTab === 'items' ? '02 / POWER-UPS' : '03 / PRACTICE';
    const content = this.overlay.querySelector('#manualContent');
    if (this.activeTab === 'items') this._renderItems(content);
    else if (this.activeTab === 'practice') this._renderPractice(content);
    else this._renderPlay(content);
    FocusNav.refresh(true);
  },

  _renderPlay(content) {
    content.innerHTML = `
      <section class="manual-hero">
        <div class="manual-callout"><h2>Build. Clear. Survive.</h2><p>Move falling tetrominoes into place and complete horizontal rows. Cleared rows score points and can send garbage to opponents. In solo play, keep stacking without topping out; in battle, be the last player standing.</p></div>
        <div class="manual-stat"><b>4 lines</b><span>One Tetris clear scores 800 base points and sends a strong garbage attack. Hard clears can extend back-to-back pressure.</span></div>
      </section>
      <section class="manual-grid">
        <article class="manual-card"><h3>Place pieces</h3><p>Move left or right, rotate to fit gaps, then drop. A soft drop speeds descent; a hard drop locks the piece immediately.</p></article>
        <article class="manual-card"><h3>Clear rows</h3><p>Fill every cell in a horizontal row to clear it. Multiple rows, T-spins, combos, and perfect clears earn more score or attack.</p></article>
        <article class="manual-card"><h3>Manage the stack</h3><p>Keep the pile low and leave room to maneuver. Garbage arrives as rows with a hole; stack toward the opening instead of sealing it.</p></article>
      </section>
      <section class="manual-controls">
        <article class="manual-control-group"><h3>Keyboard / Left</h3><p>${keyboardLines('KB1').join('<br>')}</p></article>
        <article class="manual-control-group"><h3>Keyboard / Right</h3><p>${keyboardLines('KB2').join('<br>')}</p></article>
        <article class="manual-control-group"><h3>Gamepad</h3><p>${GAMEPAD_LINES.join('<br>')}</p></article>
      </section>
      <div class="manual-note"><p><strong>Match pace:</strong> by default everyone shares the speed set by the leader's line count (one level per 10 lines); Match Setup can give each player their own. <strong>Help</strong> gives a player slower pieces and less garbage. In 3–4 player games, <strong>R</strong>, <strong>N</strong> or <strong>Back / Select</strong> chooses who your garbage hits. <strong>Sudden death</strong> makes attacks stronger after 3 minutes, and the floor rises after 4. <strong>Garbage</strong> waits a moment before landing, and your own attacks cancel it. <strong>Modes:</strong> Battle, 2v2 Teams, 40-Line Sprint and 2-Minute Score Attack, with best-of-3 or 5 series. Open the <strong>Practice</strong> tab to move, rotate, and drop sample pieces without affecting a match.</p></div>`;
  },

  _renderItems(content) {
    this.demoTimers.forEach(clearTimeout);
    this.demoTimers = [];
    if (typeof ItemsSystem !== 'undefined') ItemsSystem.loadSettings();
    const defs = typeof ITEM_DEFS === 'undefined' ? {} : ITEM_DEFS;
    const entries = Object.values(defs);
    const selected = defs[this.selectedItem] || entries[0];
    const dropScale = typeof ItemsSystem !== 'undefined' ? ItemsSystem.ACQUIRE_CHANCE : 1;
    const dropRates = [1, 2, 3].map(rows => Math.round(ITEM_CONFIG.ACQUIRE_CHANCE_BY_ROWS[rows] * dropScale * 100));
    const itemLines = typeof ItemsSystem !== 'undefined' ? ItemsSystem.LINES_TO_QUALIFY : 1;
    const invincibilitySeconds = typeof ITEM_CONFIG !== 'undefined' ? ITEM_CONFIG.INVINCIBILITY_MS / 1000 : 10;
    const pickerSeconds = typeof ITEM_CONFIG !== 'undefined' ? ITEM_CONFIG.PICKER_MS / 1000 : 10;
    const list = entries.map((item) => `
      <button class="btn manual-item-btn ${item.id === (selected && selected.id) ? 'selected' : ''}" data-item="${item.id}" style="--item-rgb:${item.color}">
        <span class="manual-item-icon">${item.icon}</span><span><span class="manual-item-name">${item.label}</span><span class="manual-item-kind">TIER ${item.tier} · ${item.kind === 'self' ? 'Self effect' : 'Targets the leader'}</span></span>
      </button>`).join('');
    const itemContent = selected ? `
      <div class="manual-item-detail-head"><span class="manual-item-detail-icon">${selected.icon}</span><div><h2>${selected.label}</h2><p>${selected.kind === 'self' ? 'Helps your board' : 'Affects the leading opponent'}</p></div></div>
      <p>${selected.desc}</p>
    ` : '<h2>Power-ups unavailable</h2><p>Item definitions could not be loaded.</p>';
    content.innerHTML = `
      <div class="manual-hero manual-item-intro"><div class="manual-callout"><h2>Earn a boost. Spend it wisely.</h2><p>Items are optional and off by default. Settings sets the minimum clear for random drops (currently ${itemLines} row${itemLines === 1 ? '' : 's'}); larger clears unlock stronger tiers. A four-row clear pauses gravity for ${pickerSeconds}s while choosing and grants ${invincibilitySeconds}s of invincibility. In the picker, D-pad up/down selects; A or HOLD confirms.</p></div><div class="manual-stat"><b>${dropRates[0]} / ${dropRates[1]} / ${dropRates[2]}%</b><span>Drop chance after 1 / 2 / 3 rows. The Settings chance slider scales these rates. Four-row clears always trigger the bonus.</span></div></div>
      <div class="manual-item-layout"><nav class="manual-item-list" aria-label="Power-up list">${list}</nav><div class="manual-item-side"><section class="manual-item-detail">${itemContent}</section>${selected ? this._duelSampleMarkup(selected) : ''}</div></div>`;
    if (selected) this._scheduleDuelDemo();
  },

  _scheduleDuelDemo() {
    const timer = setTimeout(() => {
      this.demoTimers = this.demoTimers.filter(activeTimer => activeTimer !== timer);
      if (this.activeTab === 'items' && this.overlay && !this.overlay.classList.contains('hidden')) this._tryItem();
    }, 450);
    this.demoTimers.push(timer);
  },

  _duelSampleMarkup(item) {
    const invincibilitySeconds = typeof ITEM_CONFIG !== 'undefined' ? ITEM_CONFIG.INVINCIBILITY_MS / 1000 : 10;
    const pickerSeconds = typeof ITEM_CONFIG !== 'undefined' ? ITEM_CONFIG.PICKER_MS / 1000 : 10;
    const board = (player) => {
      const cells = Array.from({ length: 140 }, (_, index) => {
        const row = Math.floor(index / 10), col = index % 10;
        const filled = row >= 10 && (player === 1 ? col !== 3 : col !== 6);
        return `<span class="manual-duel-cell ${filled ? 'filled' : ''}" data-cell="${index}"></span>`;
      }).join('');
      const isSlowPiece = item.id === 'SLOWMO' && player === 1;
      const isHeavyPiece = item.id === 'HEAVY' && player === 2;
      const fallingPiece = isSlowPiece || isHeavyPiece
        ? `<div class="manual-falling-piece ${isSlowPiece ? 'slow-piece' : 'heavy-piece'}" aria-hidden="true"><span class="manual-falling-cell" style="grid-area:3/5"></span><span class="manual-falling-cell" style="grid-area:3/6"></span><span class="manual-falling-cell" style="grid-area:4/5"></span><span class="manual-falling-cell" style="grid-area:4/6"></span></div>`
        : '';
      const role = player === 1 ? (item.id === 'SHIELD' ? 'Shield holder' : 'Uses item') : (item.kind === 'offense' ? 'Leader / target' : 'Other player');
      const shield = item.id === 'SHIELD' && player === 1 ? '<span class="manual-duel-shield">SHIELD READY</span>' : '';
      const pickerIcons = ['SHIELD', 'GARBAGE_PLUS', 'BLAST'];
      const bonusPicker = player === 1 ? `<span class="manual-tetris-invincible">INVINCIBLE · ${invincibilitySeconds}s</span><div class="manual-tetris-picker">GRAVITY PAUSED · ${pickerSeconds}s TO PICK<div class="manual-tetris-picker-icons">${pickerIcons.map(id => ITEM_DEFS[id]).map(def => `<span class="${def.id === 'BLAST' ? 'selected' : ''}">${def.icon}</span>`).join('')}</div><span>↑ / ↓ choose · A / HOLD confirms · protected ${invincibilitySeconds}s</span></div>` : '';
      const status = item.id === 'SHIELD' && player === 1 ? 'Incoming hit will be blocked' : 'Stack shown before item use';
      return `<div class="manual-duel-player" data-player="${player}"><div class="manual-duel-name"><span>PLAYER ${player}</span><span class="manual-duel-role">${role}</span></div><div class="manual-duel-board">${cells}${shield}${fallingPiece}${bonusPicker}</div><div class="manual-duel-status">${status}</div></div>`;
    };
    const caption = item.id === 'SHIELD'
      ? 'Player 2 sends an attack. Player 1’s Shield absorbs it; their stack stays unchanged.'
      : item.id === 'GARBAGE_PLUS'
        ? 'Player 1 uses Garbage+. Two garbage rows rise on the leader’s board, each with a gap.'
        : `${item.label} is used by Player 1. Watch the affected board when you run the sample.`;
    const source = item.id === 'SHIELD' ? '✦' : item.icon;
    return `<section class="manual-duel"><div class="manual-duel-head"><h3>Two-player sample</h3><span class="manual-item-kind">SIMULATED MATCH / NO GAME STATE CHANGES</span></div><div class="manual-duel-stage" id="manualDuelStage" data-item="${item.id}" data-phase="ready">${board(1)}${board(2)}<span class="manual-duel-projectile" aria-hidden="true">${source}</span></div><p class="manual-duel-caption" id="manualDuelCaption" aria-live="polite">${caption}</p><div class="manual-duel-controls"><button class="btn primary" data-action="run-duel">↻ Replay item</button><button class="btn" data-action="run-tetris">4-row bonus</button></div></section>`;
  },

  _renderPractice(content) {
    content.innerHTML = `
      <div class="manual-practice-layout">
        <div><h2>Practice placement</h2><p>Try to fit the piece into the sample stack. This sandbox pauses until you press a control, so you can experiment at your own pace.</p>
          <div class="manual-practice-board" id="manualPracticeBoard" aria-label="Interactive Tetris practice board"></div>
          <div class="manual-practice-stats"><span>LINES <b id="manualPracticeLines">0</b></span><span>SCORE <b id="manualPracticeScore">0</b></span></div>
        </div>
        <div><h3>Piece controls</h3><div class="manual-practice-actions">
          <button class="btn" data-action="left" aria-label="Move piece left">← Left</button><button class="btn" data-action="right" aria-label="Move piece right">Right →</button>
          <button class="btn" data-action="rotate" aria-label="Rotate piece">Rotate ↻</button><button class="btn primary" data-action="drop">Hard drop</button>
          <button class="btn" data-action="reset-practice">Reset</button>
        </div><div class="manual-note"><p id="manualPracticeHint"><strong>Tip:</strong> line up the active piece over an opening. Rotation changes its orientation; a hard drop locks it and checks for full rows.</p></div>
          <h3 style="margin-top:16px">Item sample</h3><p>Open <strong>Power-ups</strong>, choose an item, then select <strong>Try sample</strong> to see its effect preview.</p>
        </div>
      </div>`;
    this._resetPractice();
  },

  _resetPractice() {
    this.practice = { grid: Array.from({ length: 14 }, () => Array(10).fill(0)), piece: 0, x: 3, y: 0, rotation: 0, lines: 0, score: 0 };
    this.practice.grid[12] = [1, 1, 0, 0, 1, 1, 1, 1, 1, 1];
    this.practice.grid[13] = [1, 1, 1, 1, 0, 0, 1, 1, 1, 1];
    this.pieceIndex = 0;
    this._renderPracticeBoard();
  },

  _pieceCells() {
    const piece = this.PIECES[this.practice.piece];
    return piece.cells.map(([row, col]) => {
      let r = row, c = col;
      for (let turn = 0; turn < this.practice.rotation; turn++) [r, c] = [c, 3 - r];
      return [r, c];
    });
  },

  _collides(x, y, rotation) {
    const original = this.practice.rotation;
    this.practice.rotation = rotation;
    const cells = this._pieceCells();
    this.practice.rotation = original;
    return cells.some(([row, col]) => {
      const boardX = x + col, boardY = y + row;
      return boardX < 0 || boardX >= 10 || boardY >= 14 || (boardY >= 0 && this.practice.grid[boardY][boardX]);
    });
  },

  _renderPracticeBoard() {
    const board = this.overlay.querySelector('#manualPracticeBoard');
    if (!board || !this.practice) return;
    const active = new Set(this._pieceCells().map(([row, col]) => `${this.practice.y + row}:${this.practice.x + col}`));
    const piece = this.PIECES[this.practice.piece];
    board.innerHTML = this.practice.grid.map((row, r) => row.map((cell, c) => {
      const isActive = active.has(`${r}:${c}`);
      const style = isActive ? `style="--piece-color:rgb(${piece.color});--piece-rgb:${piece.color}"` : '';
      return `<span class="manual-cell ${cell ? 'locked' : ''} ${isActive ? 'active-piece' : ''}" ${style}></span>`;
    }).join('')).join('');
    const lines = this.overlay.querySelector('#manualPracticeLines');
    const score = this.overlay.querySelector('#manualPracticeScore');
    if (lines) lines.textContent = this.practice.lines;
    if (score) score.textContent = this.practice.score;
  },

  _movePractice(dx) {
    if (!this._collides(this.practice.x + dx, this.practice.y, this.practice.rotation)) this.practice.x += dx;
    this._renderPracticeBoard();
  },

  _rotatePractice() {
    const next = (this.practice.rotation + 1) % 4;
    if (!this._collides(this.practice.x, this.practice.y, next)) this.practice.rotation = next;
    this._renderPracticeBoard();
  },

  _dropPractice() {
    while (!this._collides(this.practice.x, this.practice.y + 1, this.practice.rotation)) this.practice.y++;
    this._pieceCells().forEach(([row, col]) => {
      const boardY = this.practice.y + row, boardX = this.practice.x + col;
      if (boardY >= 0) this.practice.grid[boardY][boardX] = 1;
    });
    const remaining = this.practice.grid.filter((row) => !row.every(Boolean));
    const cleared = 14 - remaining.length;
    if (cleared) {
      this.practice.grid = Array.from({ length: cleared }, () => Array(10).fill(0)).concat(remaining);
      this.practice.lines += cleared;
      this.practice.score += [0, 100, 300, 500, 800][cleared] || 0;
    }
    this.pieceIndex = (this.pieceIndex + 1) % this.PIECES.length;
    this.practice.piece = this.pieceIndex;
    this.practice.x = 3;
    this.practice.y = 0;
    this.practice.rotation = 0;
    if (this._collides(this.practice.x, this.practice.y, this.practice.rotation)) {
      const hint = this.overlay.querySelector('#manualPracticeHint');
      if (hint) hint.innerHTML = '<strong>Stack reached the top.</strong> Reset the sample and try another placement.';
    }
    this._renderPracticeBoard();
  },

  _tryItem() {
    const item = typeof ITEM_DEFS === 'undefined' ? null : ITEM_DEFS[this.selectedItem];
    const stage = this.overlay.querySelector('#manualDuelStage');
    const caption = this.overlay.querySelector('#manualDuelCaption');
    if (!stage || !caption || !item) return;
    this.demoTimers.forEach(clearTimeout);
    this.demoTimers = [];
    this._resetDuelSample(stage, item);
    stage.classList.remove('is-playing');
    void stage.offsetWidth;
    stage.dataset.phase = 'flight';
    stage.classList.add('is-playing');
    caption.textContent = item.id === 'SHIELD'
      ? 'Player 2 sends an incoming attack toward Player 1...'
      : item.kind === 'self'
        ? `Player 1 activates ${item.label} on their own board...`
        : `Player 1 sends ${item.label} toward Player 2, the current leader...`;

    this.demoTimers.push(setTimeout(() => {
      stage.classList.remove('is-playing');
      stage.dataset.phase = 'result';
      const p1 = stage.querySelector('[data-player="1"]');
      const p2 = stage.querySelector('[data-player="2"]');
      const p1Status = p1.querySelector('.manual-duel-status');
      const p2Status = p2.querySelector('.manual-duel-status');
      if (item.id === 'SHIELD') {
        stage.querySelector('.manual-duel-shield').textContent = 'HIT BLOCKED';
        p1Status.textContent = 'Shield consumed; board protected';
        p2Status.textContent = 'Attack absorbed by Player 1';
        caption.textContent = 'Blocked! Player 1 loses the Shield, but no garbage reaches their board.';
      } else if (item.id === 'GARBAGE_PLUS' || item.id === 'GARBAGE_MEGA') {
        const cells = Array.from(p2.querySelectorAll('.manual-duel-cell'));
        const garbageRows = item.id === 'GARBAGE_MEGA' ? 4 : 2;
        const firstGarbageRow = 10 - garbageRows;
        cells.forEach((cell, index) => {
          const row = Math.floor(index / 10), col = index % 10;
          cell.className = 'manual-duel-cell';
          if (row >= 10 && col !== 6) cell.classList.add('filled');
          if (row >= firstGarbageRow && row < 10) {
            const hole = (row * 3 + 2) % 10;
            if (col !== hole) cell.classList.add('garbage');
            else cell.classList.add('hole');
          }
        });
        p1Status.textContent = `${item.label} used`;
        p2Status.textContent = `+${garbageRows} garbage rows received`;
        caption.textContent = `Sent! ${garbageRows} red garbage rows rise on Player 2’s board, each with an open hole.`;
      } else if (item.id === 'CLEAR_COLUMN') {
        p2.querySelectorAll('.manual-duel-cell').forEach((cell, index) => {
          if (index % 10 === 0) cell.classList.remove('filled');
        });
        p1Status.textContent = 'Clear Column sent';
        p2Status.textContent = 'Tallest column wiped';
        caption.textContent = 'Player 1 wipes one of the current leader’s tallest columns.';
      } else if (item.id === 'ROW_ERASE' || item.id === 'MEGA_ERASE') {
        const rows = item.rows || 1;
        p1.querySelectorAll('.manual-duel-cell').forEach((cell, index) => {
          if (Math.floor(index / 10) >= 14 - rows) cell.classList.remove('filled');
        });
        p1Status.textContent = `${rows} bottom row${rows === 1 ? '' : 's'} erased`;
        p2Status.textContent = 'Unaffected';
        caption.textContent = `${item.label} clears ${rows === 1 ? 'the bottom row' : `the bottom ${rows} rows`} from Player 1’s board.`;
      } else if (item.id === 'BLAST') {
        p2.querySelectorAll('.manual-duel-cell').forEach((cell, index) => {
          const row = Math.floor(index / 10), col = index % 10;
          if ((row - 11) ** 2 + (col - 4) ** 2 <= 9 && cell.classList.contains('filled')) {
            cell.classList.remove('filled');
            cell.classList.add('blast-hit');
          }
        });
        p1Status.textContent = 'Blast sent';
        p2Status.textContent = 'Inner blocks blasted';
        caption.textContent = 'Blast erupts in the leader’s stack, removing blocks within its radius.';
      } else if (item.id === 'SLOWMO') {
        p1Status.textContent = 'Purple piece falls slowly / 6s';
        p2Status.textContent = 'Unaffected';
        caption.textContent = 'The purple block falls slowly on Player 1’s board. Slow-Mo lengthens the fall interval for 6 seconds.';
      } else if (item.id === 'FOG') {
        p1Status.textContent = 'Fog sent';
        const effect = Prefs.get('fogWaves') ? 'fogged and shakes' : 'fogged';
        p2Status.textContent = `Fogged for ${item.duration / 1000} seconds`;
        caption.textContent = `Player 2’s board is ${effect} for ${item.duration / 1000} seconds, making their stack harder to read.`;
      } else if (item.id === 'HEAVY') {
        p1Status.textContent = 'Heavy Piece sent';
        p2Status.textContent = 'Orange piece falls fast / 5s';
        caption.textContent = 'The orange block drops rapidly on Player 2’s board. Heavy Piece shortens the fall interval for 5 seconds.';
      } else if (item.kind === 'self') {
        p1Status.textContent = `${item.label} active`;
        p2Status.textContent = 'Unaffected';
        caption.textContent = item.desc;
      } else {
        p1Status.textContent = `${item.label} sent`;
        p2Status.textContent = `${item.label} active`;
        caption.textContent = item.desc;
      }
    }, 920));
  },

  _tryTetrisBonus() {
    const invincibilitySeconds = typeof ITEM_CONFIG !== 'undefined' ? ITEM_CONFIG.INVINCIBILITY_MS / 1000 : 10;
    const pickerSeconds = typeof ITEM_CONFIG !== 'undefined' ? ITEM_CONFIG.PICKER_MS / 1000 : 10;
    const stage = this.overlay.querySelector('#manualDuelStage');
    const caption = this.overlay.querySelector('#manualDuelCaption');
    if (!stage || !caption || typeof ITEM_DEFS === 'undefined') return;
    this.demoTimers.forEach(clearTimeout);
    this.demoTimers = [];
    this._resetDuelSample(stage, ITEM_DEFS.BLAST);
    stage.classList.remove('is-playing');
    stage.dataset.item = 'TETRIS_BONUS';
    stage.dataset.phase = 'clear';
    const p1 = stage.querySelector('[data-player="1"]');
    const p2 = stage.querySelector('[data-player="2"]');
    const projectile = stage.querySelector('.manual-duel-projectile');
    const p1Status = p1.querySelector('.manual-duel-status');
    const p2Status = p2.querySelector('.manual-duel-status');
    projectile.textContent = ITEM_DEFS.BLAST.icon;
    p1.querySelectorAll('.manual-duel-cell').forEach((cell, index) => {
      if (index >= 100) cell.className = 'manual-duel-cell filled';
    });
    p1Status.textContent = 'Four rows clearing';
    p2Status.textContent = 'Waiting for the attack';
    caption.textContent = 'Player 1 clears four rows and earns a power-up pick.';

    this.demoTimers.push(setTimeout(() => {
      p1.querySelectorAll('.manual-duel-cell').forEach((cell, index) => {
        if (index >= 100) cell.className = 'manual-duel-cell';
      });
      stage.dataset.phase = 'picker';
      p1Status.textContent = `Gravity paused · ${pickerSeconds}s; invincible · ${invincibilitySeconds}s`;
      p2Status.textContent = 'Protected target selection';
      caption.textContent = `Player 1’s gravity is paused for ${pickerSeconds} seconds to choose; invincibility lasts ${invincibilitySeconds} seconds. The selected power-up is used immediately.`;
      this.demoTimers.push(setTimeout(() => {
        stage.classList.remove('is-playing');
        void stage.offsetWidth;
        stage.dataset.phase = 'attack';
        stage.classList.add('is-playing');
        p1Status.textContent = 'BLAST selected';
        caption.textContent = 'Player 1 chooses BLAST; the golden protection remains active while it hits Player 2.';
        this.demoTimers.push(setTimeout(() => {
          stage.classList.remove('is-playing');
          stage.dataset.phase = 'result';
          p2.querySelectorAll('.manual-duel-cell').forEach((cell, index) => {
            const row = Math.floor(index / 10), col = index % 10;
            if ((row - 11) ** 2 + (col - 4) ** 2 <= 9 && cell.classList.contains('filled')) {
              cell.classList.remove('filled');
              cell.classList.add('blast-hit');
            }
          });
          p1Status.textContent = `Invincible · ${invincibilitySeconds}s`;
          p2Status.textContent = 'Blast hit';
          caption.textContent = `Four cleared rows pause gravity for ${pickerSeconds} seconds to choose and grant ${invincibilitySeconds} seconds of invincibility; the selected power-up is used immediately.`;
        }, 900));
      }, 1200));
    }, 650));
  },

  _resetDuelSample(stage, item) {
    stage.dataset.phase = 'ready';
    const p1 = stage.querySelector('[data-player="1"]');
    const p2 = stage.querySelector('[data-player="2"]');
    [p1, p2].forEach((player, playerIndex) => {
      player.querySelectorAll('.manual-duel-cell').forEach((cell, index) => {
        const row = Math.floor(index / 10), col = index % 10;
        cell.className = 'manual-duel-cell';
        if (row >= 10 && (playerIndex === 0 ? col !== 3 : col !== 6)) cell.classList.add('filled');
      });
      player.querySelector('.manual-duel-status').textContent = 'Stack shown before item use';
    });
    p1.querySelector('.manual-duel-status').textContent = item.id === 'SHIELD' ? 'Incoming hit will be blocked' : 'Stack shown before item use';
    const shield = stage.querySelector('.manual-duel-shield');
    if (shield) shield.textContent = 'SHIELD READY';
  },

  _onClick(event) {
    const button = event.target.closest('button');
    if (!button || !this.overlay.contains(button)) return;
    if (button.dataset.tab) {
      this.activeTab = button.dataset.tab;
      this._render();
    } else if (button.dataset.item) {
      this.selectedItem = button.dataset.item;
      this._renderItems(this.overlay.querySelector('#manualContent'));
      FocusNav.refresh(true);
    } else if (button.dataset.action === 'close') this.close();
    else if (button.dataset.action === 'run-duel') this._tryItem();
    else if (button.dataset.action === 'run-tetris') this._tryTetrisBonus();
    else if (button.dataset.action === 'left') this._movePractice(-1);
    else if (button.dataset.action === 'right') this._movePractice(1);
    else if (button.dataset.action === 'rotate') this._rotatePractice();
    else if (button.dataset.action === 'drop') this._dropPractice();
    else if (button.dataset.action === 'reset-practice') this._resetPractice();
    if (window.AudioManager) AudioManager.buttonClick();
  }
};

document.addEventListener('DOMContentLoaded', () => {
  const startButton = document.getElementById('openManualBtn');
  if (startButton) startButton.addEventListener('click', () => ManualGuide.open());
});