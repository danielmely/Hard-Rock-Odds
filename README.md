# Odds Scanner
Finds arbitrage and +EV bets across sportsbooks (Hard Rock Bet focus) using The Odds API. Never places bets.

## Run
    npm install && ODDS_API_KEY=your_key npm start
No key = demo data. `npm test` runs the math tests.

## Deploy (Railway)
New Project > Deploy from GitHub repo > add variable `ODDS_API_KEY` > Settings > Networking > Generate Domain.
