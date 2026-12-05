/**
 * Where rooms are kept between requests. Each room has:
 *   v      version number, +1 on every change (used for compare-and-set)
 *   meta   small JSON: next timer deadline and who is marked online
 *   state  the game state JSON
 *   tokens hash: secret browser token -> player id
 *   seen   hash: player id -> last time (ms) that player's browser polled
 *
 * Every call is one round trip (one Lua script on Redis), so a poll costs one command.
 */
export interface PollResult {
  /** player id of the token, if it holds a seat */
  you: string | null;
  v: string | null;
  meta: string | null;
  seen: Record<string, number>;
  /** only when the stored version differs from the one asked about */
  state: string | null;
}

export interface SaveArgs {
  /** the version that was read; "" when the room did not exist yet */
  expectedV: string;
  newV: string;
  meta: string;
  state: string;
  /** a new seat: the token now maps to this player, who is seen at `now` */
  join?: { token: string; pid: string; now: number };
  /** players who left: their tokens and presence are dropped */
  removed: string[];
}

export interface RoomStore {
  /** Marks the token's player as seen at `now`, and reads the room. */
  poll(room: string, token: string, now: number, knownV: string): Promise<PollResult>;
  /** Writes the room only if its version is still `expectedV`. Returns false if someone else wrote first. */
  save(room: string, args: SaveArgs): Promise<boolean>;
}

/** Rooms nobody touches for this long disappear. */
export const ROOM_TTL_S = 60 * 60 * 24 * 2;

export function pairsToRecord(flat: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!Array.isArray(flat)) return out;
  for (let i = 0; i + 1 < flat.length; i += 2) out[String(flat[i])] = Number(flat[i + 1]);
  return out;
}

/** In-memory store for local development and tests. Same behavior as the Redis scripts. */
export function memoryStore(): RoomStore {
  interface Rec {
    v: string | null;
    meta: string | null;
    state: string | null;
    tokens: Map<string, string>;
    seen: Map<string, number>;
  }
  const rooms = new Map<string, Rec>();
  const get = (room: string): Rec => {
    let r = rooms.get(room);
    if (!r) rooms.set(room, (r = { v: null, meta: null, state: null, tokens: new Map(), seen: new Map() }));
    return r;
  };
  return {
    async poll(room, token, now, knownV) {
      const r = get(room);
      const you = (token && r.tokens.get(token)) || null;
      if (you) r.seen.set(you, now);
      return {
        you,
        v: r.v,
        meta: r.meta,
        seen: Object.fromEntries(r.seen),
        state: r.v !== null && r.v !== knownV ? r.state : null,
      };
    },
    async save(room, a) {
      const r = get(room);
      if ((r.v ?? "") !== a.expectedV) return false;
      r.v = a.newV;
      r.meta = a.meta;
      r.state = a.state;
      if (a.join) {
        r.tokens.set(a.join.token, a.join.pid);
        r.seen.set(a.join.pid, a.join.now);
      }
      if (a.removed.length) {
        const gone = new Set(a.removed);
        for (const id of gone) r.seen.delete(id);
        for (const [tok, id] of r.tokens) if (gone.has(id)) r.tokens.delete(tok);
      }
      return true;
    },
  };
}
