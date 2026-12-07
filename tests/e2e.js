// End-to-end check of the real game in headless Edge/Chrome. No dependencies (Node 22+).
//   node tests/e2e.js [screenshot-folder]
"use strict";
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const BROWSERS = [
  process.env.BROWSER,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium'
];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const shots = process.argv[2];
const errors = [];
let ws, nextId = 0, failures = 0, passes = 0;
const waiting = new Map();

function send(method, params) {
  return new Promise((resolve, reject) => {
    const id = ++nextId;
    waiting.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
// Runs a function body inside the page and returns its value.
async function run(body) {
  const res = await send('Runtime.evaluate', { expression: `(async()=>{${body}})()`, returnByValue: true, awaitPromise: true });
  if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception.description);
  return res.result.value;
}
async function key(code, type) {
  const names = { Escape: 'Escape', Enter: 'Enter' };
  const base = { code, key: names[code] || code.replace('Key', '').toLowerCase() };
  if (type !== 'up') await send('Input.dispatchKeyEvent', Object.assign({ type: 'rawKeyDown' }, base));
  if (type !== 'down') await send('Input.dispatchKeyEvent', Object.assign({ type: 'keyUp' }, base));
}
const click = sel => run(`document.querySelector(${JSON.stringify(sel)}).click()`);
function check(name, ok, detail) {
  if (ok) passes++; else failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : '  -> ' + JSON.stringify(detail)}`);
}
async function expect(name, body, want) {
  const got = await run(body);
  check(name, JSON.stringify(got) === JSON.stringify(want), got);
}
async function screenshot(name) {
  if (!shots) return;
  await sleep(500);
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(shots, name + '.png'), Buffer.from(data, 'base64'));
}

// Helpers injected into the page.
const PAGE_HELPERS = `
  window.T = {
    tick(ms, step = 16) { for (let t = 0; t < ms; t += step) MatchManager.tick(step); },
    // Start a match directly; players: 'kb1' | 'kb2' | difficulty name
    start(list, options) {
      const roster = list.map(x => x.startsWith('kb')
        ? { type: 'keyboard', keyboardKey: x.toUpperCase(), label: x }
        : { type: 'bot', difficulty: x, label: x });
      document.querySelectorAll('.overlay').forEach(o => o.classList.add('hidden'));
      FocusNav.reset();
      MatchManager.setupPlayers(roster.length, roster, options);
      MatchManager.startCountdown();
      this.tick(3200);
      return MatchManager.state;
    },
    p(i) { return MatchManager.players[i - 1]; },
    kill(i) { this.p(i).die(); this.tick(32); }
  };
  // The tests drive time themselves.
  MatchManager.loop = function () {};
  // Simulated gamepads.
  window.pads = [];
  navigator.getGamepads = () => window.pads;
  window.makePad = (index, id, mapping) => ({ index, id, mapping, axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) });
  window.hold = (i, b, down) => { window.pads[i].buttons[b] = { pressed: down, value: down ? 1 : 0 }; };
  window.frames = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))));
`;

async function balanceScenarios() {
  await run(`MatchManager.returnToMainMenu(); Effects.clearAll();`);

  await expect('Fog counts against bots too', `
    T.start(['hard', 'hard'], { items: true });
    ItemsSystem._runEffect(ITEM_DEFS.FOG, T.p(1), T.p(2));
    return ItemsSystem.isFogged(T.p(2));`, true);
  await expect('Shield ignores 1 garbage line and blocks 2', `
    T.start(['kb1', 'kb2'], { items: true });
    ItemsSystem.state[2].shield = true;
    const one = T.p(2).receiveGarbage(1, 1), kept = ItemsSystem.state[2].shield;
    const two = T.p(2).receiveGarbage(2, 1);
    return [one, kept, two, ItemsSystem.state[2].shield];`, [1, true, 0, false]);
  await expect('four-row protection lasts 3 seconds', `
    T.start(['kb1', 'kb2'], { items: true });
    ItemsSystem.onLineClear(T.p(1), { numCleared: 4 });
    const during = ItemsSystem.isInvincible(T.p(1)); T.tick(3100);
    return [during, ItemsSystem.isInvincible(T.p(1))];`, [true, false]);
  await expect('Help halves incoming garbage', `
    T.start(['kb1', 'kb2']); T.p(2).assignment.help = 2;
    return [T.p(2).receiveGarbage(1, 1), T.p(2).receiveGarbage(1, 1), T.p(2).receiveGarbage(4, 1)];`, [0, 1, 2]);
  await expect('own speed gives each player their own level', `
    T.start(['kb1', 'kb2'], { speed: 'own' }); T.p(1).lines = 25; T.tick(16);
    return [T.p(1).level, T.p(2).level];`, [3, 1]);

  await run(`T.start(['kb1', 'hard', 'normal']); T.tick(16);`);
  await key('KeyR');
  await expect('R changes the target in a 3 player match', `T.tick(16); return [T.p(1).targetMode, document.getElementById('target1').textContent]`, ['leader', '🎯 LEADER']);
  await expect('Back / Select changes the target on a controller', `
    pads[0] = makePad(0, 'Xbox', 'standard');
    MatchManager.setupPlayers(3, [{ type: 'gamepad', gamepadIndex: 0, profileKey: 'XBOX', label: 'Pad' },
      { type: 'bot', difficulty: 'easy', label: 'BOT' }, { type: 'bot', difficulty: 'easy', label: 'BOT' }]);
    MatchManager.startCountdown(); T.tick(3200);
    hold(0, 8, true); T.tick(16); hold(0, 8, false); T.tick(16);
    const mode = T.p(1).targetMode; pads.length = 0; return mode;`, 'leader');

  await expect('an attack blocks queued garbage, then flies to the target', `
    T.start(['kb1', 'kb2']); Effects.clearAll();
    T.p(1).receiveGarbage(2, 2); T.p(1).pendingAttackOut = 5; handleGarbageTransfer(MatchManager.players);
    return [T.p(1).linesBlocked, T.p(2).pendingGarbageTotal, Effects.globalParticles.filter(p => p.type === 'orb').length];`, [2, 3, 3]);
  await expect('attack orbs land and disappear', `T.tick(1500); return Effects.globalParticles.some(p => p.type === 'orb')`, false);

  await expect('sudden death boosts attacks, then raises the floor', `
    T.start(['kb1', 'kb2']);
    MatchManager.matchStartTime -= 180000; T.tick(16); const first = MatchManager.attackScale();
    MatchManager.matchStartTime -= 60000; T.tick(16); const second = MatchManager.attackScale();
    const before = T.p(1).pendingGarbageTotal; MatchManager.matchStartTime -= 12000; T.tick(16);
    return [first, second, T.p(1).pendingGarbageTotal - before];`, [1.5, 2, 1]);
  await expect('sudden death can be switched off', `
    T.start(['kb1', 'kb2'], { suddenDeath: false }); MatchManager.matchStartTime -= 300000; T.tick(16);
    return MatchManager.attackScale();`, 1);

  await expect('the knock-out is credited and its explosion stays on screen', `
    T.start(['kb1', 'kb2']); Effects.clearAll();
    T.p(1).pendingAttackOut = 4; T.p(1).attacksSent = 4; T.tick(16); T.kill(2);
    return [T.p(1).kos, MatchManager.state, Effects.boards[2].particles.length > 0];`, [1, 'finished', true]);
  await run(`await new Promise(r => setTimeout(r, 2100));`);
  await expect('results show awards', `return [...document.querySelectorAll('.award')].map(e => e.textContent)`, ['★ Top Attacker', '★ KO King']);
  await screenshot('30-awards');

  await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
  await run(`MatchManager.returnToMainMenu(); document.querySelectorAll('.overlay').forEach(o => o.classList.add('hidden')); FocusNav.reset();
    MatchSetupMenu.show([{ type: 'keyboard', keyboardKey: 'KB1', label: 'Keyboard (WASD)' }, { type: 'keyboard', keyboardKey: 'KB2', label: 'Keyboard (Arrows)' }],
      (n, a, o) => { window.chosen = { help: a.map(x => x.help), speed: o.speed, sudden: o.suddenDeath }; });
    document.querySelector('[data-set="size"][data-value="4"]').click();
    document.querySelector('[data-set="help"][data-slot="1"][data-value="2"]').click();
    document.querySelector('[data-set="speed"][data-value="own"]').click();
    document.getElementById('msSuddenToggle').click();`);
  await expect('match setup with the new options fits a small laptop', `return document.getElementById('msStartBtn').getBoundingClientRect().bottom <= innerHeight`, true);
  await screenshot('31-setup-options');
  await expect('match setup passes the new options on', `document.getElementById('msStartBtn').click(); return chosen`,
    { help: [0, 2, null, null], speed: 'own', sudden: false });
  await run(`localStorage.removeItem('tetrisai.matchSetup');`);

  await expect('sounds come from each player\'s side', `
    T.start(['kb1', 'kb2']); return [AudioManager.panFor(1), AudioManager.panFor(2), AudioManager._pan];`, [-0.7, 0.7, 0]);
  await expect('the new sounds play without errors', `
    AudioManager.init();
    [1, 2, 3, 4].forEach(n => AudioManager.clear(n)); AudioManager.combo(5); AudioManager.attackLaunch(4, 1); AudioManager.attackLand(4, 2);
    AudioManager.counter(); AudioManager.suddenDeath(); AudioManager.elimination(); AudioManager.garbageImpact(); AudioManager.lock();
    AudioManager.harddrop(); AudioManager.tspin(); AudioManager.perfectClear();
    return !!AudioManager.ctx;`, true);

  await run(`T.start(['kb1', 'hard', 'expert', 'normal'], { items: true }); T.p(1).targetMode = 'payback'; T.tick(4000);
    MatchManager.players.forEach((p, i) => { p.pendingAttackOut = i ? 0 : 6; }); T.tick(220);`);
  await screenshot('32-orbs');
}

async function main() {
  const exe = BROWSERS.find(b => b && fs.existsSync(b));
  if (!exe) throw new Error('No Edge/Chrome found; set BROWSER to its path.');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tetris-e2e-'));
  const child = spawn(exe, ['--headless=new', '--disable-gpu', '--remote-debugging-port=0', '--no-first-run',
    '--autoplay-policy=no-user-gesture-required', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    '--window-size=1600,900', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
  try {
    const portFile = path.join(profile, 'DevToolsActivePort');
    for (let i = 0; i < 100 && !fs.existsSync(portFile); i++) await sleep(100);
    await sleep(200);
    const port = fs.readFileSync(portFile, 'utf8').split('\n')[0];
    const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
    await new Promise(r => ws.addEventListener('open', r));
    ws.addEventListener('message', ev => {
      const msg = JSON.parse(ev.data);
      if (msg.id) {
        const w = waiting.get(msg.id); waiting.delete(msg.id);
        if (msg.error) w.reject(new Error(msg.error.message)); else w.resolve(msg.result);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        errors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        errors.push(msg.params.args.map(a => a.value || a.description).join(' '));
      }
    });
    await send('Runtime.enable');
    await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: pathToFileURL(path.join(__dirname, '..', 'index.html')).href });
    await sleep(1500);
    await scenarios();
    await balanceScenarios();
  } finally {
    check('no errors in the browser console', errors.length === 0, errors.slice(0, 5));
    child.kill();
    await sleep(500);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) { /* still locked */ }
  }
  console.log(`\n${passes} passed, ${failures} failed`);
  process.exitCode = failures ? 1 : 0;
}

async function scenarios() {
  await screenshot('01-start');
  await expect('bots play silently behind the start screen', `
    await new Promise(r => setTimeout(r, 2500));
    return [MatchManager.demo, AudioManager.sfxMuted, MatchManager.players.some(p => p.piecesPlaced > 0)];`, [true, true, true]);
  await screenshot('01b-start-demo');
  await click('#openSetupBtn');
  await key('Escape');
  await expect('Escape leaves the lobby for the main menu', `
    return [ControllerSetup.active, document.getElementById('startOverlay').classList.contains('hidden')];`, [false, false]);

  /* ---------- menu flow with real key presses ---------- */
  await click('#openSetupBtn');
  await key('KeyA');
  await expect('a keyboard player can join', `return ControllerSetup.slots.filter(Boolean).length`, 1);
  await screenshot('02-lobby');
  await key('Enter');
  await expect('Enter opens match setup', `return MatchSetupMenu.overlay.classList.contains('hidden')`, false);
  await click('[data-set="size"][data-value="2"]');
  await screenshot('03-match-setup');
  await click('#msStartBtn');
  await sleep(3600);
  await expect('countdown leads into play', `return MatchManager.state`, 'playing');

  /* ---------- pause ---------- */
  await key('Escape');
  await expect('Escape pauses and stays paused', `return MatchManager.state`, 'paused');
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code: 'Escape', key: 'Escape', autoRepeat: true });
  await expect('holding Escape does not resume again', `return MatchManager.state`, 'paused');
  await key('Escape');
  await expect('Escape resumes', `return [MatchManager.state, FocusNav.container]`, ['playing', null]);
  await key('Escape');
  await click('#pmSettingsBtn');
  await key('Escape');
  await expect('Escape closes settings back to the pause menu', `return [MatchManager.state, MatchManager.isPauseMenuOpen()]`, ['paused', true]);
  await click('#pmManualBtn');
  await key('Escape');
  await expect('Escape closes the manual, still paused', `return [MatchManager.state, MatchManager.isPauseMenuOpen()]`, ['paused', true]);
  await key('Escape');
  await key('Escape');
  await expect('pausing still works after visiting sub-menus', `return MatchManager.state`, 'paused');
  const before = await run(`return GameClock.now()`);
  await sleep(600);
  await expect('the match clock is frozen while paused', `return GameClock.now()`, before);
  await key('Escape');
  await click('#openSettingsBtn');
  await expect('the gear button pauses a running match', `return [MatchManager.state, SettingsMenu.isOpen()]`, ['paused', true]);
  await screenshot('04-settings-audio');
  await click('[data-tab="display"]');
  await screenshot('05-settings-display');
  await click('#st_colorblind');
  await click('#st_showPps');
  await click('#st_screenShake');
  await expect('display options apply', `return [Prefs.get('colorblind'), document.body.classList.contains('show-pps'), document.body.classList.contains('no-shake')]`, [true, true, true]);

  /* ---------- key remapping ---------- */
  await click('[data-tab="controls"]');
  await screenshot('06-settings-controls');
  await click('#stKeysBtn');
  await click('.key-btn[data-kb="KB1"][data-action="hard"]');
  await key('KeyS');
  await expect('remapping swaps with the key already in use', `return [KEYBOARD_MAPS.KB1.hard, KEYBOARD_MAPS.KB1.soft]`, ['KeyS', 'KeyW']);
  await screenshot('07-remap');
  await click('.key-btn[data-kb="KB1"][data-action="hold"]');
  await key('Escape');
  await expect('Escape cancels a capture without leaving', `return [KEYBOARD_MAPS.KB1.hold, KeysMenu.isOpen()]`, ['ShiftLeft', true]);
  await click('#keysResetBtn');
  await click('#keysCloseBtn');
  await click('#stResetBtn');
  await click('#stCloseBtn');
  await expect('closing settings returns to pause', `return MatchManager.isPauseMenuOpen()`, true);
  await click('#pmControlsBtn');
  await screenshot('08-controls');
  await click('#ctlCloseBtn');
  await click('#pmMenuBtn');
  await expect('exit to main menu', `return MatchManager.state`, 'waiting');

  await run(PAGE_HELPERS);
  await sleep(100);

  /* ---------- core play ---------- */
  await expect('match starts', `return T.start(['kb1', 'kb2'])`, 'playing');
  await run(`window.s0 = T.p(1).score`);
  await key('KeyS', 'down');
  await run(`T.tick(300)`);
  await key('KeyS', 'up');
  await expect('soft drop scores points', `return T.p(1).score > s0`, true);
  await expect('pressing soft drop does not jump several rows', `
    const p = T.p(1); p.gravityTimer = p.gravityInterval - 20; const row = p.px; p.softDropping = true;
    updatePlayerPhysics(p, 16); p.softDropping = false; return p.px - row <= 1;`, true);
  await run(`T.tick(16)`);
  await key('KeyF');
  await expect('180 rotation works from the keyboard', `return T.p(1).rotState`, 2);
  await key('KeyA', 'down');
  await run(`T.tick(600)`);
  await expect('held key slides to the wall', `return T.p(1).checkCollision(T.p(1).px, T.p(1).py - 1, T.p(1).rotState)`, true);
  await run(`window.dispatchEvent(new Event('blur'))`);
  await expect('losing focus releases held keys', `return InputSystem.keysDown.size`, 0);

  await expect('T-spin flag is dropped after moving', `
    const p = T.p(1); p.grid = emptyGrid(); p.current = 'T'; p.rotState = 0; p.px = 10; p.py = 3;
    p.tspinCandidate = 'full'; p.move(1); return p.tspinCandidate;`, null);
  await expect('a piece locked above the field tops out', `
    const p = T.p(1); p.grid = emptyGrid(); for (let r = HIDDEN; r < TOTAL_ROWS; r++) p.grid[r] = p.grid[r].map((c, i) => i === 0 ? null : 'G');
    p.current = 'O'; p.rotState = 0; p.px = 2; p.py = 3; p.lockPiece(); return p.alive;`, false);

  /* ---------- garbage ---------- */
  await run(`T.start(['kb1', 'kb2'])`);
  await expect('garbage waits before landing', `
    const p = T.p(2); p.receiveGarbage(3, 1); p.applyGarbage();
    return [p.pendingGarbageTotal, p.garbageReceived];`, [3, 0]);
  await expect('your attack cancels your queued garbage', `
    T.p(2).pendingAttackOut = 2; handleGarbageTransfer(MatchManager.players);
    return [T.p(2).pendingGarbageTotal, T.p(1).pendingGarbageTotal];`, [1, 0]);
  await expect('garbage lands after the delay, on a lock', `
    const p = T.p(2); GameClock.advance(GARBAGE_DELAY_MS + 1); p.hardDrop();
    return [p.pendingGarbageTotal, p.garbageReceived];`, [0, 1]);
  await expect('the warning names and colors the attacker', `
    T.p(1).pendingAttackOut = 2; handleGarbageTransfer(MatchManager.players);
    const w = document.getElementById('warn2'); return [w.textContent, w.style.color];`, ['INCOMING FROM P1!', 'rgb(255, 84, 112)']);

  /* ---------- power-ups ---------- */
  await run(`T.start(['kb1', 'kb2'], { items: true })`);
  await run(`
    window.use = (id, who = 1) => { ItemsSystem.grantItem(T.p(who), id); ItemsSystem.tryUse(T.p(who)); T.tick(900); };
    window.fresh = () => MatchManager.players.forEach(p => { ItemsSystem.resetPlayerState(p.id); p.reset(); });`);
  await expect('Cleanse removes queued garbage', `fresh(); T.p(1).receiveGarbage(4, 2); use('CLEANSE'); return T.p(1).pendingGarbageTotal;`, 0);
  await expect('I-Rain gives three I pieces', `fresh(); use('I_RAIN'); return T.p(1).bag.peek(3);`, ['I', 'I', 'I']);
  await expect('Blackout hides the previews', `fresh(); use('BLACKOUT'); return ItemsSystem.isBlackedOut(T.p(2));`, true);
  await expect('Rotate Lock blocks rotation', `fresh(); use('ROTATE_LOCK'); return T.p(2).tryRotate(1);`, false);
  await run(`fresh(); use('REVERSE'); T.p(2).py = 3; T.p(2).updateGhost();`);
  await key('ArrowLeft');
  await expect('Reverse flips left and right', `return T.p(2).py`, 4);
  await expect("Clear Column wipes the opponent's tallest column, not yours", `
    fresh();
    for (const p of MatchManager.players) for (let r = 14; r < 24; r++) p.grid[r][2] = 'G';
    use('CLEAR_COLUMN');
    return [1, 2].map(i => T.p(i).grid.filter(row => row[2] === 'G').length);`, [10, 0]);
  await expect('Reflect sends garbage back', `
    fresh(); use('REFLECT', 2); T.p(1).pendingAttackOut = 3; handleGarbageTransfer(MatchManager.players);
    return [T.p(2).pendingGarbageTotal, T.p(1).pendingGarbageTotal];`, [0, 3]);
  await expect('Reflect sends an item back', `
    fresh(); use('REFLECT', 2); use('ROTATE_LOCK', 1);
    return [ItemsSystem.isRotationLocked(T.p(1)), ItemsSystem.isRotationLocked(T.p(2))];`, [true, false]);
  await expect('two Reflects do not ping-pong', `
    fresh(); use('REFLECT', 1); use('REFLECT', 2); T.p(1).pendingAttackOut = 3; handleGarbageTransfer(MatchManager.players);
    return [T.p(1).pendingGarbageTotal, T.p(2).pendingGarbageTotal];`, [3, 0]);
  await expect('Shield absorbs garbage', `
    fresh(); use('SHIELD', 2); T.p(1).pendingAttackOut = 3; handleGarbageTransfer(MatchManager.players);
    return T.p(2).pendingGarbageTotal;`, 0);
  await expect('every item can be used', `
    for (const id of Object.keys(ITEM_DEFS)) { fresh(); use(id); T.tick(300); }
    return MatchManager.state;`, 'playing');
  const fogState = `
    const frame = document.getElementById('frame2'), overlay = frame.querySelector('.item-fog-overlay');
    const shown = sel => !!frame.querySelector(sel) && getComputedStyle(frame.querySelector(sel)).display !== 'none';
    return [!!overlay, shown('.item-fog-webgl'), getComputedStyle(frame).animationName === 'itemFogShake',
      getComputedStyle(overlay, '::before').display !== 'none'];`;
  await run(`fresh(); ItemsSystem.resetMatch(MatchManager.players); use('FOG');`);
  await expect('wavy fog ripples and shakes by default', fogState, [true, true, true, true]);
  await run(`Prefs.set('fogWaves', false); T.tick(32);`);
  await expect('turning waves off mid-fog leaves a still fog', fogState, [true, false, false, false]);
  await run(`ItemsSystem.resetMatch(MatchManager.players); await new Promise(r => setTimeout(r, 600)); fresh(); use('FOG');
    await new Promise(r => setTimeout(r, 500));`);
  await expect('new fog with waves off creates no ripple canvas', `return !!document.querySelector('#frame2 .item-fog-webgl')`, false);
  await screenshot('17-plain-fog');
  await run(`Prefs.set('fogWaves', true); ItemsSystem.resetMatch(MatchManager.players);`);
  await expect('effect timers freeze while paused', `
    fresh(); use('BLACKOUT'); MatchManager.pause(); T.tick(20000); MatchManager.resumeFromPause();
    return ItemsSystem.isBlackedOut(T.p(2));`, true);
  await run(`fresh(); ItemsSystem._startInvincibility(T.p(1)); window.first = ItemsSystem.state[1].picker.index;`);
  await key('KeyS');
  await expect('keyboard can move down in the picker', `return ItemsSystem.state[1].picker.index === first + 1`, true);
  await screenshot('09-picker');
  await expect('solo matches never offer attacks or defences', `
    T.start(['kb1'], { items: true });
    const ids = new Set(); for (let i = 0; i < 400; i++) ids.add(ItemsSystem.rollItem(1 + i % 3, true));
    return [...ids].filter(id => ITEM_DEFS[id].kind !== 'self' || ITEM_DEFS[id].versusOnly);`, []);

  /* ---------- modes ---------- */
  await run(`Records.reset()`);
  await expect('sprint ends at 40 lines and saves a time', `
    T.start(['kb1'], { mode: 'sprint' }); T.tick(2000); T.p(1).lines = 40; T.tick(16);
    return [MatchManager.state, Records.get().sprintMs > 1900, document.getElementById('resultsNote').textContent];`,
    ['finished', true, '★ NEW RECORD ★']);
  await screenshot('10-sprint-result');
  await expect('score attack ends after 2 minutes', `
    T.start(['kb1'], { mode: 'ultra' }); T.p(1).score = 5000; MatchManager.matchStartTime -= 119990; T.tick(32);
    return [MatchManager.state, Records.get().ultraScore >= 5000];`, ['finished', true]);
  await expect('team mates are never attacked', `
    T.start(['kb1', 'kb2', 'easy', 'easy'], { mode: 'teams', teams: ['A', 'A', 'B', 'B'] });
    for (let i = 0; i < 4; i++) { T.p(1).pendingAttackOut = 1; handleGarbageTransfer(MatchManager.players); }
    return [T.p(2).pendingGarbageTotal, T.p(3).pendingGarbageTotal + T.p(4).pendingGarbageTotal];`, [0, 4]);
  await run(`T.kill(3); T.kill(4); await new Promise(r => setTimeout(r, 2100));`);
  await expect('the surviving team wins', `return document.getElementById('resultsTitle').textContent`, 'TEAM A WINS');
  await screenshot('11-team-result');

  await run(`Records.reset(); T.start(['kb1', 'kb2'], { rounds: 3 }); T.kill(2); await new Promise(r => setTimeout(r, 2100));`);
  await expect('best of 3: first round offers Next Round', `return [document.getElementById('resRematchBtn').textContent, MatchManager.series.over]`, ['Next Round', false]);
  await click('#resRematchBtn');
  await run(`T.tick(3200); T.kill(2); await new Promise(r => setTimeout(r, 2100));`);
  await expect('best of 3: two wins decide the match', `
    return [document.getElementById('resRematchBtn').textContent, Records.get().players.P1.wins, document.getElementById('pips1').textContent.trim()];`,
    ['Rematch', 1, '●●']);
  await screenshot('12-series-result');
  await click('#resRematchBtn');
  await expect('rematch resets the series', `return [MatchManager.series.wins, MatchManager.series.round]`, [{}, 1]);
  await run(`T.tick(3200); T.kill(2); MatchManager.restart(); await new Promise(r => setTimeout(r, 2100));`);
  await expect('a quick restart does not show the old results', `
    return document.getElementById('resultsOverlay').classList.contains('hidden')`, true);

  /* ---------- gamepad ---------- */
  await run(`
    document.querySelectorAll('.overlay').forEach(o => o.classList.add('hidden')); FocusNav.reset();
    pads[0] = makePad(0, 'DualSense Wireless Controller', 'standard');
    window.profileKey = detectControllerProfile(pads[0]).key;`);
  await expect('PlayStation pads get the standard layout', `return profileKey`, 'STANDARD');
  await run(`
    MatchManager.setupPlayers(2, [{ type: 'gamepad', gamepadIndex: 0, profileKey, label: 'pad' }, { type: 'bot', difficulty: 'easy', label: 'bot' }]);
    MatchManager.startCountdown(); T.tick(3200);
    hold(0, 9, true); T.tick(16); hold(0, 9, false); T.tick(16);`);
  await expect('controller Start pauses', `return MatchManager.state`, 'paused');
  await run(`hold(0, 9, true); T.tick(16); hold(0, 9, false); T.tick(16);`);
  await expect('controller Start un-pauses', `return MatchManager.state`, 'playing');
  await run(`window.rot = T.p(1).rotState; hold(0, 11, true); T.tick(16); hold(0, 11, false); T.tick(16);`);
  await expect('stick click rotates 180', `return (T.p(1).rotState - rot + 4) % 4`, 2);
  await run(`window.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad: pads[0] }));`);
  await expect('a disconnected controller pauses the match', `return MatchManager.state`, 'paused');
  await run(`pads.length = 0; MatchManager.returnToMainMenu();`);

  /* ---------- join lobby with controllers ---------- */
  await run(`
    pads[0] = makePad(0, 'Xbox', 'standard'); pads[1] = makePad(1, 'Xbox', 'standard');
    document.getElementById('openSetupBtn').click(); await frames();
    window.tap = async (i, b) => { hold(i, b, true); await frames(); hold(i, b, false); await frames(); };
    await tap(0, 0); await tap(1, 0);`);
  await expect('a second controller can press A to join', `return [ControllerSetup.active, ControllerSetup.slots.filter(Boolean).length]`, [true, 2]);
  await run(`await tap(1, 1);`);
  await expect('B leaves a joined slot', `return [ControllerSetup.active, ControllerSetup.slots.filter(Boolean).length]`, [true, 1]);
  await run(`await tap(1, 1);`);
  await expect('B before joining goes back to the menu', `
    return [ControllerSetup.active, document.getElementById('startOverlay').classList.contains('hidden')];`, [false, false]);
  await run(`document.getElementById('openSetupBtn').click(); await frames(); await tap(0, 0); await tap(0, 0);`);
  await expect('A from a joined controller continues', `return MatchSetupMenu.overlay.classList.contains('hidden')`, false);
  await run(`pads.length = 0; document.querySelectorAll('.overlay').forEach(o => o.classList.add('hidden')); MatchManager.returnToMainMenu();`);

  /* ---------- soak: bots play long matches with every item ---------- */
  const soak = await run(`
    ItemsSystem.setAcquireChance(100);
    let matches = 0, lines = 0;
    const rosters = [['expert', 'hard', 'normal', 'easy'], ['hard', 'hard', 'hard', 'hard'], ['expert', 'expert']];
    for (let m = 0; m < 6; m++) {
      const roster = rosters[m % 3];
      T.start(roster, { items: true, mode: m === 3 ? 'teams' : 'battle', teams: ['A', 'B', 'A', 'B'] });
      for (let i = 0; i < 12000 && MatchManager.state === 'playing'; i++) MatchManager.tick(33);
      matches++; lines += MatchManager.players.reduce((a, p) => a + p.lines, 0);
    }
    return { matches, lines };`);
  check('bots finish 6 item matches and clear lines', soak.matches === 6 && soak.lines > 100, soak);
  await run(`await new Promise(r => setTimeout(r, 2100));`);
  await run(`T.start(['kb1', 'hard', 'expert', 'normal'], { items: true, rounds: 3 }); T.tick(25000);
    ItemsSystem.grantItem(T.p(1), 'SHIELD');`);
  await screenshot('13-four-players');

  /* ---------- layout: one row, fits the screen ---------- */
  const layout = `
    const view = { w: innerWidth, h: innerHeight };
    const boxes = [...document.querySelectorAll('.pcard-inner')].map(e => e.getBoundingClientRect());
    return {
      oneRow: new Set(boxes.map(b => Math.round(b.top))).size === 1,
      onScreen: boxes.every(b => b.left >= 0 && b.right <= view.w + 1 && b.top >= 40 && b.bottom <= view.h + 1),
      noOverlap: boxes.every((b, i) => i === 0 || b.left >= boxes[i - 1].right),
      garbageMatches: Math.abs(document.querySelector(".garbage-col").getBoundingClientRect().height - document.getElementById("frame1").getBoundingClientRect().height) < 2,
      boardHeight: Math.round(document.getElementById('boardCanvas1').getBoundingClientRect().height / view.h * 100)
    };`;
  for (const [w, h] of [[1366, 768], [1920, 1080], [1280, 1024], [3840, 2160]]) {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
    for (const n of [2, 3, 4]) {
      await run(`T.start(${JSON.stringify(['kb1', 'hard', 'expert', 'normal'].slice(0, n))}, { items: true, rounds: 3 });
        T.tick(6000); ItemsSystem.grantItem(T.p(1), 'CLEAR_COLUMN'); T.tick(16); await frames();`);
      const r = await run(layout);
      check(`${n} players at ${w}x${h}: one row, on screen (board ${r.boardHeight}% tall)`, r.oneRow && r.onScreen && r.noOverlap && r.garbageMatches && (w < 3840 || r.boardHeight >= 65), r);
      await screenshot(`20-${n}p-${w}x${h}`);
    }
  }
  for (const n of [2, 4]) {
    await expect(`effect badges do not move the boards (${n} players)`, `
      T.start(${JSON.stringify(['kb1', 'kb2', 'hard', 'normal'].slice(0, n))}, { items: true });
      const height = () => document.querySelector('.pcard-inner').offsetHeight;
      const before = height();
      document.getElementById('itemBadges1').innerHTML = '<span class="item-badge">X 5s</span>'.repeat(4);
      return height() - before;`, 0);
  }
  await run(`T.start(['kb1', 'hard', 'expert', 'normal'], { items: true, rounds: 3 }); ItemsSystem.grantItem(T.p(1), 'CLEAR_COLUMN'); T.tick(16);`);
  await expect('the held item is named on screen', `return document.getElementById('itemName1').textContent`, 'Clear Column');
  await run(`Prefs.set('fogWaves', true); T.start(['kb1', 'kb2'], { items: true });
    ItemsSystem._runEffect(ITEM_DEFS.FOG, T.p(2), T.p(1)); T.tick(100);
    window.fogOffset = () => { const a = document.querySelector('.item-fog-webgl').getBoundingClientRect(), b = document.getElementById('boardCanvas1').getBoundingClientRect();
      return Math.round(Math.max(Math.abs(a.left - b.left), Math.abs(a.top - b.top), Math.abs(a.width - b.width), Math.abs(a.height - b.height))); };`);
  await expect('wavy fog covers its board exactly', 'return fogOffset()', 0);
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await expect('wavy fog still covers its board after a resize', 'await frames(); T.tick(32); return fogOffset()', 0);
  await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
  await run(`MatchManager.returnToMainMenu(); document.getElementById('openSetupBtn').click();`);
  await key('KeyA');
  await key('Enter');
  await run(`document.querySelector('[data-set="mode"][data-value="teams"]').click();`);
  await screenshot('21-setup-1366');
  await expect('match setup fits a small laptop screen', `
    return document.getElementById('msStartBtn').getBoundingClientRect().bottom <= innerHeight;`, true);
  await run(`document.querySelectorAll('.overlay').forEach(o => o.classList.add('hidden')); FocusNav.reset(); Prefs.set('brightTheme', false);
    T.start(['kb1', 'kb2']); await frames();`);
  await screenshot('22-classic-dark');
  await run(`Prefs.set('brightTheme', true);`);
  await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });

  /* ---------- records, manual, audio ---------- */
  await run(`MatchManager.returnToMainMenu();`);
  await click('#openRecordsBtn');
  await screenshot('14-records');
  await click('#recCloseBtn');
  await click('#openManualBtn');
  await screenshot('15-manual-play');
  await click('.manual-tab[data-tab="items"]');
  const ids = await run(`return Object.keys(ITEM_DEFS)`);
  for (const id of ids) { await click(`.manual-item-btn[data-item="${id}"]`); await sleep(60); }
  await click('.manual-item-btn[data-item="REFLECT"]');
  await sleep(1600);
  await screenshot('16-manual-items');
  await click('[data-action="run-tetris"]');
  await sleep(3200);
  await click('.manual-tab[data-tab="practice"]');
  await click('[data-action="drop"]');
  await click('.manual-close');
  await expect('every music track schedules', `
    AudioManager.init();
    for (const t of Object.keys(AudioManager._tracks)) { AudioManager.playMusic(t); await new Promise(r => setTimeout(r, 300)); }
    AudioManager.stopMusic(); return !!window.AudioManager.ctx;`, true);
}

main().catch(e => { console.error(e); process.exitCode = 1; });
