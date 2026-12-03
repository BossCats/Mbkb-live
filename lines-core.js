// MBKB Live "Lines" view: pure logic with no DOM, so Node can test it (tests/lines-core.test.js).
// Matches The Odds API's live events to ESPN games, turns book prices into fair lines and ranks games by how far
// one book's live total sits from the others.

// ---------------------------------------------------------------- matching
var MATCH_WINDOW_MS = 3 * 3600 * 1000;  // an Odds API start time must be within 3 hours of ESPN's

function normName(s) {
  var t = String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  t = t.replace(/[^a-z0-9()]+/g, ' ').trim();
  t = t.replace(/^st /, 'saint ');
  return t.replace(/\s+/g, ' ');
}

function teamKeys(g) { return [normName(g.home.full), normName(g.away.full)]; }

function matchEvents(oddsEvents, games, prev) {
  var byId = {}, pairs = {}, unmatched = [];
  games.forEach(function (g) { byId[g.id] = g; });
  oddsEvents.forEach(function (ev) {
    var p = prev && prev[ev.id];
    if (p && byId[p]) { pairs[ev.id] = p; return; }
    var h = normName(ev.home_team), a = normName(ev.away_team), t = Date.parse(ev.commence_time);
    var hit = games.filter(function (g) {
      var k = teamKeys(g);
      var same = (k[0] === h && k[1] === a) || (k[0] === a && k[1] === h);
      return same && Math.abs(g.start.getTime() - t) <= MATCH_WINDOW_MS;
    });
    if (hit.length === 1) pairs[ev.id] = hit[0].id; else unmatched.push(ev.id);
  });
  return { pairs: pairs, unmatched: unmatched };
}

if (typeof module !== 'undefined') module.exports = { normName: normName, matchEvents: matchEvents };
