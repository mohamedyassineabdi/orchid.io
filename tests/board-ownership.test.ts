import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { Board } from "../src/client/Board";
import { addPlayer, createGame } from "../src/shared/engine";

describe("board ownership", () => {
  it.each([[1, "city"], [5, "airport"], [12, "utility"]] as const)("shows the owner's color on owned %s (%s)", (index, _type) => {
    const state = createGame();
    addPlayer(state, "owner", "Owner", "#ff0000", "🙂");
    state.props[index] = { ownerId: "owner", level: 0, mortgaged: false };
    const html = renderToStaticMarkup(createElement(Board, { state, you: "owner", onTileClick: () => {}, center: null }));
    const name = index === 1 ? "Sfax" : index === 5 ? "Carthage Airport" : "Power Company";
    const tile = html.match(new RegExp(`<button[^>]*title="${name}"[^>]*>(.*?)</button>`))?.[1];
    expect(tile).toContain('class="band" style="background:#ff0000"');
  });

  it.each([[1, "1 house", false], [2, "2 houses", true], [4, "4 houses", true], [5, "Hotel", false]] as const)("labels building level %i correctly", (level, label, showsCount) => {
    const state = createGame();
    addPlayer(state, "owner", "Owner", "#ff0000", "🙂");
    state.props[1] = { ownerId: "owner", level, mortgaged: false };
    const html = renderToStaticMarkup(createElement(Board, { state, you: "owner", onTileClick: () => {}, center: null }));
    const tile = html.match(/<button[^>]*title="Sfax"[^>]*>(.*?)<\/button>/)?.[1] ?? "";
    expect(tile).toContain(`aria-label="${label}"`);
    expect(tile.includes("building-count")).toBe(showsCount);
  });
});
