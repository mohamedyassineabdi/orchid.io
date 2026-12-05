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

## Put it online for free (Vercel)

The website and the game server both run on Vercel's free plan. Rooms are kept in a free Upstash Redis database that Vercel adds to the project.

1. Import this GitHub repository in Vercel (or run `npx vercel` in this folder). Every push to `main` then deploys automatically.
2. In the Vercel project, open **Storage → Create Database → Upstash for Redis**, choose the **Free** plan and the **Frankfurt (fra1)** region, and connect it to the project.
3. Redeploy (Deployments → ⋯ → Redeploy). Open `https://<your-project>.vercel.app/api/room`: it should say `"storage":"upstash"`.

Then create a room on the site and send the link to your friends.

### How the game stays in sync

Vercel can't keep a connection open between the server and each player, so every browser asks the server for news about once a second (and every 4 seconds when the tab is in the background). Your own moves show up instantly; other players' moves show up within a second.

Each check is one database command. Upstash's free plan includes 500,000 commands a month: a game with 5 players uses about 18,000 per hour, so roughly 25 hours of play a month for free. Rooms nobody touches for 2 days are deleted.

The turn timer and auctions have no background clock: the first check that arrives after a deadline applies it, which with players checking every second is on time.

## How it's built

| Folder | What's inside |
|---|---|
| `src/shared/` | The game rules (`engine.ts`), the boards and cards (`maps.ts`) and shared types. Used by both the server and the browser. |
| `api/room.ts` | The Vercel Function. Every browser request (`poll`, `join`, `action`) goes to `POST /api/room`. |
| `src/server/` | The room logic behind it (`room.ts`) and where rooms are stored: Upstash Redis on Vercel (`upstash.ts`), memory when running locally (`store.ts`). |
| `src/client/` | The React website: home page, lobby, board, trades, chat and end screen. |
| `tests/` | Rule tests, a simulation that plays hundreds of random games to catch bugs, and server tests (`npm test`). |

The server is the only one who rolls dice and changes the game. Browsers just send actions ("roll", "buy", "bid 120") and draw the state they receive. Each change bumps a version number, and the server only saves if nobody else saved first, so two players clicking at the same moment can't overwrite each other.

### Adding or changing a board

Boards live in `src/shared/maps.ts`. A board needs a multiple of 4 tiles, with Start, Jail, Holiday and Go to Jail on the four corners. Each city has a country (`group`), a price and a house price. Rents are calculated from the price. Add the new board to `MAPS` and `MAP_LIST`, and it shows up in the lobby. `npm test` checks that every board is valid.

## Credits

Flag emojis on Windows come from [Twemoji](https://github.com/twitter/twemoji) (CC-BY 4.0), via `country-flag-emoji-polyfill` (MIT).
