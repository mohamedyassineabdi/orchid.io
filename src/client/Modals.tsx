import { useEffect, useState, type ReactNode } from "react";
import { canBuild, canSellBuilding, groupHasBuildings, isOwnable, unmortgageCost } from "../shared/engine";
import type { DeckId, GameState, TradeOffer } from "../shared/types";
import { Avatar } from "./AvatarPicker";
import type { TradeDraft } from "./Game";
import type { RoomConnection } from "./net";
import { classes, mapOfState, money, tileColor, tileIcon } from "./util";

export function Modal({ onClose, children, className }: { onClose: () => void; children: ReactNode; className?: string }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={classes("modal", className)} role="dialog" aria-modal="true">
        <button className="modal-close" onClick={onClose} aria-label="Close">
          ×
        </button>
        {children}
      </div>
    </div>
  );
}

const LEVEL_LABELS = ["Rent", "With 1 house", "With 2 houses", "With 3 houses", "With 4 houses", "With a hotel"];

export function TileModal({
  state,
  conn,
  index,
  onClose,
}: {
  state: GameState;
  conn: RoomConnection;
  index: number;
  onClose: () => void;
}) {
  const map = mapOfState(state);
  const tile = map.tiles[index];
  const prop = state.props[index];
  const owner = prop?.ownerId ? state.players.find((p) => p.id === prop.ownerId) : null;
  const color = tileColor(map, tile);
  const group = tile.type === "city" ? map.groups.find((g) => g.id === tile.group) : null;
  const you = conn.you;
  const mine = !!you && owner?.id === you && state.phase === "playing";
  const myTurn = state.players[state.current]?.id === you;
  const send = conn.send;

  let body: ReactNode = null;
  if (tile.type === "city") {
    body = (
      <>
        <table className="rent-table">
          <tbody>
            {tile.rents.map((r, lvl) => (
              <tr key={lvl} className={classes(prop && owner && prop.level === lvl && "active")}>
                <td>{LEVEL_LABELS[lvl]}</td>
                <td>{money(r)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {state.settings.doubleRentOnFullSet && <p className="muted small">Base rent is doubled when one player owns the whole country.</p>}
        <div className="kv">
          <span>House / hotel cost</span>
          <strong>{money(tile.housePrice)}</strong>
          <span>Mortgage value</span>
          <strong>{money(Math.floor(tile.price / 2))}</strong>
        </div>
      </>
    );
  } else if (tile.type === "airport") {
    body = (
      <table className="rent-table">
        <tbody>
          {map.airportRents.map((r, k) => (
            <tr key={k}>
              <td>
                Owner has {k + 1} {tile.name.includes("Ferry") ? "ferr" : "airport"}
                {k > 0 ? (tile.name.includes("Ferry") ? "ies" : "s") : tile.name.includes("Ferry") ? "y" : ""}
              </td>
              <td>{money(r)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  } else if (tile.type === "utility") {
    body = (
      <table className="rent-table">
        <tbody>
          {map.utilityMultipliers.map((m, k) => (
            <tr key={k}>
              <td>Owner has {k + 1} utilit{k > 0 ? "ies" : "y"}</td>
              <td>{m} × dice</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  } else {
    const text: Record<string, string> = {
      start: `Collect ${money(map.passStartReward)} when you pass, or ${money(map.landStartReward)} when you land exactly here.`,
      jail: `Just visiting. If you're sent here, roll doubles, pay ${money(map.jailFine)} or use a Free Pass to get out.`,
      holiday: state.settings.holidayCash
        ? `Relax! You skip your next turn, but you win the holiday pot (now ${money(state.holidayPot)}).`
        : "Relax! You skip your next turn.",
      "go-to-jail": "Go straight to jail. Do not collect anything.",
      card: "Draw a card. It might be good… or not.",
      tax:
        tile.type === "tax"
          ? tile.refund
            ? `Receive ${money(tile.amount ?? 0)}.`
            : tile.percent
              ? `Pay ${tile.percent}% of your cash.`
              : `Pay ${money(tile.amount ?? 0)}.`
          : "",
    };
    body = <p>{text[tile.type]}</p>;
  }

  return (
    <Modal onClose={onClose} className="tile-modal">
      <div className="tile-modal-head" style={{ background: color ?? "var(--panel-2)" }}>
        <span className="tile-modal-icon">{tileIcon(map, tile)}</span>
        <div>
          <div className="tile-modal-name">{tile.name}</div>
          {group && <div className="tile-modal-group">{group.name}</div>}
        </div>
      </div>
      <div className="tile-modal-body">
        {isOwnable(tile) && (
          <div className="owner-line">
            {owner ? (
              <>
                <Avatar color={owner.color} emoji={owner.emoji} size={24} /> Owned by <strong>{owner.name}</strong>
                {prop.mortgaged && <span className="tag tag-off">mortgaged</span>}
              </>
            ) : (
              <span className="muted">For sale: {money(tile.price)}</span>
            )}
          </div>
        )}
        {body}
        {mine && isOwnable(tile) && (
          <div className="btn-grid">
            {tile.type === "city" && (
              <>
                <button
                  className="btn btn-primary"
                  disabled={!myTurn || !canBuild(state, index, you!) || !!state.auction}
                  title={!myTurn ? "You can only build on your turn" : ""}
                  onClick={() => send({ type: "build", tile: index })}
                >
                  Build {prop.level === 4 ? "hotel" : "house"} ({money(tile.housePrice)})
                </button>
                <button className="btn" disabled={!canSellBuilding(state, index, you!)} onClick={() => send({ type: "sell-building", tile: index })}>
                  Sell building (+{money(Math.floor(tile.housePrice / 2))})
                </button>
              </>
            )}
            {!prop.mortgaged ? (
              state.settings.mortgage && (
                <button
                  className="btn"
                  disabled={tile.type === "city" && groupHasBuildings(state, tile.group)}
                  onClick={() => send({ type: "mortgage", tile: index })}
                >
                  Mortgage (+{money(Math.floor(tile.price / 2))})
                </button>
              )
            ) : (
              <button className="btn" onClick={() => send({ type: "unmortgage", tile: index })}>
                Lift mortgage ({money(unmortgageCost(tile))})
              </button>
            )}
            <button
              className="btn btn-ghost"
              disabled={tile.type === "city" && groupHasBuildings(state, tile.group)}
              onClick={() => confirm(`Sell ${tile.name} back to the bank?`) && send({ type: "sell-property", tile: index })}
            >
              Sell to bank (+{money(prop.mortgaged ? 0 : Math.floor(tile.price / 2))})
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
}

const emptyOffer = (): TradeOffer => ({ money: 0, tiles: [], pardons: [] });

function OfferEditor({
  state,
  playerId,
  offer,
  onChange,
}: {
  state: GameState;
  playerId: string;
  offer: TradeOffer;
  onChange: (o: TradeOffer) => void;
}) {
  const map = mapOfState(state);
  const p = state.players.find((x) => x.id === playerId)!;
  const owned = Object.entries(state.props)
    .filter(([, v]) => v.ownerId === playerId)
    .map(([k]) => Number(k));
  const pardons = (["fortune", "bloom"] as DeckId[]).filter((d) => state.decks[d].pardonHolder === playerId);
  const maxMoney = Math.max(0, p.money);
  return (
    <div className="offer-editor">
      <div className="offer-editor-head">
        <Avatar color={p.color} emoji={p.emoji} size={28} />
        <strong>{p.name}</strong>
        <span className="muted small">has {money(p.money)}</span>
      </div>
      <label className="label">Money</label>
      <div className="money-input">
        <input
          type="range"
          min={0}
          max={maxMoney}
          step={10}
          value={Math.min(offer.money, maxMoney)}
          onChange={(e) => onChange({ ...offer, money: Number(e.target.value) })}
        />
        <input
          className="input"
          type="number"
          min={0}
          max={maxMoney}
          value={offer.money}
          onChange={(e) => onChange({ ...offer, money: Math.max(0, Math.min(maxMoney, Math.floor(Number(e.target.value) || 0))) })}
        />
      </div>
      <label className="label">Properties</label>
      <div className="offer-tiles">
        {owned.length === 0 && <span className="muted small">No properties</span>}
        {owned.map((i) => {
          const t = map.tiles[i];
          const locked = t.type === "city" && groupHasBuildings(state, t.group);
          const checked = offer.tiles.includes(i);
          return (
            <label key={i} className={classes("offer-tile-opt", checked && "checked", locked && "locked")} title={locked ? "Sell the buildings in this set first" : ""}>
              <input
                type="checkbox"
                checked={checked}
                disabled={locked}
                onChange={() => onChange({ ...offer, tiles: checked ? offer.tiles.filter((x) => x !== i) : [...offer.tiles, i] })}
              />
              <span className="chip-dot" style={{ background: tileColor(map, t) ?? "#7c8b84" }} />
              {t.name}
              {state.props[i].mortgaged && <span className="muted small"> (M)</span>}
            </label>
          );
        })}
        {pardons.map((d) => {
          const checked = offer.pardons.includes(d);
          return (
            <label key={d} className={classes("offer-tile-opt", checked && "checked")}>
              <input
                type="checkbox"
                checked={checked}
                onChange={() => onChange({ ...offer, pardons: checked ? offer.pardons.filter((x) => x !== d) : [...offer.pardons, d] })}
              />
              🎫 Free Pass
            </label>
          );
        })}
      </div>
    </div>
  );
}

export function TradeModal({
  state,
  conn,
  draft,
  onClose,
}: {
  state: GameState;
  conn: RoomConnection;
  draft: TradeDraft;
  onClose: () => void;
}) {
  const you = conn.you!;
  const others = state.players.filter((p) => p.id !== you && !p.bankrupt);
  const base = draft.base;
  const [partnerId, setPartnerId] = useState<string>(base ? (base.fromId === you ? base.toId : base.fromId) : (draft.partnerId ?? others[0]?.id ?? ""));
  const [give, setGive] = useState<TradeOffer>(base ? (base.fromId === you ? base.give : base.take) : emptyOffer());
  const [take, setTake] = useState<TradeOffer>(base ? (base.fromId === you ? base.take : base.give) : emptyOffer());
  const [note, setNote] = useState("");

  const changePartner = (id: string) => {
    setPartnerId(id);
    setTake(emptyOffer());
  };
  const empty = (o: TradeOffer) => o.money === 0 && o.tiles.length === 0 && o.pardons.length === 0;

  const submit = () => {
    conn.send({ type: "propose-trade", toId: partnerId, give, take, note, replaces: base?.id });
    onClose();
  };

  if (!others.length) {
    return (
      <Modal onClose={onClose}>
        <p>There is nobody to trade with.</p>
      </Modal>
    );
  }

  return (
    <Modal onClose={onClose} className="trade-modal">
      <h2>{draft.counter ? "Counter offer" : "New trade"}</h2>
      {!base && (
        <div className="partner-pick">
          {others.map((p) => (
            <button key={p.id} className={classes("partner", p.id === partnerId && "selected")} onClick={() => changePartner(p.id)}>
              <Avatar color={p.color} emoji={p.emoji} size={28} />
              {p.name}
            </button>
          ))}
        </div>
      )}
      <div className="trade-cols">
        <div>
          <div className="trade-col-title">You give</div>
          <OfferEditor state={state} playerId={you} offer={give} onChange={setGive} />
        </div>
        <div>
          <div className="trade-col-title">You get</div>
          {partnerId && <OfferEditor state={state} playerId={partnerId} offer={take} onChange={setTake} />}
        </div>
      </div>
      <input className="input" placeholder="Add a note (optional)" maxLength={140} value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="btn-row end">
        <button className="btn btn-ghost" onClick={onClose}>
          Cancel
        </button>
        <button className="btn btn-primary" disabled={!partnerId || (empty(give) && empty(take))} onClick={submit}>
          Send offer
        </button>
      </div>
    </Modal>
  );
}
