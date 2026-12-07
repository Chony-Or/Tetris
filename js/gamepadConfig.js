/**
 * gamepadConfig.js
 * =====================================================================
 * CENTRALIZED CONTROLLER MAPPING
 * ---------------------------------------------------------------------
 * This is the ONLY file you should need to touch to change what button
 * does what on a controller, or to add a new controller profile.
 *
 * Every button index below refers to the standard HTML5 Gamepad API
 * "standard" mapping layout (the same layout Chrome/Edge normalize
 * Xbox and most USB pads to):
 *
 *   0  = Face button A / Bottom face button
 *   1  = Face button B / Right face button
 *   2  = Face button X / Left face button
 *   3  = Face button Y / Top face button
 *   4  = Left bumper  (LB)
 *   5  = Right bumper (RB)
 *   6  = Left trigger  (LT)
 *   7  = Right trigger (RT)
 *   8  = Back / Select / View
 *   9  = Start / Menu
 *   10 = Left stick click
 *   11 = Right stick click
 *   12 = D-Pad Up
 *   13 = D-Pad Down
 *   14 = D-Pad Left
 *   15 = D-Pad Right
 * =====================================================================
 */

// =====================================================================
// CONTROLLER BUTTON MAPPINGS
// EDIT THIS SECTION TO CHANGE BUTTON ASSIGNMENTS
// File: js/gamepadConfig.js | Section: CONTROLLER_PROFILES
// =====================================================================
const CONTROLLER_PROFILES = {
  // Standard Xbox-family controllers (Xbox One / Series / 360 via xinput)
  XBOX: {
      label: 'Xbox Controller',
      LEFT_STICK_X: 0,
      LEFT_STICK_Y: 1,

      ROTATE_CW: 0,
      ROTATE_CCW: 1,
      ROTATE_180: [10, 11], // stick clicks
      HOLD: [4, 5, 6, 7], // LB, RB, LT, RT
      ITEM: 3, // Y — use held item/power-up (only matters when Items mode is on)
      TARGET: 8, // Back / Select — choose who your garbage hits (3-4 players)
      HARD_DROP: [12,2],
      SOFT_DROP_BTNS: [13],
      LEFT: 14,
      RIGHT: 15,
      PAUSE: 9,
      CONFIRM: 0,
      BACK: 1
  },

  // Generic / unbranded USB controllers (SNES-style USB pads, no-name gamepads, etc.)
  GENERIC: {
      label: 'Generic Controller',
      LEFT_STICK_X: 0,
      LEFT_STICK_Y: 1,
      RIGHT_STICK_X: 2,
      RIGHT_STICK_Y: 3,
      ROTATE_CW: 2,
      ROTATE_CCW: 1,
      ROTATE_180: [10, 11],
      HOLD: [4, 5, 6, 7], // LB, RB, LT, RT
      ITEM: 3, // Y — use held item/power-up (only matters when Items mode is on)
      TARGET: 8,
      HARD_DROP: [12],
      SOFT_DROP_BTNS: [13],
      LEFT: 14,
      RIGHT: 15,
      PAUSE: 9,
      CONFIRM: 0,
      BACK: 1
  },
};
// PlayStation, Switch Pro and other pads the browser maps to the "standard"
// layout use the same button positions as Xbox.
CONTROLLER_PROFILES.STANDARD = Object.assign({}, CONTROLLER_PROFILES.XBOX, { label: 'Controller' });

// Analog stick deadzone used as a fallback for LEFT/RIGHT movement on pads
// whose D-Pad reports as axes instead of buttons.
const STICK_DEADZONE = 0.4;

/**
 * detectControllerProfile(gamepad)
 * ---------------------------------------------------------------------
 * Chooses which CONTROLLER_PROFILES entry to use for a physical gamepad,
 * based on the gamepad's reported `id` string (vendor/product info is
 * embedded in this string by the browser, e.g. "Xbox 360 Controller
 * (STANDARD GAMEPAD Vendor: 045e Product: 028e)").
 *
 * Other pads with the browser's "standard" mapping get STANDARD; anything
 * else falls back to GENERIC with a console warning.
 */
function detectControllerProfile(gamepad) {
  if (!gamepad || !gamepad.id) {
    console.warn('[gamepadConfig] No gamepad id available, defaulting to GENERIC profile.');
    return { key: 'GENERIC', profile: CONTROLLER_PROFILES.GENERIC };
  }
  const id = gamepad.id.toLowerCase();
  const looksXbox = id.includes('xbox') || id.includes('xinput') || id.includes('045e'); // 045e = Microsoft vendor ID
  if (looksXbox) {
    return { key: 'XBOX', profile: CONTROLLER_PROFILES.XBOX };
  }
  if (gamepad.mapping === 'standard') return { key: 'STANDARD', profile: CONTROLLER_PROFILES.STANDARD };
  console.warn(`[gamepadConfig] Unrecognized controller "${gamepad.id}" — using GENERIC profile.`);
  return { key: 'GENERIC', profile: CONTROLLER_PROFILES.GENERIC };
}

/**
 * KEYBOARD_MAPS
 * ---------------------------------------------------------------------
 * Two key clusters share one keyboard. DEFAULT_KEYBOARD_MAPS holds the
 * defaults; players can remap them in Settings > Controls, and the result
 * is saved to localStorage.
 * =====================================================================
 */
const DEFAULT_KEYBOARD_MAPS = {
  KB1: {
    label: 'Keyboard (WASD)',
    left: 'KeyA', right: 'KeyD', soft: 'KeyS', hard: 'KeyW',
    ccw: 'KeyQ', cw: 'KeyE', r180: 'KeyF', hold: 'ShiftLeft', item: 'KeyC', target: 'KeyR'
  },
  KB2: {
    label: 'Keyboard (Arrows)',
    left: 'ArrowLeft', right: 'ArrowRight', soft: 'ArrowDown', hard: 'ArrowUp',
    ccw: 'Comma', cw: 'Period', r180: 'KeyM', hold: 'ShiftRight', item: 'Slash', target: 'KeyN'
  }
};
const KEY_ACTIONS = ['left', 'right', 'soft', 'hard', 'ccw', 'cw', 'r180', 'hold', 'item', 'target'];
const KEY_ACTION_LABELS = {
  left: 'Move Left', right: 'Move Right', soft: 'Soft Drop', hard: 'Hard Drop',
  ccw: 'Rotate Left', cw: 'Rotate Right', r180: 'Rotate 180', hold: 'Hold', item: 'Use Item', target: 'Change Target'
};
// Used by menus (pause, start match, leave slot), so they can't be bound.
const RESERVED_KEYS = ['Escape', 'Enter', 'Backspace'];
const KEYMAP_STORAGE_KEY = 'tetrisai.keymaps';
const KEYBOARD_MAPS = JSON.parse(JSON.stringify(DEFAULT_KEYBOARD_MAPS));

(function loadKeyboardMaps() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEYMAP_STORAGE_KEY) || '{}');
    Object.keys(KEYBOARD_MAPS).forEach(kb => KEY_ACTIONS.forEach(a => {
      if (saved[kb] && typeof saved[kb][a] === 'string') KEYBOARD_MAPS[kb][a] = saved[kb][a];
    }));
  } catch (e) { /* keep defaults */ }
})();

function saveKeyboardMaps() {
  try { localStorage.setItem(KEYMAP_STORAGE_KEY, JSON.stringify(KEYBOARD_MAPS)); } catch (e) { /* ignore */ }
}

/** Binds a key; whatever used it before takes the old key (a swap), so nothing is ever doubled. */
function bindKey(kb, action, code) {
  if (RESERVED_KEYS.includes(code)) return false;
  const previous = KEYBOARD_MAPS[kb][action];
  Object.values(KEYBOARD_MAPS).forEach(map => KEY_ACTIONS.forEach(a => { if (map[a] === code) map[a] = previous; }));
  KEYBOARD_MAPS[kb][action] = code;
  saveKeyboardMaps();
  return true;
}

function resetKeyboardMaps() {
  Object.keys(KEYBOARD_MAPS).forEach(kb => Object.assign(KEYBOARD_MAPS[kb], DEFAULT_KEYBOARD_MAPS[kb]));
  saveKeyboardMaps();
}

/** Human-readable name for a KeyboardEvent.code. */
function keyName(code) {
  const named = {
    ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓',
    ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift', ControlLeft: 'Left Ctrl', ControlRight: 'Right Ctrl',
    AltLeft: 'Left Alt', AltRight: 'Right Alt', Comma: ',', Period: '.', Slash: '/', Semicolon: ';',
    Quote: "'", BracketLeft: '[', BracketRight: ']', Backslash: '\\', Minus: '-', Equal: '=', Backquote: '`'
  };
  return named[code] || code.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'Num ');
}
