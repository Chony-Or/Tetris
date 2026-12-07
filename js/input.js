/**
 * input.js
 * =====================================================================
 * In-match input for keyboard layouts (KEYBOARD_MAPS) and the gamepads
 * confirmed in the join lobby, plus controller status and connect /
 * disconnect handling. Menu navigation lives in nav.js.
 * =====================================================================
 */
"use strict";

// Reverse power-up flips left/right for human input.
function moveSign(p) {
  return (typeof ItemsSystem !== 'undefined' && ItemsSystem.isReversed(p)) ? -1 : 1;
}

// Applies delayed auto-shift for a held direction.
function applyShift(p, dir, dt) {
  let moves = autoShift(p.shift, dir, dt, Prefs.get('das'), Prefs.get('arr'));
  while (moves-- > 0) if (!p.move(dir)) break;
}

const InputSystem = {
  keysDown: new Set(),

  init() {
    window.addEventListener('keydown', (e) => this._onKeyDown(e));
    window.addEventListener('keyup', (e) => { this.keysDown.delete(e.code); });
    // A key released while the window is unfocused never sends keyup.
    window.addEventListener('blur', () => this.releaseAll());
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) return;
      this.releaseAll();
      MatchManager.pause();
    });
  },

  releaseAll() {
    this.keysDown.clear();
    MatchManager.players.forEach(p => { if (p.assignment.type === 'keyboard') p.softDropping = false; });
  },

  _isGameKey(code) {
    return code === 'Space' || code.startsWith('Arrow') ||
      Object.values(KEYBOARD_MAPS).some(map => KEY_ACTIONS.some(a => map[a] === code));
  },

  _onKeyDown(e) {
    const code = e.code;
    if (MatchManager.state === 'playing' && this._isGameKey(code)) e.preventDefault();
    if (e.repeat) return;
    if (code === 'Escape') {
      // Pause from gameplay only. In menus Escape means "Back" and is handled by FocusNav,
      // which must not also receive the press that opened the pause menu.
      if (MatchManager.state === 'playing' && !FocusNav.container) {
        e.preventDefault(); e.stopImmediatePropagation();
        MatchManager.pause();
      }
      return;
    }
    this.keysDown.add(code);
    if (code === 'KeyR' && MatchManager.state === 'finished' &&
        FocusNav.container === document.getElementById('resultsOverlay')) { MatchManager.restart(); return; }
    if (MatchManager.state !== 'playing') return;
    MatchManager.players.forEach(p => {
      if (p.assignment.type === 'keyboard') this.handlePlayerKey(p, code);
    });
  },

  handlePlayerKey(p, code) {
    if (!p.alive) return;
    const map = KEYBOARD_MAPS[p.assignment.keyboardKey];
    const action = KEY_ACTIONS.find(a => map[a] === code);
    if (!action) return;
    if (action === 'left' || action === 'right') {
      const dir = (action === 'left' ? -1 : 1) * moveSign(p);
      p.move(dir);
      p.shift = { dir, t: 0, charged: false };
    }
    else if (action === 'cw') p.tryRotate(1);
    else if (action === 'ccw') p.tryRotate(-1);
    else if (action === 'r180') p.tryRotate(2);
    else if (action === 'hard') p.hardDrop();
    else if (action === 'soft') ItemsSystem.interceptPickerVertical(p, 1); // picker: move down
    else if (action === 'hold') p.hold();
    else if (action === 'item') ItemsSystem.tryUse(p);
    else if (action === 'target') MatchManager.cycleTarget(p);
    p.keysPressed++;
  },

  update(dt, players) {
    players.forEach(p => {
      if (p.assignment.type === 'keyboard') this.updatePlayerContinuous(dt, p);
    });
    GamepadSystem.poll(players, dt);
  },

  updatePlayerContinuous(dt, p) {
    if (!p.alive) return;
    const map = KEYBOARD_MAPS[p.assignment.keyboardKey];
    const left = this.keysDown.has(map.left), right = this.keysDown.has(map.right);
    p.softDropping = this.keysDown.has(map.soft);
    const dir = left === right ? 0 : (left ? -1 : 1) * moveSign(p);
    applyShift(p, dir, dt);
  }
};

/* =========================================================================
   GAMEPAD SYSTEM
   Reads only the physical gamepad confirmed for each player in the lobby.
========================================================================= */
const GamepadSystem = {
  prevButtons: {},   // playerId -> [pressed]
  prevStickUp: {},
  prevPause: {},     // playerId -> Start was down

  _pads() { return navigator.getGamepads ? navigator.getGamepads() : []; },
  _profile(p) { return CONTROLLER_PROFILES[p.assignment.profileKey] || CONTROLLER_PROFILES.GENERIC; },
  _eachPad(players, fn) {
    const pads = this._pads();
    players.forEach(p => {
      if (p.assignment.type !== 'gamepad') return;
      const pad = pads[p.assignment.gamepadIndex];
      if (pad) fn(pad, p, this._profile(p));
    });
  },

  /** Treat whatever is held right now as already pressed (after menus / countdown). */
  sync(players) {
    this._eachPad(players, (pad, p, profile) => {
      this.prevButtons[p.id] = pad.buttons.map(b => b.pressed);
      this.prevStickUp[p.id] = (pad.axes[1] || 0) < -0.9;
      this.prevPause[p.id] = !!(pad.buttons[profile.PAUSE] && pad.buttons[profile.PAUSE].pressed);
    });
  },

  /** Runs every frame in every state, so Start can also un-pause. */
  pollPause(players) {
    this._eachPad(players, (pad, p, profile) => {
      const down = !!(pad.buttons[profile.PAUSE] && pad.buttons[profile.PAUSE].pressed);
      const pressed = down && !this.prevPause[p.id];
      this.prevPause[p.id] = down;
      if (pressed) MatchManager.togglePause();
    });
  },

  poll(players, dt) {
    this._eachPad(players, (pad, p, profile) => this.pollPad(pad, p, profile, dt));
  },

  pollPad(pad, p, profile, dt) {
    const buttons = pad.buttons.map(b => b.pressed);
    const prev = this.prevButtons[p.id] || [];
    this.prevButtons[p.id] = buttons;
    if (!p.alive) return;

    const justPressed = (i) => buttons[i] && !prev[i];
    const anyJustPressed = (list) => (list || []).some(justPressed);
    const pickerOpen = ItemsSystem.isPickerOpen(p);
    const confirmed = pickerOpen && justPressed(profile.CONFIRM);

    if (pickerOpen) {
      if (confirmed) ItemsSystem.tryUse(p);
    } else {
      if (justPressed(profile.ROTATE_CW)) p.tryRotate(1);
      if (justPressed(profile.ROTATE_CCW)) p.tryRotate(-1);
      if (anyJustPressed(profile.ROTATE_180)) p.tryRotate(2);
      if (justPressed(profile.ITEM)) ItemsSystem.tryUse(p);
    }
    if (!confirmed && anyJustPressed(profile.HOLD)) p.hold();
    if (justPressed(profile.TARGET)) MatchManager.cycleTarget(p);

    // Hard drop: button or a hard push up on the left stick.
    const stickY = pad.axes[profile.LEFT_STICK_Y ?? 1] || 0;
    const stickUp = stickY < -0.9;
    if (anyJustPressed(profile.HARD_DROP) || (stickUp && !this.prevStickUp[p.id])) p.hardDrop();
    this.prevStickUp[p.id] = stickUp;

    if (anyJustPressed(profile.SOFT_DROP_BTNS)) ItemsSystem.interceptPickerVertical(p, 1);
    p.softDropping = profile.SOFT_DROP_BTNS.some(i => buttons[i]) || stickY > 0.7;

    const axisX = pad.axes[0] || 0;
    let dir = 0;
    if (buttons[profile.LEFT] || axisX < -STICK_DEADZONE) dir = -1;
    else if (buttons[profile.RIGHT] || axisX > STICK_DEADZONE) dir = 1;
    applyShift(p, dir * moveSign(p), dt);
  }
};

/** Shows each player's input source in the top bar (DOM only touched on change). */
let controllerStatusHtml = null;
function updateControllerStatusUI() {
  const el = document.getElementById('controllerStatus');
  if (!el) return;
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  const html = (MatchManager.demo ? [] : MatchManager.players).map(p => {
    const a = p.assignment;
    if (a.type === 'keyboard') return `<span class="on">P${p.id}: ${KEYBOARD_MAPS[a.keyboardKey].label}</span>`;
    if (a.type === 'bot') return `<span class="on">P${p.id}: ${a.label}</span>`;
    const connected = !!pads[a.gamepadIndex];
    return `<span class="${connected ? 'on' : ''}">P${p.id}: ${a.label}${connected ? '' : ' (disconnected)'}</span>`;
  }).join('');
  if (html !== controllerStatusHtml) { el.innerHTML = html; controllerStatusHtml = html; }
}

function showControllerToast(text, kind) {
  const el = document.getElementById('controllerToast');
  if (!el) return;
  el.textContent = text;
  el.className = 'controller-toast ' + (kind || '');
  clearTimeout(el._hideTimer);
  el._hideTimer = setTimeout(() => { el.className = 'controller-toast hidden'; }, 3200);
}
window.addEventListener('gamepadconnected', (e) => {
  showControllerToast(`Controller connected: ${e.gamepad.id}`, 'ok');
  if (AudioManager.ctx) AudioManager.controllerReconnect();
});
window.addEventListener('gamepaddisconnected', (e) => {
  const owner = MatchManager.players.find(p => p.assignment.type === 'gamepad' && p.assignment.gamepadIndex === e.gamepad.index);
  showControllerToast(owner ? `Player ${owner.id}'s controller disconnected` : 'Controller disconnected', 'warn');
  if (AudioManager.ctx) AudioManager.controllerWarn();
  if (owner && owner.alive) MatchManager.pause();
});
