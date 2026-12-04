import { useEffect, useRef, useState } from "react";
import { netWorth } from "../shared/engine";
import type { GameState, Player, Trade, TradeOffer } from "../shared/types";
import { Avatar } from "./AvatarPicker";
import type { RoomConnection } from "./net";
import { classes, mapOfState, money, tileColor } from "./util";

function MoneyFlash({ value }: { value: number }) {
  const prev = useRef(value);
  const [flash, setFlash] = useState<"up" | "down" | null>(null);
  useEffect(() => {
    if (value === prev.current) return;
    setFlash(value > prev.current ? "up" : "down");
    prev.current = value;
    const t = setTimeout(() => setFlash(null), 900);
    return () => clearTimeout(t);
  }, [value]);
  return <span className={classes("pmoney", value < 0 && "neg", flash && `flash-${flash}`)}>{money(value)}</span>;
}

export function PropertyChips({
  state,
  playerId,
  onTile,
}: {
  state: GameState;
  playerId: string;
  onTile: (i: number) => void;
}) {
  const map = mapOfState(state);
  const owned = Object.entries(state.props)
    .filter(([, p]) => p.ownerId === playerId)
    .map(([k]) => Number(k));
  if (!owned.length) return <div className="muted small">No properties yet.</div>;
  return (
    <div className="chips">
      {owned.map((i) => {
        const tile = map.tiles[i];
        const prop = state.props[i];
        return (
          <button key={i} className={classes("chip", prop.mortgaged && "mortgaged")} onClick={() => onTile(i)}>
            <span className="chip-dot" style={{ background: tileColor(map, tile) ?? "#7c8b84" }} />
            {tile.name}
            {prop.level > 0 && <span className="chip-lvl">{prop.level === 5 ? "🏨" : `🏠${prop.level}`}</span>}
            {prop.mortgaged && <span className="chip-lvl">M</span>}
          </button>
        );
      })}
    </div>
  );
}

function PlayerRow({
  state,
  player,
  conn,
  onTrade,
  onTile,
}: {
  state: GameState;
  player: Player;
  conn: RoomConnection;
  onTrade: (id: string) => void;
  onTile: (i: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const isCurrent = state.phase === "playing" && state.players[state.current]?.id === player.id;
  const isMe = player.id === conn.you;
  const me = state.players.find((p) => p.id === conn.you);
  const pardons = (["fortune", "bloom"] as const).filter((d) => state.decks[d].pardonHolder === player.id).length;
  return (
    <li className={classes("player-row", isCurrent && "current", player.bankrupt && "bankrupt", isMe && "me")}>
      <button className="player-main" onClick={() => setOpen(!open)}>
        <Avatar color={player.color} emoji={player.emoji} size={34} dim={!player.connected || player.bankrupt} />
        <span className="pinfo">
          <span className="pname">
            {player.name}
            {isMe && <span className="tag tag-you">you</span>}
          </span>
          <span className="pstatus">
            {player.bankrupt
              ? "💀 Bankrupt"
              : [
                  player.jailTurns > 0 && "🔒 In jail",
                  player.skipTurns > 0 && "🏖️ Holiday",
                  pardons > 0 && `🎫 ${pardons} Free Pass`,
                  !player.connected && "📴 Offline",
                ]
                  .filter(Boolean)
                  .join(" · ")}
          </span>
        </span>
        {!player.bankrupt && <MoneyFlash value={player.money} />}
      </button>
      {open && (
        <div className="player-extra">
          {!player.bankrupt && <div className="muted small">Net worth: {money(netWorth(state, player))}</div>}
          <PropertyChips state={state} playerId={player.id} onTile={onTile} />
          <div className="btn-row">
            {!isMe && me && !me.bankrupt && !player.bankrupt && state.phase === "playing" && (
              <button className="btn btn-sm" onClick={() => onTrade(player.id)}>
                🤝 Trade
              </button>
            )}
            {isMe && !player.bankrupt && state.phase === "playing" && (
              <button
                className="btn btn-ghost btn-sm danger-text"
                onClick={() => confirm("Declare bankruptcy and leave the game?") && conn.send({ type: "bankrupt" })}
              >
                Declare bankruptcy
              </button>
            )}
          </div>
        </div>
      )}
    </li>
  );
}

export function PlayersPanel({
  state,
  conn,
  onTrade,
  onTile,
}: {
  state: GameState;
  conn: RoomConnection;
  onTrade: (id: string) => void;
  onTile: (i: number) => void;
}) {
  return (
    <section className="card panel">
      <div className="row-between">
        <h3>Players</h3>
        {state.settings.holidayCash && <span className="muted small">🏖️ Pot: {money(state.holidayPot)}</span>}
      </div>
      <ul className="player-list">
        {state.players.map((p) => (
          <PlayerRow key={p.id} state={state} player={p} conn={conn} onTrade={onTrade} onTile={onTile} />
        ))}
      </ul>
    </section>
  );
}

export function OfferText({ state, offer }: { state: GameState; offer: TradeOffer }) {
  const map = mapOfState(state);
  const parts: React.ReactNode[] = [];
  if (offer.money > 0) parts.push(<span key="m" className="offer-money">{money(offer.money)}</span>);
  for (const i of offer.tiles) {
    const t = map.tiles[i];
    parts.push(
      <span key={i} className="offer-tile">
        <span className="chip-dot" style={{ background: tileColor(map, t) ?? "#7c8b84" }} />
        {t.name}
        {state.props[i]?.mortgaged && " (M)"}
      </span>,
    );
  }
  for (const d of offer.pardons) parts.push(<span key={d} className="offer-tile">🎫 Free Pass</span>);
  if (!parts.length) parts.push(<span key="n" className="muted">nothing</span>);
  return <span className="offer">{parts}</span>;
}

function TradeItem({
  state,
  trade,
  conn,
  onCounter,
}: {
  state: GameState;
  trade: Trade;
  conn: RoomConnection;
  onCounter: (t: Trade) => void;
}) {
  const from = state.players.find((p) => p.id === trade.fromId)!;
  const to = state.players.find((p) => p.id === trade.toId)!;
  const incoming = trade.toId === conn.you;
  const outgoing = trade.fromId === conn.you;
  return (
    <li className={classes("trade", incoming && "incoming")}>
      <div className="trade-head">
        <Avatar color={from.color} emoji={from.emoji} size={22} /> {from.name} <span className="muted">→</span>
        <Avatar color={to.color} emoji={to.emoji} size={22} /> {to.name}
      </div>
      <div className="trade-line">
        <span className="muted small">{from.name} gives</span>
        <OfferText state={state} offer={trade.give} />
      </div>
      <div className="trade-line">
        <span className="muted small">{to.name} gives</span>
        <OfferText state={state} offer={trade.take} />
      </div>
      {trade.note && <div className="trade-note">“{trade.note}”</div>}
      {incoming && (
        <div className="btn-row">
          <button className="btn btn-primary btn-sm" onClick={() => conn.send({ type: "accept-trade", tradeId: trade.id })}>
            Accept
          </button>
          <button className="btn btn-sm" onClick={() => onCounter(trade)}>
            Counter
          </button>
          <button className="btn btn-ghost btn-sm" onClick={() => conn.send({ type: "reject-trade", tradeId: trade.id })}>
            Decline
          </button>
        </div>
      )}
      {outgoing && (
        <div className="btn-row">
          <span className="muted small">Waiting for {to.name}…</span>
          <button className="btn btn-ghost btn-sm" onClick={() => conn.send({ type: "cancel-trade", tradeId: trade.id })}>
            Cancel
          </button>
        </div>
      )}
    </li>
  );
}

export function TradesPanel({
  state,
  conn,
  onNew,
  onCounter,
}: {
  state: GameState;
  conn: RoomConnection;
  onNew: () => void;
  onCounter: (t: Trade) => void;
}) {
  const me = state.players.find((p) => p.id === conn.you);
  const canTrade = me && !me.bankrupt && state.phase === "playing";
  const sorted = [...state.trades].sort((a, b) => Number(b.toId === conn.you) - Number(a.toId === conn.you));
  return (
    <section className="card panel">
      <div className="row-between">
        <h3>Trades</h3>
        {canTrade && (
          <button className="btn btn-sm btn-primary" onClick={onNew}>
            New trade
          </button>
        )}
      </div>
      {sorted.length === 0 ? (
        <p className="muted small">No trade offers right now.</p>
      ) : (
        <ul className="trade-list">
          {sorted.map((t) => (
            <TradeItem key={t.id} state={state} trade={t} conn={conn} onCounter={onCounter} />
          ))}
        </ul>
      )}
    </section>
  );
}

export function LogPanel({ state }: { state: GameState }) {
  const ref = useRef<HTMLDivElement>(null);
  const last = state.log[state.log.length - 1]?.id;
  useEffect(() => {
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [last]);
  return (
    <section className="card panel panel-log">
      <h3>Game log</h3>
      <div className="log" ref={ref}>
        {state.log.map((l) => (
          <div key={l.id} className={classes("log-line", l.kind && `log-${l.kind}`)}>
            {l.text}
          </div>
        ))}
      </div>
    </section>
  );
}

export function ChatPanel({ state, conn }: { state: GameState; conn: RoomConnection }) {
  const [text, setText] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const last = state.chat[state.chat.length - 1]?.id;
  useEffect(() => {
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [last]);
  const seated = state.players.some((p) => p.id === conn.you);
  const send = (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    conn.send({ type: "chat", text });
    setText("");
  };
  return (
    <section className="card panel panel-chat">
      <h3>Chat</h3>
      <div className="chat" ref={ref}>
        {state.chat.length === 0 && <div className="muted small">Say hi 👋</div>}
        {state.chat.map((m) => {
          const p = state.players.find((x) => x.id === m.playerId);
          return (
            <div key={m.id} className="chat-msg">
              <strong style={{ color: p?.color ?? "inherit" }}>
                {p?.emoji} {m.name}:
              </strong>{" "}
              {m.text}
            </div>
          );
        })}
      </div>
      {seated && (
        <form className="chat-form" onSubmit={send}>
          <input className="input" value={text} maxLength={240} placeholder="Message…" onChange={(e) => setText(e.target.value)} />
          <button className="btn" type="submit">
            Send
          </button>
        </form>
      )}
    </section>
  );
}

