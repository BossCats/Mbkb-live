// MBKB Live "Lines" view: fetches live totals from The Odds API (four books, 1 credit per request) while the view is
// open and the page is visible, ranks them with lines-core.js and renders the view. Loaded after lines-core.js and
// before app.js; it uses app.js's globals (filter, games, render, $) only at call time.

var ODDS_URL = 'https://api.the-odds-api.com/v4/sports/basketball_ncaab/odds?markets=totals' +
  '&bookmakers=draftkings,fanduel,betmgm,novig&oddsFormat=american&apiKey=';
var LINES_FIXTURE = /[?&]odds=fixture\b/.test(location.search);  // test mode: local fixture files, no key, no credits
var LINES_DEFAULTS = { refreshSec: 30, threshold: 1.5, reserve: 1000 };
var LINES = { events: [], pairs: {}, rows: [], lastOk: null, remaining: null, message: null, unmatched: 0, halted: false, busy: false };
var linesTimer = null;

function linesKey() { try { return localStorage.getItem('mbkb.oddsKey') || null; } catch (e) { return null; } }
function linesCfg() {
  var c = {};
  try { c = JSON.parse(localStorage.getItem('mbkb.linesCfg')) || {}; } catch (e) {}
  return {
    refreshSec: c.refreshSec === 60 ? 60 : 30,
    threshold: isFinite(c.threshold) && c.threshold > 0 ? c.threshold : LINES_DEFAULTS.threshold,
    reserve: isFinite(c.reserve) && c.reserve >= 0 ? c.reserve : LINES_DEFAULTS.reserve
  };
}
function linesState() {
  return {
    view: filter, visible: document.visibilityState === 'visible', key: LINES_FIXTURE ? 'fixture' : linesKey(),
    liveCount: games.filter(function (g) { return g.state === 'in'; }).length,
    remaining: LINES.remaining, reserve: linesCfg().reserve, halted: LINES.halted
  };
}

function linesFetch() {
  if (LINES.busy) return Promise.resolve();
  LINES.busy = true;
  var url = LINES_FIXTURE ? 'tests/fixtures/odds-live.json?_=' + Date.now() : ODDS_URL + encodeURIComponent(linesKey() || '');
  return fetch(url, { cache: 'no-store' }).then(function (r) {
    var st = readStatus(r.status, LINES_FIXTURE ? null : r.headers.get('x-requests-remaining'), linesCfg().reserve);
    if (st.remaining != null) LINES.remaining = st.remaining;
    LINES.message = st.message; LINES.halted = st.halt;
    return st.ok ? r.json() : null;
  }).then(function (j) {
    if (!j) return;
    var now = Date.now();
    var live = j.filter(function (e) { return Date.parse(e.commence_time) <= now; });
    var m = matchEvents(live, games, LINES.pairs);
    LINES.events = live; LINES.pairs = m.pairs; LINES.unmatched = m.unmatched.length;
    LINES.rows = rankAll(live, m.pairs); LINES.lastOk = new Date();
  }).catch(function (e) {
    LINES.message = 'Could not reach the Odds API (' + e.message + ').';
  }).then(function () { LINES.busy = false; render(); linesSchedule(); });
}

function linesSchedule() {
  clearTimeout(linesTimer);
  if (LINES.busy || !shouldFetch(linesState())) return;
  var due = LINES.lastOk ? LINES.lastOk.getTime() + linesCfg().refreshSec * 1000 - Date.now() : 0;
  linesTimer = setTimeout(linesFetch, Math.max(0, due));
}
function linesStop() { clearTimeout(linesTimer); }
