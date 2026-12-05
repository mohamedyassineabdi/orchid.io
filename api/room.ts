import { handleRoomRequest } from "../src/server/room.js";
import { upstashEnv, upstashStore } from "../src/server/upstash.js";
import type { RoomStore } from "../src/server/store.js";

let store: RoomStore | null = null;

function noStorage(): Response {
  return Response.json(
    {
      you: null,
      now: Date.now(),
      v: 0,
      error: "Game storage isn't set up yet. In Vercel, add Upstash Redis to this project (Storage tab) and redeploy.",
    },
    { status: 503 },
  );
}

/** POST /api/room: every browser action and poll. */
export async function POST(request: Request): Promise<Response> {
  const conn = upstashEnv();
  if (!conn) return noStorage();
  store ??= upstashStore(conn);
  try {
    return await handleRoomRequest(request, store);
  } catch (e) {
    console.error(e);
    return Response.json({ you: null, now: Date.now(), v: 0, error: "Something went wrong." }, { status: 500 });
  }
}

/** GET /api/room: quick check that the server and its storage are ready. */
export function GET(): Response {
  return Response.json({ ok: true, storage: upstashEnv() ? "upstash" : "missing" });
}
