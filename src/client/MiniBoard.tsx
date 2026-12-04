import type { BoardMap } from "../shared/types";
import { tileColor, tileGridPos } from "./util";

/** Small SVG thumbnail of a board. */
export function MiniBoard({ map, size = 72 }: { map: BoardMap; size?: number }) {
  const n = map.tiles.length;
  const s = n / 4;
  const cell = 100 / (s + 1);
  return (
    <svg className="mini-board" width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
      <rect x="0" y="0" width="100" height="100" rx="8" fill="#0b120f" />
      {map.tiles.map((t, i) => {
        const { row, col } = tileGridPos(i, n);
        const color =
          tileColor(map, t) ??
          (t.type === "airport" || t.type === "utility"
            ? "#5b6b63"
            : t.type === "card"
              ? "#3a2a46"
              : t.type === "tax"
                ? "#4a3a2a"
                : "#26332d");
        return (
          <rect
            key={i}
            x={(col - 1) * cell + 0.8}
            y={(row - 1) * cell + 0.8}
            width={cell - 1.6}
            height={cell - 1.6}
            rx="1.5"
            fill={color}
          />
        );
      })}
    </svg>
  );
}
