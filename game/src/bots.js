// BotArena bot interface and the built-in reference bots (all deterministic).
//
// A bot is a plain object: { id, name, blurb, decide(state) }.
// decide(state) receives only what a bot may see on one order:
//   state = { seed, playing, seat, orderIndex, ordersLeft, size, ceiling, cost,
//             capacityLeft, score, random }
//   size/ceiling: this order; cost = 3 * size; capacityLeft: own units left;
//   random: a seeded stream (same seed + bot + playing = same numbers, every run).
// It returns one hidden integer bid, or null to pass. A bid counts only if
// cost < bid <= ceiling and capacityLeft >= size; the engine rejects the rest.
// To add a bot: write decide() below and append it to BUILT_IN_BOTS. No other file changes.

function clampBid(state, bid) {
  if (state.capacityLeft < state.size) return null;
  const low = state.cost + 1;
  if (low > state.ceiling) return null; // no bid above cost fits under the ceiling
  return Math.max(low, Math.min(state.ceiling, Math.round(bid)));
}

// Sprint: bids just above cost to win volume; passes only when it cannot bid.
export const sprintBot = {
  id: "sprint", name: "Sprint",
  blurb: "Bids cost+1 or cost+2 to win as many orders as capacity allows.",
  decide(state) {
    const margin = state.size >= 4 ? 2 : 1;
    return clampBid(state, state.cost + margin);
  },
};

// Marge: bids for margin near the ceiling; passes on thin orders.
export const margeBot = {
  id: "marge", name: "Marge",
  blurb: "Bids ~85% of the ceiling and passes when the margin per unit is thin.",
  decide(state) {
    const bid = Math.floor(state.ceiling * 0.85);
    if (bid - state.cost < 2 * state.size) return null;
    return clampBid(state, bid);
  },
};

// Taktik v1: adapts to remaining capacity versus orders left.
export const taktikBot = {
  id: "taktik", name: "Taktik v1",
  blurb: "Adapts: spends capacity freely when it is plentiful, guards it when scarce.",
  decide(state) {
    const slack = state.capacityLeft / Math.max(1, state.ordersLeft); // units per order left
    const headroom = state.ceiling - state.cost;
    if (headroom <= 0) return null;
    if (slack < 0.5 && headroom < 4) return null; // save scarce capacity for richer orders
    const share = slack >= 1.2 ? 0.25 : slack >= 0.8 ? 0.45 : 0.65;
    return clampBid(state, state.cost + Math.max(1, Math.round(headroom * share)));
  },
};

// Taktik v2: v1 plus value density. v1 undercut rich orders and left points on the
// table; v2 prices high ceiling-per-unit orders for margin, skips poor ones while
// capacity is scarce, and discounts late to convert leftover capacity into points.
export const taktikV2Bot = {
  id: "taktik-v2", name: "Taktik v2",
  blurb: "Taktik plus value density: prices rich orders for margin, skips poor ones, discounts in the endgame.",
  decide(state) {
    const headroom = state.ceiling - state.cost;
    if (headroom <= 0) return null;
    const density = headroom / state.size; // profit room per capacity unit
    const slack = state.capacityLeft / Math.max(1, state.ordersLeft);
    if (state.ordersLeft > 6 && density < 1.2 && slack < 1.0) return null;
    if (slack < 0.45 && density < 2.0) return null;
    let share = density >= 3 ? 0.65 : density >= 2 ? 0.6 : 0.7;
    if (state.ordersLeft <= 4) share *= 0.8; // endgame: convert capacity into points
    return clampBid(state, state.cost + Math.max(1, Math.round(headroom * share)));
  },
};

// Zufall-fix: seeded pseudo-random bids; identical on every replay of the seed.
export const zufallFixBot = {
  id: "zufall-fix", name: "Zufall-fix",
  blurb: "Seeded pseudo-random bid in the valid range (10% pass); same seed, same bids.",
  decide(state) {
    if (state.random() < 0.1) return null;
    const low = state.cost + 1;
    if (low > state.ceiling || state.capacityLeft < state.size) return null;
    return low + Math.floor(state.random() * (state.ceiling - low + 1));
  },
};

// Sparfuchs: hoards capacity for small, rich orders; only opens up in the endgame.
export const sparfuchsBot = {
  id: "sparfuchs", name: "Sparfuchs",
  blurb: "Hoards capacity for small rich orders; bids mid-range, loosens in the last 6 orders.",
  decide(state) {
    const headroom = state.ceiling - state.cost;
    if (headroom <= 0) return null;
    const rich = headroom >= 3 * state.size;
    if (!rich && state.ordersLeft > 6) return null;
    if (state.size >= 5 && !rich) return null;
    return clampBid(state, state.cost + Math.max(1, Math.round(headroom * 0.7)));
  },
};

export const BUILT_IN_BOTS = [sprintBot, margeBot, taktikBot, taktikV2Bot, zufallFixBot, sparfuchsBot];

export function botById(id) {
  return BUILT_IN_BOTS.find((b) => b.id === id) || BUILT_IN_BOTS[0];
}
