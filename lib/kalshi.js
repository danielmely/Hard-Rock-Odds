// Turns Kalshi game-winner markets into a synthetic "kalshi" bookmaker so the existing
// arb / +EV math works unchanged. A YES contract costs `ask` and pays $1, so after fees
// its effective decimal odds are 1 / (ask + fee).
const SERIES = {
  basketball_nba: "KXNBAGAME", americanfootball_nfl: "KXNFLGAME", icehockey_nhl: "KXNHLGAME",
  baseball_mlb: "KXMLBGAME", americanfootball_ncaaf: "KXNCAAFGAME", basketball_ncaab: "KXNCAAMBGAME",
};
const FEE_RATE = 0.07; // approx taker fee: 0.07 * p * (1 - p) per contract. Verify against Kalshi's fee schedule.
const BASE = "https://api.elections.kalshi.com/trade-api/v2/markets";

const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9 ]/g, "").trim();
const fee = (p) => FEE_RATE * p * (1 - p);
const costWithFee = (p) => p + fee(p);

// Price fields come as dollar strings ("0.6500") or integer cents depending on API version.
function dollars(m, key) {
  const d = m[key + "_dollars"];
  if (d != null && d !== "") return Number(d);
  const c = m[key];
  return c != null ? Number(c) / 100 : NaN;
}

function parseMarkets(markets) {
  const events = {};
  for (const m of markets || []) {
    if (m.status && m.status !== "active" && m.status !== "open") continue;
    const ask = dollars(m, "yes_ask");
    if (!(ask > 0 && ask < 1)) continue;
    const label = m.yes_sub_title || m.yes_subtitle;
    if (!label) continue;
    const e = (events[m.event_ticker] ||= { ticker: m.event_ticker, markets: [] });
    e.markets.push({ label, ask, depth: Number(m.yes_ask_size_fp ?? m.yes_ask_size ?? 0) });
  }
  return Object.values(events).filter((e) => e.markets.length >= 2);
}

// "KXNBAGAME-26DEC08BOSATL" -> Date (UTC noon) for 2026-12-08
function tickerDate(ticker) {
  const m = /-(\d{2})([A-Z]{3})(\d{2})/.exec(ticker || "");
  if (!m) return null;
  const mon = ["JAN","FEB","MAR","APR","MAY","JUN","JUL","AUG","SEP","OCT","NOV","DEC"].indexOf(m[2]);
  return mon < 0 ? null : new Date(Date.UTC(2000 + Number(m[1]), mon, Number(m[3]), 12));
}

// Which side does a Kalshi label refer to? Returns team name, "Draw", or null if unclear/ambiguous.
function sideFor(label, teams) {
  const l = norm(label);
  if (l === "tie" || l === "draw") return "Draw";
  const hits = teams.filter((t) => {
    const n = norm(t);
    return n.includes(l) || l.includes(n) || l.split(" ").some((w) => w.length > 3 && n.split(" ").includes(w));
  });
  return hits.length === 1 ? hits[0] : null;
}

function matchEvent(oddsEvent, kalshiEvents) {
  const teams = [oddsEvent.home_team, oddsEvent.away_team];
  const start = new Date(oddsEvent.commence_time).getTime();
  for (const ke of kalshiEvents) {
    const d = tickerDate(ke.ticker);
    if (!d || Math.abs(d.getTime() - start) > 1.5 * 86400e3) continue;
    const mapped = ke.markets.map((m) => ({ ...m, side: sideFor(m.label, teams) }));
    if (mapped.some((m) => !m.side)) continue;
    const sides = new Set(mapped.map((m) => m.side));
    if (sides.size !== mapped.length) continue; // two markets claimed the same side
    if (!teams.every((t) => sides.has(t))) continue;
    return mapped;
  }
  return null;
}

function attachKalshi(events, kalshiBySeries) {
  let matched = 0;
  for (const e of events) {
    const ke = kalshiBySeries[SERIES[e.sport_key]];
    if (!ke) continue;
    const m = matchEvent(e, ke);
    if (!m) continue;
    matched++;
    e.bookmakers = (e.bookmakers || []).filter((b) => b.key !== "kalshi");
    e.bookmakers.push({
      key: "kalshi", title: "Kalshi",
      markets: [{ key: "h2h", outcomes: m.map((x) => ({ name: x.side, price: 1 / costWithFee(x.ask), depth: x.depth, ask: x.ask })) }],
    });
  }
  return matched;
}

async function fetchSeries(series, get = fetch) {
  const out = []; let cursor = "";
  for (let i = 0; i < 5; i++) {
    const r = await get(`${BASE}?series_ticker=${series}&status=open&limit=1000${cursor ? "&cursor=" + cursor : ""}`);
    if (!r.ok) throw new Error(`Kalshi ${r.status}`);
    const j = await r.json();
    out.push(...(j.markets || []));
    cursor = j.cursor;
    if (!cursor) break;
  }
  return parseMarkets(out);
}

module.exports = { SERIES, FEE_RATE, fee, costWithFee, parseMarkets, tickerDate, sideFor, matchEvent, attachKalshi, fetchSeries };
