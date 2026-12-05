import { addPlayer, applyAction, createGame, GameError, getPlayer, nextDeadline, tick, type Ctx } from "../shared/engine.js";
import type { ApiRequest, GameState } from "../shared/types.js";
import type { PollResult, RoomStore } from "./store.js";

/** A player counts as offline when their browser hasn't polled for this long. */
export const ONLINE_MS = 9_000;
const ROOM_ID_RE = /^[a-z0-9]{4,12}$/;
const MAX_BODY_BYTES = 8_000;
const MAX_ATTEMPTS = 6;

interface Meta {
  deadline: number | null;
  online: string[];
}

export interface ServiceOptions {
  now?: () => number;
  rng?: () => number;
}

function randomId(len = 10) {
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, (b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("");
}

const cryptoRng = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;

function json(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function errorResponse(message: string, status: number, now: number): Response {
  return json(JSON.stringify({ you: null, now, v: 0, error: message }), status);
}

/**
 * Handles one browser request. Timers (turn clock, auctions) have no background process here:
 * whichever request arrives first after a deadline applies it, and browsers poll about once a second.
 */
export async function handleRoomRequest(request: Request, store: RoomStore, opts: ServiceOptions = {}): Promise<Response> {
  const clock = opts.now ?? Date.now;
  const rng = opts.rng ?? cryptoRng;
  if (request.method !== "POST") return errorResponse("Use POST.", 405, clock());

  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return errorResponse("Message too long.", 413, clock());
  let req: ApiRequest;
  try {
    req = JSON.parse(raw);
  } catch {
    return errorResponse("Bad request.", 400, clock());
  }
  const room = String(req?.room ?? "").toLowerCase();
  if (!ROOM_ID_RE.test(room)) return errorResponse("Bad room id.", 400, clock());
  const token = String(req.token ?? "").slice(0, 64);
  if (req.op !== "poll" && req.op !== "join" && req.op !== "action") return errorResponse("Bad request.", 400, clock());

  let forceFull = req.op !== "poll";
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const now = clock();
    const knownV = forceFull ? "" : String(req.op === "poll" ? (Number(req.v) || 0) : "");
    const r = await store.poll(room, token, now, knownV);
    const meta: Meta = r.meta ? JSON.parse(r.meta) : { deadline: null, online: [] };
    const online = new Set(Object.keys(r.seen).filter((id) => now - r.seen[id] < ONLINE_MS));
    const presenceChanged = online.size !== meta.online.length || meta.online.some((id) => !online.has(id));
    const timerDue = meta.deadline !== null && now >= meta.deadline;

    if (req.op === "poll" && !presenceChanged && !timerDue) return pollReply(r, now);
    if (r.v !== null && r.state === null) {
      // Something must change but this poll skipped the state: read it in full.
      forceFull = true;
      continue;
    }

    const state: GameState = r.state ? JSON.parse(r.state) : createGame();
    const before = r.state ?? "";
    const ctx: Ctx = { now, rng };
    let you = r.you && getPlayer(state, r.you) ? r.you : null;
    let join: { token: string; pid: string; now: number } | undefined;

    try {
      for (const p of state.players) p.connected = online.has(p.id);
      for (let i = 0; i < 12; i++) {
        const d = nextDeadline(state);
        if (d === null || now < d || !tick(state, ctx)) break;
      }
      if (req.op === "join") {
        if (you) throw new GameError("You already joined.");
        if (token.length < 16) throw new GameError("Your browser has no seat key. Reload the page.");
        const id = randomId(8);
        addPlayer(state, id, req.name, req.color, req.emoji);
        join = { token, pid: id, now };
        you = id;
      } else if (req.op === "action") {
        if (!you) throw new GameError("Join the room first.");
        applyAction(state, you, req.action, ctx);
      }
    } catch (e) {
      if (e instanceof GameError) return errorResponse(e.message, 400, now);
      throw e;
    }

    const ids = new Set(state.players.map((p) => p.id));
    const prevIds: string[] = r.state ? (JSON.parse(r.state) as GameState).players.map((p) => p.id) : [];
    const removed = prevIds.filter((id) => !ids.has(id));
    if (you && !ids.has(you)) you = null;

    const newMeta: Meta = { deadline: nextDeadline(state), online: state.players.filter((p) => p.connected).map((p) => p.id) };
    const stateJson = JSON.stringify(state);
    const metaJson = JSON.stringify(newMeta);
    if (stateJson === before && metaJson === r.meta && !join) return pollReply({ ...r, you, state: r.state }, now, true);

    const newV = String((Number(r.v) || 0) + 1);
    const ok = await store.save(room, { expectedV: r.v ?? "", newV, meta: metaJson, state: stateJson, join, removed });
    if (ok) return json(`{"you":${JSON.stringify(you)},"now":${now},"v":${newV},"state":${stateJson}}`);
    forceFull = true; // someone else changed the room first: read again and redo
  }
  return errorResponse("The room is busy. Try again.", 503, clock());
}

function pollReply(r: PollResult, now: number, withState = false): Response {
  const v = Number(r.v) || 0;
  // A room nobody has joined yet: show an empty lobby without storing anything.
  const state = r.v === null ? JSON.stringify(createGame()) : r.state;
  const you = JSON.stringify(r.you);
  if (state && (withState || r.state !== null || r.v === null)) return json(`{"you":${you},"now":${now},"v":${v},"state":${state}}`);
  return json(`{"you":${you},"now":${now},"v":${v}}`);
}
