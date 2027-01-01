# MBKB Live

Phone web app for live men's college basketball projections from the MBKB model.

- **Scores:** ESPN's public scoreboard, refreshed every 30 seconds while games are live. To use a relay instead,
  set `localStorage["mbkb.src"]` to its URL (it must return the same JSON).
- **Model:** `core.js` is copied unchanged from `MBKB/pipeline/web/core.js`; `params.json` is the nightly model from
  `MBKB/pipeline/work/out/params.json`.
- **Pregame numbers:** your own line or spread for a game if you entered one, otherwise the market line (DraftKings via ESPN;
  remembered from before tip-off, or looked up once from the game summary), otherwise the model's pregame projection.
- **Refresh:** re-checks the model file as well as the scores, and says so when a newer model arrives. Requests carry a
  cache-buster so a CDN copy cannot be served back. It does not update the app's own code; that needs a page reload.
- **Model pregame line:** live and finished games also show the model's own pregame total and spread, so you can see how
  far the live projection has moved. When a team has no rating (a non-Division I opponent) the card says so instead.
- **Stale alert:** a banner at the top of the list when the model is behind — amber once today's 8 am run has not
  happened by 10 am, red when the model is two or more days old. Driven by the model's own build date.
- **Freshness:** the footer shows when the model was built, the last date of games in it, and when the app received the
  file (the server's Last-Modified). Older than two days, it turns red and says the model may be out of date.
- **Updates:** index.html loads core.js and app.js with a per-load marker, so a Home Screen app picks up new code on
  reopen instead of serving iOS's cached copy. A phone that cached the old index.html needs one reload in Safari first.
- **Install on iPhone:** open the site in Safari, tap Share, then Add to Home Screen.

- **Ball buttons:** in a game within 8 points in the last 5 minutes of the 2nd half, tap the team with the ball and the
  win percentage adjusts. Totals are unaffected. The choice clears when the score or clock next updates.
- **Lines tab:** live game totals from DraftKings, FanDuel, BetMGM and Novig via The Odds API, one row per live game,
  ranked by how far one book sits from the others, with both possible bets and the model's chance for each. It fetches
  only while the Lines tab is open, the page is visible and a game is live: 1 credit per refresh (every 30 or 60 s).
  The Odds API key is entered in the tab's settings (⚙) and kept only in this browser's `localStorage`
  (`mbkb.oddsKey`); it is never in this repository. Fetching stops below the credit reserve (default 1,000).
  Games the app can't match to ESPN's scoreboard are counted at the top but not shown.
- **Test mode:** open the site with `?odds=fixture` to use `tests/fixtures/` instead of the live feeds (no key, no
  credits). Logic tests: `node --test`.

Projections are estimates, not guarantees.
