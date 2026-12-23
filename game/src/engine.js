// BotArena duel engine: sealed-bid delivery orders, deterministic from a seed.
// Rules: 30 orders (size 1-5, ceiling 8-28), each bot starts a playing with 24 capacity,
// hidden integer bid or pass, valid only if bid > cost (3/unit), bid <= ceiling and
// capacity suffices; lowest valid bid wins, ties go to the fixed seat priority below;
// winner spends capacity and earns bid - cost. The same 30 orders are played twice with
// the seats swapped (capacity reset to 24); higher total wins, equal totals draw.
export const ORDERS_PER_DUEL = 30;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;
export const TIE_PRIORITY_SEAT = "A"; // fixed: Seat A wins equal bids, shown in the UI

// Deterministic string seed -> uint32 (FNV-1a), then mulberry32 stream.
export function seedToUint32(seed) {
  let h = 0x811c9dc5;
  const s = String(seed);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
export function rngFromSeed(seed) {
  let a = seedToUint32(seed);
  return function nextRandom() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The 30 orders of a duel, generated only from the seed.
export function ordersForSeed(seed) {
  const rand = rngFromSeed("orders:" + seed);
  const orders = [];
  for (let i = 0; i < ORDERS_PER_DUEL; i++) {
    orders.push({ index: i + 1, size: 1 + Math.floor(rand() * 5), ceiling: 8 + Math.floor(rand() * 21) });
  }
  return orders;
}

export function costOf(order) { return COST_PER_UNIT * order.size; }

// Why a bid counts or not. Returns { valid, reason }.
export function validateBid(bid, order, capacityLeft) {
  if (bid === null || bid === undefined) return { valid: false, reason: "passed" };
  if (!Number.isInteger(bid)) return { valid: false, reason: "bid is not an integer" };
  if (capacityLeft < order.size) return { valid: false, reason: `only ${capacityLeft} capacity left, order needs ${order.size}` };
  if (bid <= costOf(order)) return { valid: false, reason: `bid ${bid} is not above cost ${costOf(order)}` };
  if (bid > order.ceiling) return { valid: false, reason: `bid ${bid} is above ceiling ${order.ceiling}` };
  return { valid: true, reason: "valid" };
}

function askBot(bot, state) {
  try {
    const bid = bot.decide(state);
    return bid === undefined ? null : bid;
  } catch {
    return null; // a crashing bot passes; the duel stays deterministic
  }
}

// One playing of the 30 orders: botSeatA sits in Seat A (tie priority), botSeatB in Seat B.
export function playPlaying(orders, botSeatA, botSeatB, seed, playingNumber) {
  const seats = [
    { seat: "A", bot: botSeatA, capacity: START_CAPACITY, score: 0, rand: rngFromSeed(`bot:${seed}:${playingNumber}:${botSeatA.id}`) },
    { seat: "B", bot: botSeatB, capacity: START_CAPACITY, score: 0, rand: rngFromSeed(`bot:${seed}:${playingNumber}:${botSeatB.id}`) },
  ];
  const rounds = [];
  for (const order of orders) {
    const bids = seats.map((s) => askBot(s.bot, {
      seed, playing: playingNumber, seat: s.seat, orderIndex: order.index,
      ordersLeft: ORDERS_PER_DUEL - order.index + 1,
      size: order.size, ceiling: order.ceiling, cost: costOf(order),
      capacityLeft: s.capacity, score: s.score, random: s.rand,
    }));
    const checks = seats.map((s, i) => validateBid(bids[i], order, s.capacity));
    let winner = -1;
    if (checks[0].valid && checks[1].valid) winner = bids[0] <= bids[1] ? 0 : 1; // equal -> Seat A
    else if (checks[0].valid) winner = 0;
    else if (checks[1].valid) winner = 1;
    let earn = 0;
    if (winner >= 0) {
      earn = bids[winner] - costOf(order);
      seats[winner].capacity -= order.size;
      seats[winner].score += earn;
    }
    rounds.push({
      playing: playingNumber, index: order.index, size: order.size, ceiling: order.ceiling, cost: costOf(order),
      seatA: { botId: seats[0].bot.id, bid: bids[0], valid: checks[0].valid, reason: checks[0].reason, capacityAfter: seats[0].capacity, scoreAfter: seats[0].score },
      seatB: { botId: seats[1].bot.id, bid: bids[1], valid: checks[1].valid, reason: checks[1].reason, capacityAfter: seats[1].capacity, scoreAfter: seats[1].score },
      winnerSeat: winner === -1 ? null : seats[winner].seat,
      winnerBotId: winner === -1 ? null : seats[winner].bot.id,
      earn,
      why: explainRound(order, seats, bids, checks, winner, earn),
    });
  }
  return {
    playing: playingNumber,
    seatA: botSeatA.id, seatB: botSeatB.id,
    scoreA: seats[0].score, scoreB: seats[1].score,
    capacityLeftA: seats[0].capacity, capacityLeftB: seats[1].capacity,
    rounds,
  };
}

// Plain-language reason an order was won or lost, shown in arena and replay.
export function explainRound(order, seats, bids, checks, winner, earn) {
  const name = (i) => seats[i].bot.name;
  if (winner === -1) {
    const parts = [0, 1].map((i) => bids[i] === null ? `${name(i)} passed` : `${name(i)} bid ${bids[i]} (${checks[i].reason})`);
    return `No valid bid — order goes to nobody. ${parts.join("; ")}.`;
  }
  const loser = 1 - winner;
  const head = `${name(winner)} wins, earns ${earn} (bid ${bids[winner]} − cost ${costOf(order)}), capacity −${order.size}.`;
  if (!checks[loser].valid) {
    return bids[loser] === null
      ? `${head} ${name(loser)} passed.`
      : `${head} ${name(loser)}'s bid ${bids[loser]} was invalid: ${checks[loser].reason}.`;
  }
  if (bids[0] === bids[1]) return `${head} Equal bids ${bids[0]} — fixed tie priority: Seat ${TIE_PRIORITY_SEAT} (${name(0)}) wins.`;
  return `${head} Lowest valid bid wins: ${bids[winner]} < ${bids[loser]}.`;
}

// A full duel: same orders twice, seats swapped, capacity reset. Returns the duel log.
export function runDuel(seed, botA, botB) {
  const orders = ordersForSeed(seed);
  const first = playPlaying(orders, botA, botB, seed, 1);
  const second = playPlaying(orders, botB, botA, seed, 2);
  const totalA = first.scoreA + second.scoreB;
  const totalB = first.scoreB + second.scoreA;
  const log = {
    format: "botarena-duel-log/v1",
    seed: String(seed),
    tiePrioritySeat: TIE_PRIORITY_SEAT,
    rules: { orders: ORDERS_PER_DUEL, startCapacity: START_CAPACITY, costPerUnit: COST_PER_UNIT },
    botA: { id: botA.id, name: botA.name },
    botB: { id: botB.id, name: botB.name },
    orders,
    playings: [first, second],
    totals: { [botA.id]: totalA, [botB.id]: totalB },
    result: totalA === totalB ? "draw" : totalA > totalB ? botA.id : botB.id,
  };
  log.hash = hashDuelLog(log);
  return log;
}

// Short hash of the canonical log (hash field excluded): same seed+bots -> same hash.
export function hashDuelLog(log) {
  const { hash, ...rest } = log;
  const text = canonicalJson(rest);
  let h1 = 0xdeadbeef ^ text.length, h2 = 0x41c6ce57 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0");
}

export function canonicalJson(value) {
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map((k) => JSON.stringify(k) + ":" + canonicalJson(value[k])).join(",") + "}";
  }
  return JSON.stringify(value);
}

// Developer page: export / import a full duel log as JSON, hash checked on import.
export function exportDuelLogJson(log) { return JSON.stringify(log, null, 2); }
export function importDuelLogJson(text) {
  const log = JSON.parse(text);
  if (!log || log.format !== "botarena-duel-log/v1") throw new Error("not a botarena-duel-log/v1 document");
  if (!Array.isArray(log.playings) || log.playings.length !== 2) throw new Error("log must hold exactly two playings");
  for (const p of log.playings) {
    if (!Array.isArray(p.rounds) || p.rounds.length !== ORDERS_PER_DUEL) throw new Error("each playing must hold 30 rounds");
  }
  const recomputed = hashDuelLog(log);
  if (log.hash !== recomputed) throw new Error(`hash mismatch: log says ${log.hash}, contents hash to ${recomputed}`);
  return log;
}

// Leaderboard: round-robin, every pair in both seat orders, over the given seeds.
// League points 3 per win, 1 per draw; average score is the mean duel total.
export function runLeaderboard(bots, seeds) {
  const table = new Map(bots.map((b) => [b.id, {
    botId: b.id, name: b.name, played: 0, wins: 0, draws: 0, losses: 0, points: 0, scoreSum: 0, avgScore: 0,
  }]));
  const duels = [];
  for (let i = 0; i < bots.length; i++) {
    for (let j = i + 1; j < bots.length; j++) {
      for (const seed of seeds) {
        for (const [x, y] of [[bots[i], bots[j]], [bots[j], bots[i]]]) {
          const log = runDuel(seed, x, y);
          duels.push({ seed: String(seed), botA: x.id, botB: y.id, totalA: log.totals[x.id], totalB: log.totals[y.id], result: log.result, hash: log.hash });
          for (const [bot, mine, theirs] of [[x, log.totals[x.id], log.totals[y.id]], [y, log.totals[y.id], log.totals[x.id]]]) {
            const row = table.get(bot.id);
            row.played++; row.scoreSum += mine;
            if (mine > theirs) { row.wins++; row.points += 3; }
            else if (mine === theirs) { row.draws++; row.points += 1; }
            else row.losses++;
          }
        }
      }
    }
  }
  const rows = [...table.values()];
  for (const row of rows) row.avgScore = row.played ? row.scoreSum / row.played : 0;
  rows.sort((a, b) => b.points - a.points || b.avgScore - a.avgScore || a.name.localeCompare(b.name));
  return { seeds: seeds.map(String), rows, duels };
}

// Version comparison: bot X and bot Y against the same opponents on the same seeds.
// Lists every order (playing + index) where the candidate's outcome changed.
export function compareBotVersions(botX, botY, opponents, seeds) {
  const summary = { X: { wins: 0, draws: 0, losses: 0, scoreSum: 0 }, Y: { wins: 0, draws: 0, losses: 0, scoreSum: 0 } };
  const matches = [];
  const changedOrders = [];
  for (const opponent of opponents) {
    for (const seed of seeds) {
      const logX = runDuel(seed, botX, opponent);
      const logY = runDuel(seed, botY, opponent);
      const tally = (key, log, bot) => {
        const mine = log.totals[bot.id], theirs = log.totals[opponent.id];
        summary[key].scoreSum += mine;
        if (mine > theirs) summary[key].wins++; else if (mine === theirs) summary[key].draws++; else summary[key].losses++;
        return mine;
      };
      const totalX = tally("X", logX, botX);
      const totalY = tally("Y", logY, botY);
      matches.push({
        opponentId: opponent.id, opponentName: opponent.name, seed: String(seed),
        totalX, totalY, opponentVsX: logX.totals[opponent.id], opponentVsY: logY.totals[opponent.id],
        diff: totalY - totalX,
      });
      for (let p = 0; p < 2; p++) {
        for (let r = 0; r < ORDERS_PER_DUEL; r++) {
          const rx = logX.playings[p].rounds[r];
          const ry = logY.playings[p].rounds[r];
          const outX = rx.winnerBotId === botX.id ? `won +${rx.earn}` : rx.winnerBotId === null ? "nobody" : "lost";
          const outY = ry.winnerBotId === botY.id ? `won +${ry.earn}` : ry.winnerBotId === null ? "nobody" : "lost";
          if (outX !== outY) {
            changedOrders.push({
              opponentName: opponent.name, seed: String(seed), playing: p + 1, index: r + 1,
              size: rx.size, ceiling: rx.ceiling, xOutcome: outX, yOutcome: outY,
              xBid: p === 0 ? rx.seatA.bid : rx.seatB.bid,
              yBid: p === 0 ? ry.seatA.bid : ry.seatB.bid,
            });
          }
        }
      }
    }
  }
  return { botX: { id: botX.id, name: botX.name }, botY: { id: botY.id, name: botY.name }, opponents: opponents.map((o) => o.name), seeds: seeds.map(String), summary, matches, changedOrders };
}
