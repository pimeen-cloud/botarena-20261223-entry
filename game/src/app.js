// BotArena app: five screens driven by the real duel engine (engine.js) and bots (bots.js).
// renderArenaScreen: live duel, choose bots+seed, play/pause/step/back.
// renderReplayScreen: reopen a duel from its seed, step orders, why won/lost, seed+log hash.
// renderLeaderboardScreen: round-robin both seat orders, W/D/L, 3/1 points, average score.
// renderCompareScreen: bot version X vs Y, same 3 opponents, same seeds, changed orders listed.
// renderDeveloperScreen: bot interface docs, exportDuelLogJson / importDuelLogJson of a full log.
import {
  runDuel, runLeaderboard, compareBotVersions, exportDuelLogJson, importDuelLogJson,
  TIE_PRIORITY_SEAT, START_CAPACITY, COST_PER_UNIT, ORDERS_PER_DUEL,
} from "./engine.js";
import { BUILT_IN_BOTS, botById } from "./bots.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const params = new URLSearchParams(location.search);

const state = {
  arena: { log: null, pos: 0, timer: null },
  replay: { log: null, pos: 0 },
};

function botOptions(selectedId) {
  return BUILT_IN_BOTS.map((b) =>
    `<option value="${b.id}"${b.id === selectedId ? " selected" : ""}>${esc(b.name)}</option>`).join("");
}

function flatRounds(log) {
  return log.playings.flatMap((p) => p.rounds.map((r) => ({ ...r, seatAName: nameOf(log, r.seatA.botId), seatBName: nameOf(log, r.seatB.botId) })));
}
function nameOf(log, botId) {
  if (log.botA.id === botId) return log.botA.name;
  if (log.botB.id === botId) return log.botB.name;
  return botById(botId).name;
}

function seedHashStrip(log) {
  return `<div class="seedhash">
    <span><span class="k">Seed&nbsp;</span><span class="v">${esc(log.seed)}</span></span>
    <span><span class="k">Duel-log hash&nbsp;</span><span class="v hash">#${esc(log.hash)}</span></span>
    <span class="k">Tie priority: Seat ${TIE_PRIORITY_SEAT} · same seed + bots = same log</span>
  </div>`;
}

// Cumulative score/capacity per bot after `pos` revealed rounds.
function standingsAt(log, pos) {
  const rounds = flatRounds(log);
  const out = {};
  for (const bot of [log.botA, log.botB]) out[bot.id] = { name: bot.name, score: 0, capacity: START_CAPACITY, won: 0 };
  rounds.slice(0, pos).forEach((r, i) => {
    if (i === ORDERS_PER_DUEL) { // playing 2 starts: capacity resets to 24 for both
      out[log.botA.id].capacity = START_CAPACITY;
      out[log.botB.id].capacity = START_CAPACITY;
    }
    out[r.seatA.botId].capacity = r.seatA.capacityAfter;
    out[r.seatB.botId].capacity = r.seatB.capacityAfter;
    if (r.winnerBotId) { out[r.winnerBotId].score += r.earn; out[r.winnerBotId].won++; }
  });
  return out;
}

function orderGrids(log, pos) {
  return log.playings.map((p, pi) => {
    const cells = p.rounds.map((r, ri) => {
      const flat = pi * ORDERS_PER_DUEL + ri;
      let cls = "", label = r.index;
      if (flat < pos) {
        cls = r.winnerSeat === "A" ? "wonA" : r.winnerSeat === "B" ? "wonB" : "none";
        label = r.winnerSeat || "–";
      }
      if (flat === pos - 1) cls += " now";
      return `<span class="${cls}" title="Order ${r.index}: size ${r.size}, ceiling ${r.ceiling}">${label}</span>`;
    }).join("");
    const seatNote = pi === 0
      ? `Seat A: ${esc(nameOf(log, p.seatA))} · Seat B: ${esc(nameOf(log, p.seatB))}`
      : `Seats swapped — Seat A: ${esc(nameOf(log, p.seatA))} · Seat B: ${esc(nameOf(log, p.seatB))} · capacity reset to ${START_CAPACITY}`;
    return `<div class="gridlabel">Playing ${pi + 1} of 2 — ${seatNote}</div><div class="grid30">${cells}</div>`;
  }).join("");
}

function versusCards(log, pos) {
  const rounds = flatRounds(log);
  const cur = pos > 0 ? rounds[pos - 1] : null;
  const next = pos < rounds.length ? rounds[pos] : null;
  const shown = cur || next;
  const stand = standingsAt(log, pos);
  const card = (side) => {
    const seat = side === "A" ? shown.seatA : shown.seatB;
    const st = stand[seat.botId];
    const isWinner = cur && cur.winnerSeat === side;
    const bidHtml = !cur ? `<div class="bid">?<small> sealed</small></div>`
      : seat.bid === null ? `<div class="bid">pass</div>`
      : `<div class="bid">${seat.bid}<small> pts${seat.valid ? "" : " · invalid"}</small></div>`;
    return `<div class="botcard${isWinner ? " winner" : ""}">
      <div class="seat">Seat ${side}${side === TIE_PRIORITY_SEAT ? " · tie priority" : ""}</div>
      <div class="name">${esc(nameOf(log, seat.botId))} ${isWinner ? '<span class="badge win">won +' + cur.earn + "</span>" : ""}</div>
      ${bidHtml}
      <div class="meta">Score <b>${st.score}</b> · orders won <b>${st.won}</b> · capacity left <b>${st.capacity}</b>/${START_CAPACITY}</div>
      <div class="capbar"><i style="width:${(st.capacity / START_CAPACITY) * 100}%"></i></div>
    </div>`;
  };
  const orderHtml = shown ? `<div class="ordercard">
      <div class="sub">Playing ${shown.playing}/2 · Order ${shown.index}/${ORDERS_PER_DUEL}</div>
      <div class="big">size ${shown.size}</div>
      <div class="sub">ceiling <b>${shown.ceiling}</b> pts · cost ${shown.cost} (${COST_PER_UNIT}/unit)<br>
      valid bid: ${shown.cost + 1}–${shown.ceiling}</div>
    </div>` : "";
  const why = cur ? `<div class="why"><b>Why:</b> ${esc(cur.why)}</div>`
    : `<div class="why">Bids are sealed. Step or play to reveal order 1 — lowest valid bid wins, equal bids go to Seat ${TIE_PRIORITY_SEAT}.</div>`;
  const final = pos === rounds.length
    ? `<div class="why"><b>Duel result:</b> ${esc(log.botA.name)} ${log.totals[log.botA.id]} — ${log.totals[log.botB.id]} ${esc(log.botB.name)} · ${
        log.result === "draw" ? "draw" : esc(nameOf(log, log.result)) + " wins the duel"} (totals over both playings).</div>` : "";
  return `<div class="versus">${card("A")}${orderHtml}${card("B")}</div>${why}${final}`;
}

function roundsTable(log, pos) {
  const rows = flatRounds(log).slice(0, Math.max(pos, 0)).map((r, i) => `<tr class="${i === pos - 1 ? "now" : ""}">
    <td>P${r.playing} #${r.index}</td><td>${r.size}</td><td>${r.ceiling}</td><td>${r.cost}</td>
    <td>${esc(r.seatAName)}: ${r.seatA.bid === null ? "pass" : r.seatA.bid}${r.seatA.valid ? "" : " ✗"}</td>
    <td>${esc(r.seatBName)}: ${r.seatB.bid === null ? "pass" : r.seatB.bid}${r.seatB.valid ? "" : " ✗"}</td>
    <td>${r.winnerBotId ? esc(nameOf(log, r.winnerBotId)) + " +" + r.earn : "nobody"}</td>
    <td>${r.seatA.capacityAfter} / ${r.seatB.capacityAfter}</td>
    <td>${r.seatA.scoreAfter} / ${r.seatB.scoreAfter}</td></tr>`).join("");
  return `<div class="scroll"><table><thead><tr><th>Order</th><th>Size</th><th>Ceiling</th><th>Cost</th>
    <th>Seat A bid</th><th>Seat B bid</th><th>Winner</th><th>Capacity A/B</th><th>Playing score A/B</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="9">No orders revealed yet.</td></tr>'}</tbody></table></div>`;
}

function duelControls(prefix, botAId, botBId, seed) {
  return `<div class="controls">
    <label>Bot A (Seat A first)<select id="${prefix}-botA">${botOptions(botAId)}</select></label>
    <label>Bot B<select id="${prefix}-botB">${botOptions(botBId)}</select></label>
    <label>Seed<input id="${prefix}-seed" value="${esc(seed)}" size="14"></label>
    <button class="act" id="${prefix}-load">${prefix === "arena" ? "New duel" : "Open replay from seed"}</button>
  </div>`;
}

function readDuelChoice(prefix) {
  let a = $(prefix + "-botA").value, b = $(prefix + "-botB").value;
  if (a === b) { b = BUILT_IN_BOTS.find((x) => x.id !== a).id; $(prefix + "-botB").value = b; }
  return { botA: botById(a), botB: botById(b), seed: $(prefix + "-seed").value.trim() || "1" };
}

// ---------- Screen 1: Arena / live duel ----------
function renderArenaScreen() {
  const s = state.arena;
  if (!s.log) s.log = runDuel(params.get("seed") || "20261223", botById("taktik"), botById("taktik-v2"));
  const log = s.log, total = ORDERS_PER_DUEL * 2;
  $("screen-arena").innerHTML = `
    ${duelControls("arena", log.botA.id, log.botB.id, log.seed)}
    ${seedHashStrip(log)}
    ${versusCards(log, s.pos)}
    <div class="transport">
      <button class="ghost" id="arena-back" ${s.pos === 0 ? "disabled" : ""}>◀ Back</button>
      <button class="act" id="arena-play">${s.timer ? "❚❚ Pause" : "▶ Play"}</button>
      <button class="ghost" id="arena-step" ${s.pos >= total ? "disabled" : ""}>Step ▶</button>
      <button class="ghost" id="arena-reset">Reset</button>
      <button class="ghost" id="arena-finish">Finish</button>
      <input type="range" id="arena-scrub" min="0" max="${total}" value="${s.pos}" aria-label="Duel progress">
      <span class="pos">Order ${Math.min(s.pos, total)}/${total} revealed</span>
      <button class="ghost" id="arena-to-replay">Open in Replay →</button>
    </div>
    ${orderGrids(log, s.pos)}
    ${roundsTable(log, s.pos)}`;
  $("arena-load").onclick = () => { stopArena(); const c = readDuelChoice("arena"); s.log = runDuel(c.seed, c.botA, c.botB); s.pos = 0; renderArenaScreen(); };
  $("arena-step").onclick = () => { s.pos = Math.min(total, s.pos + 1); renderArenaScreen(); };
  $("arena-back").onclick = () => { s.pos = Math.max(0, s.pos - 1); renderArenaScreen(); };
  $("arena-reset").onclick = () => { stopArena(); s.pos = 0; renderArenaScreen(); };
  $("arena-finish").onclick = () => { stopArena(); s.pos = total; renderArenaScreen(); };
  $("arena-scrub").oninput = (e) => { s.pos = Number(e.target.value); renderArenaScreen(); };
  $("arena-play").onclick = () => {
    if (s.timer) { stopArena(); renderArenaScreen(); return; }
    if (s.pos >= total) s.pos = 0;
    s.timer = setInterval(() => {
      s.pos++;
      if (s.pos >= total) stopArena();
      renderArenaScreen();
    }, 650);
    renderArenaScreen();
  };
  $("arena-to-replay").onclick = () => {
    state.replay.log = s.log; state.replay.pos = s.pos;
    showScreen("replay"); renderReplayScreen();
  };
}
function stopArena() { if (state.arena.timer) { clearInterval(state.arena.timer); state.arena.timer = null; } }

// ---------- Screen 2: Replay from seed ----------
function renderReplayScreen() {
  const s = state.replay;
  if (!s.log) { s.log = runDuel(params.get("seed") || "20261223", botById("taktik"), botById("taktik-v2")); s.pos = 43; }
  const log = s.log, total = ORDERS_PER_DUEL * 2;
  $("screen-replay").innerHTML = `
    <h2>Replay — reopen any finished duel from its seed</h2>
    ${duelControls("replay", log.botA.id, log.botB.id, log.seed)}
    ${seedHashStrip(log)}
    ${versusCards(log, s.pos)}
    <div class="transport">
      <button class="ghost" id="replay-back" ${s.pos === 0 ? "disabled" : ""}>◀ Prev order</button>
      <button class="ghost" id="replay-step" ${s.pos >= total ? "disabled" : ""}>Next order ▶</button>
      <input type="range" id="replay-scrub" min="0" max="${total}" value="${s.pos}" aria-label="Replay position">
      <span class="pos">Order ${s.pos}/${total}</span>
    </div>
    <p class="note">Determinism check: re-running seed <b>${esc(log.seed)}</b> with ${esc(log.botA.name)} vs ${esc(log.botB.name)}
    always rebuilds this exact log — hash <b>#${esc(log.hash)}</b>. The “Why” line above explains every win and loss.</p>
    ${orderGrids(log, s.pos)}
    ${roundsTable(log, s.pos)}`;
  $("replay-load").onclick = () => { const c = readDuelChoice("replay"); s.log = runDuel(c.seed, c.botA, c.botB); s.pos = 0; renderReplayScreen(); };
  $("replay-step").onclick = () => { s.pos = Math.min(total, s.pos + 1); renderReplayScreen(); };
  $("replay-back").onclick = () => { s.pos = Math.max(0, s.pos - 1); renderReplayScreen(); };
  $("replay-scrub").oninput = (e) => { s.pos = Number(e.target.value); renderReplayScreen(); };
}

// ---------- Screen 3: Leaderboard (round-robin, both seat orders) ----------
function renderLeaderboardScreen(seeds) {
  const useSeeds = seeds || ["101", "202", "303"];
  const board = runLeaderboard(BUILT_IN_BOTS, useSeeds);
  const rows = board.rows.map((r, i) => `<tr>
    <td><b>${i + 1}. ${esc(r.name)}</b></td><td>${r.played}</td><td>${r.wins}</td><td>${r.draws}</td>
    <td>${r.losses}</td><td><b>${r.points}</b></td><td>${r.avgScore.toFixed(1)}</td></tr>`).join("");
  const duels = board.duels.map((d) => `<tr><td>${esc(d.seed)}</td>
    <td>${esc(botById(d.botA).name)} vs ${esc(botById(d.botB).name)}</td>
    <td>${d.totalA} — ${d.totalB}</td>
    <td>${d.result === "draw" ? "draw" : esc(botById(d.result).name)}</td><td>#${d.hash.slice(0, 8)}</td></tr>`).join("");
  $("screen-leaderboard").innerHTML = `
    <h2>Leaderboard — round-robin, every pair in both seat orders</h2>
    <div class="controls">
      <label>Seeds (comma separated)<input id="lb-seeds" value="${esc(useSeeds.join(","))}" size="22"></label>
      <button class="act" id="lb-run">Run round-robin</button>
      <span class="note">${BUILT_IN_BOTS.length} bots · ${board.duels.length} duels · league points: 3 per win, 1 per draw</span>
    </div>
    <div class="card" style="margin-bottom:12px"><table>
      <thead><tr><th>Bot</th><th>Played</th><th>W</th><th>D</th><th>L</th><th>Points (3/1)</th><th>Avg score</th></tr></thead>
      <tbody>${rows}</tbody></table></div>
    <h3>Every duel (seed · pairing · totals · winner · log hash)</h3>
    <div class="scroll"><table><thead><tr><th>Seed</th><th>Pairing (Seat A first)</th><th>Totals</th><th>Winner</th><th>Hash</th></tr></thead>
    <tbody>${duels}</tbody></table></div>`;
  $("lb-run").onclick = () => {
    const list = $("lb-seeds").value.split(",").map((x) => x.trim()).filter(Boolean);
    renderLeaderboardScreen(list.length ? list : ["101"]);
  };
}

// ---------- Screen 4: Version comparison (X vs Y, same 3 opponents, same seeds) ----------
function renderCompareScreen(choice) {
  const c = choice || { x: "taktik", y: "taktik-v2", opponents: ["sprint", "marge", "sparfuchs"], seeds: ["11", "22", "33", "44"] };
  const cmp = compareBotVersions(botById(c.x), botById(c.y), c.opponents.map(botById), c.seeds);
  const n = cmp.matches.length;
  const diff = cmp.summary.Y.scoreSum - cmp.summary.X.scoreSum;
  const matchRows = cmp.matches.map((m) => `<tr><td>${esc(m.opponentName)}</td><td>${esc(m.seed)}</td>
    <td>${m.totalX} <span class="note">(opp ${m.opponentVsX})</span></td>
    <td>${m.totalY} <span class="note">(opp ${m.opponentVsY})</span></td>
    <td><b>${m.diff >= 0 ? "+" : ""}${m.diff}</b></td></tr>`).join("");
  const changed = cmp.changedOrders.slice(0, 60).map((o) => `<tr class="changed">
    <td>${esc(o.opponentName)}</td><td>${esc(o.seed)}</td><td>P${o.playing} #${o.index}</td>
    <td>size ${o.size}, ceiling ${o.ceiling}</td>
    <td>${o.xBid === null ? "pass" : o.xBid} → ${esc(o.xOutcome)}</td>
    <td>${o.yBid === null ? "pass" : o.yBid} → ${esc(o.yOutcome)}</td></tr>`).join("");
  $("screen-compare").innerHTML = `
    <h2>Version comparison — same opponents, same seeds, only the bot version changes</h2>
    <div class="controls">
      <label>Version X<select id="cmp-x">${botOptions(c.x)}</select></label>
      <label>Version Y<select id="cmp-y">${botOptions(c.y)}</select></label>
      <label>Opponent 1<select id="cmp-o1">${botOptions(c.opponents[0])}</select></label>
      <label>Opponent 2<select id="cmp-o2">${botOptions(c.opponents[1])}</select></label>
      <label>Opponent 3<select id="cmp-o3">${botOptions(c.opponents[2])}</select></label>
      <label>Seeds<input id="cmp-seeds" value="${esc(c.seeds.join(","))}" size="16"></label>
      <button class="act" id="cmp-run">Compare</button>
    </div>
    <div class="statcards">
      <div class="stat"><div class="k">${esc(cmp.botX.name)} (X) · ${n} duels</div>
        <div class="n">${cmp.summary.X.wins}W ${cmp.summary.X.draws}D ${cmp.summary.X.losses}L</div>
        <div class="note">avg score ${(cmp.summary.X.scoreSum / n).toFixed(1)} · total ${cmp.summary.X.scoreSum}</div></div>
      <div class="stat"><div class="k">${esc(cmp.botY.name)} (Y) · ${n} duels</div>
        <div class="n">${cmp.summary.Y.wins}W ${cmp.summary.Y.draws}D ${cmp.summary.Y.losses}L</div>
        <div class="note">avg score ${(cmp.summary.Y.scoreSum / n).toFixed(1)} · total ${cmp.summary.Y.scoreSum}</div></div>
      <div class="stat"><div class="k">Difference Y − X</div>
        <div class="n" style="color:${diff >= 0 ? "var(--green)" : "var(--red)"}">${diff >= 0 ? "+" : ""}${diff} pts</div>
        <div class="note">${cmp.changedOrders.length} orders changed outcome</div></div>
    </div>
    <div class="card" style="margin-bottom:12px"><table>
      <thead><tr><th>Opponent</th><th>Seed</th><th>${esc(cmp.botX.name)} total</th><th>${esc(cmp.botY.name)} total</th><th>Diff</th></tr></thead>
      <tbody>${matchRows}</tbody></table></div>
    <h3>Orders where the result changed (${cmp.changedOrders.length}${cmp.changedOrders.length > 60 ? ", first 60 shown" : ""})</h3>
    <div class="scroll"><table><thead><tr><th>Opponent</th><th>Seed</th><th>Order</th><th>Task</th>
      <th>${esc(cmp.botX.name)} bid → outcome</th><th>${esc(cmp.botY.name)} bid → outcome</th></tr></thead>
      <tbody>${changed || '<tr><td colspan="6">No order changed outcome.</td></tr>'}</tbody></table></div>`;
  $("cmp-run").onclick = () => renderCompareScreen({
    x: $("cmp-x").value, y: $("cmp-y").value,
    opponents: [$("cmp-o1").value, $("cmp-o2").value, $("cmp-o3").value],
    seeds: $("cmp-seeds").value.split(",").map((x) => x.trim()).filter(Boolean),
  });
}

// ---------- Screen 5: Developer — bot interface, JSON export/import ----------
function renderDeveloperScreen() {
  const botRows = BUILT_IN_BOTS.map((b) =>
    `<tr><td><b>${esc(b.name)}</b></td><td style="text-align:left">${esc(b.blurb)}</td></tr>`).join("");
  $("screen-developer").innerHTML = `
    <h2>Developer — write a bot, export &amp; import duel logs</h2>
    <div class="cols">
      <div class="card">
        <h3 style="margin-top:0">Bot interface</h3>
        <p class="note">A bot is a JavaScript object with a <code>decide(state)</code> function. It sees only
        the order, the ceiling and its own capacity — never the opponent's bid — and returns one hidden
        integer bid or <code>null</code> to pass. The engine rejects bids that are not above cost
        (${COST_PER_UNIT}/unit), above the ceiling, or beyond remaining capacity.</p>
        <pre>// game/src/bots.js — add yours, append to BUILT_IN_BOTS
export const myBot = {
  id: "my-bot",
  name: "My Bot",
  blurb: "What it does, in one line.",
  decide(state) {
    // state: { seed, playing, seat, orderIndex,
    //   ordersLeft, size, ceiling, cost,
    //   capacityLeft, score, random }
    // random() is seeded: same seed, same stream.
    if (state.capacityLeft &lt; state.size) return null;
    const bid = state.cost + 2;
    return bid &lt;= state.ceiling ? bid : null;
  },
};</pre>
        <h3>Built-in bots</h3>
        <table><tbody>${botRows}</tbody></table>
      </div>
      <div class="card">
        <h3 style="margin-top:0">Duel log JSON — export / import</h3>
        <p class="note">Exports the current arena duel (seed, orders, both playings, every bid,
        winner, why, totals, hash). Import verifies the format and recomputes the hash before
        opening the log in Replay.</p>
        <div class="transport">
          <button class="act" id="dev-export">Export current duel ↓</button>
          <button class="ghost" id="dev-download">Download .json</button>
          <label style="text-transform:none;letter-spacing:0">Import file
            <input type="file" id="dev-file" accept=".json,application/json"></label>
        </div>
        <textarea id="dev-json" placeholder="Exported duel log JSON appears here — or paste a log and import it."></textarea>
        <div class="transport" style="margin-top:10px">
          <button class="act" id="dev-import">Import &amp; open in Replay</button>
          <span id="dev-status"></span>
        </div>
      </div>
    </div>`;
  $("dev-export").onclick = exportDuelLogToTextarea;
  $("dev-download").onclick = downloadDuelLogJson;
  $("dev-import").onclick = importDuelLogFromTextarea;
  $("dev-file").onchange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    file.text().then((text) => { $("dev-json").value = text; importDuelLogFromTextarea(); });
  };
}

function currentLog() {
  if (!state.arena.log) renderArenaScreen();
  return state.arena.log;
}
function exportDuelLogToTextarea() {
  $("dev-json").value = exportDuelLogJson(currentLog());
  $("dev-status").innerHTML = `<span class="ok">Exported seed ${esc(currentLog().seed)}, hash #${esc(currentLog().hash)}.</span>`;
}
function downloadDuelLogJson() {
  const log = currentLog();
  const url = URL.createObjectURL(new Blob([exportDuelLogJson(log)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url; a.download = `botarena-duel-${log.seed}-${log.hash}.json`; a.click();
  URL.revokeObjectURL(url);
}
function importDuelLogFromTextarea() {
  try {
    const log = importDuelLogJson($("dev-json").value);
    state.replay.log = log; state.replay.pos = ORDERS_PER_DUEL * 2;
    $("dev-status").innerHTML = `<span class="ok">Hash verified (#${esc(log.hash)}). Opening in Replay…</span>`;
    showScreen("replay"); renderReplayScreen();
  } catch (err) {
    $("dev-status").innerHTML = `<span class="err">Import rejected: ${esc(err.message)}</span>`;
  }
}

// ---------- Shell ----------
function showScreen(name) {
  document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("active", b.dataset.screen === name));
  document.querySelectorAll("section.screen").forEach((s) => s.classList.toggle("active", s.id === "screen-" + name));
}

$("rulesStrip").innerHTML =
  `<b>Rules:</b> 30 delivery orders (size 1–5, ceiling 8–28 pts) · each bot starts with <b>${START_CAPACITY} capacity</b> · ` +
  `hidden integer bid or pass · valid only if <b>cost (${COST_PER_UNIT}/unit) &lt; bid ≤ ceiling</b> with capacity to spare · ` +
  `<b>lowest valid bid wins</b>, equal bids go to <b>Seat ${TIE_PRIORITY_SEAT} (fixed tie priority)</b> · ` +
  `winner spends capacity, earns bid − cost · same orders played <b>twice, seats swapped</b> · higher total wins.`;
document.querySelectorAll("#tabs button").forEach((b) => { b.onclick = () => showScreen(b.dataset.screen); });

// Screenshot / deep-link states (?shot=arena|replay|leaderboard|compare&seed=…): real app states.
const shot = params.get("shot");
renderArenaScreen();
renderReplayScreen();
renderLeaderboardScreen();
renderCompareScreen();
renderDeveloperScreen();
if (shot === "arena") { state.arena.pos = 42; renderArenaScreen(); showScreen("arena"); }
else if (shot === "replay") { state.replay.pos = 43; renderReplayScreen(); showScreen("replay"); }
else if (shot === "leaderboard") showScreen("leaderboard");
else if (shot === "compare") showScreen("compare");
else if (shot === "developer") showScreen("developer");
