// Tests for lines-core.js (Lines view logic). Run: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const L = require('../lines-core.js');

const ODDS = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'odds-sample.json'), 'utf8'));
const ESPN = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'espn-sample.json'), 'utf8'));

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

// ---------------------------------------------------------------- fair lines and ranking
function line(book, point, over, under) {
  return { book: book, point: point, over: over == null ? -110 : over, under: under == null ? -110 : under,
           fair: L.fairLine(point, over == null ? -110 : over, under == null ? -110 : under), updated: new Date(0) };
}

test('fairLine leaves an evenly priced line unchanged', function () {
  assert.equal(L.fairLine(143.5, -110, -110), 143.5);
});

test('fairLine moves toward the favoured side', function () {
  assert.ok(Math.abs(L.fairLine(143.5, -130, 100) - 144.265) < 0.01);
  assert.ok(Math.abs(L.fairLine(143.5, 100, -130) - 142.735) < 0.01);
});

test('bookLines reads totals and drops a book priced on one side only', function () {
  const ls = L.bookLines(oddsById('o-mioh'));
  assert.deepEqual(ls.map(function (x) { return x.book; }), ['draftkings']);
  assert.equal(ls[0].point, 150.5);
  assert.ok(ls[0].updated instanceof Date);
});

test('rankGame picks the book furthest from the others and builds both bets', function () {
  const r = L.rankGame([line('draftkings', 144), line('fanduel', 141.5), line('betmgm', 144.5), line('novig', 143.5)]);
  assert.equal(r.outlier, 'fanduel');
  assert.equal(r.gap, -2.5);
  assert.equal(r.bets[0].side, 'over');
  assert.deepEqual(r.bets[0].books.map(function (b) { return [b.book, b.point]; }), [['fanduel', 141.5]]);
  assert.equal(r.bets[1].side, 'under');
  assert.deepEqual(r.bets[1].books.map(function (b) { return b.book; }), ['betmgm', 'draftkings', 'novig']);
});

test('rankGame with two books makes the higher line the outlier', function () {
  const r = L.rankGame([line('draftkings', 131.5), line('fanduel', 133)]);
  assert.equal(r.outlier, 'fanduel');
  assert.equal(r.gap, 1.5);
  assert.deepEqual([r.bets[0].side, r.bets[0].books[0].book, r.bets[0].books[0].point], ['under', 'fanduel', 133]);
  assert.deepEqual([r.bets[1].side, r.bets[1].books[0].book, r.bets[1].books[0].point], ['over', 'draftkings', 131.5]);
});

test('rankGame orders same-line books by better price', function () {
  const r = L.rankGame([line('draftkings', 140, -115, -105), line('betmgm', 140, -105, -115), line('fanduel', 137)]);
  assert.equal(r.outlier, 'fanduel');
  assert.deepEqual(r.bets[1].books.map(function (b) { return b.book; }), ['draftkings', 'betmgm']);  // DK Under -105 beats MGM -115
});

test('rankGame returns null with fewer than two books', function () {
  assert.equal(L.rankGame([line('draftkings', 150.5)]), null);
});

test('rankAll keeps only paired events, largest gap first, one-book games last', function () {
  const pairs = { 'o-iowa': '401', 'o-ncst': '402', 'o-mioh': '403', 'o-stj': '404' };
  const rows = L.rankAll(ODDS, pairs);
  assert.deepEqual(rows.map(function (r) { return r.oddsId; }), ['o-iowa', 'o-ncst', 'o-stj', 'o-mioh']);
  assert.equal(rows[0].espnId, '401');
  assert.equal(rows[3].rank, null);
});

// ---------------------------------------------------------------- fetch gating and status
const GO = { view: 'lines', visible: true, key: 'k', liveCount: 3, scoresFresh: true, remaining: null, reserve: 1000, halted: false };
function with_(o) { return Object.assign({}, GO, o); }

test('shouldFetch is true only when every condition holds', function () {
  assert.equal(L.shouldFetch(GO), true);
  assert.equal(L.shouldFetch(with_({ view: 'all' })), false);
  assert.equal(L.shouldFetch(with_({ visible: false })), false);
  assert.equal(L.shouldFetch(with_({ key: null })), false);
  assert.equal(L.shouldFetch(with_({ key: '' })), false);
  assert.equal(L.shouldFetch(with_({ liveCount: 0 })), false);
  assert.equal(L.shouldFetch(with_({ remaining: 999 })), false);
  assert.equal(L.shouldFetch(with_({ remaining: 1000 })), true);
  assert.equal(L.shouldFetch(with_({ halted: true })), false);
});

test('readStatus passes a good response with credits', function () {
  assert.deepEqual(L.readStatus(200, '18204', 1000), { ok: true, halt: false, remaining: 18204, message: null });
});

test('readStatus halts below the credit reserve', function () {
  assert.deepEqual(L.readStatus(200, '900', 1000),
    { ok: true, halt: true, remaining: 900, message: 'Stopped: 900 credits left (reserve 1,000).' });
});

test('readStatus halts on a rejected key', function () {
  assert.deepEqual(L.readStatus(401, null, 1000),
    { ok: false, halt: true, remaining: null, message: 'Odds API key rejected. Check it in settings.' });
});

test('readStatus reports 429 as too many requests without halting', function () {
  assert.deepEqual(L.readStatus(429, null, 1000, 'EXCEEDED_FREQ_LIMIT'),
    { ok: false, halt: false, remaining: null, message: 'Odds API: too many requests (429). Retrying shortly.' });
});

test('readStatus warns when the credit header is missing', function () {
  assert.deepEqual(L.readStatus(200, null, 1000),
    { ok: true, halt: false, remaining: null, message: 'Credit count unavailable; reserve not enforced.' });
});

test('readStatus reports other HTTP errors without halting', function () {
  assert.deepEqual(L.readStatus(500, '5000', 1000),
    { ok: false, halt: false, remaining: 5000, message: 'Odds API error (HTTP 500).' });
});

// ---------------------------------------------------------------- final review fixes
test('shouldFetch is false when the ESPN scores are not fresh (e.g. after midnight)', function () {
  assert.equal(L.shouldFetch(with_({ scoresFresh: false })), false);
});

test('readStatus halts when credits are used up, whatever the status', function () {
  const r = L.readStatus(401, null, 1000, 'OUT_OF_USAGE_CREDITS');
  assert.equal(r.halt, true);
  assert.equal(r.message, 'Odds API credits used up for this month.');
});

test('readStatus halts on a rejected key', function () {
  assert.deepEqual(L.readStatus(401, null, 1000, 'INVALID_KEY'),
    { ok: false, halt: true, remaining: null, message: 'Odds API key rejected. Check it in settings.' });
});

test('readStatus halts on other permanent request errors', function () {
  const r = L.readStatus(422, null, 1000, 'INVALID_BOOKMAKERS');
  assert.equal(r.halt, true);
  assert.equal(r.message, 'Odds API refused the request (HTTP 422, INVALID_BOOKMAKERS).');
  assert.equal(L.readStatus(403, null, 1000).halt, true);
});

test('nextDelayMs fetches at once the first time and on schedule after a success', function () {
  assert.equal(L.nextDelayMs({ lastAttempt: null, failures: 0, refreshSec: 30, now: 1000 }), 0);
  assert.equal(L.nextDelayMs({ lastAttempt: 1000, failures: 0, refreshSec: 30, now: 11000 }), 20000);
  assert.equal(L.nextDelayMs({ lastAttempt: 1000, failures: 0, refreshSec: 60, now: 1000 }), 60000);
});

test('nextDelayMs backs off after failures and never retries at once', function () {
  assert.equal(L.nextDelayMs({ lastAttempt: 0, failures: 1, refreshSec: 30, now: 0 }), 60000);
  assert.equal(L.nextDelayMs({ lastAttempt: 0, failures: 2, refreshSec: 30, now: 0 }), 120000);
  assert.equal(L.nextDelayMs({ lastAttempt: 0, failures: 9, refreshSec: 30, now: 0 }), 300000);
  assert.ok(L.nextDelayMs({ lastAttempt: 0, failures: 1, refreshSec: 30, now: 999999 }) >= 0);
});

test('parseCfg falls back to defaults for missing or invalid values', function () {
  assert.deepEqual(L.parseCfg(null), { refreshSec: 30, threshold: 1.5, reserve: 1000 });
  assert.deepEqual(L.parseCfg({ refreshSec: 60, threshold: 2, reserve: 500 }), { refreshSec: 60, threshold: 2, reserve: 500 });
  assert.deepEqual(L.parseCfg({ refreshSec: 45, threshold: null, reserve: null }), { refreshSec: 30, threshold: 1.5, reserve: 1000 });
  assert.equal(L.parseCfg({ reserve: NaN }).reserve, 1000);
  assert.equal(L.parseCfg({ reserve: -5 }).reserve, 1000);
  assert.equal(L.parseCfg({ reserve: 0 }).reserve, 0);
});

test('bookLines skips a totals market with no outcomes instead of throwing', function () {
  const ev = { id: 'x', bookmakers: [{ key: 'draftkings', markets: [{ key: 'totals' }] }] };
  assert.deepEqual(L.bookLines(ev), []);
});

// ---------------------------------------------------------------- real capture (2026-12-02 22:28 ET)
const REAL_ODDS = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'odds-live.json'), 'utf8'));
const REAL_ESPN = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'espn-live.json'), 'utf8'));
const CAPTURED_AT = Date.parse('2026-12-03T03:28:00Z');
function realGames() {
  return REAL_ESPN.events.map(function (ev) {
    const c = ev.competitions[0];
    const side = function (ha) { const t = c.competitors.filter(function (x) { return x.homeAway === ha; })[0].team; return { full: t.displayName }; };
    return { id: ev.id, start: new Date(ev.date), state: ev.status.type.state, home: side('home'), away: side('away') };
  });
}

test('normName reads The Odds API abbreviations the way ESPN spells them', function () {
  assert.equal(L.normName('Mississippi St Bulldogs'), L.normName('Mississippi State Bulldogs'));
  assert.equal(L.normName('N Colorado Bears'), L.normName('Northern Colorado Bears'));
  assert.equal(L.normName('CSU Bakersfield Roadrunners'), L.normName('Cal State Bakersfield Roadrunners'));
  assert.equal(L.normName("Hawai'i Rainbow Warriors"), L.normName('Hawaii Rainbow Warriors'));
  assert.equal(L.normName("St. John's Red Storm"), L.normName("Saint John's Red Storm"));
});

test('normName applies the one-off aliases', function () {
  assert.equal(L.normName('Long Beach St 49ers'), L.normName('Long Beach State Beach'));
  assert.equal(L.normName('Cal Baptist Lancers'), L.normName('California Baptist Lancers'));
  assert.equal(L.normName('Nicholls St Colonels'), L.normName('Nicholls Colonels'));
  assert.equal(L.normName('Grambling St Tigers'), L.normName('Grambling Tigers'));
});

test('every in-play game in the real capture matches its ESPN game', function () {
  const live = REAL_ODDS.filter(function (e) { return Date.parse(e.commence_time) <= CAPTURED_AT; });
  const m = L.matchEvents(live, realGames(), {});
  assert.equal(live.length, 10);
  assert.deepEqual(m.unmatched, []);
});

test('bookLines drops placeholder prices from an empty exchange market', function () {
  const ev = { id: 'x', bookmakers: [
    { key: 'novig', markets: [{ key: 'totals', outcomes: [{ name: 'Over', price: -8991, point: 155.5 }, { name: 'Under', price: -8991, point: 155.5 }] }] },
    { key: 'betmgm', markets: [{ key: 'totals', outcomes: [{ name: 'Over', price: -100000, point: 144.5 }, { name: 'Under', price: -8991, point: 144.5 }] }] },
    { key: 'fanduel', markets: [{ key: 'totals', outcomes: [{ name: 'Over', price: 9900, point: 180.5 }, { name: 'Under', price: -100000, point: 180.5 }] }] },
    { key: 'draftkings', markets: [{ key: 'totals', outcomes: [{ name: 'Over', price: -113, point: 147.5 }, { name: 'Under', price: 104, point: 147.5 }] }] }
  ] };
  assert.deepEqual(L.bookLines(ev).map(function (l) { return l.book; }), ['draftkings']);
});

test('no real-capture game is ranked on a placeholder line', function () {
  const live = REAL_ODDS.filter(function (e) { return Date.parse(e.commence_time) <= CAPTURED_AT; });
  const rows = L.rankAll(live, L.matchEvents(live, realGames(), {}).pairs);
  rows.forEach(function (r) {
    r.lines.forEach(function (l) { assert.ok(Math.abs(l.over) <= 1000 && Math.abs(l.under) <= 1000, r.oddsId + ' ' + l.book); });
    if (r.rank) assert.ok(Math.abs(r.rank.gap) < 6, r.oddsId + ' gap ' + r.rank.gap);
  });
});
