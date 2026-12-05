import { useEffect, useRef, useState } from "react";
import { AUCTION_START_MS, VOTEKICK_AFTER_MS } from "../shared/engine";
import type { GameState, LogEntry, Trade } from "../shared/types";
import { Board, Dice } from "./Board";
import { Avatar } from "./AvatarPicker";
import { navigate } from "./App";
import { Logo, OrchidMark } from "./Logo";
import { ShareBox } from "./Lobby";
import { useNow, type RoomConnection } from "./net";
import { ChatPanel, LogPanel, PlayersPanel, PropertyChips, TradesPanel } from "./Panels";
import { TileModal, TradeModal } from "./Modals";
import { EndScreen } from "./EndScreen";
import { classes, mapOfState, money, tileIcon } from "./util";

function useIsMobile() {
  const q = "(max-width: 960px)";
  const [m, setM] = useState(() => matchMedia(q).matches);
  useEffect(() => {
    const mq = matchMedia(q);
    const on = () => setM(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return m;
}

export type TradeDraft = { partnerId?: string; base?: Trade; counter?: boolean };

function Countdown({ until, offset }: { until: number; offset: number }) {
  const now = useNow(250);
  const left = Math.max(0, Math.ceil((until - (now + offset)) / 1000));
  return <span className={classes("countdown", left <= 10 && "urgent")}>{left}s</span>;
}

function AuctionPanel({ state, conn }: { state: GameState; conn: RoomConnection }) {
  const a = state.auction!;
  const map = mapOfState(state);
  const tile = map.tiles[a.tile];
  const me = state.players.find((p) => p.id === conn.you && !p.bankrupt);
  const bidder = state.players.find((p) => p.id === a.bidderId);
  const now = useNow(100);
  const seconds = Math.max(0, Math.ceil((a.endsAt - (now + conn.clockOffset)) / 1000));
  const progress = Math.max(0, Math.min(100, ((a.endsAt - (now + conn.clockOffset)) / AUCTION_START_MS) * 100));
  const rows = tile.type === "city"
    ? tile.rents.map((rent, i) => ({ label: ["with rent", "with one house", "with two houses", "with three houses", "with four houses", "with a hotel"][i], value: money(rent) }))
    : tile.type === "airport"
      ? map.airportRents.map((rent, i) => ({ label: `${i + 1} ${i === 0 ? "airport" : "airports"}`, value: money(rent) }))
      : tile.type === "utility"
        ? map.utilityMultipliers.map((multiple, i) => ({ label: `${i + 1} ${i === 0 ? "utility" : "utilities"}`, value: `${multiple} × dice` }))
        : [];
  return (
    <div className="auction-view">
      <div className="auction-view-heading">Auction</div>
      <div className="auction-property-title"><span aria-hidden="true">{tileIcon(map, tile)}</span> {tile.name}</div>
      <div className="auction-columns">
        <div className="auction-controls">
          <div className="auction-caption">Current bid</div>
          <div className="auction-current">
            {bidder ? <Avatar color={bidder.color} emoji={bidder.emoji} size={52} /> : <span className="auction-empty-avatar">?</span>}
            <span>{money(a.bid)}</span>
          </div>
          <div className="auction-timer-label">Sold in {seconds}… <span aria-hidden="true">⚒</span></div>
          <div className="auction-progress" role="progressbar" aria-label="Auction time remaining" aria-valuemin={0} aria-valuemax={10} aria-valuenow={Math.min(10, seconds)}><div style={{ width: `${progress}%` }} /></div>
          <div className="auction-caption auction-bidding-label">{me ? "I'm bidding…" : "Bidding"}</div>
          {me && <div className="auction-steps">
            {map.bidSteps.map((step) => {
              const amount = a.bid + step;
              return <button key={step} className="btn btn-primary" disabled={amount > me.money || a.bidderId === me.id} onClick={() => conn.send({ type: "bid", amount })} aria-label={`Bid ${money(amount)}, increase by ${money(step)}`}><strong>{money(amount)}</strong><span>+{money(step)}</span></button>;
            })}
          </div>}
          {bidder ? <div className="auction-latest"><Avatar color={bidder.color} emoji={bidder.emoji} size={18} /> <strong>{bidder.name}</strong> bids {money(a.bid)}</div> : <div className="auction-latest muted">No bids yet</div>}
          {me && a.bidderId === me.id && <div className="auction-status">You are the highest bidder</div>}
        </div>
        <div className="auction-property-card">
          <div className="auction-card-title">{tile.name}</div>
          <div className="auction-card-labels"><span>when</span><span>get</span></div>
          <div className="auction-rents">{rows.map((row) => <div key={row.label}><span>{row.label}</span><strong>{row.value}</strong></div>)}</div>
          <div className="auction-card-footer"><div><span>Price</span><strong>{"price" in tile ? money(tile.price) : "—"}</strong></div>{tile.type === "city" && <><div><span aria-label="House">⌂</span><strong>{money(tile.housePrice)}</strong></div><div><span aria-label="Hotel">▦</span><strong>{money(tile.housePrice)}</strong></div></>}</div>
        </div>
      </div>
    </div>
  );
}

function CardPopup({ log }: { log: LogEntry[] }) {
  const last = [...log].reverse().find((l) => l.kind === "card");
  const [shown, setShown] = useState<LogEntry | null>(null);
  const seen = useRef<number | null>(last?.id ?? null);
  useEffect(() => {
    if (!last || last.id === seen.current) return;
    seen.current = last.id;
    setShown(last);
    const t = setTimeout(() => setShown(null), 4200);
    return () => clearTimeout(t);
  }, [last]);
  if (!shown) return null;
  const isFortune = shown.text.includes("Fortune card");
  const m = shown.text.match(/"(.*)"/);
  return (
    <div className={classes("card-popup", isFortune ? "fortune" : "bloom")} onClick={() => setShown(null)}>
      <div className="card-popup-deck">{isFortune ? "🔮 Fortune" : "🌸 Bloom"}</div>
      <div className="card-popup-text">{m ? m[1] : shown.text}</div>
    </div>
  );
}

function CenterPanel({ state, conn }: { state: GameState; conn: RoomConnection }) {
  const { you, send } = conn;
  const map = mapOfState(state);
  const now = useNow(1000);
  const cur = state.players[state.current];
  const me = state.players.find((p) => p.id === you);
  const myTurn = state.phase === "playing" && cur?.id === you;
  const t = state.turn;
  const pending = t.pendingBuy !== null ? map.tiles[t.pendingBuy] : null;
  const hasPardon = (["fortune", "bloom"] as const).some((d) => state.decks[d].pardonHolder === you);
  const lastLog = state.log[state.log.length - 1];
  const canVoteKick =
    state.phase === "playing" &&
    me &&
    !me.bankrupt &&
    !myTurn &&
    (!cur.connected || now + conn.clockOffset - t.startedAt > VOTEKICK_AFTER_MS) &&
    !t.voteKick.includes(me.id);

  let actions: React.ReactNode = null;
  if (state.phase !== "playing") {
    actions = null;
  } else if (state.auction) {
    actions = <AuctionPanel state={state} conn={conn} />;
  } else if (myTurn && me) {
    if (me.money < 0) {
      actions = (
        <div className="debt-box">
          <p>
            You owe <strong className="neg">{money(-me.money)}</strong>. Sell buildings, mortgage or trade to pay it back.
          </p>
          <button className="btn btn-danger" onClick={() => confirm("Declare bankruptcy and leave the game?") && send({ type: "bankrupt" })}>
            Declare bankruptcy
          </button>
        </div>
      );
    } else if (pending && "price" in pending) {
      actions = (
        <div className="buy-box">
          <div className="buy-name">{pending.name}</div>
          <div className="btn-row">
            <button className="btn btn-primary" disabled={me.money < pending.price} onClick={() => send({ type: "buy" })}>
              Buy {money(pending.price)}
            </button>
            <button className="btn" onClick={() => send({ type: "pass" })}>
              {state.settings.auction ? "Auction" : "Skip"}
            </button>
          </div>
        </div>
      );
    } else if (!t.rolled) {
      actions = (
        <div className="btn-col">
          <button className="btn btn-primary btn-lg pulse" onClick={() => send({ type: "roll" })}>
            {me.jailTurns > 0 ? "Roll for doubles" : t.dice && t.rollId > 0 && t.doubles > 0 ? "Roll again" : "Roll dice"}
          </button>
          {me.jailTurns > 0 && (
            <div className="btn-row">
              <button className="btn" disabled={me.money < map.jailFine} onClick={() => send({ type: "pay-jail" })}>
                Pay {money(map.jailFine)}
              </button>
              {hasPardon && (
                <button className="btn" onClick={() => send({ type: "use-pardon" })}>
                  Use Free Pass
                </button>
              )}
            </div>
          )}
        </div>
      );
    } else {
      actions = (
        <button className="btn btn-primary btn-lg" onClick={() => send({ type: "end-turn" })}>
          End turn
        </button>
      );
    }
  } else if (cur) {
    actions = (
      <div className="btn-col">
        <span className="muted">
          Waiting for <strong style={{ color: cur.color }}>{cur.name}</strong>
          {!cur.connected && " (offline)"}…
        </span>
        {canVoteKick && (
          <button className="btn btn-ghost btn-sm" onClick={() => send({ type: "vote-kick" })}>
            Vote to kick {cur.name} {t.voteKick.length > 0 && `(${t.voteKick.length})`}
          </button>
        )}
      </div>
    );
  }

  return (
    <div className={classes("center-panel", state.auction && "has-auction")}>
      <div className="center-logo">
        <OrchidMark size={22} />
        <span>Orchid.io</span>
      </div>
      {state.phase === "playing" && cur && (
        <div className="turn-label">
          <span className="dot" style={{ background: cur.color }} />
          {myTurn ? "Your turn" : `${cur.name}'s turn`}
          {t.deadline && <Countdown until={t.deadline} offset={conn.clockOffset} />}
        </div>
      )}
      <Dice dice={t.dice} rollId={t.rollId} />
      <div className="center-actions">{actions}</div>
      {lastLog && <div className="center-log">{state.log.slice(-6).reverse().map((entry) => <div key={entry.id}>{entry.text}</div>)}</div>}
      <CardPopup log={state.log} />
    </div>
  );
}

export default function Game({ roomId, conn, state }: { roomId: string; conn: RoomConnection; state: GameState }) {
  const mobile = useIsMobile();
  const [tile, setTile] = useState<number | null>(null);
  const [trade, setTrade] = useState<TradeDraft | null>(null);
  const [tab, setTab] = useState<"players" | "trades" | "log" | "chat">("players");
  const [seenChat, setSeenChat] = useState(state.chat.length ? state.chat[state.chat.length - 1].id : 0);
  const [showEnd, setShowEnd] = useState(true);
  const { you } = conn;
  const me = state.players.find((p) => p.id === you);
  const spectator = !me;
  const incoming = state.trades.filter((t) => t.toId === you).length;
  const lastChat = state.chat.length ? state.chat[state.chat.length - 1].id : 0;
  const chatOpen = !mobile || tab === "chat";
  useEffect(() => {
    if (chatOpen) setSeenChat(lastChat);
  }, [chatOpen, lastChat]);
  const unreadChat = lastChat > seenChat;

  const players = <PlayersPanel state={state} conn={conn} onTrade={(id) => setTrade({ partnerId: id })} onTile={setTile} />;
  const trades = <TradesPanel state={state} conn={conn} onNew={() => setTrade({})} onCounter={(t) => setTrade({ base: t, counter: true })} />;
  const log = <LogPanel state={state} />;
  const chat = <ChatPanel state={state} conn={conn} />;

  const board = (
    <Board
      state={state}
      you={you}
      onTileClick={setTile}
      highlight={state.turn.pendingBuy ?? state.auction?.tile ?? null}
      center={<CenterPanel state={state} conn={conn} />}
    />
  );

  return (
    <div className={classes("game", mobile && "mobile")}>
      <header className="topbar">
        <button className="link-btn" onClick={() => navigate("/")} aria-label="Home">
          <Logo size={26} />
        </button>
        {spectator && <span className="tag tag-spec">Watching</span>}
        {!mobile && <ShareBox roomId={roomId} />}
      </header>

      {mobile ? (
        <div className="mobile-layout">
          <div className="board-wrap">{board}</div>
          <nav className="tabs">
            {(["players", "trades", "log", "chat"] as const).map((k) => (
              <button key={k} className={classes("tab", tab === k && "active")} onClick={() => setTab(k)}>
                {k === "players" ? "Players" : k === "trades" ? "Trades" : k === "log" ? "Log" : "Chat"}
                {k === "trades" && incoming > 0 && <span className="badge">{incoming}</span>}
                {k === "chat" && unreadChat && <span className="badge dot-badge" />}
              </button>
            ))}
          </nav>
          <div className="tab-body">
            {tab === "players" ? players : tab === "trades" ? trades : tab === "log" ? log : chat}
          </div>
        </div>
      ) : (
        <div className="desktop-layout">
          <aside className="side side-left">
            {chat}
          </aside>
          <main className="board-wrap">{board}</main>
          <aside className="side side-right">
            {players}
            {trades}
            {me && <section className="card panel my-properties"><h3>My properties</h3><PropertyChips state={state} playerId={me.id} onTile={setTile} /></section>}
          </aside>
        </div>
      )}

      {tile !== null && <TileModal state={state} conn={conn} index={tile} onClose={() => setTile(null)} />}
      {trade && <TradeModal state={state} conn={conn} draft={trade} onClose={() => setTrade(null)} />}
      {state.phase === "ended" && showEnd && <EndScreen state={state} conn={conn} onClose={() => setShowEnd(false)} />}
      {state.phase === "ended" && !showEnd && (
        <button className="btn btn-primary floating-btn" onClick={() => setShowEnd(true)}>
          Results
        </button>
      )}
    </div>
  );
}
