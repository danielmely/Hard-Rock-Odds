// Polymarket US (CFTC-regulated; keyless public data at gateway.polymarket.us), as a synthetic "polymarket" book.
// Off by default: set ENABLE_POLYMARKET=1. Field names follow the public docs but have NOT been checked against
// live responses, so use /api/debug/polymarket first. Anything unclear is skipped rather than guessed.
const { sideFor } = require("./kalshi");

const GATEWAY = "https://gateway.polymarket.us";
// Odds API sport_key -> Polymarket US league slug (only "nba" is confirmed in the docs; override with POLYMARKET_LEAGUES JSON)
const LEAGUES = JSON.parse(process.env.POLYMARKET_LEAGUES || '{"basketball_nba":"nba","americanfootball_nfl":"nfl","icehockey_nhl":"nhl","baseball_mlb":"mlb","basketball_ncaab":"cbb"}');
// Taker fee = THETA * p * (1 - p) per contract. 0.11 = app/web Tier 1 (worst case); API traders pay 0.0695.
const THETA = () => Number(process.env.POLYMARKET_FEE_THETA || 0.11);
const fee = (p) => THETA() * p * (1 - p);
const costWithFee = (p) => p + fee(p);

const amt = (a) => (a && a.value != null && a.value !== "" ? Number(a.value) : NaN);

// -> [{ slug, startTime, markets:[{ label, ask }] }] for active, unfinished events with a full moneyline
function parseEvents(json) {
  const out = [];
  for (const e of json?.events || []) {
    if (!e.active || e.closed || e.ended) continue;
    const teamName = Object.fromEntries((e.teams || []).map((t) => [String(t.id), t.name]));
    for (const m of e.markets || []) {
      const type = String(m.sportsMarketType || m.marketType || "").toLowerCase();
      if (!/moneyline|team_full_game_winner/.test(type) || m.closed || m.hidden || m.active === false) continue;
      const sides = m.marketSides || [];
      if (sides.length !== 2) continue;
      const long = sides.find((s) => s.long === true), short = sides.find((s) => s.long === false);
      if (!long || !short) continue;
      const ln = teamName[String(long.teamId)], sn = teamName[String(short.teamId)];
      if (!ln || !sn || ln === sn) continue;
      const bid = amt(m.bestBidQuote), ask = amt(m.bestAskQuote);
      // buy LONG at the ask; buy SHORT by the complement of the long bid (1 - bid)
      if (!(ask > 0 && ask < 1) || !(bid > 0 && bid < 1) || bid > ask) continue;
      out.push({ slug: e.slug, startTime: e.startTime || e.eventDate, markets: [{ label: ln, ask }, { label: sn, ask: 1 - bid }] });
      break; // one moneyline per game
    }
  }
  return out;
}

function matchEvent(oddsEvent, pmEvents) {
  const teams = [oddsEvent.home_team, oddsEvent.away_team];
  const start = new Date(oddsEvent.commence_time).getTime();
  for (const pe of pmEvents) {
    const t = new Date(pe.startTime).getTime();
    if (!t || Math.abs(t - start) > 12 * 3600e3) continue;
    const mapped = pe.markets.map((m) => ({ ...m, side: sideFor(m.label, teams) }));
    if (mapped.some((m) => !m.side) || new Set(mapped.map((m) => m.side)).size !== 2) continue;
    return mapped;
  }
  return null;
}

function attachPolymarket(events, byLeague) {
  let matched = 0;
  for (const e of events) {
    const pe = byLeague[LEAGUES[e.sport_key]];
    if (!pe) continue;
    const m = matchEvent(e, pe);
    if (!m) continue;
    matched++;
    e.bookmakers = (e.bookmakers || []).filter((b) => b.key !== "polymarket");
    e.bookmakers.push({ key: "polymarket", title: "Polymarket US",
      markets: [{ key: "h2h", outcomes: m.map((x) => ({ name: x.side, price: 1 / costWithFee(x.ask), ask: x.ask })) }] });
  }
  return matched;
}

async function fetchLeagueRaw(slug, get = fetch) {
  const r = await get(`${GATEWAY}/v2/leagues/${slug}/events?limit=100`);
  if (!r.ok) throw new Error(`Polymarket ${r.status}`);
  return r.json();
}
const fetchLeague = async (slug, get) => parseEvents(await fetchLeagueRaw(slug, get));

module.exports = { LEAGUES, fee, costWithFee, parseEvents, matchEvent, attachPolymarket, fetchLeague, fetchLeagueRaw };
