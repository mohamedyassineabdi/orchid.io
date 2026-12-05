import { getMap } from "./maps.js";
import {
  DEFAULT_SETTINGS,
  MAX_PLAYERS_OPTIONS,
  STARTING_CASH_OPTIONS,
  TURN_TIME_OPTIONS,
  type Action,
  type BoardMap,
  type DeckId,
  type GameState,
  type OwnableTile,
  type Player,
  type Settings,
  type Tile,
  type Trade,
  type TradeOffer,
} from "./types.js";

export class GameError extends Error {}

export interface Ctx {
  now: number;
  rng: () => number; // [0, 1)
}

export const AUCTION_START_MS = 10_000;
export const AUCTION_BID_MS = 6_000;
export const VOTEKICK_AFTER_MS = 60_000;
const JAIL_TURNS = 3;
const MAX_LOG = 150;
const MAX_CHAT = 80;
const MAX_HISTORY = 200;
const MAX_TRADES_PER_PAIR = 3;
const DECKS: DeckId[] = ["fortune", "bloom"];

// ------------------------------------------------------------------
// Helpers
// ------------------------------------------------------------------

export function mapOf(state: GameState): BoardMap {
  return getMap(state.settings.mapId);
}

export function isOwnable(tile: Tile): tile is OwnableTile {
  return tile.type === "city" || tile.type === "airport" || tile.type === "utility";
}

export function getPlayer(state: GameState, id: string | null | undefined): Player | undefined {
  return id ? state.players.find((p) => p.id === id) : undefined;
}

export function currentPlayer(state: GameState): Player | undefined {
  return state.phase === "playing" ? state.players[state.current] : undefined;
}

export function activePlayers(state: GameState): Player[] {
  return state.players.filter((p) => !p.bankrupt);
}

export function groupTileIndices(map: BoardMap, group: string): number[] {
  const out: number[] = [];
  map.tiles.forEach((t, i) => {
    if (t.type === "city" && t.group === group) out.push(i);
  });
  return out;
}

export function ownsFullSet(state: GameState, group: string, playerId: string): boolean {
  const idx = groupTileIndices(mapOf(state), group);
  return idx.length > 0 && idx.every((i) => state.props[i]?.ownerId === playerId);
}

export function groupHasBuildings(state: GameState, group: string): boolean {
  return groupTileIndices(mapOf(state), group).some((i) => (state.props[i]?.level ?? 0) > 0);
}

export function unmortgageCost(tile: OwnableTile): number {
  return Math.floor((tile.price / 2) * 1.1);
}

export function rentFor(state: GameState, index: number, diceTotal?: number): number {
  const map = mapOf(state);
  const tile = map.tiles[index];
  const prop = state.props[index];
  if (!isOwnable(tile) || !prop?.ownerId || prop.mortgaged) return 0;
  const owner = prop.ownerId;
  if (tile.type === "city") {
    const base = tile.rents[prop.level];
    if (prop.level === 0 && state.settings.doubleRentOnFullSet && ownsFullSet(state, tile.group, owner)) {
      return base * 2;
    }
    return base;
  }
  const sameKind = map.tiles.filter(
    (t, i) => t.type === tile.type && state.props[i]?.ownerId === owner && !state.props[i]?.mortgaged,
  ).length;
  if (tile.type === "airport") {
    return map.airportRents[Math.min(sameKind, map.airportRents.length) - 1] ?? 0;
  }
  const dice = diceTotal ?? (state.turn.dice ? state.turn.dice[0] + state.turn.dice[1] : 7);
  return dice * (map.utilityMultipliers[Math.min(sameKind, map.utilityMultipliers.length) - 1] ?? 0);
}

export function netWorth(state: GameState, player: Player): number {
  const map = mapOf(state);
  let total = player.money;
  for (const [k, prop] of Object.entries(state.props)) {
    if (prop.ownerId !== player.id) continue;
    const tile = map.tiles[Number(k)];
    if (!isOwnable(tile)) continue;
    total += prop.mortgaged ? tile.price / 2 : tile.price;
    if (tile.type === "city") total += prop.level * tile.housePrice;
  }
  return Math.round(total);
}

function liquidationValue(state: GameState, player: Player): number {
  const map = mapOf(state);
  let total = 0;
  for (const [k, prop] of Object.entries(state.props)) {
    if (prop.ownerId !== player.id) continue;
    const tile = map.tiles[Number(k)];
    if (!isOwnable(tile)) continue;
    if (!prop.mortgaged) total += Math.floor(tile.price / 2);
    if (tile.type === "city") total += Math.floor((prop.level * tile.housePrice) / 2);
  }
  return total;
}

function log(state: GameState, text: string, kind?: GameState["log"][number]["kind"]) {
  state.log.push({ id: state.seq++, text, kind });
  if (state.log.length > MAX_LOG) state.log.splice(0, state.log.length - MAX_LOG);
}

function fail(message: string): never {
  throw new GameError(message);
}

function requirePhase(state: GameState, phase: GameState["phase"]) {
  if (state.phase !== phase) fail(phase === "lobby" ? "The game has already started." : "The game is not running.");
}

/** The host, or anyone if the host is offline (they take over as host). */
export function canActAsHost(state: GameState, id: string | null): boolean {
  if (!id || !getPlayer(state, id)) return false;
  if (state.hostId === id) return true;
  const host = getPlayer(state, state.hostId);
  return !host || !host.connected;
}

function requireHost(state: GameState, id: string, what: string) {
  if (!canActAsHost(state, id)) fail(`Only the host can ${what}.`);
  state.hostId = id;
}

function requirePlayer(state: GameState, id: string): Player {
  const p = getPlayer(state, id);
  if (!p) fail("You are not a player in this room.");
  return p;
}

function requireActive(state: GameState, id: string): Player {
  const p = requirePlayer(state, id);
  if (p.bankrupt) fail("You are bankrupt.");
  return p;
}

function requireCurrent(state: GameState, id: string): Player {
  const p = requireActive(state, id);
  if (currentPlayer(state)?.id !== id) fail("It's not your turn.");
  return p;
}

function requireMoney(p: Player, amount: number) {
  if (p.money < amount) fail("You don't have enough money.");
}

function requireOwner(state: GameState, index: number, playerId: string): OwnableTile {
  const tile = mapOf(state).tiles[index];
  if (!tile || !isOwnable(tile)) fail("This tile can't be owned.");
  if (state.props[index]?.ownerId !== playerId) fail("You don't own this property.");
  return tile;
}

function shuffled(n: number, rng: () => number): number[] {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ------------------------------------------------------------------
// Money flow (supports debts owed to other players)
// ------------------------------------------------------------------

/** Give money to a player. If they are in debt to other players, those get repaid first. */
export function credit(state: GameState, p: Player, amount: number) {
  if (amount <= 0) return;
  let rest = amount;
  for (const cid of Object.keys(p.creditors)) {
    if (rest <= 0) break;
    const owed = p.creditors[cid];
    const x = Math.min(owed, rest);
    rest -= x;
    p.money += x;
    if (owed - x <= 0) delete p.creditors[cid];
    else p.creditors[cid] = owed - x;
    const c = getPlayer(state, cid);
    if (c && !c.bankrupt) credit(state, c, x);
  }
  p.money += rest;
  if (p.money >= 0) p.creditors = {};
}

/** Pay money to another player (or to the bank if `to` is null). Money may go negative = debt. */
export function pay(state: GameState, from: Player, to: Player | null, amount: number) {
  if (amount <= 0) return;
  if (!to) {
    from.money -= amount;
    return;
  }
  const available = Math.max(0, from.money);
  const paid = Math.min(available, amount);
  from.money -= amount;
  credit(state, to, paid);
  if (paid < amount) from.creditors[to.id] = (from.creditors[to.id] ?? 0) + (amount - paid);
}

function payToBankWithPot(state: GameState, p: Player, amount: number) {
  pay(state, p, null, amount);
  if (state.settings.holidayCash) state.holidayPot += amount;
}

// ------------------------------------------------------------------
// Creation
// ------------------------------------------------------------------

export function createGame(): GameState {
  return {
    phase: "lobby",
    settings: { ...DEFAULT_SETTINGS },
    hostId: null,
    players: [],
    current: 0,
    props: {},
    turn: emptyTurn(),
    decks: {
      fortune: { order: [], next: 0, pardonHolder: null },
      bloom: { order: [], next: 0, pardonHolder: null },
    },
    auction: null,
    trades: [],
    holidayPot: 0,
    log: [],
    chat: [],
    winnerId: null,
    history: [],
    turnCount: 0,
    seq: 1,
  };
}

function emptyTurn(): GameState["turn"] {
  return { dice: null, rollId: 0, rolled: false, doubles: 0, pendingBuy: null, deadline: null, startedAt: 0, voteKick: [] };
}

const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function sanitizeName(name: unknown): string {
  const s = String(name ?? "").replace(/\s+/g, " ").trim().slice(0, 18);
  return s;
}

export function sanitizeEmoji(emoji: unknown): string {
  const s = String(emoji ?? "").trim();
  // Keep the first grapheme cluster only.
  const seg = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  const first = seg.segment(s)[Symbol.iterator]().next().value?.segment ?? "";
  return first.slice(0, 16);
}

export function addPlayer(state: GameState, id: string, name: string, color: string, emoji: string) {
  requirePhase(state, "lobby");
  if (state.players.length >= state.settings.maxPlayers) fail("This room is full.");
  if (getPlayer(state, id)) fail("You already joined.");
  const cleanName = sanitizeName(name);
  if (!cleanName) fail("Please enter a name.");
  if (!COLOR_RE.test(color)) fail("Invalid color.");
  const cleanEmoji = sanitizeEmoji(emoji) || "🙂";
  state.players.push({
    id,
    name: cleanName,
    color,
    emoji: cleanEmoji,
    position: 0,
    money: state.settings.startingCash,
    jailTurns: 0,
    skipTurns: 0,
    bankrupt: false,
    creditors: {},
    connected: true,
  });
  if (!state.hostId) state.hostId = id;
  log(state, `${cleanName} joined the room.`, "system");
}

function removePlayerFromLobby(state: GameState, id: string) {
  const p = getPlayer(state, id);
  if (!p) return;
  state.players = state.players.filter((x) => x.id !== id);
  if (state.hostId === id) state.hostId = state.players[0]?.id ?? null;
}

// ------------------------------------------------------------------
// Turn flow
// ------------------------------------------------------------------

function startGame(state: GameState, ctx: Ctx) {
  if (state.players.length < 2) fail("You need at least 2 players to start.");
  const map = mapOf(state);
  if (state.settings.randomOrder) {
    const order = shuffled(state.players.length, ctx.rng);
    state.players = order.map((i) => state.players[i]);
  }
  for (const p of state.players) {
    p.money = state.settings.startingCash;
    p.position = 0;
    p.jailTurns = 0;
    p.skipTurns = 0;
    p.bankrupt = false;
    p.creditors = {};
  }
  state.props = {};
  map.tiles.forEach((t, i) => {
    if (isOwnable(t)) state.props[i] = { ownerId: null, level: 0, mortgaged: false };
  });
  for (const d of DECKS) {
    state.decks[d] = { order: shuffled(map.decks[d].length, ctx.rng), next: 0, pardonHolder: null };
  }
  state.phase = "playing";
  state.current = 0;
  state.auction = null;
  state.trades = [];
  state.holidayPot = 0;
  state.winnerId = null;
  state.turnCount = 0;
  state.log = [];
  state.history = [{ turn: 0, worth: Object.fromEntries(state.players.map((p) => [p.id, netWorth(state, p)])) }];
  log(state, `The game has started on ${map.name}! ${state.players[0].name} goes first.`, "system");
  resetTurn(state, ctx);
}

function resetTurn(state: GameState, ctx: Ctx) {
  const rollId = state.turn.rollId;
  state.turn = emptyTurn();
  state.turn.rollId = rollId;
  state.turn.startedAt = ctx.now;
  state.turn.deadline = state.settings.turnTime > 0 ? ctx.now + state.settings.turnTime * 1000 : null;
}

function recordHistory(state: GameState) {
  state.history.push({
    turn: state.turnCount,
    worth: Object.fromEntries(state.players.map((p) => [p.id, p.bankrupt ? 0 : netWorth(state, p)])),
  });
  if (state.history.length > MAX_HISTORY) {
    // Downsample: keep the first, then every other entry.
    state.history = state.history.filter((_, i) => i === 0 || i % 2 === 1 || i === state.history.length - 1);
  }
}

function nextTurn(state: GameState, ctx: Ctx) {
  if (state.phase !== "playing") return;
  state.turnCount++;
  recordHistory(state);
  const n = state.players.length;
  let idx = state.current;
  for (let guard = 0; guard < n * 4; guard++) {
    idx = (idx + 1) % n;
    const p = state.players[idx];
    if (p.bankrupt) continue;
    if (p.skipTurns > 0) {
      p.skipTurns--;
      log(state, `${p.name} is enjoying their holiday and skips a turn.`);
      continue;
    }
    break;
  }
  state.current = idx;
  resetTurn(state, ctx);
}

function checkWinner(state: GameState) {
  const alive = activePlayers(state);
  if (state.phase === "playing" && alive.length <= 1) {
    state.phase = "ended";
    state.winnerId = alive[0]?.id ?? null;
    state.auction = null;
    state.trades = [];
    state.turn.deadline = null;
    state.turnCount++;
    recordHistory(state);
    if (alive[0]) log(state, `🏆 ${alive[0].name} wins the game!`, "system");
  }
}

function sendToJail(state: GameState, p: Player, reason: string) {
  const map = mapOf(state);
  const jailIndex = map.tiles.findIndex((t) => t.type === "jail");
  p.position = jailIndex;
  p.jailTurns = JAIL_TURNS;
  if (currentPlayer(state)?.id === p.id) {
    state.turn.rolled = true;
    state.turn.doubles = 0;
  }
  log(state, `${p.name} ${reason} and goes to jail.`, "jail");
}

function moveSteps(state: GameState, p: Player, steps: number) {
  const map = mapOf(state);
  const n = map.tiles.length;
  const from = p.position;
  const raw = from + steps;
  const to = ((raw % n) + n) % n;
  if (steps > 0) {
    let passes = Math.floor(raw / n);
    if (to === 0) passes -= 1; // landing exactly on Start is rewarded by the landing itself
    for (let i = 0; i < passes; i++) {
      credit(state, p, map.passStartReward);
      log(state, `${p.name} passed Start and collected $${map.passStartReward}.`, "money");
    }
  }
  p.position = to;
}

function moveTo(state: GameState, p: Player, index: number) {
  const map = mapOf(state);
  if (index < p.position && index !== 0) {
    credit(state, p, map.passStartReward);
    log(state, `${p.name} passed Start and collected $${map.passStartReward}.`, "money");
  }
  p.position = index;
}

function land(state: GameState, p: Player, ctx: Ctx) {
  const map = mapOf(state);
  const index = p.position;
  const tile = map.tiles[index];
  switch (tile.type) {
    case "city":
    case "airport":
    case "utility": {
      const prop = state.props[index];
      if (!prop.ownerId) {
        if (currentPlayer(state)?.id === p.id) state.turn.pendingBuy = index;
        return;
      }
      if (prop.ownerId === p.id) return;
      const owner = getPlayer(state, prop.ownerId);
      if (!owner || owner.bankrupt) return;
      if (prop.mortgaged) {
        log(state, `${tile.name} is mortgaged, no rent to pay.`);
        return;
      }
      if (state.settings.noRentInJail && owner.jailTurns > 0) {
        log(state, `${owner.name} is in jail and can't collect rent.`);
        return;
      }
      const rent = rentFor(state, index);
      pay(state, p, owner, rent);
      log(state, `${p.name} paid $${rent} rent to ${owner.name} for ${tile.name}.`, "money");
      return;
    }
    case "start":
      credit(state, p, map.landStartReward);
      log(state, `${p.name} landed on Start and collected $${map.landStartReward}.`, "money");
      return;
    case "go-to-jail":
      sendToJail(state, p, "landed on Go to Jail");
      return;
    case "jail":
      return;
    case "holiday": {
      p.skipTurns = 1;
      if (currentPlayer(state)?.id === p.id) state.turn.doubles = 0;
      let text = `${p.name} goes on holiday and will skip their next turn.`;
      if (state.settings.holidayCash && state.holidayPot > 0) {
        text += ` They collected the holiday pot of $${state.holidayPot}!`;
        credit(state, p, state.holidayPot);
        state.holidayPot = 0;
      }
      log(state, text);
      return;
    }
    case "tax": {
      const amount = tile.percent ? Math.round((Math.max(0, p.money) * tile.percent) / 100) : (tile.amount ?? 0);
      if (tile.refund) {
        credit(state, p, amount);
        log(state, `${p.name} received a $${amount} ${tile.name}.`, "money");
      } else {
        payToBankWithPot(state, p, amount);
        log(state, `${p.name} paid $${amount} for ${tile.name}.`, "money");
      }
      return;
    }
    case "card":
      drawCard(state, p, tile.deck, ctx);
      return;
  }
}

function drawCard(state: GameState, p: Player, deck: DeckId, ctx: Ctx) {
  const map = mapOf(state);
  const cards = map.decks[deck];
  const ds = state.decks[deck];
  if (!cards.length) return;
  let card = cards[ds.order[ds.next % ds.order.length]];
  ds.next++;
  for (let guard = 0; card.effect.type === "pardon" && ds.pardonHolder && guard < cards.length; guard++) {
    card = cards[ds.order[ds.next % ds.order.length]];
    ds.next++;
  }
  const deckName = deck === "fortune" ? "Fortune" : "Bloom";
  log(state, `${p.name} drew a ${deckName} card: "${card.text}"`, "card");
  const e = card.effect;
  switch (e.type) {
    case "money":
      if (e.amount >= 0) credit(state, p, e.amount);
      else payToBankWithPot(state, p, -e.amount);
      return;
    case "move-to":
      moveTo(state, p, e.index);
      land(state, p, ctx);
      return;
    case "move-steps":
      moveSteps(state, p, e.steps);
      land(state, p, ctx);
      return;
    case "move-to-next": {
      const n = map.tiles.length;
      for (let s = 1; s < n; s++) {
        if (map.tiles[(p.position + s) % n].type === e.kind) {
          moveSteps(state, p, s);
          land(state, p, ctx);
          return;
        }
      }
      return;
    }
    case "go-to-jail":
      sendToJail(state, p, "was caught");
      return;
    case "pardon":
      ds.pardonHolder = p.id;
      return;
    case "pay-each":
      for (const o of activePlayers(state)) {
        if (o.id !== p.id) pay(state, p, o, e.amount);
      }
      return;
    case "collect-each":
      for (const o of activePlayers(state)) {
        if (o.id !== p.id) pay(state, o, p, e.amount);
      }
      return;
    case "repairs": {
      let total = 0;
      for (const prop of Object.values(state.props)) {
        if (prop.ownerId !== p.id || prop.level === 0) continue;
        total += prop.level === 5 ? e.perHotel : prop.level * e.perHouse;
      }
      if (total > 0) {
        payToBankWithPot(state, p, total);
        log(state, `${p.name} paid $${total} for repairs.`, "money");
      }
      return;
    }
  }
}

function roll(state: GameState, p: Player, ctx: Ctx) {
  const t = state.turn;
  if (t.rolled) fail("You already rolled this turn.");
  if (t.pendingBuy !== null) fail("Buy or skip the property first.");
  if (state.auction) fail("Wait for the auction to finish.");
  if (p.money < 0) fail("You are in debt. Raise money or declare bankruptcy.");

  const d1 = 1 + Math.floor(ctx.rng() * 6);
  const d2 = 1 + Math.floor(ctx.rng() * 6);
  const isDouble = d1 === d2;
  t.dice = [d1, d2];
  t.rollId++;
  t.voteKick = [];
  log(state, `${p.name} rolled ${d1} + ${d2}${isDouble ? " (doubles!)" : ""}.`);

  if (p.jailTurns > 0) {
    t.rolled = true;
    if (isDouble) {
      p.jailTurns = 0;
      log(state, `${p.name} rolled doubles and escaped jail!`, "jail");
    } else {
      p.jailTurns--;
      if (p.jailTurns > 0) {
        log(state, `${p.name} stays in jail (${p.jailTurns} ${p.jailTurns === 1 ? "try" : "tries"} left).`, "jail");
        return;
      }
      const fine = mapOf(state).jailFine;
      payToBankWithPot(state, p, fine);
      log(state, `${p.name} served their time, paid the $${fine} fine and leaves jail.`, "jail");
    }
    moveSteps(state, p, d1 + d2);
    land(state, p, ctx);
    return;
  }

  if (isDouble) {
    t.doubles++;
    if (t.doubles >= 3) {
      t.rolled = true;
      sendToJail(state, p, "rolled doubles three times in a row");
      return;
    }
  }
  moveSteps(state, p, d1 + d2);
  land(state, p, ctx);
  const stillCurrent = currentPlayer(state)?.id === p.id;
  t.rolled = !(isDouble && stillCurrent && !p.bankrupt && p.jailTurns === 0 && p.skipTurns === 0);
}

function endTurn(state: GameState, ctx: Ctx) {
  const t = state.turn;
  const p = currentPlayer(state)!;
  if (!t.rolled) fail("Roll the dice first.");
  if (t.pendingBuy !== null) fail("Buy or skip the property first.");
  if (state.auction) fail("Wait for the auction to finish.");
  if (p.money < 0) fail("You are in debt. Raise money or declare bankruptcy.");
  nextTurn(state, ctx);
}

// ------------------------------------------------------------------
// Bankruptcy
// ------------------------------------------------------------------

function bankrupt(state: GameState, p: Player, ctx: Ctx, reason = "went bankrupt") {
  if (p.bankrupt) return;
  const wasCurrent = currentPlayer(state)?.id === p.id;
  // Creditors get what can be recovered from selling everything.
  const owedTotal = Object.values(p.creditors).reduce((a, b) => a + b, 0);
  const recover = liquidationValue(state, p);
  if (owedTotal > 0 && recover > 0) {
    for (const [cid, owed] of Object.entries(p.creditors)) {
      const share = Math.min(owed, Math.floor((recover * owed) / owedTotal));
      const c = getPlayer(state, cid);
      if (c && !c.bankrupt && share > 0) credit(state, c, share);
    }
  }
  for (const prop of Object.values(state.props)) {
    if (prop.ownerId === p.id) {
      prop.ownerId = null;
      prop.level = 0;
      prop.mortgaged = false;
    }
  }
  for (const d of DECKS) if (state.decks[d].pardonHolder === p.id) state.decks[d].pardonHolder = null;
  p.bankrupt = true;
  p.money = 0;
  p.creditors = {};
  p.jailTurns = 0;
  p.skipTurns = 0;
  state.trades = state.trades.filter((t) => t.fromId !== p.id && t.toId !== p.id);
  if (state.auction?.bidderId === p.id) {
    state.auction.bidderId = null;
    state.auction.bid = 0;
  }
  // Remove debts other players owed to this player (they are forgiven).
  for (const o of state.players) delete o.creditors[p.id];
  log(state, `💀 ${p.name} ${reason}.`, "bankrupt");
  checkWinner(state);
  if (state.phase === "playing" && wasCurrent) {
    state.auction = null;
    nextTurn(state, ctx);
  }
}

// ------------------------------------------------------------------
// Trades
// ------------------------------------------------------------------

function cleanOffer(o: TradeOffer | undefined): TradeOffer {
  const money = Math.max(0, Math.floor(Number(o?.money) || 0));
  const tiles = [...new Set((o?.tiles ?? []).map(Number).filter(Number.isInteger))];
  const pardons = [...new Set((o?.pardons ?? []).filter((d): d is DeckId => DECKS.includes(d as DeckId)))];
  return { money, tiles, pardons };
}

function validateOffer(state: GameState, p: Player, o: TradeOffer) {
  const map = mapOf(state);
  if (o.money > Math.max(0, p.money)) fail(`${p.name} doesn't have that much money.`);
  for (const i of o.tiles) {
    const tile = map.tiles[i];
    if (!tile || !isOwnable(tile) || state.props[i]?.ownerId !== p.id) fail(`${p.name} doesn't own one of those properties.`);
    if (tile.type === "city" && groupHasBuildings(state, tile.group))
      fail(`Sell the buildings on ${tile.name}'s set before trading it.`);
  }
  for (const d of o.pardons) {
    if (state.decks[d].pardonHolder !== p.id) fail(`${p.name} doesn't have that Free Pass card.`);
  }
}

function offerEmpty(o: TradeOffer) {
  return o.money === 0 && o.tiles.length === 0 && o.pardons.length === 0;
}

function validateTrade(state: GameState, t: Trade) {
  const from = getPlayer(state, t.fromId);
  const to = getPlayer(state, t.toId);
  if (!from || !to || from.bankrupt || to.bankrupt) fail("This trade is no longer valid.");
  validateOffer(state, from, t.give);
  validateOffer(state, to, t.take);
}

function pruneInvalidTrades(state: GameState) {
  state.trades = state.trades.filter((t) => {
    try {
      validateTrade(state, t);
      return true;
    } catch {
      return false;
    }
  });
}

function transferOffer(state: GameState, from: Player, to: Player, o: TradeOffer) {
  if (o.money > 0) {
    from.money -= o.money;
    credit(state, to, o.money);
  }
  for (const i of o.tiles) state.props[i].ownerId = to.id;
  for (const d of o.pardons) state.decks[d].pardonHolder = to.id;
}

// ------------------------------------------------------------------
// Auctions & timers
// ------------------------------------------------------------------

function resolveAuction(state: GameState) {
  const a = state.auction;
  if (!a) return;
  const tile = mapOf(state).tiles[a.tile] as OwnableTile;
  const winner = getPlayer(state, a.bidderId);
  if (winner && !winner.bankrupt && winner.money >= a.bid && a.bid > 0) {
    pay(state, winner, null, a.bid);
    state.props[a.tile].ownerId = winner.id;
    log(state, `🔨 ${winner.name} won the auction for ${tile.name} at $${a.bid}.`, "money");
  } else {
    log(state, `Nobody bid on ${tile.name}. It stays with the bank.`);
  }
  state.auction = null;
}

/** Process anything whose time has come. Returns true if the state changed. */
export function tick(state: GameState, ctx: Ctx): boolean {
  if (state.phase !== "playing") return false;
  let changed = false;
  if (state.auction && ctx.now >= state.auction.endsAt) {
    resolveAuction(state);
    changed = true;
  }
  const t = state.turn;
  if (t.deadline !== null && ctx.now >= t.deadline) {
    changed = true;
    autoPlay(state, ctx);
  }
  return changed;
}

function autoPlay(state: GameState, ctx: Ctx) {
  const p = currentPlayer(state);
  if (!p) return;
  const turnAtStart = state.turnCount;
  log(state, `⏰ ${p.name} ran out of time.`, "system");
  for (let guard = 0; guard < 12 && state.phase === "playing" && state.turnCount === turnAtStart; guard++) {
    if (state.auction) {
      state.turn.deadline = state.auction.endsAt + 2000;
      return;
    }
    if (p.money < 0) {
      bankrupt(state, p, ctx, "couldn't pay their debts in time and went bankrupt");
      return;
    }
    if (state.turn.pendingBuy !== null) {
      passProperty(state, ctx);
      continue;
    }
    if (!state.turn.rolled) {
      roll(state, p, ctx);
      continue;
    }
    nextTurn(state, ctx);
    return;
  }
}

export function nextDeadline(state: GameState): number | null {
  if (state.phase !== "playing") return null;
  const ds = [state.auction?.endsAt, state.turn.deadline].filter((x): x is number => typeof x === "number");
  return ds.length ? Math.min(...ds) : null;
}

function passProperty(state: GameState, ctx: Ctx) {
  const index = state.turn.pendingBuy;
  if (index === null) fail("There is nothing to skip.");
  state.turn.pendingBuy = null;
  const tile = mapOf(state).tiles[index] as OwnableTile;
  if (state.settings.auction && activePlayers(state).length >= 2) {
    state.auction = { tile: index, bid: 0, bidderId: null, endsAt: ctx.now + AUCTION_START_MS };
    log(state, `🔨 ${tile.name} goes up for auction!`);
  }
}

// ------------------------------------------------------------------
// Settings
// ------------------------------------------------------------------

function applySettings(state: GameState, patch: Partial<Settings>) {
  const s = state.settings;
  const bools: (keyof Settings)[] = [
    "doubleRentOnFullSet",
    "holidayCash",
    "auction",
    "noRentInJail",
    "mortgage",
    "evenBuild",
    "randomOrder",
  ];
  for (const k of bools) if (typeof patch[k] === "boolean") (s as unknown as Record<string, unknown>)[k] = patch[k];
  if (typeof patch.mapId === "string" && getMap(patch.mapId).id === patch.mapId) s.mapId = patch.mapId;
  if (typeof patch.maxPlayers === "number" && MAX_PLAYERS_OPTIONS.includes(patch.maxPlayers)) {
    if (patch.maxPlayers < state.players.length) fail("There are already more players than that.");
    s.maxPlayers = patch.maxPlayers;
  }
  if (typeof patch.startingCash === "number" && STARTING_CASH_OPTIONS.includes(patch.startingCash)) {
    s.startingCash = patch.startingCash;
    for (const p of state.players) p.money = s.startingCash;
  }
  if (typeof patch.turnTime === "number" && TURN_TIME_OPTIONS.includes(patch.turnTime)) s.turnTime = patch.turnTime;
}

// ------------------------------------------------------------------
// Main entry point
// ------------------------------------------------------------------

/** Apply an action from a player. Mutates `state`. Throws GameError on invalid actions. */
export function applyAction(state: GameState, actorId: string, action: Action, ctx: Ctx) {
  const map = mapOf(state);
  switch (action.type) {
    // ----- lobby -----
    case "update-settings": {
      requirePhase(state, "lobby");
      requireHost(state, actorId, "change settings");
      applySettings(state, action.settings ?? {});
      return;
    }
    case "update-appearance": {
      requirePhase(state, "lobby");
      const p = requirePlayer(state, actorId);
      if (action.name !== undefined) {
        const n = sanitizeName(action.name);
        if (!n) fail("Please enter a name.");
        p.name = n;
      }
      if (action.color !== undefined) {
        if (!COLOR_RE.test(action.color)) fail("Invalid color.");
        p.color = action.color;
      }
      if (action.emoji !== undefined) p.emoji = sanitizeEmoji(action.emoji) || p.emoji;
      return;
    }
    case "kick": {
      requirePhase(state, "lobby");
      requireHost(state, actorId, "kick players");
      if (action.playerId === actorId) fail("You can't kick yourself.");
      const p = requirePlayer(state, action.playerId);
      removePlayerFromLobby(state, p.id);
      log(state, `${p.name} was removed by the host.`, "system");
      return;
    }
    case "leave": {
      requirePhase(state, "lobby");
      const p = requirePlayer(state, actorId);
      removePlayerFromLobby(state, actorId);
      log(state, `${p.name} left the room.`, "system");
      return;
    }
    case "start": {
      requirePhase(state, "lobby");
      requireHost(state, actorId, "start the game");
      startGame(state, ctx);
      return;
    }
    case "restart": {
      if (state.phase !== "ended") fail("The game is not over yet.");
      requireHost(state, actorId, "start a new game");
      state.phase = "lobby";
      state.props = {};
      state.trades = [];
      state.auction = null;
      state.winnerId = null;
      state.history = [];
      for (const p of state.players) {
        p.money = state.settings.startingCash;
        p.position = 0;
        p.bankrupt = false;
        p.jailTurns = 0;
        p.skipTurns = 0;
        p.creditors = {};
      }
      state.turn = emptyTurn();
      log(state, "Back to the lobby for a new game.", "system");
      return;
    }
    case "chat": {
      const p = requirePlayer(state, actorId);
      const text = String(action.text ?? "").trim().slice(0, 240);
      if (!text) return;
      state.chat.push({ id: state.seq++, playerId: p.id, name: p.name, text, at: ctx.now });
      if (state.chat.length > MAX_CHAT) state.chat.splice(0, state.chat.length - MAX_CHAT);
      return;
    }
  }

  // ----- in-game -----
  requirePhase(state, "playing");
  switch (action.type) {
    case "roll":
      roll(state, requireCurrent(state, actorId), ctx);
      break;
    case "buy": {
      const p = requireCurrent(state, actorId);
      const index = state.turn.pendingBuy;
      if (index === null) fail("There is nothing to buy.");
      const tile = map.tiles[index] as OwnableTile;
      requireMoney(p, tile.price);
      pay(state, p, null, tile.price);
      state.props[index].ownerId = p.id;
      state.turn.pendingBuy = null;
      log(state, `${p.name} bought ${tile.name} for $${tile.price}.`, "money");
      break;
    }
    case "pass":
      requireCurrent(state, actorId);
      passProperty(state, ctx);
      break;
    case "bid": {
      const p = requireActive(state, actorId);
      const a = state.auction;
      if (!a) fail("There is no auction running.");
      const amount = Math.floor(Number(action.amount));
      if (!(amount > a.bid)) fail("Your bid must be higher than the current bid.");
      requireMoney(p, amount);
      a.bid = amount;
      a.bidderId = p.id;
      a.endsAt = Math.max(a.endsAt, ctx.now + AUCTION_BID_MS);
      break;
    }
    case "build": {
      const p = requireCurrent(state, actorId);
      if (state.auction) fail("Wait for the auction to finish.");
      const tile = requireOwner(state, action.tile, p.id);
      if (tile.type !== "city") fail("You can only build on cities.");
      if (!ownsFullSet(state, tile.group, p.id)) fail("You must own every city of this country to build.");
      const idx = groupTileIndices(map, tile.group);
      if (idx.some((i) => state.props[i].mortgaged)) fail("Lift the mortgages in this set before building.");
      const prop = state.props[action.tile];
      if (prop.level >= 5) fail("This city already has a hotel.");
      if (state.settings.evenBuild) {
        const min = Math.min(...idx.map((i) => state.props[i].level));
        if (prop.level > min) fail("Build evenly: upgrade the other cities in this set first.");
      }
      requireMoney(p, tile.housePrice);
      pay(state, p, null, tile.housePrice);
      prop.level++;
      log(state, `${p.name} built ${prop.level === 5 ? "a hotel" : "a house"} on ${tile.name}.`);
      break;
    }
    case "sell-building": {
      const p = requireActive(state, actorId);
      const tile = requireOwner(state, action.tile, p.id);
      if (tile.type !== "city") fail("There are no buildings here.");
      const prop = state.props[action.tile];
      if (prop.level === 0) fail("There are no buildings here.");
      if (state.settings.evenBuild) {
        const max = Math.max(...groupTileIndices(map, tile.group).map((i) => state.props[i].level));
        if (prop.level < max) fail("Sell evenly: downgrade the other cities in this set first.");
      }
      const refund = Math.floor(tile.housePrice / 2);
      prop.level--;
      credit(state, p, refund);
      log(state, `${p.name} sold a building on ${tile.name} for $${refund}.`);
      break;
    }
    case "mortgage": {
      const p = requireActive(state, actorId);
      if (!state.settings.mortgage) fail("Mortgages are disabled in this room.");
      const tile = requireOwner(state, action.tile, p.id);
      const prop = state.props[action.tile];
      if (prop.mortgaged) fail("This property is already mortgaged.");
      if (tile.type === "city" && groupHasBuildings(state, tile.group)) fail("Sell the buildings in this set first.");
      prop.mortgaged = true;
      const value = Math.floor(tile.price / 2);
      credit(state, p, value);
      log(state, `${p.name} mortgaged ${tile.name} for $${value}.`);
      break;
    }
    case "unmortgage": {
      const p = requireActive(state, actorId);
      const tile = requireOwner(state, action.tile, p.id);
      const prop = state.props[action.tile];
      if (!prop.mortgaged) fail("This property is not mortgaged.");
      const cost = unmortgageCost(tile);
      requireMoney(p, cost);
      pay(state, p, null, cost);
      prop.mortgaged = false;
      log(state, `${p.name} lifted the mortgage on ${tile.name} for $${cost}.`);
      break;
    }
    case "sell-property": {
      const p = requireActive(state, actorId);
      const tile = requireOwner(state, action.tile, p.id);
      if (tile.type === "city" && groupHasBuildings(state, tile.group)) fail("Sell the buildings in this set first.");
      const prop = state.props[action.tile];
      const value = prop.mortgaged ? 0 : Math.floor(tile.price / 2);
      prop.ownerId = null;
      prop.mortgaged = false;
      prop.level = 0;
      credit(state, p, value);
      log(state, `${p.name} sold ${tile.name} to the bank for $${value}.`);
      break;
    }
    case "pay-jail": {
      const p = requireCurrent(state, actorId);
      if (p.jailTurns === 0) fail("You are not in jail.");
      if (state.turn.rolled) fail("You already rolled this turn.");
      const fine = map.jailFine;
      requireMoney(p, fine);
      payToBankWithPot(state, p, fine);
      p.jailTurns = 0;
      log(state, `${p.name} paid $${fine} to get out of jail.`, "jail");
      break;
    }
    case "use-pardon": {
      const p = requireCurrent(state, actorId);
      if (p.jailTurns === 0) fail("You are not in jail.");
      if (state.turn.rolled) fail("You already rolled this turn.");
      const deck = DECKS.find((d) => state.decks[d].pardonHolder === p.id);
      if (!deck) fail("You don't have a Free Pass card.");
      state.decks[deck].pardonHolder = null;
      p.jailTurns = 0;
      log(state, `${p.name} used a Free Pass to leave jail.`, "jail");
      break;
    }
    case "end-turn":
      requireCurrent(state, actorId);
      endTurn(state, ctx);
      break;
    case "bankrupt":
      bankrupt(state, requireActive(state, actorId), ctx);
      break;
    case "propose-trade": {
      const from = requireActive(state, actorId);
      const to = requireActive(state, action.toId);
      if (from.id === to.id) fail("You can't trade with yourself.");
      const give = cleanOffer(action.give);
      const take = cleanOffer(action.take);
      if (offerEmpty(give) && offerEmpty(take)) fail("The trade is empty.");
      const trade: Trade = {
        id: `t${state.seq++}`,
        fromId: from.id,
        toId: to.id,
        give,
        take,
        note: String(action.note ?? "").trim().slice(0, 140),
      };
      validateTrade(state, trade);
      if (action.replaces) {
        const old = state.trades.find((t) => t.id === action.replaces);
        if (old && (old.fromId === from.id || old.toId === from.id)) {
          state.trades = state.trades.filter((t) => t.id !== old.id);
        }
      }
      const pending = state.trades.filter((t) => t.fromId === from.id && t.toId === to.id).length;
      if (pending >= MAX_TRADES_PER_PAIR) fail(`You already have ${MAX_TRADES_PER_PAIR} pending offers to ${to.name}.`);
      state.trades.push(trade);
      log(state, `🤝 ${from.name} sent a trade offer to ${to.name}.`, "trade");
      break;
    }
    case "accept-trade": {
      const t = state.trades.find((x) => x.id === action.tradeId);
      if (!t) fail("This trade no longer exists.");
      if (t.toId !== actorId) fail("This offer isn't for you.");
      validateTrade(state, t);
      const from = getPlayer(state, t.fromId)!;
      const to = getPlayer(state, t.toId)!;
      transferOffer(state, from, to, t.give);
      transferOffer(state, to, from, t.take);
      state.trades = state.trades.filter((x) => x.id !== t.id);
      log(state, `🤝 ${to.name} accepted ${from.name}'s trade.`, "trade");
      break;
    }
    case "reject-trade": {
      const t = state.trades.find((x) => x.id === action.tradeId);
      if (!t) fail("This trade no longer exists.");
      if (t.toId !== actorId) fail("This offer isn't for you.");
      state.trades = state.trades.filter((x) => x.id !== t.id);
      log(state, `${getPlayer(state, t.toId)?.name} declined ${getPlayer(state, t.fromId)?.name}'s trade.`, "trade");
      break;
    }
    case "cancel-trade": {
      const t = state.trades.find((x) => x.id === action.tradeId);
      if (!t) fail("This trade no longer exists.");
      if (t.fromId !== actorId) fail("Only the sender can cancel an offer.");
      state.trades = state.trades.filter((x) => x.id !== t.id);
      break;
    }
    case "vote-kick": {
      const voter = requireActive(state, actorId);
      const target = currentPlayer(state)!;
      if (target.id === voter.id) fail("You can't vote to kick yourself.");
      if (target.connected && ctx.now - state.turn.startedAt < VOTEKICK_AFTER_MS)
        fail("You can vote to kick a player after they've been on their turn for 1 minute.");
      if (!state.turn.voteKick.includes(voter.id)) state.turn.voteKick.push(voter.id);
      const others = activePlayers(state).length - 1;
      const needed = Math.floor(others / 2) + 1;
      log(state, `${voter.name} voted to kick ${target.name} (${state.turn.voteKick.length}/${needed}).`, "system");
      if (state.turn.voteKick.length >= needed) bankrupt(state, target, ctx, "was kicked by vote");
      break;
    }
    default:
      fail("Unknown action.");
  }
  if (state.phase === "playing") pruneInvalidTrades(state);
}

// Exported for UI hints
export function canBuild(state: GameState, index: number, playerId: string): boolean {
  const tile = mapOf(state).tiles[index];
  if (tile?.type !== "city") return false;
  const prop = state.props[index];
  if (!prop || prop.ownerId !== playerId || prop.level >= 5) return false;
  if (!ownsFullSet(state, tile.group, playerId)) return false;
  const idx = groupTileIndices(mapOf(state), tile.group);
  if (idx.some((i) => state.props[i].mortgaged)) return false;
  if (state.settings.evenBuild) {
    const min = Math.min(...idx.map((i) => state.props[i].level));
    if (prop.level > min) return false;
  }
  return true;
}

export function canSellBuilding(state: GameState, index: number, playerId: string): boolean {
  const tile = mapOf(state).tiles[index];
  if (tile?.type !== "city") return false;
  const prop = state.props[index];
  if (!prop || prop.ownerId !== playerId || prop.level === 0) return false;
  if (state.settings.evenBuild) {
    const max = Math.max(...groupTileIndices(mapOf(state), tile.group).map((i) => state.props[i].level));
    if (prop.level < max) return false;
  }
  return true;
}

