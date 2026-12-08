const express = require("express");
const path = require("path");
const { findArbs, findEV, toAmerican } = require("./lib/analyze");
const demoEvents = require("./lib/demo");
const demoProps = require("./lib/demo").props;
const { BOOKS, STATE_NAMES, booksFor } = require("./lib/states");
const K = require("./lib/kalshi");
const PM = require("./lib/polymarket");
const P = require("./lib/props");

const app = express();
const KEY = process.env.ODDS_API_KEY; // get one free at the-odds-api.com
const PORT = process.env.PORT || 3000;
const cache = new Map(); // url -> {t, data}
const TTL = 60_000; // 60s: protects your API quota

let quota = null; // from The Odds API response headers
async function oddsGet(url) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.t < TTL) return hit.data;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Odds API ${r.status}: ${await r.text()}`);
  const left = r.headers && r.headers.get && r.headers.get("x-requests-remaining");
  if (left != null) quota = Number(left);
  const data = await r.json();
  cache.set(url, { t: Date.now(), data });
  return data;
}

const kcache = new Map();
async function kalshiGet(series) {
  const hit = kcache.get(series);
  if (hit && Date.now() - hit.t < TTL) return hit.data;
  const data = await K.fetchSeries(series);
  kcache.set(series, { t: Date.now(), data });
  return data;
}

const pmcache = new Map();
async function pmGet(league) {
  const hit = pmcache.get(league);
  if (hit && Date.now() - hit.t < TTL) return hit.data;
  const data = await PM.fetchLeague(league);
  pmcache.set(league, { t: Date.now(), data });
  return data;
}

// Check what Polymarket US returns and how we read it: /api/debug/polymarket?league=nba
app.get("/api/debug/polymarket", async (req, res) => {
  if (process.env.ENABLE_POLYMARKET !== "1") return res.status(404).json({ error: "Set ENABLE_POLYMARKET=1" });
  try {
    const raw = await PM.fetchLeagueRaw(req.query.league || "nba");
    const sample = (raw.events || []).slice(0, 2).map((e) => ({ title: e.title, startTime: e.startTime, active: e.active, teams: (e.teams || []).map((t) => ({ id: t.id, name: t.name })),
      markets: (e.markets || []).slice(0, 3).map((m) => ({ type: m.sportsMarketType || m.marketType, bestBid: m.bestBidQuote, bestAsk: m.bestAskQuote, sides: (m.marketSides || []).map((s) => ({ long: s.long, teamId: s.teamId, desc: s.description, quote: s.quote })) })) }));
    res.json({ eventsReturned: (raw.events || []).length, rawSample: sample, parsed: PM.parseEvents(raw).slice(0, 5), feeTheta: Number(process.env.POLYMARKET_FEE_THETA || 0.11) });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.use(express.static(path.join(__dirname, "public")));

app.get("/api/config", (_q, res) =>
  res.json({ states: STATE_NAMES, books: BOOKS, stateBooks: Object.fromEntries(Object.keys(STATE_NAMES).map((k) => [k, booksFor(k)])) }));

app.get("/api/status", (_q, res) => res.json({ demo: !KEY }));

app.get("/api/scan", async (req, res) => {
  try {
    const sports = (req.query.sports || "upcoming").split(",");
    const markets = (req.query.markets || "h2h,totals").split(",");
    const state = req.query.state || "OTHER";
    const stateBooks = booksFor(state);
    const pick = req.query.book || "all";
    const targets = pick === "all" ? stateBooks : stateBooks.includes(pick) ? [pick] : [];
    const bankroll = Number(req.query.bankroll) || 100;
    const kelly = Number(req.query.kelly) || 0.25;
    const minEdge = Number(req.query.minEdge) || 0;

    let events = [];
    if (!KEY) events = demoEvents();
    else {
      for (const s of sports) {
        const url =
          `https://api.the-odds-api.com/v4/sports/${s}/odds?apiKey=${KEY}` +
          `&regions=us,us2,eu&markets=${markets.join(",")}&oddsFormat=decimal`;
        events.push(...(await oddsGet(url)));
      }
    }

    let kalshi = { used: false, matched: 0, error: null };
    if (KEY && targets.includes("kalshi")) {
      try {
        const series = [...new Set(events.map((e) => K.SERIES[e.sport_key]).filter(Boolean))];
        const bySeries = {};
        for (const sr of series) bySeries[sr] = await kalshiGet(sr);
        kalshi = { used: true, matched: K.attachKalshi(events, bySeries), error: null };
      } catch (e) { kalshi = { used: true, matched: 0, error: e.message }; }
    } else if (!KEY) kalshi = { used: true, matched: events.length, error: null }; // demo data already includes Kalshi
    let polymarket = { used: false, matched: 0, error: null };
    if (KEY && process.env.ENABLE_POLYMARKET === "1" && targets.includes("polymarket")) {
      try {
        const leagues = [...new Set(events.map((e) => PM.LEAGUES[e.sport_key]).filter(Boolean))];
        const byLeague = {};
        for (const l of leagues) byLeague[l] = await pmGet(l);
        polymarket = { used: true, matched: PM.attachPolymarket(events, byLeague), error: null };
      } catch (e) { polymarket = { used: true, matched: 0, error: e.message }; }
    }
    const arbs = [], evs = [];
    for (const e of events)
      for (const m of markets) {
        arbs.push(...findArbs(e, m, bankroll, targets));
        for (const t of targets) evs.push(...findEV(e, m, t, bankroll, kelly));
      }
    const fmt = (x) => (x.price ? { ...x, american: toAmerican(x.price) } : x);
    res.json({
      demo: !KEY,
      state, books: targets, kalshi, polymarket, quota,
      scanned: events.length,
      arbs: arbs.filter((a) => a.profitPct >= minEdge).sort((a, b) => b.profitPct - a.profitPct),
      evs: evs.filter((a) => a.evPct >= minEdge).map(fmt).sort((a, b) => b.evPct - a.evPct),
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});


// Player props: one paid call per event (credits = markets x 2 regions), so the number of events is capped.
const PROP_REGIONS = 2;
app.get("/api/props", async (req, res) => {
  try {
    const sports = (req.query.sports || "").split(",").filter((s) => P.PROP_MARKETS[s]);
    const state = req.query.state || "OTHER";
    const stateBooks = booksFor(state).filter((b) => b !== "kalshi" && b !== "polymarket");
    const pick = req.query.book || "all";
    const targets = pick === "all" ? stateBooks : stateBooks.includes(pick) ? [pick] : [];
    const bankroll = Number(req.query.bankroll) || 100;
    const minEdge = Number(req.query.minEdge) || 0;
    const maxEvents = Math.max(1, Math.min(Number(req.query.maxEvents) || 5, 30));
    const maxLoss = Number(req.query.maxLoss) || 5;
    if (!sports.length) return res.json({ error: "Pick at least one sport that has player props (NBA, NFL, NHL, MLB, college, WNBA)." });
    let events = [], cost = 0;
    if (!KEY) events = demoProps();
    else {
      const upcoming = [];
      for (const s of sports) {
        const list = await oddsGet(`https://api.the-odds-api.com/v4/sports/${s}/events?apiKey=${KEY}`); // free
        for (const e of list) if (new Date(e.commence_time) > new Date()) upcoming.push({ ...e, sport_key: s });
      }
      upcoming.sort((a, b) => new Date(a.commence_time) - new Date(b.commence_time));
      for (const e of upcoming.slice(0, maxEvents)) {
        const mk = P.PROP_MARKETS[e.sport_key];
        const url = `https://api.the-odds-api.com/v4/sports/${e.sport_key}/events/${e.id}/odds?apiKey=${KEY}` +
          `&regions=us,us2&markets=${mk.join(",")}&oddsFormat=decimal`;
        const d = await oddsGet(url);
        cost += mk.length * PROP_REGIONS;
        events.push({ ...e, ...d, sport_title: e.sport_title || d.sport_title || e.sport_key });
      }
    }
    const arbs = [], middles = [];
    for (const e of events) {
      const r = P.findPropEdges(e, bankroll, targets, maxLoss);
      arbs.push(...r.arbs); middles.push(...r.middles);
    }
    res.json({
      demo: !KEY, state, books: targets, quota, scanned: events.length, cost,
      arbs: arbs.filter((a) => a.profitPct >= minEdge).sort((a, b) => b.profitPct - a.profitPct),
      middles: middles.sort((a, b) => b.hits - a.hits || a.lossPct - b.lossPct),
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

if (require.main === module) app.listen(PORT, () => console.log(`Odds scanner on :${PORT} ${KEY ? "" : "(DEMO MODE: set ODDS_API_KEY)"}`));
module.exports = app;
