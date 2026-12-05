// Used only by `npm run dev`: serves /api/room from memory, so no account is needed locally.
import { handleRoomRequest } from "./room.js";
import { memoryStore, type RoomStore } from "./store.js";

const g = globalThis as { __orchidStore?: RoomStore };
const store = (g.__orchidStore ??= memoryStore());

export function handle(request: Request): Promise<Response> {
  return handleRoomRequest(request, store);
}
