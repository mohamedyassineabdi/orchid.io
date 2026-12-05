import { describe, expect, it } from "vitest";
import { tileGridPos, tileCenter } from "../src/client/util";
import { getMap } from "../src/shared/maps";

describe("board layout", () => {
  it.each([16, 40])("places Start top left and proceeds clockwise on a %i tile board", (size) => {
    const side = size / 4;
    expect(tileGridPos(0, size)).toMatchObject({ row: 1, col: 1 });
    expect(tileGridPos(side, size)).toMatchObject({ row: 1, col: side + 1 });
    expect(tileGridPos(side * 2, size)).toMatchObject({ row: side + 1, col: side + 1 });
    expect(tileGridPos(side * 3, size)).toMatchObject({ row: side + 1, col: 1 });
    expect(tileCenter(1, size).x).toBeGreaterThan(tileCenter(0, size).x);
  });

  it("keeps Tunisia and Palestine alongside the reference country sets", () => {
    const map = getMap("world");
    expect(map.groups.map((group) => group.id)).toEqual(["tunisia", "palestine", "italy", "germany", "china", "france", "uk", "usa"]);
    expect(map.tiles).toHaveLength(40);
  });
});
