// ---------- Static board definitions ----------

export type DeckId = "fortune" | "bloom";

export type CardEffect =
  | { type: "money"; amount: number } // positive = receive, negative = pay
  | { type: "move-to"; index: number }
  | { type: "move-steps"; steps: number }
  | { type: "move-to-next"; kind: "airport" | "utility" }
  | { type: "go-to-jail" }
  | { type: "pardon" }
  | { type: "pay-each"; amount: number }
  | { type: "collect-each"; amount: number }
  | { type: "repairs"; perHouse: number; perHotel: number };

export interface Card {
  text: string;
  effect: CardEffect;
}

export interface CityTile {
  type: "city";
  name: string;
  group: string; // country id
  price: number;
  housePrice: number;
  rents: [number, number, number, number, number, number]; // plain, 1-4 houses, hotel
}
export interface AirportTile {
  type: "airport";
  name: string;
  price: number;
}
export interface UtilityTile {
  type: "utility";
  name: string;
  price: number;
  icon: string;
}
export interface CornerTile {
  type: "start" | "jail" | "holiday" | "go-to-jail";
  name: string;
}
export interface CardTile {
  type: "card";
  deck: DeckId;
  name: string;
}
export interface TaxTile {
  type: "tax";
  name: string;
  amount?: number; // flat
  percent?: number; // percent of cash
  refund?: boolean; // pays the player instead
}

export type Tile = CityTile | AirportTile | UtilityTile | CornerTile | CardTile | TaxTile;
export type OwnableTile = CityTile | AirportTile | UtilityTile;

export interface Group {
  id: string;
  name: string;
  color: string;
  flag: string; // emoji
}

export interface BoardMap {
  id: string;
  name: string;
  description: string;
  tiles: Tile[];
  groups: Group[];
  passStartReward: number;
  landStartReward: number;
  jailFine: number;
  airportRents: number[]; // by count owned
  utilityMultipliers: number[]; // by count owned
  bidSteps: number[];
  decks: Record<DeckId, Card[]>;
}

// ---------- Room settings ----------

export interface Settings {
  mapId: string;
  maxPlayers: number;
  startingCash: number;
  doubleRentOnFullSet: boolean;
  holidayCash: boolean;
  auction: boolean;
  noRentInJail: boolean;
  mortgage: boolean;
  evenBuild: boolean;
  randomOrder: boolean;
  turnTime: number; // seconds, 0 = off
}

export const MAX_PLAYERS_OPTIONS = [2, 3, 4, 5, 6, 7, 8];
export const STARTING_CASH_OPTIONS = [500, 1000, 1500, 2000, 2500, 3000];
export const TURN_TIME_OPTIONS = [0, 60, 90, 120, 180];

export const DEFAULT_SETTINGS: Settings = {
  mapId: "world",
  maxPlayers: 6,
  startingCash: 1500,
  doubleRentOnFullSet: true,
  holidayCash: false,
  auction: true,
  noRentInJail: false,
  mortgage: true,
  evenBuild: true,
  randomOrder: true,
  turnTime: 0,
};

// ---------- Dynamic game state ----------

export interface Player {
  id: string;
  name: string;
  color: string;
  emoji: string;
  position: number;
  money: number;
  jailTurns: number; // > 0 means in jail; attempts left
  skipTurns: number; // holiday
  bankrupt: boolean;
  creditors: Record<string, number>; // who this player owes money to (when money < 0)
  connected: boolean;
}

export interface PropertyState {
  ownerId: string | null;
  level: number; // 0..5 (5 = hotel)
  mortgaged: boolean;
}

export interface TradeOffer {
  money: number;
  tiles: number[];
  pardons: DeckId[];
}

export interface Trade {
  id: string;
  fromId: string;
  toId: string;
  give: TradeOffer; // what fromId gives
  take: TradeOffer; // what fromId receives
  note: string;
}

export interface Auction {
  tile: number;
  bid: number;
  bidderId: string | null;
  endsAt: number;
}

export interface TurnState {
  dice: [number, number] | null;
  rollId: number; // increments on each roll (for animations)
  rolled: boolean; // true when the player may not roll again this turn
  doubles: number;
  pendingBuy: number | null;
  deadline: number | null; // turn timer
  startedAt: number;
  voteKick: string[]; // player ids voting to kick the current player
}

export interface LogEntry {
  id: number;
  text: string;
  kind?: "card" | "money" | "jail" | "trade" | "system" | "bankrupt";
}

export interface ChatMessage {
  id: number;
  playerId: string;
  name: string;
  text: string;
  at: number;
}

export interface DeckState {
  order: number[];
  next: number;
  pardonHolder: string | null;
}

export interface GameState {
  phase: "lobby" | "playing" | "ended";
  settings: Settings;
  hostId: string | null;
  players: Player[];
  current: number;
  props: Record<number, PropertyState>;
  turn: TurnState;
  decks: Record<DeckId, DeckState>;
  auction: Auction | null;
  trades: Trade[];
  holidayPot: number;
  log: LogEntry[];
  chat: ChatMessage[];
  winnerId: string | null;
  history: { turn: number; worth: Record<string, number> }[];
  turnCount: number;
  seq: number;
}

// ---------- Actions ----------

export type Action =
  | { type: "update-settings"; settings: Partial<Settings> }
  | { type: "update-appearance"; name?: string; color?: string; emoji?: string }
  | { type: "kick"; playerId: string }
  | { type: "leave" }
  | { type: "start" }
  | { type: "roll" }
  | { type: "buy" }
  | { type: "pass" }
  | { type: "bid"; amount: number }
  | { type: "build"; tile: number }
  | { type: "sell-building"; tile: number }
  | { type: "mortgage"; tile: number }
  | { type: "unmortgage"; tile: number }
  | { type: "sell-property"; tile: number }
  | { type: "pay-jail" }
  | { type: "use-pardon" }
  | { type: "end-turn" }
  | { type: "bankrupt" }
  | { type: "propose-trade"; toId: string; give: TradeOffer; take: TradeOffer; note?: string; replaces?: string }
  | { type: "accept-trade"; tradeId: string }
  | { type: "reject-trade"; tradeId: string }
  | { type: "cancel-trade"; tradeId: string }
  | { type: "vote-kick" }
  | { type: "chat"; text: string }
  | { type: "restart" };

// ---------- Wire protocol ----------

// Browsers POST one of these to /api/room. `token` is the browser's secret seat key.
export type ApiRequest = { room: string; token: string } & (
  | { op: "poll"; v: number }
  | { op: "join"; name: string; color: string; emoji: string }
  | { op: "action"; action: Action }
);

export interface ApiResponse {
  you: string | null;
  /** server clock, ms */
  now: number;
  /** room version: it goes up by one each time the game changes */
  v: number;
  /** left out of a poll when the browser already has version `v` */
  state?: GameState;
  error?: string;
}
