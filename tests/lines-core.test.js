// Tests for lines-core.js (Lines view logic). Run: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const L = require('../lines-core.js');

const ODDS = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'odds-live.json'), 'utf8'));
const ESPN = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'espn-live.json'), 'utf8'));

// The fields of app.js game objects that matching reads.
function games() {
  return ESPN.events.map(function (ev) {
    const c = ev.competitions[0];
    const side = function (ha) {
      const t = c.competitors.filter(function (x) { return x.homeAway === ha; })[0].team;
      return { id: +t.id, full: t.displayName, name: t.location, short: t.shortDisplayName };
    };
    return { id: ev.id, start: new Date(ev.date), state: ev.status.type.state, home: side('home'), away: side('away') };
  });
}
function oddsById(id) { return ODDS.filter(function (e) { return e.id === id; })[0]; }

// ---------------------------------------------------------------- matching
test('normName treats St. and Saint the same and ignores case and punctuation', function () {
  assert.equal(L.normName("St. John's Red Storm"), L.normName("Saint John's Red Storm"));
  assert.equal(L.normName('NC State Wolfpack'), L.normName('nc state wolfpack'));
  assert.notEqual(L.normName('Miami (OH) RedHawks'), L.normName('Miami Hurricanes'));
});

test('normName strips accents', function () {
  assert.equal(L.normName('San José State Spartans'), L.normName('San Jose State Spartans'));
});

test('matchEvents pairs each fixture game with its ESPN game', function () {
  const m = L.matchEvents(ODDS, games(), {});
  assert.equal(m.pairs['o-iowa'], '401');
  assert.equal(m.pairs['o-ncst'], '402');
  assert.equal(m.pairs['o-mioh'], '403');
  assert.equal(m.pairs['o-duke'], '406');
});

test('matchEvents matches when home and away are swapped (neutral site)', function () {
  const m = L.matchEvents([oddsById('o-stj')], games(), {});
  assert.equal(m.pairs['o-stj'], '404');
});

test('matchEvents never pairs Miami (OH) with the Miami Hurricanes game', function () {
  const ev = JSON.parse(JSON.stringify(oddsById('o-mioh')));
  ev.away_team = 'Clemson Tigers';  // same opponent as ESPN game 405, different Miami
  const m = L.matchEvents([ev], games(), {});
  assert.equal(m.pairs['o-mioh'], undefined);
  assert.deepEqual(m.unmatched, ['o-mioh']);
});

test('matchEvents lists an event with no ESPN game as unmatched', function () {
  const m = L.matchEvents([oddsById('o-gonz')], games(), {});
  assert.deepEqual(m.pairs, {});
  assert.deepEqual(m.unmatched, ['o-gonz']);
});

test('matchEvents rejects a start time more than 3 hours from ESPN', function () {
  const ev = JSON.parse(JSON.stringify(oddsById('o-iowa')));
  ev.commence_time = '2026-12-03T04:30:00Z';  // 3.5 h after ESPN's 01:00
  const m = L.matchEvents([ev], games(), {});
  assert.equal(m.pairs['o-iowa'], undefined);
});

test('matchEvents reuses a previous pair whose ESPN game still exists', function () {
  const ev = JSON.parse(JSON.stringify(oddsById('o-gonz')));  // would not match by name
  const m = L.matchEvents([ev], games(), { 'o-gonz': '401' });
  assert.equal(m.pairs['o-gonz'], '401');
  const gone = L.matchEvents([ev], games(), { 'o-gonz': '999' });
  assert.equal(gone.pairs['o-gonz'], undefined);
});
