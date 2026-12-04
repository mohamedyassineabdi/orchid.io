import { DurableObject } from "cloudflare:workers";
import { addPlayer, applyAction, createGame, GameError, getPlayer, nextDeadline, tick, type Ctx } from "../shared/engine";
import type { ClientMessage, GameState, ServerMessage } from "../shared/types";

export interface Env {
  ROOMS: DurableObjectNamespace<Room>;
  ASSETS: Fetcher;
}

const ROOM_ID_RE = /^[a-z0-9]{4,12}$/;
const ROOM_TTL_MS = 1000 * 60 * 60 * 24 * 2; // delete idle rooms after 2 days
const MAX_MESSAGE_BYTES = 8_000;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const match = url.pathname.match(/^\/api\/room\/([^/]+)\/ws$/);
    if (match) {
      const roomId = match[1].toLowerCase();
      if (!ROOM_ID_RE.test(roomId)) return new Response("Bad room id", { status: 400 });
      if (request.headers.get("Upgrade") !== "websocket") return new Response("Expected websocket", { status: 426 });
      const stub = env.ROOMS.get(env.ROOMS.idFromName(roomId));
      return stub.fetch(request);
    }
    if (url.pathname === "/api/health") return Response.json({ ok: true });
    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;

interface Attachment {
  playerId: string | null;
}

interface Stored {
  state: GameState;
  tokens: Record<string, string>; // secret token -> player id
}

function randomId(len = 10) {
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, (b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("");
}

export class Room extends DurableObject<Env> {
  private data: Stored | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.data = (await ctx.storage.get<Stored>("room")) ?? null;
    });
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"t":"ping"}', '{"t":"pong"}'));
  }

  private get room(): Stored {
    if (!this.data) this.data = { state: createGame(), tokens: {} };
    return this.data;
  }

  private ctxNow(): Ctx {
    return { now: Date.now(), rng: () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296 };
  }

  async fetch(): Promise<Response> {
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ playerId: null } satisfies Attachment);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    if (typeof raw !== "string" || raw.length > MAX_MESSAGE_BYTES) return;
    let msg: ClientMessage;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    const att = (ws.deserializeAttachment() as Attachment | null) ?? { playerId: null };
    const room = this.room;
    const ctx = this.ctxNow();

    try {
      switch (msg.t) {
        case "hello": {
          const token = String(msg.token ?? "").slice(0, 64);
          const playerId = token ? room.tokens[token] : undefined;
          if (playerId && getPlayer(room.state, playerId)) {
            att.playerId = playerId;
            ws.serializeAttachment(att);
            this.refreshConnectivity();
            await this.save();
            this.broadcast();
          } else {
            this.sendState(ws, null);
          }
          return;
        }
        case "join": {
          if (att.playerId && getPlayer(room.state, att.playerId)) throw new GameError("You already joined.");
          const token = String(msg.token ?? "").slice(0, 64);
          const id = randomId(8);
          addPlayer(room.state, id, msg.name, msg.color, msg.emoji);
          if (token.length >= 16) room.tokens[token] = id;
          att.playerId = id;
          ws.serializeAttachment(att);
          this.refreshConnectivity();
          await this.save();
          this.broadcast();
          return;
        }
        case "action": {
          if (!att.playerId) throw new GameError("Join the room first.");
          const draft: GameState = JSON.parse(JSON.stringify(room.state));
          applyAction(draft, att.playerId, msg.action, ctx);
          room.state = draft;
          this.cleanupRemovedPlayers();
          await this.save();
          this.broadcast();
          return;
        }
        case "ping":
          this.send(ws, { t: "pong", now: Date.now() });
          return;
      }
    } catch (e) {
      if (e instanceof GameError) this.send(ws, { t: "error", message: e.message });
      else {
        console.error(e);
        this.send(ws, { t: "error", message: "Something went wrong." });
      }
    }
  }

  async webSocketClose(ws: WebSocket) {
    try {
      ws.close();
    } catch {
      /* already closed */
    }
    await this.onDisconnect();
  }

  async webSocketError() {
    await this.onDisconnect();
  }

  private async onDisconnect() {
    if (this.refreshConnectivity()) {
      await this.save();
      this.broadcast();
    }
  }

  async alarm() {
    const room = this.room;
    const now = Date.now();
    const lastActive = (await this.ctx.storage.get<number>("lastActive")) ?? now;
    if (this.ctx.getWebSockets().length === 0 && now - lastActive > ROOM_TTL_MS) {
      await this.ctx.storage.deleteAll();
      this.data = null;
      return;
    }
    if (tick(room.state, this.ctxNow())) {
      await this.save();
      this.broadcast();
    } else {
      await this.scheduleAlarm();
    }
  }

  /** Players removed from the lobby lose their seat token, and their sockets become spectators. */
  private cleanupRemovedPlayers() {
    const room = this.room;
    const ids = new Set(room.state.players.map((p) => p.id));
    for (const [tok, id] of Object.entries(room.tokens)) if (!ids.has(id)) delete room.tokens[tok];
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as Attachment | null;
      if (att?.playerId && !ids.has(att.playerId)) ws.serializeAttachment({ playerId: null } satisfies Attachment);
    }
  }

  /** Update each player's `connected` flag from the open sockets. Returns true if anything changed. */
  private refreshConnectivity(): boolean {
    const online = new Set<string>();
    for (const ws of this.ctx.getWebSockets()) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      const att = ws.deserializeAttachment() as Attachment | null;
      if (att?.playerId) online.add(att.playerId);
    }
    let changed = false;
    const state = this.room.state;
    for (const p of state.players) {
      const c = online.has(p.id);
      if (p.connected !== c) {
        p.connected = c;
        changed = true;
      }
    }
    return changed;
  }

  private async save() {
    await this.ctx.storage.put({ room: this.room, lastActive: Date.now() });
    await this.scheduleAlarm();
  }

  private async scheduleAlarm() {
    const deadline = nextDeadline(this.room.state);
    const cleanup = Date.now() + ROOM_TTL_MS + 60_000;
    await this.ctx.storage.setAlarm(Math.min(deadline ?? cleanup, cleanup));
  }

  private send(ws: WebSocket, msg: ServerMessage) {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      /* socket gone */
    }
  }

  private sendState(ws: WebSocket, you: string | null) {
    this.send(ws, { t: "state", state: this.room.state, you, now: Date.now() });
  }

  private broadcast() {
    const state = this.room.state;
    const now = Date.now();
    const json = JSON.stringify(state);
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as Attachment | null;
      const you = att?.playerId ?? null;
      try {
        ws.send(`{"t":"state","you":${JSON.stringify(you)},"now":${now},"state":${json}}`);
      } catch {
        /* socket gone */
      }
    }
  }
}
