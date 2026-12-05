import { useEffect, useRef, useState, type ReactNode } from "react";
import type { GameState, Player } from "../shared/types";
import { CORNER_RATIO, classes, mapOfState, tileCenter, tileGridPos, tileIcon } from "./util";

/** Animate tokens step by step when they walk, jump when they teleport. */
function useDisplayedPositions(players: Player[], n: number): Record<string, number> {
  const [shown, setShown] = useState<Record<string, number>>(() =>
    Object.fromEntries(players.map((p) => [p.id, p.position])),
  );
  const timers = useRef<Record<string, ReturnType<typeof setInterval>>>({});

  const targets = players.map((p) => `${p.id}:${p.position}`).join(",");
  useEffect(() => {
    for (const p of players) {
      const from = shown[p.id];
      if (from === undefined) {
        setShown((s) => ({ ...s, [p.id]: p.position }));
        continue;
      }
      if (from === p.position) continue;
      clearInterval(timers.current[p.id]);
      const forward = (p.position - from + n) % n;
      if (forward > 0 && forward <= 12) {
        let cur = from;
        timers.current[p.id] = setInterval(() => {
          cur = (cur + 1) % n;
          setShown((s) => ({ ...s, [p.id]: cur }));
          if (cur === p.position) clearInterval(timers.current[p.id]);
        }, 140);
      } else {
        setShown((s) => ({ ...s, [p.id]: p.position }));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targets, n]);

  useEffect(() => {
    const t = timers.current;
    return () => Object.values(t).forEach(clearInterval);
  }, []);
  return shown;
}

function Buildings({ level }: { level: number }) {
  if (level === 0) return null;
  return (
    <span className="bld" aria-label={level === 5 ? "Hotel" : `${level} ${level === 1 ? "house" : "houses"}`}>
      <svg className="building-icon" viewBox="0 0 24 24" aria-hidden="true">
        {level === 5 ? <path fill="currentColor" d="M4 21V5h3V2h10v3h3v11h-6v-4h-4v4H4Zm4-14v3h2V7H8Zm4 0v3h2V7h-2Zm-4 5v3h2v-3H8Zm4 0v3h2v-3h-2Zm4 0v3h2v-3h-2Z" /> : <path fill="currentColor" d="M2 11.2 12 3l10 8.2-1.7 2.1-1.1-.9V21h-5.1v-5.7H9.9V21H4.8v-8.6l-1.1.9L2 11.2Z" />}
      </svg>
      {level > 1 && level < 5 && <span className="building-count">×{level}</span>}
    </span>
  );
}

export function Board({
  state,
  you,
  onTileClick,
  center,
  highlight,
}: {
  state: GameState;
  you: string | null;
  onTileClick: (i: number) => void;
  center: ReactNode;
  highlight?: number | null;
}) {
  const map = mapOfState(state);
  const n = map.tiles.length;
  const s = n / 4;
  const tpl = `${CORNER_RATIO}fr repeat(${s - 1}, 1fr) ${CORNER_RATIO}fr`;
  const shown = useDisplayedPositions(state.players.filter((p) => !p.bankrupt), n);
  const current = state.phase === "playing" ? state.players[state.current] : null;

  // group tokens per tile to spread them
  const perTile: Record<number, Player[]> = {};
  for (const p of state.players) {
    if (p.bankrupt) continue;
    const pos = shown[p.id] ?? p.position;
    (perTile[pos] ??= []).push(p);
  }

  return (
    <div className={classes("board", `board-${s}`)} style={{ gridTemplateColumns: tpl, gridTemplateRows: tpl }}>
      {map.tiles.map((tile, i) => {
        const { row, col, side } = tileGridPos(i, n);
        const prop = state.props[i];
        const owner = prop?.ownerId ? state.players.find((p) => p.id === prop.ownerId) : null;
        const isCorner = side === "corner";
        const price = "price" in tile ? tile.price : null;
        return (
          <button
            key={i}
            className={classes(
              "tile",
              `side-${side}`,
              `t-${tile.type}`,
              prop?.mortgaged && "mortgaged",
              highlight === i && "highlight",
              owner?.id === you && "mine",
            )}
            style={{ gridRow: row, gridColumn: col, ...(owner ? ({ "--owner": owner.color } as React.CSSProperties) : {}) }}
            onClick={() => onTileClick(i)}
            title={tile.name}
          >
            {owner && (tile.type === "city" || tile.type === "airport" || tile.type === "utility") && (
              <span className="band" style={{ background: owner.color }}>
                <Buildings level={prop?.level ?? 0} />
              </span>
            )}
            <span className="tile-body">
              {tile.type === "start" ? <><span className="start-label">START</span><span className="start-arrows">▶▶</span></> : <>
                {tile.type === "jail" && <span className="jail-caption">Passing by</span>}
                {tile.type === "jail" ? <span className="jail-bars" aria-hidden="true" /> : tile.type !== "city" && <span className="tile-icon">{tile.type === "go-to-jail" ? "☠" : tileIcon(map, tile)}</span>}
                <span className="tile-name">{tile.type === "card" ? (tile.deck === "bloom" ? "Treasure" : "Surprise") : tile.type === "jail" ? "In Prison" : tile.type === "holiday" ? "Vacation" : tile.type === "go-to-jail" ? "Go to prison" : tile.name}</span>
              </>}
              {!isCorner && price !== null && !owner && <span className="tile-price">{price}$</span>}
              {tile.type === "tax" && <span className="tile-price">{tile.percent ? `${tile.percent}%` : `${tile.amount ?? 0}$`}</span>}
            </span>
            {tile.type === "city" && <span className="city-flag" aria-hidden="true">{tileIcon(map, tile)}</span>}
            {owner && <span className="owner-mark" />}
            {prop?.mortgaged && <span className="mortgage-mark">M</span>}
          </button>
        );
      })}

      <div className="board-center" style={{ gridRow: `2 / span ${s - 1}`, gridColumn: `2 / span ${s - 1}` }}>
        {center}
      </div>

      <div className="tokens" aria-hidden="true">
        {Object.entries(perTile).flatMap(([pos, ps]) =>
          ps.map((p, k) => {
            const c = tileCenter(Number(pos), n);
            const count = ps.length;
            const angle = (k / count) * Math.PI * 2;
            const r = count > 1 ? 1.6 : 0;
            return (
              <span
                key={p.id}
                className={classes("token", current?.id === p.id && "token-current", p.jailTurns > 0 && "token-jail")}
                style={{
                  left: `calc(${c.x}% + ${Math.cos(angle) * r}%)`,
                  top: `calc(${c.y}% + ${Math.sin(angle) * r}%)`,
                  background: p.color,
                }}
              >
                {p.emoji}
              </span>
            );
          }),
        )}
      </div>
    </div>
  );
}

const PIPS: Record<number, number[]> = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};
const DIE_SIDES: Record<number, [number, number]> = {
  1: [2, 3], 2: [6, 3], 3: [2, 6], 4: [2, 1], 5: [1, 3], 6: [2, 4],
};

export function Dice({ dice, rollId }: { dice: [number, number] | null; rollId: number }) {
  const [rolling, setRolling] = useState(false);
  const [faces, setFaces] = useState<[number, number]>(dice ?? [1, 1]);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      if (dice) setFaces(dice);
      return;
    }
    if (!dice) return;
    setRolling(true);
    let k = 0;
    const id = setInterval(() => {
      k++;
      setFaces([1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)]);
      if (k >= 6) {
        clearInterval(id);
        setFaces(dice);
        setRolling(false);
      }
    }, 70);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rollId]);
  return (
    <div className={classes("dice", rolling && "rolling")} role="img" aria-label={`Dice: ${faces[0]} and ${faces[1]}`}>
      {faces.map((f, i) => (
        <div key={i} className="die-scene">
          <div className="die-cube">
            {([['top', f], ['front', DIE_SIDES[f][0]], ['right', DIE_SIDES[f][1]], ['bottom', 7 - f], ['back', 7 - DIE_SIDES[f][0]], ['left', 7 - DIE_SIDES[f][1]]] as const).map(([side, value]) => (
              <div key={side} className={`die-face die-face-${side}`}>
                {Array.from({ length: 9 }, (_, k) => (
                  <span key={k} className={classes("pip", PIPS[value].includes(k) && "on")} />
                ))}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
