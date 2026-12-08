// Pure analysis functions. Prices are DECIMAL odds (e.g. 2.10).

const SHARP_BOOKS = ["pinnacle", "betcris", "matchbook"];
// Books a US bettor can use for arbs. Exchanges (matchbook, betfair) are excluded: commissions/lay bets break the math.
const US_BOOKS = ["kalshi","polymarket","hardrockbet","draftkings","fanduel","betmgm","caesars","espnbet","fanatics","betrivers","ballybet","betparx","bovada","betonlineag","mybookieag","betus","williamhill_us","fliff","wynnbet","superbook","unibet_us","pointsbetus","lowvig","hardrock"];

const implied = (price) => 1 / price;

// Remove the bookmaker margin (proportional method) from one book's market.
function devig(outcomes) {
  const probs = outcomes.map((o) => implied(o.price));
  const total = probs.reduce((a, b) => a + b, 0);
  return outcomes.map((o, i) => ({ ...o, fair: probs[i] / total }));
}

// Power-method devig: finds k so sum(p^k)=1. Unlike proportional devig it does not inflate longshot probabilities.
function devigPower(outcomes) {
  const probs = outcomes.map((o) => implied(o.price));
  if (probs.reduce((a, b) => a + b, 0) <= 1) return devig(outcomes);
  let lo = 1, hi = 20;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (probs.reduce((a, p) => a + Math.pow(p, mid), 0) > 1) lo = mid; else hi = mid;
  }
  return outcomes.map((o, i) => ({ ...o, fair: Math.pow(probs[i], lo) }));
}

// Group a bookmaker's market outcomes by "line" (point) so totals compare like-for-like.
function groupLines(event, marketKey) {
  const lines = {}; // lineKey -> { book -> outcomes[] }
  for (const bk of event.bookmakers || []) {
    const m = (bk.markets || []).find((x) => x.key === marketKey);
    if (!m) continue;
    const byPoint = {};
    for (const o of m.outcomes) {
      const k = o.point == null ? "ml" : String(Math.abs(o.point));
      (byPoint[k] ||= []).push({ name: o.name, price: o.price, point: o.point, depth: o.depth });
    }
    for (const [k, outs] of Object.entries(byPoint)) {
      (lines[k] ||= {})[bk.key] = { title: bk.title, outs };
    }
  }
  return lines;
}

// ---------- Arbitrage ----------
function findArbs(event, marketKey, bankroll = 100, allowBooks = US_BOOKS) {
  const results = [];
  const lines = groupLines(event, marketKey);
  for (const k of Object.keys(lines))
    for (const b of Object.keys(lines[k])) if (allowBooks && !allowBooks.includes(b)) delete lines[k][b];
  for (const [line, books] of Object.entries(lines)) {
    const names = new Set();
    Object.values(books).forEach((b) => b.outs.forEach((o) => names.add(o.name)));
    if (names.size < 2) continue;
    // best price per outcome across books
    const best = {};
    for (const [bkKey, b] of Object.entries(books)) {
      for (const o of b.outs) {
        if (!best[o.name] || o.price > best[o.name].price)
          best[o.name] = { name: o.name, price: o.price, book: b.title, bookKey: bkKey, point: o.point, depth: o.depth };
      }
    }
    const legs = Object.values(best);
    if (legs.length !== names.size) continue;
    const sumInv = legs.reduce((a, l) => a + implied(l.price), 0);
    if (sumInv < 1) {
      const profitPct = (1 / sumInv - 1) * 100;
      const outlier = legs.some((l) => {
        const all = Object.values(books).flatMap((b) => b.outs.filter((o) => o.name === l.name).map((o) => o.price)).sort((a, b) => a - b);
        const med = all[Math.floor(all.length / 2)];
        return all.length >= 3 && l.price > med * 1.5;
      });
      results.push({
        type: "arb",
        eventId: event.id,
        match: `${event.away_team} @ ${event.home_team}`,
        sport: event.sport_title,
        start: event.commence_time,
        market: marketKey,
        line: line === "ml" ? null : line,
        profitPct,
        suspect: profitPct > 8 || outlier,
        legs: legs.map((l) => {
          const stake = (bankroll * implied(l.price)) / sumInv;
          // Kalshi leg: contracts needed = stake * price (each pays $1); thin if the ask can't fill it
          return { ...l, stake, thin: l.bookKey === "kalshi" && l.depth != null && stake * l.price > l.depth };
        }),
        guaranteedProfit: bankroll / sumInv - bankroll,
      });
    }
  }
  return results;
}

// ---------- +EV vs fair price ----------
function fairProbs(event, marketKey, line, outcomeName) {
  const books = groupLines(event, marketKey)[line] || {};
  const sharp = SHARP_BOOKS.find((s) => books[s]);
  if (sharp) {
    const o = devigPower(books[sharp].outs).find((x) => x.name === outcomeName);
    return o ? { p: o.fair, ref: books[sharp].title } : null;
  }
  // fallback: average of devigged probs across all books (needs >=3 books)
  const ps = [];
  for (const b of Object.values(books)) {
    const o = devigPower(b.outs).find((x) => x.name === outcomeName);
    if (o) ps.push(o.fair);
  }
  if (ps.length < 5) return null;
  return { p: ps.reduce((a, b) => a + b, 0) / ps.length, ref: `consensus of ${ps.length} books` };
}

function kellyFraction(p, price) {
  const b = price - 1;
  const f = (p * price - 1) / b;
  return Math.max(0, f);
}

function findEV(event, marketKey, targetBook, bankroll = 100, kellyMult = 0.25) {
  const out = [];
  const lines = groupLines(event, marketKey);
  for (const [line, books] of Object.entries(lines)) {
    const tb = books[targetBook];
    if (!tb) continue;
    for (const o of tb.outs) {
      const fp = fairProbs(event, marketKey, line, o.name);
      if (!fp) continue;
      if (books[targetBook] && SHARP_BOOKS.includes(targetBook)) continue;
      const ev = fp.p * o.price - 1;
      if (ev <= 0) continue;
      // prediction-market longshots (<5 cents) are thin and often stale: not trustworthy edges
      if ((targetBook === "kalshi" || targetBook === "polymarket") && o.price > 20) continue;
      const f = kellyFraction(fp.p, o.price) * kellyMult;
      out.push({
        type: "ev",
        eventId: event.id,
        match: `${event.away_team} @ ${event.home_team}`,
        sport: event.sport_title,
        start: event.commence_time,
        market: marketKey,
        line: line === "ml" ? null : line,
        pick: o.point != null ? `${o.name} ${o.point}` : o.name,
        book: tb.title,
        price: o.price,
        fairProb: fp.p,
        reference: fp.ref,
        evPct: ev * 100,
        suspect: ev * 100 > 15,
        kellyPct: f * 100,
        suggestedStake: bankroll * f,
      });
    }
  }
  return out;
}

const toAmerican = (d) => (d >= 2 ? "+" + Math.round((d - 1) * 100) : "-" + Math.round(100 / (d - 1)));

module.exports = { US_BOOKS, devig, devigPower, findArbs, findEV, kellyFraction, implied, toAmerican, SHARP_BOOKS };
