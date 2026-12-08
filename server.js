const express = require("express");
const path = require("path");
const { findArbs, findEV, toAmerican } = require("./lib/analyze");
const demoEvents = require("./lib/demo");

const app = express();
const KEY = process.env.ODDS_API_KEY; // get one free at the-odds-api.com
const PORT = process.env.PORT || 3000;
const cache = new Map(); // url -> {t, data}
const TTL = 60_000; // 60s: protects your API quota

async function oddsGet(url) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.t < TTL) return hit.data;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Odds API ${r.status}: ${await r.text()}`);
  const data = await r.json();
  cache.set(url, { t: Date.now(), data });
  return data;
}

app.use(express.static(path.join(__dirname, "public")));

app.get("/api/status", (_q, res) => res.json({ demo: !KEY }));

app.get("/api/scan", async (req, res) => {
  try {
    const sports = (req.query.sports || "upcoming").split(",");
    const markets = (req.query.markets || "h2h,totals").split(",");
    const target = req.query.book || "hardrockbet";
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

    const arbs = [], evs = [];
    for (const e of events)
      for (const m of markets) {
        arbs.push(...findArbs(e, m, bankroll));
        evs.push(...findEV(e, m, target, bankroll, kelly));
      }
    const fmt = (x) => (x.price ? { ...x, american: toAmerican(x.price) } : x);
    res.json({
      demo: !KEY,
      scanned: events.length,
      arbs: arbs.filter((a) => a.profitPct >= minEdge).sort((a, b) => b.profitPct - a.profitPct),
      evs: evs.filter((a) => a.evPct >= minEdge).map(fmt).sort((a, b) => b.evPct - a.evPct),
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

if (require.main === module) app.listen(PORT, () => console.log(`Odds scanner on :${PORT} ${KEY ? "" : "(DEMO MODE: set ODDS_API_KEY)"}`));
module.exports = app;
