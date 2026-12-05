import { describe, expect, it } from "vitest";
import { handleRoomRequest, ONLINE_MS } from "../src/server/room";
import { memoryStore, type RoomStore } from "../src/server/store";
import type { Action, ApiResponse } from "../src/shared/types";

const TOK_A = "a".repeat(32);
const TOK_B = "b".repeat(32);

function setup() {
  let now = 1_000_000;
  const store = memoryStore();
  const call = async (body: object, s: RoomStore = store): Promise<{ status: number; data: ApiResponse }> => {
    const res = await handleRoomRequest(
      new Request("http://x/api/room", { method: "POST", body: JSON.stringify({ room: "test1", ...body }) }),
      s,
      { now: () => now, rng: Math.random },
    );
    return { status: res.status, data: (await res.json()) as ApiResponse };
  };
  return { store, call, advance: (ms: number) => (now += ms) };
}

const join = (token: string, name: string) => ({ op: "join", token, name, color: "#ff0000", emoji: "🙂" });
const act = (token: string, action: Action) => ({ op: "action", token, action });

describe("room server", () => {
  it("shows an empty lobby for a new room without storing it", async () => {
    const { call } = setup();
    const { data } = await call({ op: "poll", token: TOK_A, v: -1 });
    expect(data.v).toBe(0);
    expect(data.state?.phase).toBe("lobby");
    expect(data.you).toBeNull();
  });

  it("lets players join, only sends state when it changed, and plays a turn", async () => {
    const { call } = setup();
    const a = await call(join(TOK_A, "Ana"));
    expect(a.status).toBe(200);
    expect(a.data.you).toBeTruthy();
    expect(a.data.state?.hostId).toBe(a.data.you);

    const b = await call(join(TOK_B, "Ben"));
    expect(b.data.state?.players.map((p) => p.name)).toEqual(["Ana", "Ben"]);

    const again = await call(join(TOK_B, "Ben"));
    expect(again.status).toBe(400);
    expect(again.data.error).toMatch(/already joined/);

    // Same version: no state in the reply. Older version: full state.
    const same = await call({ op: "poll", token: TOK_A, v: b.data.v });
    expect(same.data.state).toBeUndefined();
    expect(same.data.you).toBe(a.data.you);
    const old = await call({ op: "poll", token: TOK_A, v: a.data.v });
    expect(old.data.state?.players).toHaveLength(2);

    const started = await call(act(TOK_A, { type: "start" }));
    expect(started.status).toBe(200);
    expect(started.data.state?.phase).toBe("playing");
    const first = started.data.state!.players[started.data.state!.current].id;
    const firstTok = first === a.data.you ? TOK_A : TOK_B;
    const rolled = await call(act(firstTok, { type: "roll" }));
    expect(rolled.status).toBe(200);
    expect(rolled.data.state?.turn.rolled || rolled.data.state?.turn.dice).toBeTruthy();
  });

  it("marks players offline when they stop polling, and online again when they come back", async () => {
    const { call, advance } = setup();
    await call(join(TOK_A, "Ana"));
    const b = await call(join(TOK_B, "Ben"));
    advance(ONLINE_MS + 1000);
    const p = await call({ op: "poll", token: TOK_A, v: b.data.v });
    const ben = p.data.state?.players.find((x) => x.name === "Ben");
    expect(ben?.connected).toBe(false);
    expect(p.data.state?.players.find((x) => x.name === "Ana")?.connected).toBe(true);
    const back = await call({ op: "poll", token: TOK_B, v: p.data.v });
    expect(back.data.state?.players.every((x) => x.connected)).toBe(true);
  });

  it("runs the turn timer when a deadline passes", async () => {
    const { call, advance } = setup();
    await call(join(TOK_A, "Ana"));
    await call(join(TOK_B, "Ben"));
    await call(act(TOK_A, { type: "update-settings", settings: { turnTime: 60 } }));
    const started = await call(act(TOK_A, { type: "start" }));
    const deadline = started.data.state!.turn.deadline;
    expect(deadline).not.toBeNull();
    advance(deadline! - 1_000_000 + 10);
    // Both keep polling so nobody goes offline; the poll applies the timeout.
    await call({ op: "poll", token: TOK_B, v: started.data.v });
    const p = await call({ op: "poll", token: TOK_A, v: started.data.v });
    expect(p.data.v).toBeGreaterThan(started.data.v);
    expect(p.data.state?.log.some((l) => l.text.includes("ran out of time"))).toBe(true);
  });

  it("retries when another request wrote first", async () => {
    const { store, call } = setup();
    let collide = true;
    const racy: RoomStore = {
      poll: store.poll,
      async save(room, args) {
        if (collide) {
          collide = false;
          // Someone else joins between our read and our write.
          await call(join(TOK_B, "Ben"));
        }
        return store.save(room, args);
      },
    };
    const a = await call(join(TOK_A, "Ana"), racy);
    expect(a.status).toBe(200);
    expect(a.data.state?.players.map((p) => p.name).sort()).toEqual(["Ana", "Ben"]);
  });

  it("rejects bad input", async () => {
    const { call } = setup();
    expect((await call({ op: "action", token: TOK_A, action: { type: "roll" } })).status).toBe(400);
    expect((await call({ op: "nope", token: TOK_A })).status).toBe(400);
    const bad = await handleRoomRequest(new Request("http://x", { method: "POST", body: '{"room":"NO!"}' }), memoryStore());
    expect(bad.status).toBe(400);
  });
});
