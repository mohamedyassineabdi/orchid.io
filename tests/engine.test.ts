import { describe, expect, it } from "vitest";
import { addPlayer, applyAction, createGame, GameError, mapOf, rentFor, tick, type Ctx } from "../src/shared/engine";
import { MAP_LIST, rentsFor } from "../src/shared/maps";
import type { Action, GameState } from "../src/shared/types";

const GAMES = Number(process.env.GAMES ?? 18);

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function setup(n: number, mapId = "world", seed = 1) {
  const state = createGame();
  const ctx: Ctx = { now: 1_000_000, rng: seeded(seed) };
  for (let i = 0; i < n; i++) addPlayer(state, `p${i}`, `Player ${i}`, "#ff0000", "🙂");
  applyAction(state, "p0", { type: "update-settings", settings: { mapId } }, ctx);
  applyAction(state, "p0", { type: "start" }, ctx);
  return { state, ctx };
}

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(`Invariant failed: ${msg}`);
}

function checkInvariants(state: GameState) {
  const map = mapOf(state);
  for (const p of state.players) {
    const owed = Object.values(p.creditors).reduce((a, b) => a + b, 0);
    assert(owed <= Math.max(0, -p.money) + 1e-9, `debts of ${p.id}: owed ${owed}, money ${p.money}`);
    if (p.bankrupt) assert(p.money === 0, "bankrupt money");
    assert(p.position >= 0 && p.position < map.tiles.length, "position");
    assert(Number.isFinite(p.money), "money finite");
  }
  for (const [k, prop] of Object.entries(state.props)) {
    assert(prop.level >= 0 && prop.level <= 5, `level of ${k}`);
    if (prop.ownerId) {
      const owner = state.players.find((p) => p.id === prop.ownerId);
      assert(owner && !owner.bankrupt, `owner of ${k}`);
    } else {
      assert(prop.level === 0 && !prop.mortgaged, `unowned ${k} clean`);
    }
  }
}

/** Random but mostly sensible play. */
function randomAction(state: GameState, rng: () => number): [string, Action] {
  const cur = state.players[state.current];
  const others = state.players.filter((p) => !p.bankrupt && p.id !== cur.id);
  const owned = Object.entries(state.props)
    .filter(([, v]) => v.ownerId === cur.id)
    .map(([k]) => Number(k));
  if (state.auction) {
    const bidder = state.players.filter((p) => !p.bankrupt)[Math.floor(rng() * state.players.length) % state.players.filter((p) => !p.bankrupt).length];
    if (rng() < 0.5) return [bidder.id, { type: "bid", amount: state.auction.bid + 10 }];
    return ["__tick__", { type: "roll" }];
  }
  if (cur.money < 0) {
    const r = rng();
    if (owned.length && r < 0.6) {
      const t = owned[Math.floor(rng() * owned.length)];
      const kinds: Action["type"][] = ["sell-building", "mortgage", "sell-property"];
      return [cur.id, { type: kinds[Math.floor(rng() * 3)], tile: t } as Action];
    }
    return [cur.id, { type: "bankrupt" }];
  }
  if (state.turn.pendingBuy !== null) return [cur.id, { type: rng() < 0.7 ? "buy" : "pass" }];
  const r = rng();
  if (r < 0.15 && owned.length) return [cur.id, { type: "build", tile: owned[Math.floor(rng() * owned.length)] }];
  if (r < 0.18 && cur.jailTurns > 0) return [cur.id, { type: "pay-jail" }];
  if (r < 0.2 && others.length && owned.length) {
    const to = others[Math.floor(rng() * others.length)];
    return [cur.id, { type: "propose-trade", toId: to.id, give: { money: 0, tiles: [owned[0]], pardons: [] }, take: { money: 50, tiles: [], pardons: [] } }];
  }
  if (r < 0.25 && state.trades.length) {
    const t = state.trades[0];
    return [t.toId, { type: rng() < 0.5 ? "accept-trade" : "reject-trade", tradeId: t.id }];
  }
  if (r < 0.27 && owned.length) return [cur.id, { type: "mortgage", tile: owned[0] }];
  if (r < 0.29 && owned.length) return [cur.id, { type: "unmortgage", tile: owned[0] }];
  return [cur.id, { type: state.turn.rolled ? "end-turn" : "roll" }];
}

describe("maps", () => {
  it("have valid structure", () => {
    for (const m of MAP_LIST) {
      expect(m.tiles.length % 4).toBe(0);
      const side = m.tiles.length / 4;
      expect(m.tiles[0].type).toBe("start");
      expect(m.tiles[side].type).toBe("jail");
      expect(m.tiles[side * 2].type).toBe("holiday");
      expect(m.tiles[side * 3].type).toBe("go-to-jail");
      for (const deck of Object.values(m.decks)) {
        for (const c of deck) {
          if (c.effect.type === "move-to") expect(c.effect.index).toBeLessThan(m.tiles.length);
          if (c.effect.type === "move-to-next") expect(m.tiles.some((t) => t.type === (c.effect as { kind: string }).kind)).toBe(true);
        }
      }
      for (const t of m.tiles) if (t.type === "city") expect(m.groups.some((g) => g.id === t.group)).toBe(true);
    }
  });
  it("rent tables increase", () => {
    for (const price of [60, 200, 400]) {
      const r = rentsFor(price);
      for (let i = 1; i < r.length; i++) expect(r[i]).toBeGreaterThan(r[i - 1]);
    }
  });
});

describe("engine", () => {
  it("random games never crash and keep invariants", () => {
    let finished = 0;
    for (let g = 0; g < GAMES; g++) {
      const mapId = MAP_LIST[g % MAP_LIST.length].id;
      const { state, ctx } = setup(2 + (g % 5), mapId, g + 7);
      const rng = seeded(g * 31 + 1);
      const gStart = performance.now();
      for (let step = 0; step < 3000 && state.phase === "playing"; step++) {
        const [actor, action] = randomAction(state, rng);
        ctx.now += 1500;
        if (actor === "__tick__") {
          ctx.now += 12_000;
          tick(state, ctx);
          continue;
        }
        const draft: GameState = JSON.parse(JSON.stringify(state));
        const t0 = performance.now();
        try {
          applyAction(draft, actor, action, ctx);
          const dt = performance.now() - t0;
          if (dt > 50) throw new Error(`slow action ${JSON.stringify(action)} took ${dt}ms at step ${step}`);
          Object.assign(state, draft);
        } catch (e) {
          if (!(e instanceof GameError)) throw e;
        }
        const t1 = performance.now();
        checkInvariants(state);
        const dt1 = performance.now() - t1;
        if (dt1 > 50) throw new Error(`slow invariants ${dt1}ms`);
      }
      if (state.phase === "ended") finished++;
      if (process.env.PROFILE) console.error(`game ${g} map ${mapId} players ${state.players.length} phase ${state.phase} turns ${state.turnCount} ms ${(performance.now() - gStart).toFixed(0)} size ${JSON.stringify(state).length}`);
    }
    expect(finished).toBeGreaterThan(GAMES / 6);
  }, 120_000);

  it("doubles give another roll and three doubles send to jail", () => {
    const { state, ctx } = setup(2);
    ctx.rng = () => 0; // always rolls 1+1
    const first = state.players[state.current];
    applyAction(state, first.id, { type: "roll" }, ctx);
    expect(state.turn.rolled).toBe(false);
    if (state.turn.pendingBuy !== null) applyAction(state, first.id, { type: "buy" }, ctx);
    applyAction(state, first.id, { type: "roll" }, ctx);
    if (state.turn.pendingBuy !== null) applyAction(state, first.id, { type: "buy" }, ctx);
    applyAction(state, first.id, { type: "roll" }, ctx);
    expect(first.jailTurns).toBe(3);
    expect(state.turn.rolled).toBe(true);
  });

  it("charges double rent for a full set and debt goes to the creditor", () => {
    const { state, ctx } = setup(2, "world");
    const [a, b] = state.players;
    state.props[37].ownerId = a.id;
    state.props[39].ownerId = a.id;
    state.props[6].ownerId = b.id;
    const rent = rentsFor(400)[0] * 2;
    expect(rentFor(state, 39)).toBe(rent);
    state.current = state.players.indexOf(b);
    b.position = 35;
    b.money = 10;
    const seq = [0.0, 0.4]; // dice 1 + 3
    let i = 0;
    ctx.rng = () => seq[i++];
    applyAction(state, b.id, { type: "roll" }, ctx);
    expect(b.position).toBe(39);
    expect(a.money).toBe(1500 + 10);
    expect(b.money).toBe(10 - rent);
    expect(b.creditors[a.id]).toBe(rent - 10);
    expect(() => applyAction(state, b.id, { type: "end-turn" }, ctx)).toThrow(GameError);
    applyAction(state, b.id, { type: "sell-property", tile: 6 }, ctx);
    expect(a.money).toBe(1500 + 10 + 50);
    expect(b.creditors[a.id]).toBe(rent - 60);
    applyAction(state, b.id, { type: "bankrupt" }, ctx);
    expect(state.phase).toBe("ended");
    expect(state.winnerId).toBe(a.id);
  });

  it("auction sells to the highest bidder", () => {
    const { state, ctx } = setup(3);
    const cur = state.players[state.current];
    state.turn.pendingBuy = 1;
    applyAction(state, cur.id, { type: "pass" }, ctx);
    expect(state.auction).not.toBeNull();
    const other = state.players.find((p) => p.id !== cur.id)!;
    applyAction(state, other.id, { type: "bid", amount: 40 }, ctx);
    ctx.now += 20_000;
    tick(state, ctx);
    expect(state.props[1].ownerId).toBe(other.id);
    expect(other.money).toBe(1500 - 40);
  });

  it("turn timer auto-plays", () => {
    const state = createGame();
    const ctx: Ctx = { now: 0, rng: seeded(3) };
    addPlayer(state, "a", "A", "#ff0000", "🙂");
    addPlayer(state, "b", "B", "#00ff00", "😎");
    applyAction(state, "a", { type: "update-settings", settings: { turnTime: 60, randomOrder: false, auction: false } }, ctx);
    applyAction(state, "a", { type: "start" }, ctx);
    expect(state.turn.deadline).toBe(60_000);
    ctx.now = 61_000;
    tick(state, ctx);
    expect(state.players[state.current].id).not.toBe("a"); // a's turn ended (unless doubles - seed chosen to avoid)
  });
});
