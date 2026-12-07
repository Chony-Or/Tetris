// Run with: node --test tests/rules.test.js
"use strict";
const test = require('node:test');
const assert = require('node:assert');
const R = require('../js/rules.js');

const grid = (...filled) => {
  const g = R.emptyGrid();
  filled.forEach(([r, c]) => { g[r][c] = 'G'; });
  return g;
};

test('a vertical I kicks off both walls', () => {
  for (const py of [-2, 7]) {
    for (const dir of [1, -1]) {
      const g = grid();
      assert.ok(!R.gridCollides(g, 'I', 1, 10, py), 'starting position is legal');
      assert.ok(R.tryRotation(g, 'I', 1, 10, py, dir), `rotates at column ${py}, dir ${dir}`);
    }
  }
});

test('every piece rotates freely in open space without moving', () => {
  for (const type of R.PIECES) {
    for (let rot = 0; rot < 4; rot++) {
      for (const dir of [1, -1, 2]) {
        const res = R.tryRotation(grid(), type, rot, 10, 3, dir);
        assert.deepStrictEqual([res.px, res.py, res.kickIndex], [10, 3, 0]);
      }
    }
  }
});

test('kick offsets are applied as [columns right, rows up]', () => {
  // T in state 0 rotating CW with the in-place spot blocked takes kick (-1, 0): one column left.
  const res = R.tryRotation(grid([12, 4]), 'T', 0, 10, 3, 1);
  assert.deepStrictEqual([res.kickIndex, res.px, res.py], [1, 10, 2]);
});

test('textbook T-spin double is a full T-spin', () => {
  const g = grid([23, 3], [23, 5], [21, 3]);
  assert.strictEqual(R.detectTspin(g, 2, 21, 3, 0), 'full');
});

test('T-spin full/mini depends on the corners the T points at', () => {
  // centre (11, 4); corners TL TR BL BR
  const TL = [10, 3], TR = [10, 5], BL = [12, 3], BR = [12, 5];
  const fronts = [[TL, TR], [TR, BR], [BL, BR], [TL, BL]];
  const backs = [[BL, BR], [TL, BL], [TL, TR], [TR, BR]];
  for (let rot = 0; rot < 4; rot++) {
    assert.strictEqual(R.detectTspin(grid(...fronts[rot], backs[rot][0]), rot, 10, 3, 0), 'full', `rot ${rot}`);
    assert.strictEqual(R.detectTspin(grid(...backs[rot], fronts[rot][0]), rot, 10, 3, 0), 'mini', `rot ${rot}`);
  }
  assert.strictEqual(R.detectTspin(grid(TL, TR), 0, 10, 3, 0), null);
});

test('line clears, lock out, scoring and attack', () => {
  const g = grid();
  g[23] = new Array(10).fill('I');
  g[22][0] = 'T';
  assert.deepStrictEqual(R.clearFullRows(g), [23]);
  assert.strictEqual(g[23][0], 'T');
  assert.ok(R.isLockOut([[2, 0], [3, 0]]));
  assert.ok(!R.isLockOut([[3, 0], [4, 0]]));
  assert.strictEqual(R.clearScore(2, true, false), 1200);
  assert.strictEqual(R.clearScore(4, false, false), 800);
  assert.strictEqual(R.baseAttack(2, true, false), 4);
  assert.strictEqual(R.baseAttack(4, false, false), 4);
});

test('outgoing attack cancels queued garbage, oldest first', () => {
  const queue = [{ lines: 2 }, { lines: 3 }];
  assert.strictEqual(R.cancelGarbage(queue, 3), 0);
  assert.deepStrictEqual(queue, [{ lines: 2 }]);
  assert.strictEqual(R.cancelGarbage(queue, 5), 3);
  assert.deepStrictEqual(queue, []);
});

test('one attack has a single hole column', () => {
  const g = grid();
  R.insertGarbage(g, 4, 6);
  for (let r = 20; r < 24; r++) assert.deepStrictEqual(g[r].map((c, i) => c ? '' : i).join(''), '6');
});

test('auto-shift gives the same distance at 60 Hz and 144 Hz', () => {
  const run = (hz) => {
    const state = { dir: 0, t: 0, charged: false };
    let moves = 0;
    for (let t = 0; t < hz; t++) moves += R.autoShift(state, 1, 1000 / hz, 200, 40);
    return moves;
  };
  assert.ok(Math.abs(run(60) - run(144)) <= 1, `${run(60)} vs ${run(144)}`);
});

test('the bag deals all seven pieces before repeating', () => {
  const bag = new R.Bag();
  for (let i = 0; i < 5; i++) {
    assert.strictEqual(new Set(Array.from({ length: 7 }, () => bag.next())).size, 7);
  }
});

test('the bot search finds a line clear and leaves the board untouched', () => {
  const source = require('node:fs').readFileSync(require.resolve('../js/aiController.js'), 'utf8');
  const { MovePlanner, DIFFICULTY_PROFILES } = new Function('SHAPES', 'COLS', source + '; return { MovePlanner, DIFFICULTY_PROFILES };')(R.SHAPES, R.COLS);
  const g = grid();
  for (let r = 20; r < 24; r++) g[r] = g[r].map((_, c) => c === 9 ? null : 'G');
  const before = JSON.stringify(g);
  const { best } = MovePlanner._bestForPiece(g, 'I', DIFFICULTY_PROFILES.expert, 'T');
  assert.strictEqual(best.linesCleared, 4);
  assert.strictEqual(JSON.stringify(g), before);
});

test('targeting modes pick the right opponent', () => {
  const targets = [{ id: 2, lines: 3, score: 0 }, { id: 3, lines: 9, score: 0 }, { id: 4, lines: 1, score: 0 }];
  const me = { targetMode: 'leader', targetCursor: 0, lastAttackerId: 4 };
  assert.strictEqual(R.pickTarget(me, targets).id, 3);
  me.targetMode = 'payback';
  assert.strictEqual(R.pickTarget(me, targets).id, 4);
  me.targetMode = 'rotate';
  assert.deepStrictEqual([1, 2, 3, 4].map(() => R.pickTarget(me, targets).id), [2, 3, 4, 2]);
  me.targetMode = 'random';
  assert.ok(targets.includes(R.pickTarget(me, targets)));
  assert.strictEqual(R.pickTarget(me, []), null);
});

test('sudden death starts at 3 minutes and escalates at 4', () => {
  assert.deepStrictEqual([0, 179999, 180000, 239999, 240000].map(R.suddenDeathStage), [0, 0, 1, 1, 2]);
});
