// Fake data so the app works with no API key. Includes one planted arb and one +EV spot.
const mk = (key, title, h2h, totals) => ({
  key, title,
  markets: [
    { key: "h2h", outcomes: h2h },
    ...(totals ? [{ key: "totals", outcomes: totals }] : []),
  ],
});

module.exports = function demoEvents() {
  const start = new Date(Date.now() + 6 * 3600e3).toISOString();
  return [
    {
      id: "demo1", sport_title: "NFL (demo)", commence_time: start,
      home_team: "Dolphins", away_team: "Jets",
      bookmakers: [
        mk("pinnacle", "Pinnacle", [{ name: "Dolphins", price: 1.62 }, { name: "Jets", price: 2.40 }]),
        mk("hardrockbet", "Hard Rock Bet", [{ name: "Dolphins", price: 1.55 }, { name: "Jets", price: 2.62 }]),
        mk("draftkings", "DraftKings", [{ name: "Dolphins", price: 1.60 }, { name: "Jets", price: 2.40 }]),
        mk("fanduel", "FanDuel", [{ name: "Dolphins", price: 1.61 }, { name: "Jets", price: 2.38 }]),
        mk("kalshi", "Kalshi", [{ name: "Dolphins", price: 1.75, depth: 50000 }, { name: "Jets", price: 2.10, depth: 80 }]),
      ],
    },
    {
      id: "demo2", sport_title: "NBA (demo)", commence_time: start,
      home_team: "Heat", away_team: "Celtics",
      bookmakers: [
        mk("pinnacle", "Pinnacle", [{ name: "Heat", price: 2.20 }, { name: "Celtics", price: 1.75 }]),
        mk("hardrockbet", "Hard Rock Bet", [{ name: "Heat", price: 2.30 }, { name: "Celtics", price: 1.70 }]),
        mk("betmgm", "BetMGM", [{ name: "Heat", price: 2.10 }, { name: "Celtics", price: 1.85 }]),
        mk("williamhill_us", "Caesars", [{ name: "Heat", price: 2.32 }, { name: "Celtics", price: 1.72 }]),
      ],
    },
  ];
};
