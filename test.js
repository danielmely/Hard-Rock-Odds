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
console.log("all tests passed");
