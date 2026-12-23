# BotArena — a replayable duel arena for autonomous bots

[![make.fun](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/pimeen-cloud/botarena-20261223-entry/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/pimeen-cloud/botarena-20261223-entry/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

Two bot strategies bid on delivery orders in sealed-bid duels. Watch a duel live,
replay a loss order by order, run a round-robin leaderboard, and compare two
versions of your bot on identical tasks. Everything is deterministic: the same
seed and the same two bots always produce exactly the same duel log, identified
by a short hash shown on the arena and replay screens.

No network requests, no build step, no dependencies — plain HTML/CSS/ES modules.

## How to open the app

Serve the `game/` folder with any static HTTP server and open it in desktop Chrome
(ES modules do not load from `file://`):

```sh
python3 -m http.server -d game 8080
# then open http://localhost:8080
```

Deep links for the screenshot states: `?shot=arena`, `?shot=replay`,
`?shot=leaderboard`, `?shot=compare`, each optionally with `&seed=<seed>`.

## The duel rules (sealed-bid delivery orders)

- A duel has exactly **30 delivery orders**. Each order needs **1–5 capacity
  units** and pays at most a **ceiling of 8–28 points**.
- Each bot starts each playing with **24 capacity units**.
- On every order both bots see the order size, the price ceiling and their own
  remaining capacity. Each submits one **hidden integer bid, or passes**.
- A bid is valid only if it is **above the bot's cost (3 points per unit)**,
  **not above the ceiling**, and the bot has **enough capacity** left.
- The **lowest valid bid wins** the order. On equal bids the fixed seat priority
  decides: **Seat A wins ties** (shown in the UI).
- The winner spends the capacity and earns **its own bid minus its cost**.
- An order with no valid bid goes to nobody.
- The same 30 orders are played **twice with the seats swapped** (capacity reset
  to 24). The higher total score wins the duel; equal totals are a draw.

## Screens

1. **Arena / live duel** — choose bot A, bot B and a seed; play, pause, step
   forward and back through all 60 orders (two playings). Both bids, the winner,
   capacity left, running score and a why-line are visible per order.
2. **Replay** — open any finished duel from its seed and step through every
   order, with why each order was won or lost. Seed and duel-log hash are shown
   large.
3. **Leaderboard** — round-robin of all built-in bots, each pair in both seat
   orders over the chosen seeds: wins, draws, losses, league points (3 per win,
   1 per draw) and average score, plus every duel with its log hash.
4. **Version comparison** — run bot version X and version Y against the same
   three opponents on the same seeds; see W/D/L, totals, the point difference,
   and the list of orders where the outcome changed.
5. **Developer** — the bot interface (below) plus JSON export and import of a
   full duel log. Import verifies the format and recomputes the log hash before
   opening it in Replay.

## Built-in bots (deterministic)

| Bot | Strategy |
| --- | --- |
| Sprint | Bids cost+1/+2 to win volume. |
| Marge | Bids ~85% of the ceiling; passes on thin margin. |
| Taktik v1 | Adapts to remaining capacity vs. orders left. |
| Taktik v2 | Taktik plus value density (profit room per unit) and endgame conversion. |
| Zufall-fix | Seeded pseudo-random bids; same seed, same bids. |
| Sparfuchs | Hoards capacity for small, rich orders; loosens late. |

## Bot interface — how to add a bot

A bot is a plain JavaScript object in `game/src/bots.js`:

```js
export const myBot = {
  id: "my-bot",            // unique, stable: it is part of the duel log
  name: "My Bot",
  blurb: "What it does, in one line.",
  decide(state) {
    // state = { seed, playing, seat, orderIndex, ordersLeft,
    //           size, ceiling, cost, capacityLeft, score, random }
    // size/ceiling: this order · cost = 3 * size
    // capacityLeft: own units left · random(): seeded stream,
    //   identical for the same seed + bot + playing on every run.
    // Return one integer bid, or null to pass.
    if (state.capacityLeft < state.size) return null;
    const bid = state.cost + 2;
    return bid <= state.ceiling ? bid : null;
  },
};
```

Append it to `BUILT_IN_BOTS` in the same file — it then appears in every
screen's bot pickers, the leaderboard and version comparison. Nothing else
changes. Keep `decide` deterministic (use `state.random`, never `Math.random`)
or replays of your duels will not reproduce.

## Duel log format

Export produces `botarena-duel-log/v1` JSON: seed, tie-priority seat, rules,
both bots, the 30 orders, both playings with every round (bids, validity and
reason, winner, earnings, capacity/score after, why-line), totals, result, and
`hash` — a short hash of the canonical log. Import rejects a log whose hash
does not match its contents.

## Repository layout

- `game/index.html` — page shell and styles.
- `game/src/engine.js` — duel engine: orders from seed, bid validation, both
  playings, log hash, leaderboard, version comparison, log export/import.
- `game/src/bots.js` — bot interface and the built-in bots.
- `game/src/app.js` — the five screens.
- `main.ts` — Node 22 entry program: copies `game/` and `screenshots/` to
  `/output` (or `$MAKEFUN_OUTPUT_DIR`) and writes `dossier.json` via the
  vendored make.fun library in `vendor/makefun-game.ts` (unchanged).
- `screenshots/` — real captures of the running app (arena cover, replay,
  leaderboard, version comparison).

## License

MIT — see `LICENSE`.
