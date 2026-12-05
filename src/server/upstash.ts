import { Redis } from "@upstash/redis";
import { pairsToRecord, ROOM_TTL_S, type RoomStore } from "./store.js";

// KEYS: v, meta, state, tokens, seen   ARGV: token, now, knownV, ttl
const POLL = `
local pid = false
if ARGV[1] ~= '' then pid = redis.call('HGET', KEYS[4], ARGV[1]) end
if pid then
  redis.call('HSET', KEYS[5], pid, ARGV[2])
  redis.call('EXPIRE', KEYS[5], ARGV[4])
end
local v = redis.call('GET', KEYS[1])
local s = false
if v and v ~= ARGV[3] then s = redis.call('GET', KEYS[3]) end
return {pid, v, redis.call('GET', KEYS[2]), redis.call('HGETALL', KEYS[5]), s}
`;

// KEYS: v, meta, state, tokens, seen
// ARGV: expectedV, newV, meta, state, ttl, joinToken, joinPid, joinNow, removedIdsCsv
const SAVE = `
local cur = redis.call('GET', KEYS[1])
if (cur or '') ~= ARGV[1] then return 0 end
redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[5])
redis.call('SET', KEYS[2], ARGV[3], 'EX', ARGV[5])
redis.call('SET', KEYS[3], ARGV[4], 'EX', ARGV[5])
if ARGV[6] ~= '' then
  redis.call('HSET', KEYS[4], ARGV[6], ARGV[7])
  redis.call('HSET', KEYS[5], ARGV[7], ARGV[8])
end
if ARGV[9] ~= '' then
  local gone = {}
  for id in string.gmatch(ARGV[9], '[^,]+') do
    gone[id] = true
    redis.call('HDEL', KEYS[5], id)
  end
  local toks = redis.call('HGETALL', KEYS[4])
  for i = 1, #toks, 2 do
    if gone[toks[i + 1]] then redis.call('HDEL', KEYS[4], toks[i]) end
  end
end
redis.call('EXPIRE', KEYS[4], ARGV[5])
redis.call('EXPIRE', KEYS[5], ARGV[5])
return 1
`;

/** Reads the connection the Vercel Marketplace (Upstash) integration adds to the project. */
export function upstashEnv(): { url: string; token: string } | null {
  const env = process.env;
  const url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL;
  const token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url, token } : null;
}

export function upstashStore(conn: { url: string; token: string }): RoomStore {
  const redis = new Redis({ url: conn.url, token: conn.token, automaticDeserialization: false });
  const poll = redis.createScript<unknown[]>(POLL);
  const save = redis.createScript<number>(SAVE);
  // The {room} hash tag keeps a room's keys together, as Lua scripts require.
  const keys = (room: string) => ["v", "meta", "state", "tokens", "seen"].map((k) => `orchid:{${room}}:${k}`);
  const str = (x: unknown) => (x === null || x === undefined || x === false ? null : String(x));

  return {
    async poll(room, token, now, knownV) {
      const r = await poll.exec(keys(room), [token, String(now), knownV, String(ROOM_TTL_S)]);
      return { you: str(r[0]), v: str(r[1]), meta: str(r[2]), seen: pairsToRecord(r[3]), state: str(r[4]) };
    },
    async save(room, a) {
      const ok = await save.exec(keys(room), [
        a.expectedV,
        a.newV,
        a.meta,
        a.state,
        String(ROOM_TTL_S),
        a.join?.token ?? "",
        a.join?.pid ?? "",
        String(a.join?.now ?? 0),
        a.removed.join(","),
      ]);
      return Number(ok) === 1;
    },
  };
}
