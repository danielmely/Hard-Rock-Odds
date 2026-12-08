// Sportsbooks by state, keyed by The Odds API bookmaker keys.
// APPROXIMATE: markets change often. Confirm availability in each book's app. Unlisted states use ALL_BOOKS.
const BOOKS = {
  hardrockbet: "Hard Rock Bet", draftkings: "DraftKings", fanduel: "FanDuel", betmgm: "BetMGM",
  williamhill_us: "Caesars", espnbet: "ESPN Bet / theScore", fanatics: "Fanatics", betrivers: "BetRivers",
  ballybet: "Bally Bet", betparx: "betPARX", bovada: "Bovada", betonlineag: "BetOnline", mybookieag: "MyBookie", fliff: "Fliff",
  kalshi: "Kalshi", polymarket: "Polymarket US",
};
const ALL_BOOKS = Object.keys(BOOKS).filter((b) => b !== "polymarket"); // polymarket added only when enabled

const MAJOR = ["draftkings", "fanduel", "betmgm", "williamhill_us", "fanatics", "espnbet", "betrivers"];
const WITH_HRB = [...MAJOR, "hardrockbet"];

const STATE_BOOKS = {
  AZ: WITH_HRB, CO: WITH_HRB, IL: WITH_HRB, IN: WITH_HRB, IA: WITH_HRB, KS: WITH_HRB, KY: WITH_HRB,
  MI: WITH_HRB, NJ: WITH_HRB, NY: WITH_HRB, NC: WITH_HRB, OH: WITH_HRB, PA: WITH_HRB, VA: WITH_HRB,
  LA: MAJOR, MD: MAJOR, MA: MAJOR, MO: MAJOR, WV: MAJOR, TN: MAJOR,
  AR: ["draftkings", "fanduel", "betrivers"],
  CT: ["draftkings", "fanduel", "fanatics"],
  VT: ["draftkings", "fanduel", "fanatics"],
  ME: ["draftkings", "williamhill_us"],
  NH: ["draftkings"], OR: ["draftkings"], DE: ["betrivers"],
  FL: ["hardrockbet"], // Seminole compact: Hard Rock Bet is the only legal online book
};

const STATE_NAMES = { AZ:"Arizona",AR:"Arkansas",CO:"Colorado",CT:"Connecticut",DE:"Delaware",FL:"Florida",IL:"Illinois",IN:"Indiana",IA:"Iowa",KS:"Kansas",KY:"Kentucky",LA:"Louisiana",ME:"Maine",MD:"Maryland",MA:"Massachusetts",MI:"Michigan",MO:"Missouri",NH:"New Hampshire",NJ:"New Jersey",NY:"New York",NC:"North Carolina",OH:"Ohio",OR:"Oregon",PA:"Pennsylvania",TN:"Tennessee",VT:"Vermont",VA:"Virginia",WV:"West Virginia", OTHER:"Other / not listed (all US books)" };

// Kalshi is a CFTC-regulated exchange, not a state sportsbook, so it is offered in every state.
// Its sports contracts are contested in some states: confirm it works for you.
const booksFor = (state) => [...new Set([...(STATE_BOOKS[state] || ALL_BOOKS), "kalshi", ...(process.env.ENABLE_POLYMARKET === "1" ? ["polymarket"] : [])])];
module.exports = { BOOKS, ALL_BOOKS, STATE_BOOKS, STATE_NAMES, booksFor };
