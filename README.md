# MIS TETRIS AI

A local split-screen Tetris battle for 1 to 4 players in the browser, built with plain HTML, CSS and JavaScript. Keyboards, gamepads and AI bots can be mixed freely.

## Running it

There is no build step. Open `index.html`, or serve the folder:

```bash
python -m http.server 8000
```

Then open `http://localhost:8000`. The only external request is the Rajdhani font from Google Fonts; offline, a fallback font is used.

## Modes

| Mode | Goal |
|---|---|
| Battle | Last player standing. With one player it is an endless marathon. |
| 2v2 Teams | Attacks only hit the other team. Last team standing wins. |
| 40-Line Sprint | Solo: clear 40 lines as fast as possible. |
| 2-Minute Score Attack | Solo: score as much as possible. |

Versus modes can be a single match, best of 3 or best of 5. Solo bests, longest combo and wins per player are saved under **Records**.

## Rules

- 7-bag randomizer, ghost piece, hold, 5-piece preview.
- SRS rotation with wall kicks, plus 180° rotation.
- T-spins (full and mini), combos, back-to-back and perfect clears.
- Garbage waits 1 second before it can land, lands after a lock that clears nothing, and can be cancelled by your own attacks. Each attack has one hole column.
- Speed is shared and set by the leader's line count, or each player's own (Match Setup).
- **Help** (per player, Match Setup): slower pieces and less incoming garbage.
- **Targeting** (3–4 players): garbage rotates between opponents, or aim at the leader, whoever hit you last, or at random.
- **Sudden death** (optional): attacks x1.5 after 3 minutes; after 4, attacks x2 and the floor rises.

## Power-ups (optional)

Turn on **Items & Power-ups** in Match Setup. Clearing 1–3 rows may drop an item; clearing 4 gives 3 seconds of invincibility and a choice of three. Shield and Reflect ignore 1-line garbage.

| Tier | Self | Attack |
|---|---|---|
| 1 | Slow-Mo, Row Erase, Cleanse | Fog, Blackout |
| 2 | Shield, I-Rain | Garbage+, Clear Column, Reverse, Rotate Lock, Heavy Piece |
| 3 | Reflect, Mega Erase | Blast, Garbage++ |

To add or tune one, edit `ITEM_DEFS` and `ITEM_EFFECTS` in `js/items.js`.

## Controls

| Action | Left keyboard | Right keyboard | Gamepad |
|---|---|---|---|
| Move | A / D | ← / → | D-pad / stick |
| Soft drop | S | ↓ | D-pad or stick down |
| Hard drop | W | ↑ | D-pad or stick up (X on standard pads) |
| Rotate | Q / E | , / . | A / B |
| Rotate 180 | F | M | Stick click |
| Hold | Left Shift | Right Shift | Bumpers / triggers |
| Use item | C | / | Y |
| Change target | R | N | Back / Select |
| Pause | Esc | Esc | Start |

Keys can be remapped in **Settings → Controls**, which also sets move delay, repeat interval and soft drop speed.

## Settings

- **Audio:** master, music, effects and UI volume, mute.
- **Gameplay:** lines per level, item drop chance, minimum rows for an item.
- **Display:** bright or classic dark theme, screen shake, wavy or plain Fog power-up, reduce flashing, colorblind-friendly pieces, pieces per second, low-performance visuals.
- **Controls:** handling and key remapping.

All settings and records are stored in the browser's `localStorage`.

## Project layout

```text
index.html              page and overlays
css/                    main.css, items.css, manual.css, theme.css
js/rules.js             pure game rules (shared with the AI and tests)
js/player.js            one player's board, pieces, garbage and gravity
js/render.js            board and side-panel drawing
js/arena.js             board layout and scaling (always one row)
js/match.js             modes, countdown, main loop, results, series
js/input.js             keyboard and gamepad input during a match
js/main.js              startup and top-level buttons
js/items.js             power-ups
js/aiController.js      bots
js/matchSetup.js        mode, size, teams and bot selection
js/controllerSetup.js   join lobby
js/settings.js          settings, key remapping, controls guide, records screen
js/store.js             preferences and records
js/gamepadConfig.js     controller profiles and key bindings
js/nav.js               menu navigation
js/manual.js            in-game manual
js/audio.js             sound effects and music (Web Audio)
js/effects.js           visual effects
js/background.js        animated background
js/VibrationManager.js  controller rumble
js/cursorManager.js     hides the mouse during play
tests/                  rules.test.js, e2e.js
```

## Tests

```bash
node --test tests/rules.test.js   # rules
node tests/e2e.js                 # drives the game in headless Edge or Chrome (Node 22+)
```

Set the `BROWSER` environment variable if Edge or Chrome is not found.
