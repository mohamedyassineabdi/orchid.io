import { canActAsHost } from "../shared/engine";
import type { GameState } from "../shared/types";
import { Avatar } from "./AvatarPicker";
import { navigate } from "./App";
import { Modal } from "./Modals";
import type { RoomConnection } from "./net";
import { money } from "./util";

function WorthChart({ state }: { state: GameState }) {
  const h = state.history;
  if (h.length < 2) return null;
  const W = 600;
  const H = 220;
  const pad = 8;
  const max = Math.max(1, ...h.flatMap((e) => Object.values(e.worth)));
  const x = (i: number) => pad + (i / (h.length - 1)) * (W - pad * 2);
  const y = (v: number) => H - pad - (v / max) * (H - pad * 2);
  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Net worth over time">
        {[0.25, 0.5, 0.75, 1].map((f) => (
          <line key={f} x1={pad} x2={W - pad} y1={y(max * f)} y2={y(max * f)} className="grid-line" />
        ))}
        {state.players.map((p) => (
          <polyline
            key={p.id}
            fill="none"
            stroke={p.color}
            strokeWidth={2.5}
            vectorEffect="non-scaling-stroke"
            strokeLinejoin="round"
            points={h.map((e, i) => `${x(i)},${y(e.worth[p.id] ?? 0)}`).join(" ")}
          />
        ))}
      </svg>
      <div className="chart-axis muted small">
        <span>Start</span>
        <span>Net worth over time (max {money(max)})</span>
        <span>End</span>
      </div>
    </div>
  );
}

export function EndScreen({ state, conn, onClose }: { state: GameState; conn: RoomConnection; onClose: () => void }) {
  const winner = state.players.find((p) => p.id === state.winnerId);
  const peak = (id: string) => Math.max(0, ...state.history.map((e) => e.worth[id] ?? 0));
  const ranking = [...state.players].sort((a, b) => {
    if (a.id === state.winnerId) return -1;
    if (b.id === state.winnerId) return 1;
    return peak(b.id) - peak(a.id);
  });
  const isHost = canActAsHost(state, conn.you);
  return (
    <Modal onClose={onClose} className="end-modal">
      <div className="end-hero">
        <div className="trophy">🏆</div>
        {winner ? (
          <>
            <Avatar color={winner.color} emoji={winner.emoji} size={72} />
            <h2>{winner.id === conn.you ? "You won!" : `${winner.name} wins!`}</h2>
          </>
        ) : (
          <h2>Game over</h2>
        )}
        <p className="muted small">{state.turnCount} turns played</p>
      </div>
      <WorthChart state={state} />
      <ol className="ranking">
        {ranking.map((p) => (
          <li key={p.id}>
            <Avatar color={p.color} emoji={p.emoji} size={26} />
            <span className="pname">{p.name}</span>
            <span className="muted small">peak {money(peak(p.id))}</span>
          </li>
        ))}
      </ol>
      <div className="btn-row end">
        <button className="btn btn-ghost" onClick={() => navigate("/")}>
          Home
        </button>
        {isHost ? (
          <button className="btn btn-primary" onClick={() => conn.send({ type: "restart" })}>
            Play again
          </button>
        ) : (
          <span className="muted small">The host can start a new game.</span>
        )}
      </div>
    </Modal>
  );
}
