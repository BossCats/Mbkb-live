// The possession buttons on a live card. app.js runs here against a minimal stand-in for the page.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const P = JSON.parse(read('params.json'));

function load() {
  const handlers = {}, els = {};
  const el = (id) => els[id] || (els[id] = { id, addEventListener: (t, f) => { handlers[id + ':' + t] = f; }, classList: { toggle() {} }, children: [] });
  const ctx = vm.createContext({ console, setTimeout: () => 0, clearTimeout() {}, location: { search: '' },
    localStorage: { getItem: () => null, setItem() {} }, fetch: () => new Promise(() => {}),
    document: { getElementById: el, addEventListener() {}, visibilityState: 'visible' }, renderLines: () => '', linesSchedule() {}, linesStop() {} });
  vm.runInContext(read('core.js'), ctx);
  vm.runInContext(read('app.js'), ctx);
  ctx.P = P;
  return { ctx, handlers, els };
}
const ids = P.pregame.teams.slice(0, 2).map((t) => t[0]);
const game = (o) => Object.assign({ id: 'g1', state: 'in', period: 2, clock: 30, halftime: false, neutral: false, detail: '0:30 - 2nd', start: new Date(),
  home: { id: ids[0], name: 'Home', abbr: 'HOM', score: 60 }, away: { id: ids[1], name: 'Away', abbr: 'AWY', score: 60 }, mktTotal: 140, mktSpread: -2.5 }, o);
const winCell = (html) => html.match(/>Win<\/div><div class="v">([^<]*)</)[1];
const tap = (app, side) => app.handlers['list:click']({ target: { closest: (sel) => sel === '[data-poss]'
  ? { getAttribute: (a) => ({ 'data-poss': side, 'data-game': 'g1' })[a] } : null } });

test('buttons show only in a close game in the last 5 minutes of the 2nd half', () => {
  const { ctx } = load();
  assert.match(ctx.card(game()), /data-poss="home"/);
  for (const g of [game({ clock: 301 }), game({ period: 1 }), game({ period: 3 }), game({ clock: 0 }), game({ state: 'post' }),
    game({ home: { id: ids[0], name: 'Home', abbr: 'HOM', score: 70 } })]) assert.doesNotMatch(ctx.card(g), /data-poss/);
});
test('tapping a team changes the win number, tapping it again puts it back', () => {
  const app = load(); app.ctx.games = [game()];
  const before = winCell(app.ctx.card(app.ctx.games[0]));
  tap(app, 'home');
  const after = app.ctx.card(app.ctx.games[0]);
  assert.notEqual(winCell(after), before);
  assert.match(after, /class="on" data-poss="home"/);
  tap(app, 'home');
  assert.equal(winCell(app.ctx.card(app.ctx.games[0])), before);
});
test('a new score or clock forgets who had the ball', () => {
  const app = load(); app.ctx.games = [game()];
  tap(app, 'home');
  assert.doesNotMatch(app.ctx.card(game({ clock: 22, detail: '0:22 - 2nd' })), /class="on"/);
  assert.doesNotMatch(app.ctx.card(game({ away: { id: ids[1], name: 'Away', abbr: 'AWY', score: 62 } })), /class="on"/);
});
