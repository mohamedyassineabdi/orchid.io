import { useEffect, useState } from "react";
import { MAP_LIST } from "../shared/maps";
import { canActAsHost } from "../shared/engine";
import { MAX_PLAYERS_OPTIONS, STARTING_CASH_OPTIONS, TURN_TIME_OPTIONS, type GameState, type Settings } from "../shared/types";
import { Avatar, AvatarPicker } from "./AvatarPicker";
import { navigate } from "./App";
import { Logo } from "./Logo";
import type { RoomConnection } from "./net";
import { classes, loadProfile, money, saveProfile, type Profile } from "./util";
import { MiniBoard } from "./MiniBoard";
import { Board, Dice } from "./Board";
import { ChatPanel } from "./Panels";

export const RULES: { key: keyof Settings; name: string; desc: string }[] = [
  { key: "doubleRentOnFullSet", name: "Double rent on full sets", desc: "Owning every city of a country doubles their base rent." },
  { key: "auction", name: "Auctions", desc: "A property that the player skips is auctioned to everyone." },
  { key: "mortgage", name: "Mortgages", desc: "Mortgage properties for half their price when you need cash." },
  { key: "evenBuild", name: "Even building", desc: "Houses must be built and sold evenly across a country." },
  { key: "holidayCash", name: "Holiday jackpot", desc: "Taxes and fines go into a pot. Landing on Holiday wins it." },
  { key: "noRentInJail", name: "No rent from jail", desc: "Players in jail can't collect rent." },
  { key: "randomOrder", name: "Random turn order", desc: "Shuffle who plays first." },
];

export function ShareBox({ roomId }: { roomId: string }) {
  const [copied, setCopied] = useState(false);
  const url = `${location.origin}/room/${roomId}`;
  const copy = async () => {
    try {
      if (navigator.share && matchMedia("(pointer: coarse)").matches) {
        await navigator.share({ title: "Orchid.io", text: "Join my Orchid.io game!", url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* cancelled */
    }
  };
  return (
    <div className="share-box">
      <input className="input" readOnly value={url} onFocus={(e) => e.target.select()} aria-label="Room link" />
      <button className="btn btn-primary" onClick={copy}>
        {copied ? "Copied!" : "Share link"}
      </button>
    </div>
  );
}

function JoinCard({ conn, full }: { conn: RoomConnection; full: boolean }) {
  const [p, setP] = useState<Profile>(loadProfile);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!p.name.trim()) return;
    saveProfile(p);
    conn.join(p.name.trim(), p.color, p.emoji);
  };
  return (
    <form className="card join-card" onSubmit={submit}>
      <h2>Join the game</h2>
      <label className="label" htmlFor="name">
        Your name
      </label>
      <input
        id="name"
        className="input"
        value={p.name}
        maxLength={18}
        autoFocus
        placeholder="Enter your name"
        onChange={(e) => setP({ ...p, name: e.target.value })}
      />
      <AvatarPicker color={p.color} emoji={p.emoji} onChange={(v) => setP({ ...p, ...v })} />
      <button className="btn btn-primary btn-lg" type="submit" disabled={!p.name.trim() || full}>
        {full ? "Room is full" : "Join"}
      </button>
    </form>
  );
}

function EditMe({ conn, state, you }: { conn: RoomConnection; state: GameState; you: string }) {
  const me = state.players.find((p) => p.id === you)!;
  const [name, setName] = useState(me.name);
  useEffect(() => setName(me.name), [me.name]);
  const update = (v: Partial<Profile>) => {
    conn.send({ type: "update-appearance", ...v });
    saveProfile({ name: v.name ?? me.name, color: v.color ?? me.color, emoji: v.emoji ?? me.emoji });
  };
  return (
    <div className="card">
      <h2>Your avatar</h2>
      <label className="label" htmlFor="myname">
        Name
      </label>
      <input
        id="myname"
        className="input"
        value={name}
        maxLength={18}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => name.trim() && name !== me.name && update({ name: name.trim() })}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      />
      <AvatarPicker color={me.color} emoji={me.emoji} onChange={update} />
    </div>
  );
}

export default function Lobby({ roomId, conn, state }: { roomId: string; conn: RoomConnection; state: GameState }) {
  const { you, send } = conn;
  const isHost = canActAsHost(state, you);
  const seated = you !== null && state.players.some((p) => p.id === you);
  const full = state.players.length >= state.settings.maxPlayers;
  const s = state.settings;
  const set = (patch: Partial<Settings>) => send({ type: "update-settings", settings: patch });

  return (
    <div className="lobby">
      <header className="topbar">
        <button className="link-btn" onClick={() => navigate("/")} aria-label="Home">
          <Logo size={30} />
        </button>
        <ShareBox roomId={roomId} />
      </header>

      <div className="lobby-grid">
        <aside className="lobby-chat"><div className="card lobby-share"><h3>Share this game</h3><ShareBox roomId={roomId} /></div><ChatPanel state={state} conn={conn} /></aside>
        <main className="lobby-board board-wrap">
          <Board state={state} you={you} onTileClick={() => {}} center={seated ? <div className="lobby-board-center"><Dice dice={null} rollId={0} />{isHost ? <button className="btn btn-primary btn-lg" disabled={state.players.length < 2} onClick={() => send({ type: "start" })}>{state.players.length < 2 ? "Waiting for players…" : "Start game"}</button> : <p>Waiting for the host to start the game…</p>}</div> : <JoinCard conn={conn} full={full} />} />
        </main>
        <div className="lobby-col">
          <div className="card">
            <div className="row-between">
              <h2>
                Players <span className="muted">{state.players.length}/{s.maxPlayers}</span>
              </h2>
              {seated && (
                <button className="btn btn-ghost btn-sm" onClick={() => send({ type: "leave" })}>
                  Leave
                </button>
              )}
            </div>
            <ul className="lobby-players">
              {state.players.map((p) => (
                <li key={p.id} className={classes(p.id === you && "me")}>
                  <Avatar color={p.color} emoji={p.emoji} dim={!p.connected} />
                  <span className="pname">
                    {p.name}
                    {p.id === state.hostId && <span className="tag">host</span>}
                    {p.id === you && <span className="tag tag-you">you</span>}
                    {!p.connected && <span className="tag tag-off">offline</span>}
                  </span>
                  {isHost && p.id !== you && (
                    <button className="btn btn-ghost btn-sm" onClick={() => send({ type: "kick", playerId: p.id })}>
                      Kick
                    </button>
                  )}
                </li>
              ))}
              {state.players.length === 0 && <li className="muted">Nobody here yet.</li>}
            </ul>
            {isHost ? (
              <button
                className="btn btn-primary btn-lg full"
                disabled={state.players.length < 2}
                onClick={() => send({ type: "start" })}
              >
                {state.players.length < 2 ? "Waiting for players…" : "Start game"}
              </button>
            ) : seated ? (
              <p className="muted center">Waiting for the host to start the game…</p>
            ) : null}
          </div>

          {seated && <EditMe conn={conn} state={state} you={you!} />}
        </div>

        <div className="lobby-col">
          <div className="card">
            <h2>Board</h2>
            <div className="map-options">
              {MAP_LIST.map((m) => (
                <button
                  key={m.id}
                  className={classes("map-option", s.mapId === m.id && "selected")}
                  disabled={!isHost}
                  onClick={() => set({ mapId: m.id })}
                >
                  <MiniBoard map={m} />
                  <span className="map-option-text">
                    <strong>{m.name}</strong>
                    <span className="muted small">{m.description}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="card">
            <h2>Room settings {!isHost && <span className="muted small">(host only)</span>}</h2>
            <div className="settings-selects">
              <label>
                <span className="label">Max players</span>
                <select
                  className="input"
                  value={s.maxPlayers}
                  disabled={!isHost}
                  onChange={(e) => set({ maxPlayers: Number(e.target.value) })}
                >
                  {MAX_PLAYERS_OPTIONS.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className="label">Starting cash</span>
                <select
                  className="input"
                  value={s.startingCash}
                  disabled={!isHost}
                  onChange={(e) => set({ startingCash: Number(e.target.value) })}
                >
                  {STARTING_CASH_OPTIONS.map((n) => (
                    <option key={n} value={n}>
                      {money(n)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className="label">Turn timer</span>
                <select
                  className="input"
                  value={s.turnTime}
                  disabled={!isHost}
                  onChange={(e) => set({ turnTime: Number(e.target.value) })}
                >
                  {TURN_TIME_OPTIONS.map((n) => (
                    <option key={n} value={n}>
                      {n === 0 ? "Off" : `${n} seconds`}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="rules">
              {RULES.map((r) => (
                <label key={r.key} className={classes("rule", !isHost && "readonly")}>
                  <span className="rule-text">
                    <strong>{r.name}</strong>
                    <span className="muted small">{r.desc}</span>
                  </span>
                  <input
                    type="checkbox"
                    className="switch"
                    checked={Boolean(s[r.key])}
                    disabled={!isHost}
                    onChange={(e) => set({ [r.key]: e.target.checked })}
                  />
                </label>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
