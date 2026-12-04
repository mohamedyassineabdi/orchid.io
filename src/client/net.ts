import { useCallback, useEffect, useRef, useState } from "react";
import type { Action, GameState, ServerMessage } from "../shared/types";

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

/**
 * Where the game rooms live. By default the same site that serves the page (Cloudflare).
 * When the website is hosted elsewhere (e.g. Vercel), set VITE_GAME_SERVER at build time
 * to the room server's address, e.g. "https://orchid-io.example.workers.dev".
 */
function serverBase(): string {
  const configured = (import.meta.env.VITE_GAME_SERVER as string | undefined)?.trim();
  if (configured) return configured.replace(/^http/, "ws").replace(/\/+$/, "");
  const proto = location.protocol === "https:" ? "wss" : "ws";
  return `${proto}://${location.host}`;
}

export function useRoom(roomId: string): RoomConnection {
  const [state, setState] = useState<GameState | null>(null);
  const [you, setYou] = useState<string | null>(null);
  const [status, setStatus] = useState<ConnStatus>("connecting");
  const [clockOffset, setClockOffset] = useState(0);
  const [errors, setErrors] = useState<{ id: number; text: string }[]>([]);
  const wsRef = useRef<WebSocket | null>(null);

  const pushError = useCallback((text: string) => {
    const id = errorSeq++;
    setErrors((e) => [...e.slice(-3), { id, text }]);
    setTimeout(() => setErrors((e) => e.filter((x) => x.id !== id)), 4000);
  }, []);

  useEffect(() => {
    let closed = false;
    let retry = 0;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let pingTimer: ReturnType<typeof setInterval> | undefined;

    const connect = () => {
      if (closed) return;
      const ws = new WebSocket(`${serverBase()}/api/room/${roomId}/ws`);
      wsRef.current = ws;
      ws.onopen = () => {
        retry = 0;
        setStatus("open");
        ws.send(JSON.stringify({ t: "hello", token: getToken() }));
        clearInterval(pingTimer);
        pingTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) ws.send('{"t":"ping"}');
        }, 25_000);
      };
      ws.onmessage = (ev) => {
        let msg: ServerMessage;
        try {
          msg = JSON.parse(ev.data);
        } catch {
          return;
        }
        if (msg.t === "state") {
          setState(msg.state);
          setYou(msg.you);
          setClockOffset(msg.now - Date.now());
        } else if (msg.t === "error") {
          pushError(msg.message);
        }
      };
      ws.onclose = () => {
        clearInterval(pingTimer);
        if (closed) return;
        setStatus("reconnecting");
        retry++;
        retryTimer = setTimeout(connect, Math.min(5000, 400 * retry));
      };
      ws.onerror = () => ws.close();
    };

    connect();

    // Phones often kill sockets in the background: reconnect right away when visible again.
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      const ws = wsRef.current;
      if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
        clearTimeout(retryTimer);
        connect();
      }
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      closed = true;
      clearTimeout(retryTimer);
      clearInterval(pingTimer);
      document.removeEventListener("visibilitychange", onVisible);
      wsRef.current?.close();
    };
  }, [roomId, pushError]);

  const sendRaw = useCallback(
    (obj: unknown) => {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
      else pushError("Not connected. Reconnecting…");
    },
    [pushError],
  );

  const send = useCallback((action: Action) => sendRaw({ t: "action", action }), [sendRaw]);
  const join = useCallback(
    (name: string, color: string, emoji: string) => sendRaw({ t: "join", name, color, emoji, token: getToken() }),
    [sendRaw],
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
