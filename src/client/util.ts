import { getMap } from "../shared/maps";
import type { BoardMap, GameState, Tile } from "../shared/types";

export const PALETTE = [
  "#e5484d", "#f76b15", "#f5c518", "#30a46c", "#12a594", "#0090ff", "#3e63dd", "#8e4ec6",
  "#e93d82", "#d65db1", "#a5754a", "#8da4ef", "#7ce2c0", "#ffffff", "#6e7781", "#1f2328",
];

export const EMOJIS = [
  "🌸", "🌺", "🌻", "🌵", "🍀", "🍄", "🦊", "🐼", "🐸", "🐙", "🦁", "🐯", "🐨", "🐵", "🦄", "🐲",
  "🦋", "🐝", "🐢", "🐳", "🦉", "🐧", "🐱", "🐶", "😎", "🤠", "🥷", "👑", "🤖", "👽", "👻", "💀",
  "🚀", "🛸", "🚗", "🏎️", "⛵", "✈️", "🎩", "💎", "🔥", "⚡", "🌙", "⭐", "🍕", "🍩", "🧃", "🎲",
];

export interface Profile {
  name: string;
  color: string;
  emoji: string;
}

const PROFILE_KEY = "orchid:profile";

export function loadProfile(): Profile {
  try {
    const p = JSON.parse(localStorage.getItem(PROFILE_KEY) ?? "null");
    if (p && typeof p.name === "string") return p;
  } catch {
    /* ignore */
  }
  return {
    name: "",
    color: PALETTE[Math.floor(Math.random() * 10)],
    emoji: EMOJIS[Math.floor(Math.random() * 24)],
  };
}

export function saveProfile(p: Profile) {
  localStorage.setItem(PROFILE_KEY, JSON.stringify(p));
}

export function money(n: number): string {
  const sign = n < 0 ? "-" : "";
  return `${sign}$${Math.abs(Math.round(n)).toLocaleString("en-US")}`;
}

export function mapOfState(state: GameState): BoardMap {
  return getMap(state.settings.mapId);
}

export function tileColor(map: BoardMap, tile: Tile): string | null {
  if (tile.type !== "city") return null;
  return map.groups.find((g) => g.id === tile.group)?.color ?? null;
}

export function tileIcon(map: BoardMap, tile: Tile): string {
  switch (tile.type) {
    case "city":
      return map.groups.find((g) => g.id === tile.group)?.flag ?? "🏙️";
    case "airport":
      return tile.name.toLowerCase().includes("ferry") ? "⛴️" : "✈️";
    case "utility":
      return tile.icon;
    case "start":
      return "⏩";
    case "jail":
      return "🔒";
    case "holiday":
      return "🏖️";
    case "go-to-jail":
      return "👮";
    case "card":
      return tile.deck === "fortune" ? "❔" : "🧰";
    case "tax":
      return tile.refund ? "💸" : "🧾";
  }
}

/** Grid placement of tile `i` on a board with `n` tiles (n divisible by 4). 1-based rows/cols. */
export function tileGridPos(i: number, n: number): { row: number; col: number; side: "bottom" | "left" | "top" | "right" | "corner" } {
  const s = n / 4;
  if (i === 0) return { row: 1, col: 1, side: "corner" };
  if (i < s) return { row: 1, col: i + 1, side: "top" };
  if (i === s) return { row: 1, col: s + 1, side: "corner" };
  if (i < 2 * s) return { row: 1 + (i - s), col: s + 1, side: "right" };
  if (i === 2 * s) return { row: s + 1, col: s + 1, side: "corner" };
  if (i < 3 * s) return { row: s + 1, col: s + 1 - (i - 2 * s), side: "bottom" };
  if (i === 3 * s) return { row: s + 1, col: 1, side: "corner" };
  return { row: s + 1 - (i - 3 * s), col: 1, side: "left" };
}

export const CORNER_RATIO = 1.6;

/** Center of a tile in percent of the board size. */
export function tileCenter(i: number, n: number): { x: number; y: number } {
  const s = n / 4;
  const total = 2 * CORNER_RATIO + (s - 1);
  const center = (k: number) => {
    // k is 1-based column/row index
    if (k === 1) return CORNER_RATIO / 2;
    if (k === s + 1) return total - CORNER_RATIO / 2;
    return CORNER_RATIO + (k - 2) + 0.5;
  };
  const { row, col } = tileGridPos(i, n);
  return { x: (center(col) / total) * 100, y: (center(row) / total) * 100 };
}

export function classes(...xs: (string | false | null | undefined)[]): string {
  return xs.filter(Boolean).join(" ");
}
