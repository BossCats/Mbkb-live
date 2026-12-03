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

// ---------------------------------------------------------------- fair lines and ranking
var FAIR_PTS_PER_PROB = 25;  // points of total per unit of no-vig probability away from 50%

function implied(a) { return a > 0 ? 100 / (100 + a) : -a / (-a + 100); }

function fairLine(point, overPrice, underPrice) {
  var po = implied(overPrice), pu = implied(underPrice);
  return point + (po / (po + pu) - 0.5) * FAIR_PTS_PER_PROB;
}

function bookLines(ev) {
  var out = [];
  (ev.bookmakers || []).forEach(function (b) {
    var m = (b.markets || []).filter(function (x) { return x.key === 'totals'; })[0]; if (!m) return;
    var o = m.outcomes.filter(function (x) { return x.name === 'Over'; })[0];
    var u = m.outcomes.filter(function (x) { return x.name === 'Under'; })[0];
    if (!o || !u || o.point == null || o.point !== u.point) return;
    out.push({ book: b.key, point: o.point, over: o.price, under: u.price, fair: fairLine(o.point, o.price, u.price),
               updated: new Date(m.last_update || b.last_update) });
  });
  return out;
}

function median(xs) {
  var s = xs.slice().sort(function (a, b) { return a - b; }), n = s.length;
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
}

function betOn(side, lines) {
  var books = lines.map(function (l) { return { book: l.book, point: l.point, price: side === 'over' ? l.over : l.under }; });
  books.sort(function (a, b) {
    var byLine = side === 'over' ? a.point - b.point : b.point - a.point;
    return byLine || b.price - a.price;  // same line: the better (higher) American price first
  });
  return { side: side, books: books };
}

function rankGame(lines) {
  if (lines.length < 2) return null;
  var best = null;
  lines.forEach(function (l) {
    var others = lines.filter(function (x) { return x !== l; }).map(function (x) { return x.fair; });
    var gap = l.fair - median(others);
    if (!best || Math.abs(gap) > Math.abs(best.gap) + 1e-9 ||
        (Math.abs(Math.abs(gap) - Math.abs(best.gap)) <= 1e-9 && l.fair > best.line.fair)) best = { line: l, gap: gap };
  });
  var rest = lines.filter(function (x) { return x !== best.line; });
  var outSide = best.gap < 0 ? 'over' : 'under';
  return { outlier: best.line.book, gap: best.gap,
           bets: [betOn(outSide, [best.line]), betOn(outSide === 'over' ? 'under' : 'over', rest)] };
}

function rankAll(oddsEvents, pairs) {
  var rows = oddsEvents.filter(function (ev) { return pairs[ev.id]; }).map(function (ev) {
    var lines = bookLines(ev);
    return { espnId: pairs[ev.id], oddsId: ev.id, lines: lines, rank: rankGame(lines) };
  });
  return rows.sort(function (a, b) {
    if (!a.rank || !b.rank) return (a.rank ? 0 : 1) - (b.rank ? 0 : 1);
    return Math.abs(b.rank.gap) - Math.abs(a.rank.gap);
  });
}

// ---------------------------------------------------------------- fetch gating and status
function shouldFetch(s) {
  return s.view === 'lines' && s.visible && !!s.key && s.liveCount > 0 && !s.halted &&
    (s.remaining == null || s.remaining >= s.reserve);
}

function readStatus(httpStatus, remainingHeader, reserve) {
  var rem = remainingHeader == null || remainingHeader === '' ? null : parseInt(remainingHeader, 10);
  if (rem != null && !isFinite(rem)) rem = null;
  if (httpStatus === 401) return { ok: false, halt: true, remaining: rem, message: 'Odds API key rejected. Check it in settings.' };
  if (httpStatus === 429) return { ok: false, halt: false, remaining: rem, message: 'Odds API busy or out of credits (429).' };
  if (httpStatus < 200 || httpStatus >= 300) return { ok: false, halt: false, remaining: rem, message: 'Odds API error (HTTP ' + httpStatus + ').' };
  if (rem != null && rem < reserve) {
    return { ok: true, halt: true, remaining: rem,
             message: 'Stopped: ' + rem.toLocaleString('en-US') + ' credits left (reserve ' + reserve.toLocaleString('en-US') + ').' };
  }
  return { ok: true, halt: false, remaining: rem, message: null };
}

if (typeof module !== 'undefined') module.exports = {
  normName: normName, matchEvents: matchEvents, fairLine: fairLine, bookLines: bookLines, rankGame: rankGame, rankAll: rankAll,
  shouldFetch: shouldFetch, readStatus: readStatus
};
