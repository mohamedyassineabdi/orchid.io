import { useCallback, useEffect, useRef, useState } from "react";
import type { Action, ApiRequest, ApiResponse, GameState } from "../shared/types";

export type ConnStatus = "connecting" | "open" | "reconnecting";

const TOKEN_KEY = "orchid:token";

export function getToken(): string {
  let t = localStorage.getItem(TOKEN_KEY);
  if (!t || t.length < 16) {
    const bytes = crypto.getRandomValues(new Uint8Array(18));
    t = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    localStorage.setItem(TOKEN_KEY, t);
  }
  return t;
}

export interface RoomConnection {
  state: GameState | null;
  you: string | null;
  status: ConnStatus;
  /** server time minus local time, in ms */
  clockOffset: number;
  send: (action: Action) => void;
  join: (name: string, color: string, emoji: string) => void;
  errors: { id: number; text: string }[];
}

let errorSeq = 1;

/** How often the browser asks the server for news. */
const POLL_MS = 1000;
const HIDDEN_POLL_MS = 4000;

class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function callApi(body: ApiRequest): Promise<ApiResponse> {
  let res: Response;
  try {
    res = await fetch("/api/room", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });
  } catch {
    throw new ApiError("Can't reach the server.", 0);
  }
  let data: ApiResponse | null = null;
  try {
    data = await res.json();
  } catch {
    /* not JSON */
  }
  if (!res.ok || !data) throw new ApiError(data?.error ?? "Something went wrong.", res.status);
  return data;
}

export function useRoom(roomId: string): RoomConnection {
  const [state, setState] = useState<GameState | null>(null);
  const [you, setYou] = useState<string | null>(null);
  const [status, setStatus] = useState<ConnStatus>("connecting");
  const [clockOffset, setClockOffset] = useState(0);
  const [errors, setErrors] = useState<{ id: number; text: string }[]>([]);
  // Version of the state on screen, and the request that delivered it.
  const version = useRef({ v: -1, req: 0 });
  const reqSeq = useRef(0);
  const pollNow = useRef<() => void>(() => {});

  const pushError = useCallback((text: string) => {
    const id = errorSeq++;
    setErrors((e) => [...e.slice(-3), { id, text }]);
    setTimeout(() => setErrors((e) => e.filter((x) => x.id !== id)), 4000);
  }, []);

  /** Sends one request and shows its answer, unless a newer state is already on screen. */
  const request = useCallback(
    async (body: ApiRequest) => {
      const req = ++reqSeq.current;
      const sentAt = Date.now();
      const res = await callApi(body);
      setClockOffset(res.now - (sentAt + Date.now()) / 2);
      setYou(res.you);
      const cur = version.current;
      // A lower version only wins if this request started after the current state arrived (room was reset).
      if (res.state && (res.v > cur.v || (res.v < cur.v && req > cur.req))) {
        version.current = { v: res.v, req };
        setState(res.state);
      }
      return res;
    },
    [],
  );

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let inFlight = false;
    let failures = 0;
    version.current = { v: -1, req: 0 };

    const schedule = (ms: number) => {
      clearTimeout(timer);
      if (!stopped) timer = setTimeout(poll, ms);
    };

    const poll = async () => {
      if (stopped || inFlight) return;
      inFlight = true;
      try {
        await request({ op: "poll", room: roomId, token: getToken(), v: version.current.v });
        failures = 0;
        setStatus("open");
      } catch (e) {
        failures++;
        setStatus((s) => (s === "connecting" ? "connecting" : "reconnecting"));
        if (failures === 1 || failures % 10 === 0) pushError(e instanceof Error ? e.message : "Connection problem.");
      } finally {
        inFlight = false;
      }
      const base = document.visibilityState === "visible" ? POLL_MS : HIDDEN_POLL_MS;
      schedule(failures ? Math.min(5000, base * (failures + 1)) : base);
    };
    pollNow.current = () => {
      if (!inFlight) schedule(0);
    };

    poll();
    const onVisible = () => {
      if (document.visibilityState === "visible") pollNow.current();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [roomId, request, pushError]);

  const post = useCallback(
    (body: ApiRequest) => {
      request(body).catch((e) => pushError(e instanceof Error ? e.message : "Something went wrong."));
    },
    [request, pushError],
  );

  const send = useCallback((action: Action) => post({ op: "action", room: roomId, token: getToken(), action }), [post, roomId]);
  const join = useCallback(
    (name: string, color: string, emoji: string) => post({ op: "join", room: roomId, token: getToken(), name, color, emoji }),
    [post, roomId],
  );

  return { state, you, status, clockOffset, send, join, errors };
}

/** Re-render every `ms` milliseconds (for countdowns). */
export function useNow(ms = 250, enabled = true): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms, enabled]);
  return now;
}
