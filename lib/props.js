// Player-prop analysis: same-line arbs and middles across books. Prices are DECIMAL.
const { US_BOOKS, implied } = require("./analyze");

// Prop markets to request per Odds API sport key (kept short: credits = markets x regions per event)
const PROP_MARKETS = {
  basketball_nba: ["player_points", "player_rebounds", "player_assists", "player_threes"],
  basketball_ncaab: ["player_points", "player_rebounds", "player_assists"],
  basketball_wnba: ["player_points", "player_rebounds", "player_assists"],
  americanfootball_nfl: ["player_pass_yds", "player_rush_yds", "player_reception_yds", "player_receptions"],
  americanfootball_ncaaf: ["player_pass_yds", "player_rush_yds", "player_reception_yds"],
  icehockey_nhl: ["player_points", "player_shots_on_goal", "player_assists"],
  baseball_mlb: ["batter_hits", "pitcher_strikeouts", "batter_total_bases"],
};
const isProp = (k) => /^(player|batter|pitcher)_/.test(k);

// Collect Over/Under quotes per (market, player)
function collect(event, allowBooks) {
  const groups = {}; // "market|player" -> {market, player, overs[], unders[]}
  for (const bk of event.bookmakers || []) {
    if (allowBooks && !allowBooks.includes(bk.key)) continue;
    for (const m of bk.markets || []) {
      if (!isProp(m.key)) continue;
      for (const o of m.outcomes || []) {
        const side = o.name === "Over" ? "overs" : o.name === "Under" ? "unders" : null;
        if (!side || o.point == null || !o.description || !(o.price > 1)) continue;
        const g = (groups[m.key + "|" + o.description] ||= { market: m.key, player: o.description, overs: [], unders: [] });
        g[side].push({ book: bk.title, bookKey: bk.key, point: o.point, price: o.price });
      }
    }
  }
  return Object.values(groups);
}

const base = (event, g) => ({
  eventId: event.id,
  match: `${event.away_team} @ ${event.home_team}`,
  sport: event.sport_title,
  start: event.commence_time,
  market: g.market,
  player: g.player,
});

// maxLossPct: skip middles that cost more than this % of total stake when they miss.
function findPropEdges(event, bankroll = 100, allowBooks = US_BOOKS, maxLossPct = 5) {
  const arbs = [], middles = [];
  for (const g of collect(event, allowBooks)) {
    // ---- same-line arb: best Over and best Under at the same point
    const points = new Set(g.overs.map((o) => o.point).filter((p) => g.unders.some((u) => u.point === p)));
    for (const p of points) {
      const o = g.overs.filter((x) => x.point === p).sort((a, b) => b.price - a.price)[0];
      const u = g.unders.filter((x) => x.point === p).sort((a, b) => b.price - a.price)[0];
      const sumInv = implied(o.price) + implied(u.price);
      if (sumInv >= 1 || o.bookKey === u.bookKey) continue;
      const profitPct = (1 / sumInv - 1) * 100;
      const med = (arr) => { const s = arr.map((x) => x.price).sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
      const allO = g.overs.filter((x) => x.point === p), allU = g.unders.filter((x) => x.point === p);
      const outlier = (allO.length >= 3 && o.price > med(allO) * 1.5) || (allU.length >= 3 && u.price > med(allU) * 1.5);
      arbs.push({
        type: "arb", ...base(event, g), line: String(p), profitPct,
        suspect: profitPct > 8 || outlier,
        guaranteedProfit: bankroll / sumInv - bankroll,
        legs: [o, u].map((l, i) => ({ name: i ? "Under" : "Over", point: p, price: l.price, book: l.book, bookKey: l.bookKey, stake: (bankroll * implied(l.price)) / sumInv })),
      });
    }
    // ---- middle: Over at a lower line, Under at a higher line, different books
    let best = null;
    for (const o of g.overs)
      for (const u of g.unders) {
        if (u.point <= o.point || o.bookKey === u.bookKey) continue;
        const hits = Math.ceil(u.point) - 1 - Math.floor(o.point); // whole numbers strictly between the lines
        if (hits < 1) continue;
        // equal payout R if only one side wins: s1*p1 = s2*p2 = R
        const s1 = 1 / o.price, s2 = 1 / u.price, T = s1 + s2; // R = 1
        const lossPct = ((T - 1) / T) * 100;
        if (lossPct > maxLossPct || T < 1) continue; // T<1 would be a plain arb
        const cand = { o, u, hits, lossPct, s1, s2, T };
        if (!best || cand.hits > best.hits || (cand.hits === best.hits && cand.lossPct < best.lossPct)) best = cand;
      }
    if (best) {
      const k = bankroll / best.T; // scale so total stake = bankroll
      const { o, u } = best;
      middles.push({
        type: "middle", ...base(event, g),
        gap: `${o.point} to ${u.point}`, hits: best.hits, lossPct: best.lossPct,
        missLoss: (bankroll * best.lossPct) / 100,
        hitProfit: k * (2 - best.T) - 0, // both win: 2R - T, R=k
        legs: [
          { name: "Over", point: o.point, price: o.price, book: o.book, bookKey: o.bookKey, stake: k * best.s1 },
          { name: "Under", point: u.point, price: u.price, book: u.book, bookKey: u.bookKey, stake: k * best.s2 },
        ],
      });
    }
  }
  return { arbs, middles };
}

module.exports = { PROP_MARKETS, isProp, findPropEdges };
