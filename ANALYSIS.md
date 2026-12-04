# Richup.io: reverse-engineering notes

Sources: the public HTML and the 101 JS/CSS bundles served by richup.io (inspected 2026-12-03).
The client ships the **full game rule engine**, so the rules below come from the code itself, not guesses.

---

## 1. Tech stack

| Layer | What they use |
|---|---|
| Framework | React 19 + **TanStack Start** (SSR; `$_TSR` hydration), built with Vite |
| State | Zustand stores, Immer for state drafts, Zod for validating every socket payload |
| Realtime | **socket.io** (websocket only). Namespaces: `/api/game` (path `/api/game/socket.io/`), `/api/lobby`, plus an app socket at `/api/app/socket.io/` |
| HTTP | axios, `baseURL: /api`, cookie auth (`withCredentials`) |
| Misc libs | luxon (time), seedrandom (deterministic deck shuffle), howler (sounds), canvas-confetti, a chart lib (net-worth graph), react-toastify, dnd-kit, floating-ui, FontAwesome Pro icons |
| Third party | Sentry, PostHog, Google Tag Manager, Cloudflare Turnstile captcha, ads, Web Push |
| Theme | Dark purple UI, `theme-color #130f1d`, installable as a PWA |

## 2. Architecture (the key insight)

- The **server is authoritative**. The client sends an *intent* (e.g. `plz-roll-dices`) and the server answers with the *outcome* (e.g. `dice-rolled {dice, snapshot}`).
- The client and server run the **same deterministic reducer** (`applyServerAction(state, action) → events[]`). Each client replays server actions on its local copy instead of receiving the full state every time.
- After an action the server sends a **snapshot hash**. If the client's hash differs, it emits `request-sync` and gets `sync-game-state` (the full state).
- Card decks are shuffled with a **seeded RNG** so every client gets the same order.
- Every request goes through `emitWithAck` with a 10 s timeout. The ack looks like `{ok:true}` or `{ok:false, code, message}`.

## 3. Pages / routes

`/` (lobby + landing), `/room/:roomId` (the game), `/store`, `/store/:categoryId`, `/store/coins`, `/profile/:userId`, `/settings`, `/info`, legal pages (terms, privacy, cookies, refunds, data-deletion).

**Landing page:** "Play" (quick join), "All rooms" (live public room list over the lobby socket), "Create a private game", a "How to play" section, and links to Discord, Facebook and the blog.

## 4. Socket protocol

**Room / meta:** `enter-room`, `entered-room`, `join-game {name, appearance, bot?, captchaToken?}`, `joined-game`, `player-joined`, `player-left`, `update-game-room` → `game-room-updated`, `update-player-appearance`, `team-action` → `team-updated`, `votekick-player`, `new-votekick-request`, `player-votekicked`, `host-kick-player`, `mute-player`, `report-player`, `report-trade`, `request-clock-time` / `grant-clock-time`, `do-bankrupt`, `room-restart`, `room-deleted`, `room-not-found`, `game-error`, `game-ended`, `participant-connectivity-changed`, `request-sync` / `sync-game-state`.

**Gameplay actions in the reducer:** `start-game`, `roll-dice`, `end-turn`, `purchase-property`, `pass-property`, `upgrade-city`, `downgrade-city`, `mortgage-property`, `unmortgage-property`, `sell-property`, `pay-out-of-prison`, `use-pardon-card`, `start-auction`, `place-bid`, `end-auction`, `propose-trade`, `accept-trade`, `reject-trade`, `cancel-trade`, `set-trade-watch-state`, `set-trade-creator-state`, `player-bankrupt`, `votekick`, `host-kick`, `clock-grant-time`, `send-chat-message`, `update-settings`, `create/join/leave/delete/rename-team`, plus `debug-*` actions.

**Events the reducer emits (these feed the game log and animations):** `dice-rolled`, `player-moved {kind: walk|teleport}`, `passed-go {isExact}`, `property-purchased`, `player-paid-player`, `paid-tax`, `drew-card`, `money-event`, `sent-to-prison {reason}`, `escaped-prison {method: paid|card|doubles}`, `stayed-in-prison`, `went-to-vacation`, `property-upgraded/downgraded/mortgaged/unmortgaged/sold`, `auction-started`, `bid-placed`, `auction-won`, `auction-ended-no-bids`, `trade-proposed/accepted/rejected/cancelled`, `player-bankrupted`, `turn-ended`, `game-started`, `game-ended`.

## 5. REST endpoints (`/api`)

`/auth/self`, `/room/new?isPrivate=`, `/room/find/:id`, `/lobby/landing`, `/game/maps`, `/game/invite`, `/game/reauth`, `/game/claim-coin-reward`, `/user/:id/profile`, `/user/:id/last-games`, `/user/friends`, `/user/:id/friendship`, `/user/:id/block`, `/user/bulk`, `/user/self/update-name`, `/user/self/update-profile-picture`, `/user/settings`, `/features`, `/announcements`, `/maintenance/maintenance-info`, `/push/*`, `/keepalive`.

## 6. Room settings (host-editable in the lobby)

| Setting | Default | Options / effect |
|---|---|---|
| maxPlayers | 4 | 2–6 (7–8 is a paid store perk) |
| isPrivate | false | Invite link only |
| canBotsJoin | true | Bots fill seats (bots run on the server) |
| onlyUsers | false | Logged-in accounts only |
| shufflePlayerOrder | true | Random turn order |
| startingCash | 1500 | 500 / 1000 / 1500 / 2000 / 2500 / 3000 |
| payDoubleRentWhenOwnFullSet | false | Base rent ×2 when the owner holds the full set |
| vacationCash | false | Taxes and card payments go into a pot; landing on Vacation collects it |
| auction | false | A property the player declines goes to auction |
| noRentPaymentsWhileInPrison | false | Owners in prison collect no rent |
| mortgage | false | Allow mortgaging |
| evenBuild | true | Houses must be built and sold evenly across a set |
| teams | off | Emoji-named teams; teammates pay no rent to each other; option to balance start cash by team size |
| mapId | classic | classic, mr-worldwide, death-valley, lucky-wheel, seven-wonders |

## 7. Game rules (from the reducer)

**Turn**
- Roll 2 dice and move. Doubles give another roll. A **3rd double in a row sends you to prison**.
- After landing you can buy or pass, build, mortgage, trade and so on, then press "End turn".

**Start tile ("Go")**
- Passing it pays $200 (classic). Landing **exactly** on it pays $300.

**Tile types**
- `city`: has a `countryId` (its color set), a price, 6 rent levels (plain, 1–4 houses, hotel), a house price and a hotel price.
- `airport`: rent is 25 / 50 / 100 / 200 depending on how many airports the owner holds.
- `company`: rent is dice total × 4 / 10 / 20 depending on how many companies the owner holds.
- `corner`: go, prison, vacation, go-to-prison.
- `bonus`: treasure deck, surprise deck, tax (classic: 10% of cash), premium-tax (flat $75), tax-refund (+$50).

**Rent**
- No rent is due if the tile is unowned, mortgaged, yours, owned by a teammate, or (with that setting on) owned by someone in prison.

**Building**
- You must own the whole country. No property in the set can be mortgaged.
- With even build on, levels inside a set can differ by at most 1.
- The 5th upgrade is a hotel. Selling a building refunds half its cost.

**Mortgage**
- Pays 50% of the price. Lifting it costs 55%.
- Not allowed while the set has buildings.

**Sell to bank**
- A property with no buildings in its set can be sold back to the bank for half its price.
- A mortgaged property is sold back for $0.

**Prison**
- You stay for up to 3 turns.
- To get out: roll doubles (you move, but get no extra roll), pay **$50**, or use a **Pardon card**.
- Paying the fine or using the card ends your turn.
- When the 3 turns are up you are released and move with that roll.

**Vacation**
- Landing there skips your next turn. You also collect the pot if vacation cash is on.

**Cards**
- Two decks: Treasure and Surprise.
- Card effects: money-event, move-to-block, move-steps, move-to-next-grouped (the next airport or company), go-to-prison, get-pardon-card (only one per deck can be held), pay-each-player, collect-from-each-player, repairs (a fee per house and per hotel).

**Debt**
- If you can't afford rent, your money goes negative and `debtTo` records the creditor. Any money you earn goes to the creditor first.
- You get a 60 s grace period to raise cash (sell, mortgage, trade) or go bankrupt.

**Bankruptcy**
- Your properties return to the bank and your Pardon cards go back to their decks.
- The creditor recovers your liquidation value.

**Winning**
- The last player who isn't bankrupt wins.

**Trades**
- Either side can offer money, properties (mortgaged ones are flagged) and Pardon cards.
- No property can be traded while its set has buildings.
- There is a counter-offer ("negotiate") feature, plus a note of up to 200 characters.
- At most 5 pending trades per pair of players. Other players can watch a trade.
- Public games have **anti-collusion fairness rules**: you can't give away more than 90% of your net worth.

**Auction**
- A timed auction. Bid buttons add +2 / +10 / +100 (seven-wonders: +20 / +100 / +1000). The highest bidder wins.

**Turn clock**
- Works like a chess clock: 20 s free grace each turn, a 60 s time bank (capped at 3 min) that refills 6–20 s per turn.
- Other players can grant you +1 min.
- When your time runs out the game acts for you. You are removed after 2 turns played this way.

**Votekick**
- Needs a majority of the human players: ceil((humans+1)/2).

## 8. Maps

| Map | Tiles | Notes |
|---|---|---|
| classic | 40 | 8 countries (Brazil … USA), 4 airports, 2 companies, 3 treasure, 3 surprise, 2 taxes |
| mr-worldwide | 40 | Different country mix (India, Japan, Mexico, …) |
| death-valley | 40 | High-risk variant |
| lucky-wheel | 40 | Many bonus tiles: one whole side is cards and taxes |
| seven-wonders | 12 | Tiny board with world wonders as properties. Prices start at $2000; Go pays $1000 to land, $500 to pass; prison fine $500 |

## 9. Social and monetization (out of scope for a local build)

- Accounts, friends, profiles and game history.
- In-game chat with @mentions, mute and report.
- Push notifications and invites.
- A coin currency (the winner can claim coins) and a store: no-ads, double-coins, only-users, 7–8 players, map unlocks, dice skins, colored player tokens, flags.
- Banner and rewarded ads.

## 10. UI layout (the game page)

- **Center:** the square board, with the dice and the action buttons (roll, buy, end turn) inside it.
- **Side panels:** a player list (color, name, cash, connection status), a game log fed by the events above, chat, a trades panel, and a property detail popover (rent table, build and sell buttons).
- **Lobby view:** the settings panel, the map picker, the share link and the player seats.
- **Game over:** the winner screen, a net-worth-over-time chart and a tile heat-map.
- **Phone:** a separate layout (bottom action bar, player strip, sheets, board camera).
