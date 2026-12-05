import type { BoardMap, Card, CityTile, Group, Tile } from "./types.js";

// Rent curve: base rent grows a bit faster than price; buildings multiply it.
function round5(n: number) {
  return Math.max(5, Math.round(n / 5) * 5);
}
export function rentsFor(price: number): CityTile["rents"] {
  const base = Math.max(2, Math.round(Math.pow(price, 1.3) / 70));
  const h1 = round5(base * 5);
  const h2 = round5(h1 * 3);
  const h3 = round5(h2 * 2.6);
  const h4 = round5(h3 * 1.25);
  const hotel = round5(h4 * 1.2);
  return [base, h1, h2, h3, h4, hotel];
}

function city(name: string, group: string, price: number, housePrice: number): CityTile {
  return { type: "city", name, group, price, housePrice, rents: rentsFor(price) };
}
const airport = (name: string, price = 200): Tile => ({ type: "airport", name, price });
const utility = (name: string, icon: string, price = 150): Tile => ({ type: "utility", name, icon, price });
const start: Tile = { type: "start", name: "Start" };
const jail: Tile = { type: "jail", name: "Jail" };
const holiday: Tile = { type: "holiday", name: "Holiday" };
const goToJail: Tile = { type: "go-to-jail", name: "Go to Jail" };
const fortune: Tile = { type: "card", deck: "fortune", name: "Fortune" };
const bloom: Tile = { type: "card", deck: "bloom", name: "Bloom" };
const tax = (name: string, amount: number): Tile => ({ type: "tax", name, amount });
const taxPct = (name: string, percent: number): Tile => ({ type: "tax", name, percent });
const refund = (name: string, amount: number): Tile => ({ type: "tax", name, amount, refund: true });

const money = (text: string, amount: number): Card => ({ text, effect: { type: "money", amount } });
const moveTo = (text: string, index: number): Card => ({ text, effect: { type: "move-to", index } });
const PARDON: Card = { text: "Free Pass! Keep this card to leave jail for free.", effect: { type: "pardon" } };
const JAIL: Card = { text: "Go straight to Jail.", effect: { type: "go-to-jail" } };

// ------------------------------------------------------------------
// WORLD: the main 40-tile board
// ------------------------------------------------------------------
const worldGroups: Group[] = [
  { id: "tunisia", name: "Tunisia", color: "#e5484d", flag: "🇹🇳" },
  { id: "palestine", name: "Palestine", color: "#30a46c", flag: "🇵🇸" },
  { id: "egypt", name: "Egypt", color: "#a5754a", flag: "🇪🇬" },
  { id: "turkey", name: "Turkey", color: "#f76b15", flag: "🇹🇷" },
  { id: "spain", name: "Spain", color: "#f5c518", flag: "🇪🇸" },
  { id: "japan", name: "Japan", color: "#e93d82", flag: "🇯🇵" },
  { id: "france", name: "France", color: "#3e63dd", flag: "🇫🇷" },
  { id: "usa", name: "USA", color: "#8e4ec6", flag: "🇺🇸" },
];

const worldTiles: Tile[] = [
  start,
  city("Sfax", "tunisia", 60, 50),
  bloom,
  city("Tunis", "tunisia", 60, 50),
  taxPct("Income Tax", 10),
  airport("Carthage Airport"),
  city("Nablus", "palestine", 100, 50),
  fortune,
  city("Gaza", "palestine", 100, 50),
  city("Ramallah", "palestine", 120, 50),
  jail,
  city("Luxor", "egypt", 140, 100),
  utility("Solar Power", "☀️"),
  city("Alexandria", "egypt", 140, 100),
  city("Cairo", "egypt", 160, 100),
  airport("Cairo Airport"),
  city("Izmir", "turkey", 180, 100),
  bloom,
  city("Ankara", "turkey", 180, 100),
  city("Istanbul", "turkey", 200, 100),
  holiday,
  city("Seville", "spain", 220, 150),
  fortune,
  city("Valencia", "spain", 220, 150),
  city("Barcelona", "spain", 240, 150),
  airport("Haneda Airport"),
  city("Osaka", "japan", 260, 150),
  city("Kyoto", "japan", 260, 150),
  utility("Water Supply", "💧"),
  city("Tokyo", "japan", 280, 150),
  goToJail,
  city("Marseille", "france", 300, 200),
  city("Lyon", "france", 300, 200),
  bloom,
  city("Paris", "france", 320, 200),
  airport("Orly Airport"),
  fortune,
  city("Los Angeles", "usa", 350, 200),
  tax("Luxury Tax", 100),
  city("New York", "usa", 400, 200),
];

const worldFortune: Card[] = [
  moveTo("Advance to Start.", 0),
  moveTo("Take a flight to Barcelona.", 24),
  moveTo("Go visit the temples of Luxor.", 11),
  { text: "Advance to the nearest airport.", effect: { type: "move-to-next", kind: "airport" } },
  { text: "Advance to the nearest utility.", effect: { type: "move-to-next", kind: "utility" } },
  money("Your startup got funded! Receive $150.", 150),
  { text: "Wrong turn! Go back 3 steps.", effect: { type: "move-steps", steps: -3 } },
  { text: "Caught speeding. Go straight to Jail.", effect: { type: "go-to-jail" } },
  { text: "Your buildings need fresh paint. Pay $25 per house and $100 per hotel.", effect: { type: "repairs", perHouse: 25, perHotel: 100 } },
  money("Parking ticket. Pay $15.", -15),
  moveTo("Catch a plane at Carthage Airport.", 5),
  moveTo("Dream trip to New York!", 39),
  { text: "You lost a bet on the football match. Pay each player $50.", effect: { type: "pay-each", amount: 50 } },
  money("Your crypto went up! Receive $100.", 100),
  money("Your phone screen cracked. Pay $60.", -60),
  PARDON,
];

const worldBloom: Card[] = [
  moveTo("Advance to Start.", 0),
  money("You sold your old bike online. Collect $50.", 50),
  money("You found $20 in an old jacket.", 20),
  money("Doctor visit. Pay $50.", -50),
  JAIL,
  { text: "It's your birthday! Collect $20 from every player.", effect: { type: "collect-each", amount: 20 } },
  money("Your orchids won first prize at the flower show. Collect $100.", 100),
  money("You hosted a dinner for friends. Pay $40.", -40),
  money("A freelance project paid off. Collect $150.", 150),
  { text: "Home renovation time. Pay $40 per house and $115 per hotel.", effect: { type: "repairs", perHouse: 40, perHotel: 115 } },
  money("Inheritance from a distant aunt. Collect $100.", 100),
  money("Your internet bill is due. Pay $30.", -30),
  { text: "Street party! Collect $15 from every player.", effect: { type: "collect-each", amount: 15 } },
  money("New school books. Pay $50.", -50),
  money("Tax refund. Collect $40.", 40),
  PARDON,
];

const world: BoardMap = {
  id: "world",
  name: "World Tour",
  description: "The classic 40-tile board with 8 countries.",
  tiles: worldTiles,
  groups: worldGroups,
  passStartReward: 200,
  landStartReward: 300,
  jailFine: 50,
  airportRents: [25, 50, 100, 200],
  utilityMultipliers: [4, 10],
  bidSteps: [2, 10, 100],
  decks: { fortune: worldFortune, bloom: worldBloom },
};

// ------------------------------------------------------------------
// ISLANDS: small 16-tile board for quick games
// ------------------------------------------------------------------
const islandGroups: Group[] = [
  { id: "tn-islands", name: "Tunisian Islands", color: "#e5484d", flag: "🇹🇳" },
  { id: "greece", name: "Greece", color: "#0090ff", flag: "🇬🇷" },
  { id: "indonesia", name: "Indonesia", color: "#30a46c", flag: "🇮🇩" },
  { id: "hawaii", name: "Hawaii", color: "#8e4ec6", flag: "🌺" },
];
const islandTiles: Tile[] = [
  start,
  city("Kerkennah", "tn-islands", 100, 50),
  fortune,
  city("Djerba", "tn-islands", 120, 50),
  jail,
  city("Mykonos", "greece", 180, 100),
  airport("North Ferry", 150),
  city("Santorini", "greece", 200, 100),
  holiday,
  city("Lombok", "indonesia", 260, 150),
  bloom,
  city("Bali", "indonesia", 280, 150),
  goToJail,
  city("Maui", "hawaii", 350, 200),
  airport("South Ferry", 150),
  city("Oahu", "hawaii", 400, 200),
];
const islands: BoardMap = {
  id: "islands",
  name: "Islands",
  description: "A tiny 16-tile board. Fast and brutal games.",
  tiles: islandTiles,
  groups: islandGroups,
  passStartReward: 150,
  landStartReward: 250,
  jailFine: 50,
  airportRents: [50, 150],
  utilityMultipliers: [4, 10],
  bidSteps: [5, 20, 100],
  decks: {
    fortune: [
      moveTo("Advance to Start.", 0),
      moveTo("Sail to Bali.", 11),
      moveTo("Island hop to Mykonos.", 5),
      { text: "Take the nearest ferry.", effect: { type: "move-to-next", kind: "airport" } },
      { text: "Rough sea! Go back 2 steps.", effect: { type: "move-steps", steps: -2 } },
      money("You caught a giant fish and sold it. Receive $80.", 80),
      money("Sunburn cream is expensive here. Pay $40.", -40),
      JAIL,
      { text: "Storm damage. Pay $30 per house and $100 per hotel.", effect: { type: "repairs", perHouse: 30, perHotel: 100 } },
      PARDON,
    ],
    bloom: [
      moveTo("Advance to Start.", 0),
      money("Tourists loved your beach bar. Collect $100.", 100),
      money("Scuba lessons. Pay $50.", -50),
      { text: "Beach party! Collect $20 from every player.", effect: { type: "collect-each", amount: 20 } },
      { text: "You lost the sandcastle contest. Pay each player $20.", effect: { type: "pay-each", amount: 20 } },
      money("You found a pearl. Collect $60.", 60),
      JAIL,
      PARDON,
    ],
  },
};

// ------------------------------------------------------------------
// CHAOS CAPITALS: 40 tiles, half of them cards and taxes
// ------------------------------------------------------------------
const chaosGroups: Group[] = [
  { id: "maghreb", name: "Maghreb", color: "#e5484d", flag: "🌍" },
  { id: "mideast", name: "Middle East", color: "#30a46c", flag: "🕌" },
  { id: "med", name: "Mediterranean", color: "#0090ff", flag: "⛵" },
  { id: "asia", name: "Asia", color: "#e93d82", flag: "🏯" },
  { id: "americas", name: "Americas", color: "#8e4ec6", flag: "🌎" },
];
const chaosTiles: Tile[] = [
  start,
  city("Rabat", "maghreb", 80, 50),
  fortune,
  city("Algiers", "maghreb", 100, 50),
  taxPct("Income Tax", 10),
  airport("Air North"),
  city("Amman", "mideast", 140, 100),
  bloom,
  city("Beirut", "mideast", 140, 100),
  city("Baghdad", "mideast", 160, 100),
  jail,
  bloom,
  refund("Tax Refund", 100),
  fortune,
  bloom,
  airport("Air East"),
  fortune,
  tax("Wealth Tax", 75),
  bloom,
  fortune,
  holiday,
  city("Rome", "med", 220, 150),
  fortune,
  city("Athens", "med", 220, 150),
  city("Lisbon", "med", 240, 150),
  airport("Air South"),
  city("Seoul", "asia", 260, 150),
  city("Beijing", "asia", 260, 150),
  bloom,
  city("Delhi", "asia", 280, 150),
  goToJail,
  bloom,
  fortune,
  tax("Wealth Tax", 75),
  fortune,
  airport("Air West"),
  bloom,
  city("Mexico City", "americas", 350, 200),
  refund("Tax Refund", 50),
  city("Brasilia", "americas", 400, 200),
];
const chaos: BoardMap = {
  id: "chaos",
  name: "Chaos Capitals",
  description: "40 tiles, but half are cards and taxes. Anything can happen.",
  tiles: chaosTiles,
  groups: chaosGroups,
  passStartReward: 200,
  landStartReward: 300,
  jailFine: 50,
  airportRents: [25, 50, 100, 200],
  utilityMultipliers: [4, 10],
  bidSteps: [2, 10, 100],
  decks: {
    fortune: [
      moveTo("Advance to Start.", 0),
      moveTo("Fly to Delhi.", 29),
      moveTo("Weekend in Rome.", 21),
      moveTo("Business trip to Brasilia.", 39),
      { text: "Advance to the nearest airport.", effect: { type: "move-to-next", kind: "airport" } },
      { text: "Go back 3 steps.", effect: { type: "move-steps", steps: -3 } },
      { text: "Go forward 5 steps.", effect: { type: "move-steps", steps: 5 } },
      money("Lottery win! Receive $200.", 200),
      money("Your luggage got lost. Pay $100.", -100),
      money("You invested in a food truck. Receive $75.", 75),
      { text: "Everyone owes you a favor. Collect $30 from every player.", effect: { type: "collect-each", amount: 30 } },
      { text: "You broke a museum vase. Pay each player $40.", effect: { type: "pay-each", amount: 40 } },
      JAIL,
      { text: "Earthquake repairs. Pay $40 per house and $120 per hotel.", effect: { type: "repairs", perHouse: 40, perHotel: 120 } },
      PARDON,
    ],
    bloom: [
      moveTo("Advance to Start.", 0),
      money("You won a cooking contest. Collect $100.", 100),
      money("Your car broke down. Pay $80.", -80),
      money("Grandma sent you money. Collect $50.", 50),
      money("Gym membership. Pay $30.", -30),
      money("Stock dividends. Collect $120.", 120),
      money("Speeding fine. Pay $60.", -60),
      { text: "Housewarming party! Collect $25 from every player.", effect: { type: "collect-each", amount: 25 } },
      { text: "You lost a poker night. Pay each player $25.", effect: { type: "pay-each", amount: 25 } },
      { text: "Go back 2 steps.", effect: { type: "move-steps", steps: -2 } },
      JAIL,
      PARDON,
    ],
  },
};

export const MAPS: Record<string, BoardMap> = { world, islands, chaos };
export const MAP_LIST: BoardMap[] = [world, islands, chaos];

export function getMap(id: string): BoardMap {
  return MAPS[id] ?? world;
}
