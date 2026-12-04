import { useEffect } from "react";
import { useRoom } from "./net";
import Lobby from "./Lobby";
import Game from "./Game";
import { Logo } from "./Logo";
import { navigate } from "./App";

export default function RoomPage({ roomId }: { roomId: string }) {
  const conn = useRoom(roomId);
  const { state, status, errors, you } = conn;

  // Tab title shows when it's your turn.
  const myTurn = state?.phase === "playing" && state.players[state.current]?.id === you;
  useEffect(() => {
    document.title = myTurn ? "🎲 Your turn! · Orchid.io" : "Orchid.io";
    if (myTurn && "vibrate" in navigator) navigator.vibrate?.(120);
  }, [myTurn]);

  return (
    <>
      {!state ? (
        <div className="center-screen">
          <Logo size={48} />
          <p className="muted">{status === "connecting" ? "Connecting to the room…" : "Reconnecting…"}</p>
          <button className="btn btn-ghost" onClick={() => navigate("/")}>
            Back home
          </button>
        </div>
      ) : state.phase === "lobby" ? (
        <Lobby roomId={roomId} conn={conn} state={state} />
      ) : (
        <Game roomId={roomId} conn={conn} state={state} />
      )}
      {status === "reconnecting" && state && <div className="conn-banner">Connection lost. Reconnecting…</div>}
      <div className="toasts">
        {errors.map((e) => (
          <div key={e.id} className="toast">
            {e.text}
          </div>
        ))}
      </div>
    </>
  );
}
