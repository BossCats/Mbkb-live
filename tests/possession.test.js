const test = require('node:test'), assert = require('node:assert');
const c = require('../core.js'), P = require('../params.json');
const base = { home: 60, away: 60, half: 2, min: 0, sec: 30, pregame: 145, spread: -2.5 };
const win = (o) => c.project(P, Object.assign({}, base, o)).win.pHome;
const logit = (p) => Math.log(p / (1 - p));
const shift = (o, side) => logit(win(Object.assign({}, o, { poss: side }))) - logit(win(o));
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + ' != ' + b);

test('home possession raises the home log-odds by the weight at 0:30, away lowers it', () => {
  near(shift({}, 'home'), 0.40); near(shift({}, 'away'), -0.40);
});
test('weight is interpolated by time left', () => {
  near(shift({ min: 5, sec: 0 }, 'home'), 0.17); near(shift({ min: 2, sec: 0 }, 'home'), 0.28);
  near(shift({ min: 1, sec: 45 }, 'home'), 0.255);
});
test('weight is held from 0:30 to the buzzer', () => { near(shift({ sec: 5 }, 'home'), 0.40); });
test('applies at a margin of 8 and not at 9', () => {
  near(shift({ home: 68 }, 'home'), 0.40); near(shift({ away: 68 }, 'home'), 0.40); near(shift({ home: 69 }, 'home'), 0);
});
test('no effect before the last 5 minutes, in overtime, or at 0:00', () => {
  near(shift({ min: 5, sec: 1 }, 'home'), 0); near(shift({ half: 1, min: 2, sec: 0 }, 'home'), 0);
  near(shift({ half: 3 }, 'home'), 0); near(shift({ sec: 0 }, 'home'), 0);
});
test('only the win probability changes', () => {
  const a = c.project(P, Object.assign({ line: 133.5 }, base)), b = c.project(P, Object.assign({ line: 133.5, poss: 'home' }, base));
  b.win.pHome = a.win.pHome;
  assert.deepStrictEqual(b, a);
});
