/**
 * main.js
 * =====================================================================
 * Boot: wires the top bar, start screen, join lobby and results buttons
 * to MatchManager.
 * =====================================================================
 */
"use strict";

Prefs.load();

function startAudio() { AudioManager.init(); AudioManager.resume(); syncMuteButton(); }
function syncMuteButton() {
  document.getElementById('muteBtn').textContent = AudioManager.muted ? '🔇' : '🔊';
}

function onClick(id, fn) {
  document.getElementById(id).addEventListener('click', (e) => {
    e.currentTarget.blur(); // so a later Enter/Space doesn't press it again
    fn();
  });
}

/** The gear button: never leave a match running behind the settings screen. */
function openSettingsFromTopbar() {
  startAudio();
  // 'finished': the results screen is about to take over.
  if (SettingsMenu.isOpen() || MatchManager.state === 'finished') return;
  if (MatchManager.state === 'playing') MatchManager.pause();
  if (MatchManager.state === 'paused') {
    if (!MatchManager.isPauseMenuOpen()) return;
    document.getElementById('pmSettingsBtn').click();
  } else if (MatchManager.state === 'countdown') {
    MatchManager.countdownHeld = true;
    document.getElementById('centerMsgOverlay').classList.add('hidden');
    SettingsMenu.open(() => {
      document.getElementById('centerMsgOverlay').classList.remove('hidden');
      MatchManager.countdownHeld = false;
    });
  } else {
    SettingsMenu.open();
  }
}

onClick('muteBtn', () => { startAudio(); AudioManager.setMuted(!AudioManager.muted); syncMuteButton(); });
onClick('pauseBtn', () => MatchManager.togglePause());
onClick('openSettingsBtn', openSettingsFromTopbar);

onClick('openSetupBtn', () => {
  startAudio();
  document.getElementById('startOverlay').classList.add('hidden');
  FocusNav.reset();
  ControllerSetup.show();
});
onClick('openRecordsBtn', () => { startAudio(); RecordsMenu.open(); });
onClick('startSettingsBtn', () => { startAudio(); SettingsMenu.open(); });

onClick('resRematchBtn', () => MatchManager.restart());
onClick('resChangePlayersBtn', () => MatchManager.changePlayers());
onClick('resMenuBtn', () => MatchManager.returnToMainMenu());

ControllerSetup.init((humanCount, humanAssignments) => {
  // The lobby collects human players; Match Setup picks mode, size and bots.
  MatchSetupMenu.show(humanAssignments, (count, assignments, options) => {
    MatchManager.setupPlayers(count, assignments, options);
    MatchManager.startCountdown();
  });
});

Effects.init();
InputSystem.init();
MatchManager.init();
MatchManager.startDemo(); // bots play behind the start screen
// FocusNav.init() runs on DOMContentLoaded, after InputSystem has registered its key handler.
FocusNav.activate(document.getElementById('startOverlay'));
document.getElementById('hintBar').classList.add('show');
