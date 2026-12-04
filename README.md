# Orchid.io

A free online property-trading board game to play with friends. Someone creates a room, sends the link, and everyone plays from their own phone or computer.

## Run it on your computer

You need [Node.js](https://nodejs.org) 20 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:5173. To try it with several players, open the room link in different browsers, or in a private window (each browser counts as a different player).

Your phone can join too if it's on the same Wi-Fi: use the "Network" address that `npm run dev` prints (for example `http://192.168.1.20:5173`).

## Put it online for free (Cloudflare)

The whole game, both the website and the game rooms, runs on Cloudflare's free plan. You don't need a credit card.

1. Create a free account at https://dash.cloudflare.com/sign-up.
2. In this folder, log in once:
   ```bash
   npx wrangler login
   ```
3. Deploy:
   ```bash
   npm run deploy
   ```
4. Wrangler prints your address, for example `https://orchid-io.<your-name>.workers.dev`. Send that to your friends.

To update the game later, run `npm run deploy` again.

**Optional:** to deploy automatically each time you push to GitHub, connect the repository in the Cloudflare dashboard under *Workers & Pages → orchid-io → Settings → Builds*.

### Why Cloudflare and not Vercel?

Game rooms need connections that stay open so every player sees moves instantly. Vercel's free plan can't keep those open. Cloudflare runs each room as a small always-on server (a *Durable Object*) and keeps its state, so a room survives refreshes and reconnections. Rooms with nobody in them are deleted after 2 days.

## How it's built

| Folder | What's inside |
|---|---|
| `src/shared/` | The game rules (`engine.ts`), the boards and cards (`maps.ts`) and shared types. Used by both the server and the browser. |
| `src/worker/` | The server. A Cloudflare Worker routes `/api/room/<id>/ws` to one Durable Object per room, which applies each player's action to the game state and sends the new state to everyone. |
| `src/client/` | The React website: home page, lobby, board, trades, chat and end screen. |
| `tests/` | Rule tests plus a simulation that plays hundreds of random games to catch bugs (`npm test`). |

The server is the only one who rolls dice and changes the game. Browsers just send actions ("roll", "buy", "bid 120") and draw the state they receive.

### Adding or changing a board

Boards live in `src/shared/maps.ts`. A board needs a multiple of 4 tiles, with Start, Jail, Holiday and Go to Jail on the four corners. Each city has a country (`group`), a price and a house price. Rents are calculated from the price. Add the new board to `MAPS` and `MAP_LIST`, and it shows up in the lobby. `npm test` checks that every board is valid.

## Credits

Flag emojis on Windows come from [Twemoji](https://github.com/twitter/twemoji) (CC-BY 4.0), via `country-flag-emoji-polyfill` (MIT).
