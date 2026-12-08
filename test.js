const assert = require("assert");
const { findArbs, findEV, devig, kellyFraction } = require("./lib/analyze");

// devig sums to 1
const d = devig([{ name: "A", price: 1.9 }, { name: "B", price: 1.9 }]);
assert(Math.abs(d[0].fair + d[1].fair - 1) < 1e-9 && Math.abs(d[0].fair - 0.5) < 1e-9);

// planted arb: 2.10 / 2.10 -> 1/2.1*2 = 0.952 -> 5.0% profit
const arbEvent = {
  id: "x", home_team: "H", away_team: "A", bookmakers: [
    { key: "b1", title: "B1", markets: [{ key: "h2h", outcomes: [{ name: "H", price: 2.1 }, { name: "A", price: 1.7 }] }] },
    { key: "b2", title: "B2", markets: [{ key: "h2h", outcomes: [{ name: "H", price: 1.7 }, { name: "A", price: 2.1 }] }] },
  ],
};
const arbs = findArbs(arbEvent, "h2h", 100, null);
assert.strictEqual(arbs.length, 1);
assert(Math.abs(arbs[0].profitPct - 5.0) < 0.01, arbs[0].profitPct);
const payouts = arbs[0].legs.map((l) => l.stake * l.price);
assert(Math.abs(payouts[0] - payouts[1]) < 1e-9); // equal payout either way
assert(Math.abs(arbs[0].legs.reduce((a, l) => a + l.stake, 0) - 100) < 1e-9);

// no arb in a normal market
arbEvent.bookmakers[1].markets[0].outcomes = [{ name: "H", price: 1.9 }, { name: "A", price: 1.9 }];
arbEvent.bookmakers[0].markets[0].outcomes = [{ name: "H", price: 1.9 }, { name: "A", price: 1.9 }];
assert.strictEqual(findArbs(arbEvent, "h2h").length, 0);

// +EV vs pinnacle: fair 50/50, target pays 2.2 -> EV 10%
const evEvent = {
  id: "y", home_team: "H", away_team: "A", bookmakers: [
    { key: "pinnacle", title: "Pinnacle", markets: [{ key: "h2h", outcomes: [{ name: "H", price: 1.95 }, { name: "A", price: 1.95 }] }] },
    { key: "hardrockbet", title: "HRB", markets: [{ key: "h2h", outcomes: [{ name: "H", price: 2.2 }, { name: "A", price: 1.6 }] }] },
  ],
};
const evs = findEV(evEvent, "h2h", "hardrockbet", 100, 0.25);
assert.strictEqual(evs.length, 1);
assert(Math.abs(evs[0].evPct - 10) < 0.01);
assert(Math.abs(kellyFraction(0.5, 2.2) - 0.0833333) < 1e-4);
// exchanges / non-US books are ignored for arbs
const bad = { id: "z", home_team: "H", away_team: "A", bookmakers: [
  { key: "draftkings", title: "DK", markets: [{ key: "h2h", outcomes: [{ name: "H", price: 1.8 }, { name: "A", price: 2.0 }] }] },
  { key: "betclic_fr", title: "Betclic", markets: [{ key: "h2h", outcomes: [{ name: "H", price: 1.5 }, { name: "A", price: 3.0 }] }] } ] };
assert.strictEqual(findArbs(bad, "h2h").length, 0);

// ---------- Kalshi ----------
const K = require("./lib/kalshi");
// fee: 0.07 * .48 * .52 = 0.017472
assert(Math.abs(K.fee(0.48) - 0.017472) < 1e-9);
assert(Math.abs(K.costWithFee(0.5) - 0.5175) < 1e-9);
// dollars vs cents price fields both parse
const raw = [
  { event_ticker: "KXNBAGAME-26DEC08BOSATL", status: "active", yes_sub_title: "Boston", yes_ask_dollars: "0.6500", yes_ask_size_fp: "187281.17" },
  { event_ticker: "KXNBAGAME-26DEC08BOSATL", status: "active", yes_sub_title: "Atlanta", yes_ask: 36, yes_ask_size_fp: "50" },
  { event_ticker: "KXNBAGAME-26DEC08XXXYYY", status: "active", yes_sub_title: "Solo", yes_ask_dollars: "0.5" }, // one market only: dropped
  { event_ticker: "KXNBAGAME-26DEC08ZZZ", status: "closed", yes_sub_title: "Closed", yes_ask_dollars: "0.5" },
];
const pk = K.parseMarkets(raw);
assert.strictEqual(pk.length, 1);
assert(Math.abs(pk[0].markets[1].ask - 0.36) < 1e-9);
assert.strictEqual(K.tickerDate("KXNBAGAME-26DEC08BOSATL").toISOString().slice(0, 10), "2026-12-08");
// side matching, including ambiguity
assert.strictEqual(K.sideFor("Boston", ["Boston Celtics", "Atlanta Hawks"]), "Boston Celtics");
assert.strictEqual(K.sideFor("Draw", ["A", "B"]), "Draw");
assert.strictEqual(K.sideFor("Los Angeles", ["Los Angeles Lakers", "Los Angeles Clippers"]), null);
// attach: team names map, date window respected, mismatch ignored
const oe = { id: "k1", sport_key: "basketball_nba", home_team: "Atlanta Hawks", away_team: "Boston Celtics",
  commence_time: "2026-12-09T00:30:00Z", bookmakers: [
    { key: "hardrockbet", title: "Hard Rock Bet", markets: [{ key: "h2h", outcomes: [{ name: "Boston Celtics", price: 1.4 }, { name: "Atlanta Hawks", price: 3.0 }] }] } ] };
assert.strictEqual(K.attachKalshi([oe], { KXNBAGAME: pk }), 1);
const kb = oe.bookmakers.find((b) => b.key === "kalshi");
assert(kb && Math.abs(kb.markets[0].outcomes[0].price - 1 / K.costWithFee(0.65)) < 1e-9);
const farEvent = { ...oe, commence_time: "2026-12-20T00:00:00Z", bookmakers: [] };
assert.strictEqual(K.attachKalshi([farEvent], { KXNBAGAME: pk }), 0);
// arb vs Hard Rock: Kalshi Boston ask .65 (cost .65+fee) vs HRB Atlanta 3.0 (.333): sum ~ 1.0 -> check sign by math
const kCost = K.costWithFee(0.65), hrbCost = 1 / 3.0;
const arbK = findArbs(oe, "h2h", 100, ["hardrockbet", "kalshi"]);
assert.strictEqual(arbK.length, kCost + hrbCost < 1 ? 1 : 0);
// force a real Kalshi/Hard Rock arb: Atlanta ask .30 on Kalshi vs HRB Boston 1.9
const oe2 = JSON.parse(JSON.stringify(oe));
oe2.bookmakers = [
  { key: "hardrockbet", title: "Hard Rock Bet", markets: [{ key: "h2h", outcomes: [{ name: "Boston Celtics", price: 1.9 }, { name: "Atlanta Hawks", price: 1.5 }] }] },
  { key: "kalshi", title: "Kalshi", markets: [{ key: "h2h", outcomes: [
    { name: "Boston Celtics", price: 1 / K.costWithFee(0.80), depth: 1e6 }, { name: "Atlanta Hawks", price: 1 / K.costWithFee(0.40), depth: 10 } ] }] } ];
const a2 = findArbs(oe2, "h2h", 100, ["hardrockbet", "kalshi"]);
assert.strictEqual(a2.length, 1);
const expected = (1 / (1 / 1.9 + K.costWithFee(0.40)) - 1) * 100;
assert(Math.abs(a2[0].profitPct - expected) < 1e-6, a2[0].profitPct + " vs " + expected);
const kl = a2[0].legs.find((l) => l.bookKey === "kalshi");
assert.strictEqual(kl.thin, true); // needs far more than 10 contracts
assert(Math.abs(a2[0].legs.reduce((a, l) => a + l.stake * l.price, 0) / 2 - 100 / (1 / 1.9 + K.costWithFee(0.40))) < 1e-6); // equal payout both sides
// ---------- Polymarket US ----------
const PM = require("./lib/polymarket");
// fee: Theta*p*(1-p); default theta .11 -> .11*.5*.5 = .0275; API traders .0695 -> 100 contracts at .50 = $1.74 (matches docs example)
assert(Math.abs(PM.fee(0.5) - 0.0275) < 1e-12);
process.env.POLYMARKET_FEE_THETA = "0.0695";
assert(Math.abs(PM.fee(0.5) * 100 - 1.7375) < 1e-9);
delete process.env.POLYMARKET_FEE_THETA;
const pmGood = { events: [
  { slug: "nba-bos-atl-2026-12-08", title: "Celtics vs Hawks", startTime: oe.commence_time, active: true, closed: false, ended: false,
    teams: [{ id: 1, name: "Celtics" }, { id: 2, name: "Hawks" }],
    markets: [
      { slug: "spread", sportsMarketType: "SPORTS_MARKET_TYPE_SPREAD", marketSides: [] },
      { slug: "ml", sportsMarketType: "SPORTS_MARKET_TYPE_MONEYLINE", bestBidQuote: { value: "0.78" }, bestAskQuote: { value: "0.80" },
        marketSides: [{ long: true, teamId: 1 }, { long: false, teamId: 2 }] } ] },
  { slug: "closed", active: true, closed: true, teams: [], markets: [] },
  { slug: "nobid", startTime: oe.commence_time, active: true, teams: [{ id: 1, name: "Celtics" }, { id: 2, name: "Hawks" }],
    markets: [{ sportsMarketType: "SPORTS_MARKET_TYPE_MONEYLINE", bestAskQuote: { value: "0.8" }, marketSides: [{ long: true, teamId: 1 }, { long: false, teamId: 2 }] }] },
  { slug: "badteam", startTime: oe.commence_time, active: true, teams: [{ id: 1, name: "Celtics" }],
    markets: [{ sportsMarketType: "SPORTS_MARKET_TYPE_MONEYLINE", bestBidQuote: { value: "0.7" }, bestAskQuote: { value: "0.8" }, marketSides: [{ long: true, teamId: 1 }, { long: false, teamId: 9 }] }] },
] };
const pe = PM.parseEvents(pmGood);
assert.strictEqual(pe.length, 1); // closed, missing bid, unknown team all skipped
assert(Math.abs(pe[0].markets[0].ask - 0.80) < 1e-9 && Math.abs(pe[0].markets[1].ask - 0.22) < 1e-9); // short = 1 - long bid
const oe3 = JSON.parse(JSON.stringify(oe)); oe3.bookmakers = [];
assert.strictEqual(PM.attachPolymarket([oe3], { nba: pe }), 1);
const pb = oe3.bookmakers.find((b) => b.key === "polymarket");
assert(Math.abs(pb.markets[0].outcomes.find((o) => o.name === "Boston Celtics").price - 1 / PM.costWithFee(0.80)) < 1e-9);
assert(Math.abs(pb.markets[0].outcomes.find((o) => o.name === "Atlanta Hawks").price - 1 / PM.costWithFee(0.22)) < 1e-9);
// REAL Polymarket US response shape (copied from the production debug page, 2026-12-08)
const real = { events: [
  { title: "BOS Celtics vs. ATL Hawks", startTime: "2026-12-09T00:00:00Z", active: true,
    teams: [{ id: 17, name: "Boston Celtics" }, { id: 25, name: "Atlanta Hawks" }],
    markets: [{ sportsMarketType: "basketball_team_full_game_winner", bestBidQuote: { value: "0.6400", currency: "USD" }, bestAskQuote: { value: "0.6500", currency: "USD" },
      marketSides: [{ long: true, teamId: 17, description: "Celtics", quote: { value: "0.6500" } }, { long: false, teamId: 25, description: "Hawks", quote: { value: "0.36" } }] }] },
  { title: "SA Spurs vs. MEM Grizzlies", startTime: "2026-12-09T02:30:00Z", active: true,
    teams: [{ id: 33, name: "San Antonio Spurs" }, { id: 21, name: "Memphis Grizzlies" }],
    markets: [{ sportsMarketType: "basketball_team_full_game_winner", bestBidQuote: { value: "0.7500" }, bestAskQuote: { value: "0.7600" },
      marketSides: [{ long: true, teamId: 33, quote: { value: "0.7600" } }, { long: false, teamId: 21, quote: { value: "0.25" } }] }] } ] };
const rp = PM.parseEvents(real);
assert.strictEqual(rp.length, 2);
// our computed buy prices must equal Polymarket's own per-side quotes
assert(Math.abs(rp[0].markets[0].ask - 0.65) < 1e-9 && Math.abs(rp[0].markets[1].ask - 0.36) < 1e-9);
assert(Math.abs(rp[1].markets[0].ask - 0.76) < 1e-9 && Math.abs(rp[1].markets[1].ask - 0.25) < 1e-9);
const bosGame = { id: "r1", sport_key: "basketball_nba", home_team: "Atlanta Hawks", away_team: "Boston Celtics", commence_time: "2026-12-09T00:00:00Z", bookmakers: [] };
const spuGame = { id: "r2", sport_key: "basketball_nba", home_team: "Memphis Grizzlies", away_team: "San Antonio Spurs", commence_time: "2026-12-09T02:30:00Z", bookmakers: [] };
assert.strictEqual(PM.attachPolymarket([bosGame, spuGame], { nba: rp }), 2); // full team names match
// College: real Kalshi labels vs Odds API team names; series codes; ambiguity is skipped, not guessed
assert.strictEqual(K.SERIES.basketball_ncaab, "KXNCAAMBGAME");
assert.strictEqual(K.SERIES.americanfootball_ncaaf, "KXNCAAFGAME");
assert.strictEqual(PM.LEAGUES.basketball_ncaab, "cbb");
const college = [["Houston", "Alabama", ["Houston Cougars", "Alabama Crimson Tide"]], ["Morgan St.", "George Mason", ["Morgan State Bears", "George Mason Patriots"]],
  ["Boise St.", "Texas", ["Boise State Broncos", "Texas Longhorns"]], ["Indiana", "BYU", ["Indiana Hoosiers", "BYU Cougars"]]];
for (const [a, b, t] of college) { assert.strictEqual(K.sideFor(a, t), t[0], a); assert.strictEqual(K.sideFor(b, t), t[1], b); }
assert.strictEqual(K.sideFor("Texas", ["Texas Longhorns", "Texas A&M Aggies"]), null);
assert.strictEqual(K.sideFor("North Carolina", ["North Carolina Tar Heels", "North Carolina State Wolfpack"]), null);
// REAL Polymarket college-basketball labels (production debug page, 2026-12-08) vs Odds API-style full names
const cbb = [["Bucknell", "UMBC", ["Bucknell Bison", "UMBC Retrievers"]], ["Houston", "Alabama", ["Houston Cougars", "Alabama Crimson Tide"]],
  ["Denver", "Kansas City", ["Denver Pioneers", "Kansas City Roos"]], ["La Salle", "Monmouth", ["La Salle Explorers", "Monmouth Hawks"]],
  ["LIU", "Notre Dame", ["LIU Sharks", "Notre Dame Fighting Irish"]]];
for (const [a, b, t] of cbb) { assert.strictEqual(K.sideFor(a, t), t[0], a); assert.strictEqual(K.sideFor(b, t), t[1], b); }
// start time too far from the Odds API game -> no match
const oe4 = { ...JSON.parse(JSON.stringify(oe)), commence_time: "2026-12-12T00:00:00Z", bookmakers: [] };
assert.strictEqual(PM.attachPolymarket([oe4], { nba: pe }), 0);
// arb Polymarket vs Hard Rock found by the shared math
const oe5 = { ...JSON.parse(JSON.stringify(oe3)), bookmakers: [
  { key: "hardrockbet", title: "HRB", markets: [{ key: "h2h", outcomes: [{ name: "Boston Celtics", price: 1.9 }, { name: "Atlanta Hawks", price: 1.3 }] }] }, pb ] };
const apm = findArbs(oe5, "h2h", 100, ["hardrockbet", "polymarket"]);
const expPm = (1 / (1 / 1.9 + PM.costWithFee(0.22)) - 1) * 100;
assert(apm.length === 1 && Math.abs(apm[0].profitPct - expPm) < 1e-6, JSON.stringify(apm.map((a) => a.profitPct)) + " vs " + expPm);
// fetchSeries paginates and parses with an injected fetch

// ---- player props
{
  const { findPropEdges } = require("./lib/props");
  const mkp = (k, t, o, u, p1, p2 = p1, player = "X") => ({ key: k, title: t, markets: [{ key: "player_points", outcomes: [
    { name: "Over", description: player, price: o, point: p1 }, { name: "Under", description: player, price: u, point: p2 }] }] });
  const ev = (...b) => ({ id: "p", home_team: "H", away_team: "A", bookmakers: b });
  // same-line arb 2.1/2.1 = 5%
  let r = findPropEdges(ev(mkp("a", "A", 2.1, 1.7, 24.5), mkp("b", "B", 1.7, 2.1, 24.5)), 100, null);
  assert.strictEqual(r.arbs.length, 1); assert(Math.abs(r.arbs[0].profitPct - 5) < 0.01);
  assert(Math.abs(r.arbs[0].legs[0].stake * 2.1 - r.arbs[0].legs[1].stake * 2.1) < 1e-9);
  // normal market: nothing
  r = findPropEdges(ev(mkp("a", "A", 1.9, 1.9, 24.5), mkp("b", "B", 1.9, 1.9, 24.5)), 100, null);
  assert.strictEqual(r.arbs.length, 0); assert.strictEqual(r.middles.length, 0);
  // middle 24.5 over / 26.5 under: 2 winning numbers, 5% miss loss, +90 on 100 if it lands
  r = findPropEdges(ev(mkp("a", "A", 1.9, 1.9, 24.5), mkp("b", "B", 1.9, 1.9, 26.5)), 100, null);
  assert.strictEqual(r.middles.length, 1);
  const m = r.middles[0];
  assert.strictEqual(m.hits, 2); assert(Math.abs(m.lossPct - 5) < 0.01); assert(Math.abs(m.hitProfit - 90) < 0.01);
  assert(Math.abs(m.legs[0].stake + m.legs[1].stake - 100) < 1e-9);
  // wrong direction (Over at higher line, Under at lower) is not a middle
  const one = (k, name, price, point) => ({ key: k, title: k, markets: [{ key: "player_points", outcomes: [{ name, description: "X", price, point }] }] });
  r = findPropEdges(ev(one("a", "Over", 1.9, 26.5), one("b", "Under", 1.9, 24.5)), 100, null);
  assert.strictEqual(r.middles.length, 0);
  r = findPropEdges(ev(one("a", "Over", 1.9, 24.5), one("b", "Under", 1.9, 26.5)), 100, null);
  assert.strictEqual(r.middles.length, 1);
  // gap of 1 half-point (24.5 vs 25.5) has one winning number (25)
  r = findPropEdges(ev(mkp("a", "A", 1.9, 1.9, 24.5), mkp("b", "B", 1.9, 1.9, 25.5)), 100, null);
  assert.strictEqual(r.middles[0].hits, 1);
  // expensive middle filtered by maxLoss
  r = findPropEdges(ev(mkp("a", "A", 1.7, 1.7, 24.5), mkp("b", "B", 1.7, 1.7, 26.5)), 100, null, 5);
  assert.strictEqual(r.middles.length, 0);
  // same book on both sides never counts; different players never mix
  r = findPropEdges(ev(mkp("a", "A", 2.1, 2.1, 24.5)), 100, null);
  assert.strictEqual(r.arbs.length, 0);
  r = findPropEdges(ev(mkp("a", "A", 2.1, 1.7, 24.5, 24.5, "P1"), mkp("b", "B", 1.7, 2.1, 24.5, 24.5, "P2")), 100, null);
  assert.strictEqual(r.arbs.length, 0);
  // book allow-list respected
  r = findPropEdges(ev(mkp("a", "A", 2.1, 1.7, 24.5), mkp("b", "B", 1.7, 2.1, 24.5)), 100, ["a"]);
  assert.strictEqual(r.arbs.length, 0);
}


// ---- EV hardening
{
  const { devigPower, devig } = require("./lib/analyze");
  const o = [{ name: "F", price: 1.05 }, { name: "D", price: 12 }];
  const pw = devigPower(o), pr = devig(o);
  assert(Math.abs(pw[0].fair + pw[1].fair - 1) < 1e-9);
  assert(pw[1].fair < pr[1].fair); // longshot not inflated
  const bk = (k, a, b) => ({ key: k, title: k, markets: [{ key: "h2h", outcomes: [{ name: "F", price: a }, { name: "D", price: b }] }] });
  const mk = (n) => ({ id: "z", home_team: "F", away_team: "D", bookmakers: [...Array(n)].map((_, i) => bk("b" + i, 1.05, 12)).concat([bk("kalshi", 1.05, 40)]) });
  assert.strictEqual(findEV(mk(5), "h2h", "kalshi", 100, 0.25).filter((x) => x.pick === "D").length, 0); // kalshi longshot skipped
  assert.strictEqual(findEV(mk(3), "h2h", "kalshi", 100, 0.25).length, 0); // <5 books: no consensus
  const hb = findEV({ id: "z", home_team: "F", away_team: "D", bookmakers: [...Array(5)].map((_, i) => bk("b" + i, 1.05, 12)).concat([bk("hardrockbet", 1.05, 40)]) }, "h2h", "hardrockbet", 100, 0.25);
  assert(hb.length === 1 && hb[0].suspect === true);
}

(async () => {
  let calls = 0;
  const fakeGet = async () => ({ ok: true, json: async () => (++calls === 1 ? { markets: raw.slice(0, 1), cursor: "c2" } : { markets: raw.slice(1, 2) }) });
  const evs = await K.fetchSeries("KXNBAGAME", fakeGet);
  assert.strictEqual(calls, 2); assert.strictEqual(evs.length, 1);
  console.log("all tests passed");
})();
