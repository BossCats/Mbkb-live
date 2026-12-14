// MBKB Live "Lines" view: fetches live totals from The Odds API (four books, 1 credit per request) while the view is
// open and the page is visible, ranks them with lines-core.js and renders the view. Loaded after lines-core.js and
// before app.js; it uses app.js's globals (filter, games, render, $) only at call time.

var ODDS_URL = 'https://api.the-odds-api.com/v4/sports/basketball_ncaab/odds?markets=totals' +
  '&bookmakers=draftkings,fanduel,betmgm,novig&oddsFormat=american&apiKey=';
var LINES_FIXTURE = /[?&]odds=fixture\b/.test(location.search);  // test mode: local fixture files, no key, no credits
var LINES = { events: [], pairs: {}, rows: [], lastOk: null, lastAttempt: null, failures: 0, remaining: null, message: null,
              unmatched: 0, halted: false, busy: false };
var SCORES_FRESH_MS = 3 * 60 * 1000;  // ESPN scores older than this (e.g. polling stopped at midnight) stop odds fetching
var linesTimer = null;

function linesKey() { try { return localStorage.getItem('mbkb.oddsKey') || null; } catch (e) { return null; } }
function linesCfg() {
  var c = null;
  try { c = JSON.parse(localStorage.getItem('mbkb.linesCfg')); } catch (e) {}
  return parseCfg(c);
}
function linesState() {
  return {
    view: filter, visible: document.visibilityState === 'visible', key: LINES_FIXTURE ? 'fixture' : linesKey(),
    liveCount: games.filter(function (g) { return g.state === 'in'; }).length,
    scoresFresh: isToday(day) && !!lastOk && Date.now() - lastOk.getTime() < SCORES_FRESH_MS,
    remaining: LINES.remaining, reserve: linesCfg().reserve, halted: LINES.halted
  };
}

function linesFetch() {
  if (LINES.busy) return Promise.resolve();
  LINES.busy = true; LINES.lastAttempt = Date.now();
  var url = LINES_FIXTURE ? 'tests/fixtures/odds-live.json?_=' + Date.now() : ODDS_URL + encodeURIComponent(linesKey() || '');
  return fetch(url, { cache: 'no-store' }).then(function (r) {
    var hdr = LINES_FIXTURE ? '1000000' : r.headers.get('x-requests-remaining');  // fixture: no credits involved
    var body = r.ok ? Promise.resolve(null) : r.json().catch(function () { return null; });
    return body.then(function (b) {
      var st = readStatus(r.status, hdr, linesCfg().reserve, b && b.error_code);
      if (st.remaining != null && !LINES_FIXTURE) LINES.remaining = st.remaining;
      LINES.message = st.message; LINES.halted = st.halt;
      if (!st.ok) { LINES.failures++; return null; }
      return r.json();
    });
  }).then(function (j) {
    if (!j) return;
    if (!Array.isArray(j)) throw new Error('unexpected response');
    var now = Date.now();
    var live = j.filter(function (e) { return Date.parse(e.commence_time) <= now; });
    var m = matchEvents(live, games, LINES.pairs);
    LINES.events = live; LINES.pairs = m.pairs; LINES.unmatched = m.unmatched.length;
    LINES.rows = rankAll(live, m.pairs); LINES.lastOk = new Date(); LINES.failures = 0;
  }).catch(function (e) {
    LINES.failures++;
    LINES.message = 'Could not load live lines (' + e.message + ').';
  }).then(function () { LINES.busy = false; render(); linesSchedule(); });
}

function linesSchedule() {
  clearTimeout(linesTimer);
  if (LINES.busy || !shouldFetch(linesState())) return;
  linesTimer = setTimeout(linesFetch, nextDelayMs({ lastAttempt: LINES.lastAttempt, failures: LINES.failures,
                                                     refreshSec: linesCfg().refreshSec, now: Date.now() }));
}
function linesStop() { clearTimeout(linesTimer); }

// ---------------------------------------------------------------- rendering
var BOOK_SHORT = { draftkings: 'DK', fanduel: 'FD', betmgm: 'MGM', novig: 'Novig' };
var BOOK_FULL = { draftkings: 'DraftKings', fanduel: 'FanDuel', betmgm: 'BetMGM', novig: 'Novig' };
var OLD_MS = 2 * 60 * 1000;  // a book not updated for 2 minutes is greyed (maybe suspended), but keeps its rank

function age(ms) { var s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
function ptText(x) { return String(Math.round(x * 2) / 2); }

function betChance(g, side, point) {
  if (!P) return null;
  var s = settings(g); s = { pg: s.pg, total: s.total, spread: s.spread, line: point, own: s.own };
  var r = liveProjection(g, s);
  return side === 'over' ? r.over : r.under;
}

function betLine(g, bet) {
  var top = bet.books[0], more = bet.books.slice(1);
  var ch = betChance(g, bet.side, top.point);
  return '<div class="lbet"><span class="lbt"><b class="' + bet.side + '">' + (bet.side === 'over' ? 'Over ' : 'Under ') + ptText(top.point) + '</b>' +
    ' at ' + BOOK_FULL[top.book] +
    (more.length ? ' <small>(' + more.map(function (b) { return BOOK_SHORT[b.book] + ' ' + ptText(b.point); }).join(', ') + ')</small>' : '') +
    '</span><span class="lch">' + (ch == null ? '' : 'model ' + pct(ch)) + '</span></div>';
}

function modelLine(g, row) {
  // The model's own live projection for the game (total with its 80% range, and the projected final score), shown
  // above the books' lines so the over/under chances below can be read against it.
  if (!P) return '';
  var r = liveProjection(g, settings(g)), w = r.win;
  return '<div class="lmodel" style="font-size:14px;color:var(--muted);margin:2px 0 4px">Model projects <b style="color:var(--ink)">' +
    f1(r.projection) + '</b> <small>' + Math.round(r.i80[0]) + '\u2013' + Math.round(r.i80[1]) + '</small>' +
    (w ? ' \u00b7 ' + esc(g.home.abbr || g.home.name) + ' ' + Math.round(w.homePts) + ' \u2013 ' + Math.round(w.awayPts) + ' ' + esc(g.away.abbr || g.away.name) : '') +
    '</div>' + modelGap(r.projection, row);
}
function modelGap(proj, row) {
  // How far the model's projected total is from the books' live totals: against their median, with the range they span.
  var pts = (row && row.lines || []).map(function (l) { return l.point; }).filter(function (x) { return typeof x === 'number' && isFinite(x); }).sort(function (a, b) { return a - b; });
  if (!pts.length) return '';
  var n = pts.length, med = n % 2 ? pts[(n - 1) / 2] : (pts[n / 2 - 1] + pts[n / 2]) / 2, d = proj - med;
  var cls = Math.abs(d) < 0.05 ? '' : d > 0 ? 'over' : 'under';
  return '<div class="lmodel" style="font-size:14px;color:var(--muted);margin:0 0 4px">Model vs books <b class="' + cls + '">' +
    (d > 0.05 ? '+' : d < -0.05 ? '\u2212' : '') + Math.abs(d).toFixed(1) + '</b> <small>(books ' + ptText(med) +
    (pts[0] !== pts[n - 1] ? ', ' + ptText(pts[0]) + '\u2013' + ptText(pts[n - 1]) : '') + ')</small></div>';
}

function lineRow(row, g, cfg) {
  var now = Date.now(), r = row.rank;
  var head = '<div class="lhead"><b>' + esc(g.home.name) + ' ' + g.home.score + ' – ' + esc(g.away.name) + ' ' + g.away.score + '</b>' +
    ' <span class="lclock">' + esc(clockText(g)) + '</span></div>';
  var ages = '<div class="lages">' + row.lines.map(function (l) {
    var old = now - l.updated.getTime() > OLD_MS;
    return '<span' + (old ? ' class="old"' : '') + '>' + BOOK_SHORT[l.book] + ' ' + age(now - l.updated.getTime()) + '</span>';
  }).join(' · ') + '</div>';
  if (!r) {
    var l = row.lines[0];
    return '<div class="lcard">' + head + '<div class="lgap">' + (l ? 'Only ' + BOOK_FULL[l.book] + ' ' + ptText(l.point) : 'No totals posted') + '</div>' + modelLine(g, row) + ages + '</div>';
  }
  var hot = Math.abs(r.gap) >= cfg.threshold;
  return '<div class="lcard' + (hot ? ' hot' : '') + '">' + head +
    '<div class="lgap">' + BOOK_FULL[r.outlier] + ' ' + Math.abs(r.gap).toFixed(1) + (r.gap < 0 ? ' below' : ' above') + ' others</div>' + modelLine(g, row) +
    betLine(g, r.bets[0]) + betLine(g, r.bets[1]) + ages + '</div>';
}

function renderLines() {
  var cfg = linesCfg(), byId = {};
  games.forEach(function (g) { if (typeof shown !== 'function' || shown(g)) byId[g.id] = g; });
  var parts = [];
  if (LINES.lastOk) parts.push('odds ' + age(Date.now() - LINES.lastOk.getTime()) + ' ago');
  else parts.push(LINES_FIXTURE ? 'test data' : 'odds not loaded yet');
  if (LINES.remaining != null) parts.push(LINES.remaining.toLocaleString('en-US') + ' credits left');
  if (LINES.unmatched > 0) parts.push(LINES.unmatched + ' game' + (LINES.unmatched === 1 ? '' : 's') + ' not matched');
  var h = '<div class="lstatus"><span>' + esc(parts.join(' · ')) + '</span><button id="linesGear" aria-label="Lines settings">⚙</button></div>';
  if (LINES.message) h += '<div class="lmsg">' + esc(LINES.message) + '</div>';
  if (!LINES_FIXTURE && !linesKey()) return h + '<div class="empty">Add your Odds API key in settings (⚙) to load live lines.</div>';
  var rows = LINES.rows.filter(function (row) { var g = byId[row.espnId]; return g && g.state === 'in'; });
  if (!rows.length) return h + '<div class="empty">' + (LINES.lastOk ? 'No live games with lines right now.' : 'Loading live lines…') + '</div>';
  return h + rows.map(function (row) { return lineRow(row, byId[row.espnId], cfg); }).join('');
}

// ---------------------------------------------------------------- settings
function openLinesSettings() {
  var cfg = linesCfg(), k = linesKey();
  $('sheet').innerHTML = '<h2>Lines settings</h2>' +
    '<div class="sub">The key stays on this phone. Each refresh costs 1 Odds API credit.</div>' +
    '<div class="fields">' +
    '<label class="wide">Odds API key' + (k ? ' (saved, ends ' + esc(k.slice(-4)) + '; leave blank to keep)' : '') +
    '<input name="key" type="password" autocomplete="off" placeholder="' + (k ? '••••••••' : 'Paste your key') + '"></label>' +
    '<label>Highlight gap (points)<input name="threshold" type="number" inputmode="decimal" step="0.5" min="0.5" value="' + cfg.threshold + '"></label>' +
    '<label>Refresh<select name="refreshSec"><option value="30"' + (cfg.refreshSec === 30 ? ' selected' : '') + '>Every 30 s</option>' +
    '<option value="60"' + (cfg.refreshSec === 60 ? ' selected' : '') + '>Every 60 s</option></select></label>' +
    '<label class="wide">Stop when credits fall below<input name="reserve" type="number" inputmode="numeric" step="100" min="0" value="' + cfg.reserve + '"></label>' +
    '</div><div class="actions"><button value="cancel">Cancel</button><button value="save" class="pri">Save</button></div>';
  var dlg = $('dlg');
  dlg.onclose = function () {
    if (dlg.returnValue !== 'save') return;
    var f = $('sheet'), key = f.elements.key.value.trim();
    try {
      if (key) { localStorage.setItem('mbkb.oddsKey', key); LINES.remaining = null; }
      localStorage.setItem('mbkb.linesCfg', JSON.stringify({
        refreshSec: parseInt(f.elements.refreshSec.value, 10),
        threshold: parseFloat(f.elements.threshold.value), reserve: parseInt(f.elements.reserve.value, 10)
      }));
    } catch (e) {}
    LINES.halted = false; LINES.message = null; LINES.failures = 0; LINES.lastAttempt = null;
    render(); linesSchedule();
  };
  dlg.returnValue = ''; dlg.showModal();
}
