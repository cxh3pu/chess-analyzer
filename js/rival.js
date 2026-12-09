// Your Rival: an opponent that measures how strong you really are, then always
// plays a little stronger — and aims at your weak spots. Win and it stretches
// further; lose and it eases off, so you're always at the edge of your ability.
//
// Strength = a four-part test (tactics, defence, openings, strategy) + how you
// play in your reviewed games (by phase, endgames included), then corrected
// after every Rival game (Elo on the result, nudged by how accurately you played).

import { Chess } from "../vendor/chess.js";
import { getProgress, updateProgress, listGames } from "./library.js";
import { strengthReport, ratingFromAcpl } from "./report.js";
import { ENDGAMES } from "./endgames.js";
import { play } from "./sound.js";
import { $, uciToMove, moveToUci, checkSquare, resolveMove, isPromoOpen, toast, escapeHtml, colorName, evalScore, loadOpenings, openingAt } from "./util.js";
import { botFace } from "./faces.js";

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// The strength test's parts. steps: how far the level moves after each answer (a staircase).
const PARTS = {
  tactics: { name: "Tactics", n: 6, secs: 60, steps: [300, 250, 200, 150, 100, 75], ask: "Find the best move." },
  defence: { name: "Defence", n: 4, secs: 60, steps: [250, 200, 150, 100], ask: "One natural move here loses. Play a safe move." },
  openings: { name: "Openings", n: 3, secs: 45, steps: [250, 200, 150], ask: "Play a good opening move." },
  strategy: { name: "Strategy", n: 4, secs: 90, ask: "No tactic here. Play the move that improves your position most." },
};
const ORDER = ["tactics", "defence", "openings", "strategy"];

// Where to train each part of the profile
const TRAIN = {
  tactics: { go: "puzzles", label: "Puzzles" },
  defence: { go: "coach", tab: "coach", label: "Coach game" },
  openings: { go: "openings", tab: "courses", label: "Opening courses" },
  strategy: { go: "coach", tab: "challenge", label: "Best-move challenge" },
  endgames: { go: "endgames", label: "Endgames" },
  games: { go: "play", label: "Play more games" },
};
// The Rival's target for each part
const FOCUS_OF = { tactics: "tactics", defence: "tactics", openings: "opening", strategy: "middlegame", endgames: "endgame" };

const FOCUS_TEXT = {
  endgame: "your endgames. It trades pieces to reach one whenever it isn't worse",
  opening: "your openings. It plays less common moves early to take you out of familiar lines",
  middlegame: "your middlegames. It keeps the pieces on and the position tense",
  tactics: "your tactics. It prefers checks, captures and threats that make you calculate",
};

// ------------------------------------------------------------------ state

function rivalState() {
  return getProgress().rival ?? { rating: null, tested: false, games: 0, w: 0, d: 0, l: 0, stretch: 120, history: [], reviewed: [] };
}

function save(fn) {
  updateProgress((p) => {
    p.rival ??= { rating: null, tested: false, games: 0, w: 0, d: 0, l: 0, stretch: 120, history: [], reviewed: [] };
    fn(p.rival);
  });
}

/** What we know about you before any Rival games: { estimate, tactics, games, puzzle } */
function priorEstimate() {
  const p = getProgress();
  const r = strengthReport(listGames(), p.puzzle.history, p.puzzle.rating);
  const games = r.games >= 3 ? r.estRating : null;
  const puzzle = p.puzzle.history.length >= 25 ? p.puzzle.rating : null;
  const parts = [games, puzzle && puzzle - 150].filter((x) => x != null);
  return { estimate: parts.length ? Math.round(parts.reduce((a, b) => a + b) / parts.length) : 1000, games, puzzle, report: r };
}

/** Your weakest area, from reviewed games: "endgame" | "opening" | "middlegame" | "tactics" | null */
function weakness(report) {
  if (!report?.games) return null;
  if ((report.rates?.blunders ?? 0) + (report.rates?.hung ?? 0) >= 1.5) return "tactics";
  const ph = Object.entries(report.phases ?? {}).filter(([, v]) => v && v.n >= 15);
  if (ph.length < 2) return null;
  ph.sort((a, b) => a[1].acc - b[1].acc);
  return ph[1][1].acc - ph[0][1].acc >= 4 ? ph[0][0] : null;
}

/**
 * Your strength in six parts, each on the rating scale (null when there's nothing to go on yet).
 * The test gives tactics, defence, openings and strategy; your reviewed games add how you
 * play each phase, your endgames and your results.
 */
export function strengthProfile() {
  const s = rivalState();
  const prior = priorEstimate();
  const r = prior.report;
  const t = s.profile ?? {};
  const round = (v) => (v == null ? null : clamp(Math.round(v / 10) * 10, 300, 2800));
  // a phase from your games: your overall level, moved up or down by how that phase compares
  const phase = (ph, min = 15) => (r.games >= 3 && r.phases?.[ph]?.n >= min ? round(r.estRating + (r.phases[ph].acc - r.acc) * 25) : null);
  const mix = (a, b) => (a != null && b != null ? round((a + b) / 2) : round(a ?? b));
  const lessons = Object.values(getProgress().endgames ?? {}).filter((e) => e.done).length;
  const both = (a, b) => [a, b].filter(Boolean).join(" and ");
  return [
    { id: "tactics", name: "Tactics", value: round(t.tactics ?? (prior.puzzle != null ? prior.puzzle - 150 : null)),
      from: t.tactics != null ? "the strength test" : prior.puzzle != null ? "your puzzle rating" : "" },
    { id: "defence", name: "Defence", value: round(t.defence), from: t.defence != null ? "the strength test: spotting the move that loses" : "" },
    { id: "openings", name: "Openings", value: mix(t.openings, phase("opening")),
      from: both(t.openings != null && "the strength test", phase("opening") != null && "the openings of your games") },
    { id: "strategy", name: "Strategy", value: mix(t.strategy, phase("middlegame")),
      from: both(t.strategy != null && "the strength test", phase("middlegame") != null && "the middlegames of your games") },
    { id: "endgames", name: "Endgames", value: phase("endgame", 10),
      from: `${phase("endgame", 10) != null ? "the endgames of your games. " : ""}${lessons} of ${ENDGAMES.length} endgame lessons done` },
    { id: "games", name: "Games", value: s.games >= 3 ? mix(s.rating, prior.games) : round(prior.games),
      from: s.games >= 3 ? `your results in ${s.games} Rival games and how you played` : prior.games != null ? "how you played in your reviewed games" : "" },
  ];
}

/** One number from the profile. Games count most; the test fills in until there are enough. */
function overallEstimate() {
  const s = rivalState();
  const weight = { tactics: 1, defence: 1, openings: 0.5, strategy: 1, endgames: 0.5, games: s.games >= 3 ? 4 : 3 };
  let sum = 0;
  let w = 0;
  for (const p of strengthProfile()) {
    if (p.value == null) continue;
    sum += p.value * weight[p.id];
    w += weight[p.id];
  }
  return w ? sum / w : priorEstimate().estimate;
}

/** The part that's clearly behind the rest, if any. */
function weakestPart(profile = strengthProfile()) {
  const known = profile.filter((p) => p.value != null && p.id !== "games");
  if (known.length < 3) return null;
  const low = known.reduce((a, b) => (b.value < a.value ? b : a));
  const mean = known.reduce((a, b) => a + b.value, 0) / known.length;
  return mean - low.value >= 80 ? low : null;
}

const confidence = (s) => Math.round(clamp(350 / Math.sqrt(1 + s.games + (s.tested ? 3 : 0)), 40, 350) / 10) * 10;

/** The Rival as a bot for the Play page. */
export function rivalBot() {
  const s = rivalState();
  const prior = priorEstimate();
  const you = s.rating ?? prior.estimate;
  const rating = clamp(Math.round((you + s.stretch) / 10) * 10, 300, 3200);
  const weak = weakestPart();
  return { id: "rival", rival: true, name: "Rival", rating, focus: (weak && FOCUS_OF[weak.id]) ?? weakness(prior.report), hello: hello(s) };
}

function hello(s) {
  if (!s.games) return "Let's see what you've got.";
  if (s.w > s.l) return "You've been getting better. So have I.";
  return "Ready to try again?";
}

// ------------------------------------------------------------------ how the Rival picks a move

/**
 * Plays a little weaker or stronger to match `bot.rating`; among the moves that are
 * good enough, picks the one that's most awkward for you.
 */
export async function rivalMove(engine, fen, bot) {
  const t = bot.rating;
  const started = performance.now();
  if (t >= 2700) return engine.run(fen, { movetime: 1500 }); // beyond human level: just play the best move
  const depth = clamp(Math.round((t - 300) / 140), 1, 14);
  const res = await engine.run(fen, { depth, multipv: 5 });
  if (res.cancelled) return res;
  const me = fen.split(" ")[1];
  const lines = res.lines.filter((l) => l.pv?.[0]);
  if (lines.length < 2) return res;
  const mine = (l) => {
    const s = l.mate != null ? (l.mate > 0 ? 10000 - l.mate * 10 : -10000 - l.mate * 10) : l.cp;
    return me === "w" ? s : -s;
  };
  const best = mine(lines[0]);
  const tol = clamp(260 - t / 11, 12, 180); // how far below the best move it may go, in centipawns
  const blunder = clamp((1800 - t) / 3600, 0, 0.3); // human-style errors at lower levels
  let pick;
  if (Math.random() < blunder) pick = lines[1 + Math.floor(Math.random() * (lines.length - 1))];
  else {
    const ply = Number(fen.split(" ")[5]) * 2;
    const ok = lines.filter((l) => mine(l) >= best - tol || (best > 300 && mine(l) > 300));
    let top = -Infinity;
    ok.forEach((l, i) => {
      const v = discomfort(fen, l.pv[0], bot.focus, ply, i, mine(l)) - (best - mine(l)) * 0.35;
      if (v > top) {
        top = v;
        pick = l;
      }
    });
  }
  // think like a person: not instantly
  const wait = clamp(500 + Math.random() * 900, 0, 1600) - (performance.now() - started);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  return { ...res, best: pick?.pv[0] ?? res.best };
}

/** How awkward a move is for the other side (higher = more uncomfortable). */
function discomfort(fen, uci, focus, ply, rank, score) {
  const c = new Chess(fen);
  let m;
  try {
    m = c.move(uciToMove(uci));
  } catch {
    return -999;
  }
  const them = m.color === "w" ? "b" : "w";
  let d = 0;
  // forcing: few replies, checks, captures
  const replies = c.moves().length;
  d += (30 - Math.min(30, replies)) * (focus === "tactics" ? 1.2 : 0.6);
  if (c.inCheck()) d += focus === "tactics" ? 45 : 25;
  if (m.captured) d += 8;
  // pressure near their king
  const king = kingSquare(c, them);
  if (king) {
    const dist = Math.max(Math.abs(m.to.charCodeAt(0) - king.charCodeAt(0)), Math.abs(Number(m.to[1]) - Number(king[1])));
    if (dist <= 2) d += 12;
    if (m.piece === "p" && Math.abs(m.to.charCodeAt(0) - king.charCodeAt(0)) <= 1 && ply > 14) d += 10; // pawn storm
  }
  // trades: into the endgame if that's your weak spot, otherwise keep the tension
  const trade = m.captured && m.captured === m.piece;
  if (focus === "endgame" && score >= -30) d += trade ? 30 : m.captured ? 10 : 0;
  else if (trade) d -= m.piece === "q" ? 40 : 12;
  // openings: leave the main road early
  if (focus === "opening" && ply < 16) d += rank * 18;
  if (focus === "middlegame" && !m.captured && ply > 12) d += 6;
  return d;
}

function kingSquare(chess, color) {
  for (const row of chess.board()) for (const p of row) if (p && p.type === "k" && p.color === color) return p.square;
  return null;
}

// ------------------------------------------------------------------ results

/** After a Rival game. Returns { rating, diff, next, stretch }. */
export function recordRivalResult(bot, result, you) {
  if (result === "*") return null;
  const score = result === "1/2-1/2" ? 0.5 : (result === "1-0") === (you === "w") ? 1 : 0;
  let out = null;
  save((s) => {
    const before = s.rating ?? priorEstimate().estimate;
    const k = s.games < 5 ? 64 : s.games < 15 ? 40 : 24;
    const expected = 1 / (1 + 10 ** ((bot.rating - before) / 400));
    s.rating = clamp(Math.round(before + k * (score - expected)), 200, 3000);
    s.games++;
    s[score === 1 ? "w" : score === 0 ? "l" : "d"]++;
    // keep you at the edge: push harder after a win, ease off after a loss
    s.stretch = clamp(s.stretch + (score === 1 ? 50 : score === 0 ? -30 : 10), 0, 450);
    s.history = [...s.history, { at: Date.now(), rating: s.rating, r: score }].slice(-200);
    out = { rating: s.rating, diff: s.rating - before, next: clamp(Math.round((s.rating + s.stretch) / 10) * 10, 300, 3200), stretch: s.stretch };
  });
  return out;
}

/** After the game review: nudge your rating toward how well you actually played. */
export function rivalReviewed(gameId, summary) {
  if (!summary || summary.moves < 15 || !summary.rating) return;
  save((s) => {
    if (s.reviewed.includes(gameId) || s.rating == null) return;
    s.reviewed = [...s.reviewed, gameId].slice(-100);
    s.rating = Math.round(s.rating + 0.15 * (summary.rating - s.rating));
    if (s.history.length) s.history[s.history.length - 1].rating = s.rating;
  });
}

// ------------------------------------------------------------------ the Rival page and the strength test

export function createRival(ctx) {
  const { board } = ctx;
  let puzzles = null;
  let test = null; // { level, i, used, item, chess, answer, timer, deadline, log }
  let active = false;

  async function loadPuzzles() {
    if (!puzzles) {
      const rows = await (await fetch("data/puzzles.json")).json();
      puzzles = rows.map(([id, fen, moves, rating]) => ({ id, fen, moves: moves.split(" "), rating }));
    }
    return puzzles;
  }

  function render() {
    const s = rivalState();
    const prior = priorEstimate();
    const bot = rivalBot();
    const you = s.rating ?? prior.estimate;
    $("#rv-rating").textContent = s.rating != null ? `${s.rating}` : `~${prior.estimate}`;
    $("#rv-conf").textContent = s.rating != null ? `± ${confidence(s)}` : "estimate only";
    $("#rv-level").textContent = bot.rating;
    $("#rv-record").textContent = `${s.w}–${s.d}–${s.l}`;
    $("#rv-focus").innerHTML = bot.focus
      ? `Target: ${escapeHtml(FOCUS_TEXT[bot.focus])}.`
      : `Once a few of your games have been reviewed, it will aim at your weakest area.`;
    $("#rv-hint").textContent = s.tested
      ? `It plays at ${bot.rating}, about ${Math.max(0, bot.rating - you)} points above you. Beat it and it gets stronger.`
      : "Take the strength test first so it starts at the right level.";
    $("#rv-play").textContent = s.games ? "Play your Rival" : "Play your Rival";
    $("#rv-test").textContent = s.tested ? "Retake the strength test" : "Take the strength test";
    $("#rv-test").classList.toggle("primary", !s.tested);
    $("#rv-play").classList.toggle("primary", s.tested);
    drawChart(s.history);
    renderProfile();
  }

  function renderProfile() {
    const prof = strengthProfile();
    const weak = weakestPart(prof);
    const pct = (v) => clamp(((v - 400) / 2000) * 100, 3, 100);
    $("#rv-profile").innerHTML = prof
      .map((p) => {
        const tr = TRAIN[p.id];
        const train = `<button class="btn small" data-go="${tr.go}"${tr.tab ? ` data-tab="${tr.tab}"` : ""}>${tr.label}</button>`;
        return `<div class="pf-row${weak === p ? " weak" : ""}">
          <span class="pf-name">${p.name}</span>
          <span class="pf-bar">${p.value != null ? `<i style="width:${pct(p.value)}%"></i>` : ""}</span>
          <b>${p.value ?? "–"}</b>
          <span class="pf-from muted small">${p.value != null ? `From ${escapeHtml(p.from)}.` : p.id === "games" ? "Play and review a few games." : p.id === "endgames" ? `Reach a few endgames in reviewed games. ${escapeHtml(p.from)}.` : "Take the strength test."}
            ${weak === p ? `<b class="pf-weak">Your weakest part.</b> ${train}` : ""}</span>
        </div>`;
      })
      .join("");
  }

  function drawChart(hist) {
    const svg = $("#rv-chart");
    if (hist.length < 2) {
      svg.innerHTML = `<text x="150" y="34" text-anchor="middle" class="rv-empty">Your strength over time shows here</text>`;
      return;
    }
    const xs = hist.map((h) => h.rating);
    const lo = Math.min(...xs) - 30;
    const hi = Math.max(...xs) + 30;
    const pts = xs.map((v, i) => `${(i / (xs.length - 1)) * 300},${58 - ((v - lo) / (hi - lo)) * 54}`).join(" ");
    svg.innerHTML = `<polyline points="${pts}" fill="none" stroke="var(--accent)" stroke-width="2" vector-effect="non-scaling-stroke"/>
      <text x="2" y="10" class="rv-axis">${Math.round(hi)}</text><text x="2" y="58" class="rv-axis">${Math.round(lo)}</text>`;
  }

  // ---------------------------------------------------------------- strength test: four parts

  // a part's staircase settles on the average of where it ended and its last few positions
  function settled(log, level) {
    const tail = log.slice(-3).map((x) => x.diff);
    return tail.length ? Math.round((tail.reduce((a, b) => a + b, 0) / tail.length + level) / 2) : null;
  }

  /** Engine score for `color` (mate = ±10000), or null if the search was cut short. */
  async function scoreFor(fen, color) {
    const c = new Chess(fen);
    if (c.isCheckmate()) return c.turn() === color ? -10000 : 10000;
    if (c.isDraw() || c.isStalemate()) return 0;
    const res = await ctx.engine.run(fen, { depth: 12 });
    if (res.cancelled || !res.lines[0]) return null;
    return { score: evalScore(res.lines[0]) * (color === "w" ? 1 : -1), best: res.best ?? res.lines[0].pv?.[0] };
  }
  const num = (r) => (r == null ? null : typeof r === "number" ? r : r.score);

  /** The unused item whose difficulty is nearest the current level. */
  function nearest(pool, diff, key) {
    let pick = null;
    let gap = Infinity;
    for (const p of pool) {
      if (test.used.has(key(p))) continue;
      const g = Math.abs(diff(p) - test.level) + Math.random() * 60;
      if (g < gap) {
        gap = g;
        pick = p;
      }
    }
    if (pick) test.used.add(key(pick));
    return pick;
  }

  const sample = (arr, n) => Array.from({ length: n }, () => arr[Math.floor(Math.random() * arr.length)]);

  function replay(uci, plies) {
    const c = new Chess();
    for (const u of uci.slice(0, plies)) c.move(uciToMove(u));
    return c;
  }

  /** Builds the next position for a part: { chess, answer, diff, trap, best, lastMove }. */
  async function makeItem(id) {
    if (id === "tactics" || id === "defence") {
      for (let tries = 0; tries < 4; tries++) {
        const p = nearest(test.all, (x) => x.rating, (x) => x.id);
        if (id === "tactics") {
          const chess = new Chess(p.fen);
          const first = chess.move(uciToMove(p.moves[0]));
          return { chess, answer: p.moves[1], diff: p.rating, lastMove: { from: first.from, to: first.to } };
        }
        // the position just before the real game's losing move: you're the side about to play it
        const chess = new Chess(p.fen);
        const base = await scoreFor(p.fen, chess.turn());
        if (!test) return null;
        if (base && base.score > -250) return { chess, trap: p.moves[0], diff: p.rating, base: base.score, answer: base.best };
      }
      return null;
    }
    if (id === "openings") {
      // a position from a named line; deeper in the theory counts as harder
      const pool = sample(test.lines, 250).flatMap((o) =>
        Array.from({ length: o.uci.length - 4 }, (_, k) => ({ o, ply: k + 4 })),
      );
      const it = nearest(pool, (x) => 700 + 110 * (Math.floor(x.ply / 2) + 1), (x) => `${x.o.name}|${x.ply}`);
      const chess = replay(it.o.uci, it.ply);
      const prev = it.ply ? uciToMove(it.o.uci[it.ply - 1]) : null;
      return { chess, answer: it.o.uci[it.ply], diff: 700 + 110 * (Math.floor(it.ply / 2) + 1), lastMove: prev, name: it.o.name };
    }
    // strategy: a calm, level position where the best move is not a capture or a check
    for (let tries = 0; tries < 6; tries++) {
      const o = test.deep[Math.floor(Math.random() * test.deep.length)];
      if (test.used.has(o.name)) continue;
      test.used.add(o.name);
      const chess = replay(o.uci, o.uci.length);
      if (chess.inCheck()) continue;
      const base = await scoreFor(chess.fen(), chess.turn());
      if (!test) return null;
      if (!base || Math.abs(base.score) > 150 || !base.best) continue;
      const m = new Chess(chess.fen()).move(uciToMove(base.best));
      if (m.captured || m.san.includes("+")) continue;
      const prev = uciToMove(o.uci[o.uci.length - 1]);
      return { chess, answer: base.best, base: base.score, lastMove: prev };
    }
    return null;
  }

  async function startTest() {
    const [all, lines] = await Promise.all([loadPuzzles(), loadOpenings()]);
    const prior = priorEstimate();
    const start = clamp(prior.estimate + 150, 700, 2400);
    test = {
      part: 0, i: 0, start, level: start, used: new Set(), all,
      lines: lines.filter((o) => o.uci.length >= 6),
      deep: lines.filter((o) => o.uci.length >= 14),
      log: { tactics: [], defence: [], openings: [], strategy: [] }, results: {},
    };
    $("#rv-start-card").hidden = true;
    $("#rv-result").hidden = true;
    $("#rv-test-card").hidden = false;
    nextItem();
  }

  async function nextItem() {
    clearInterval(test.timer);
    let id = ORDER[test.part];
    if (test.i >= PARTS[id].n) {
      // this part is done: the next one starts again from your first estimate
      test.results[id] = id === "strategy" ? null : settled(test.log[id], test.level);
      test.part++;
      test.i = 0;
      test.level = test.start;
      if (test.part >= ORDER.length) return finishTest();
      id = ORDER[test.part];
    }
    const t = test;
    t.locked = true;
    t.item = null;
    board.setArrows([]);
    $("#rv-test-progress").textContent = `${PARTS[id].name} · ${t.i + 1} of ${PARTS[id].n}`;
    $("#rv-test-status").textContent = "Setting up the position…";
    const item = await makeItem(id);
    if (test !== t) return;
    if (!item) {
      // couldn't find a suitable position: count it as skipped
      t.i++;
      return nextItem();
    }
    t.item = item;
    t.chess = item.chess;
    t.locked = false;
    board.setOrientation(item.chess.turn());
    board.setPosition(item.chess.fen(), { lastMove: item.lastMove ?? null, check: checkSquare(item.chess), animate: true });
    t.deadline = Date.now() + PARTS[id].secs * 1000;
    t.timer = setInterval(tickTest, 250);
    tickTest();
  }

  function tickTest() {
    if (!test?.item || test.locked) return;
    const id = ORDER[test.part];
    const left = Math.max(0, Math.ceil((test.deadline - Date.now()) / 1000));
    $("#rv-test-status").textContent = `${colorName(test.chess.turn())} to move. ${PARTS[id].ask} ${left}s`;
    if (left <= 0) answerTest(null);
  }

  async function answerTest(uci) {
    if (!test || test.locked || !test.item) return;
    const t = test;
    t.locked = true;
    clearInterval(t.timer);
    const id = ORDER[t.part];
    const item = t.item;
    const mover = item.chess.turn();
    let after = null;
    if (uci) {
      after = new Chess(item.chess.fen());
      after.move(uciToMove(uci));
    }
    let right = false;
    let note = "";
    let loss = 300; // strategy: centipawns given away
    if (!uci) note = "Time's up.";
    else if (id === "tactics") {
      right = uci === item.answer || after.isCheckmate();
      note = right ? "Correct." : "Not the best move.";
    } else if (id === "openings" && openingAt(after.fen())) {
      right = true;
      note = `A known move (${openingAt(after.fen()).name}).`;
    } else if (id === "defence" && uci === item.trap) {
      note = "That's the move that lost in the real game.";
    } else {
      $("#rv-test-status").textContent = "Checking your move…";
      const base = id === "openings" ? num(await scoreFor(item.chess.fen(), mover)) : item.base;
      const got = num(await scoreFor(after.fen(), mover));
      if (test !== t) return;
      loss = base == null || got == null ? 300 : clamp(base - got, 0, 300);
      if (id === "strategy") {
        right = loss <= 40;
        note = loss <= 15 ? "Excellent, as good as the engine's choice." : loss <= 40 ? "A good move." : loss <= 100 ? "Playable, but there was better." : "That gives away too much.";
      } else if (id === "defence") {
        right = loss < 100;
        note = right ? "Safe." : "That loses too much.";
      } else {
        right = loss < 50;
        note = right ? "Not the usual move, but sound." : "That's not a good opening move here.";
      }
    }
    if (id === "strategy") t.log.strategy.push({ loss });
    else {
      const step = PARTS[id].steps[t.i] ?? 75;
      t.log[id].push({ diff: item.diff, right });
      t.level = clamp(t.level + (right ? step : -step), 400, 2900);
    }
    t.i++;
    play(right ? "good" : "bad");
    const show = item.answer ?? item.trap;
    if (!right && show) board.setArrows([{ from: show.slice(0, 2), to: show.slice(2, 4) }]);
    $("#rv-test-status").textContent = `${right ? "✓" : "✗"} ${note}${!right && show ? " The arrow shows a better move." : ""}`;
    setTimeout(() => test === t && active && nextItem(), right ? 900 : 2000);
  }

  function finishTest() {
    const t = test;
    test = null;
    const avgLoss = t.log.strategy.length ? t.log.strategy.reduce((a, x) => a + x.loss, 0) / t.log.strategy.length : null;
    const r = t.results;
    // one-move tactics flatter everyone a little
    const profile = {
      tactics: r.tactics != null ? r.tactics - 100 : null,
      defence: r.defence,
      openings: r.openings,
      strategy: avgLoss != null ? ratingFromAcpl(avgLoss) : null,
      at: Date.now(),
    };
    save((s) => (s.profile = profile));
    const est = overallEstimate();
    const rating = clamp(Math.round(est / 10) * 10, 300, 2800);
    save((s) => {
      s.rating = s.games >= 10 ? Math.round(0.7 * s.rating + 0.3 * rating) : rating; // later retests don't throw away your games
      s.tested = true;
      s.history = [...s.history, { at: Date.now(), rating: s.rating, test: true }].slice(-200);
    });
    const right = (id) => t.log[id].filter((x) => x.right).length;
    $("#rv-test-card").hidden = true;
    $("#rv-start-card").hidden = false;
    $("#rv-result").hidden = false;
    $("#rv-result").innerHTML = `<b>Your strength: ${rivalState().rating}</b> <span class="muted small">(± ${confidence(rivalState())})</span><br>
      <span class="muted small">Tactics ${right("tactics")}/${t.log.tactics.length}, defence ${right("defence")}/${t.log.defence.length}, openings ${right("openings")}/${t.log.openings.length}${avgLoss != null ? `, strategy: you gave away ${Math.round(avgLoss)} centipawns a move on average` : ""}.
      Your strength profile below shows each part. Every Rival game sharpens the estimate.</span>`;
    board.setArrows([]);
    play("end");
    render();
  }

  function stopTest() {
    if (!test) return;
    clearInterval(test.timer);
    test = null;
    ctx.engine.stop();
    $("#rv-test-card").hidden = true;
    $("#rv-start-card").hidden = false;
    board.setArrows([]);
    board.setPosition(new Chess().fen());
  }

  $("#rv-test").onclick = startTest;
  $("#rv-test-stop").onclick = stopTest;
  $("#rv-test-skip").onclick = () => answerTest(null);
  $("#rv-play").onclick = () => {
    let color = $("#rv-color").value;
    if (color === "random") color = Math.random() < 0.5 ? "w" : "b";
    ctx.switchMode("analysis", { rival: true, color, tc: $("#rv-tc").value, blind: $("#rv-blind").value });
  };

  return {
    dests(sq) {
      if (!test?.item || test.locked || isPromoOpen()) return [];
      return test.chess.moves({ square: sq, verbose: true }).map((m) => m.to);
    },
    async onMove(from, to) {
      if (!test?.item || test.locked) return;
      const mv = await resolveMove(test.chess.fen(), from, to);
      if (!mv) return board.render();
      const c = new Chess(test.chess.fen());
      const m = c.move(mv);
      board.setPosition(c.fen(), { lastMove: m, check: checkSquare(c) });
      answerTest(moveToUci(mv));
    },
    enter() {
      active = true;
      $("#rv-face").innerHTML = botFace("rival", "Your Rival");
      render();
      if (test?.item) {
        test.locked = false;
        test.deadline = Date.now() + PARTS[ORDER[test.part]].secs * 1000;
        board.setOrientation(test.chess.turn());
        board.setPosition(test.chess.fen(), { check: checkSquare(test.chess) });
        clearInterval(test.timer);
        test.timer = setInterval(tickTest, 250);
      } else if (!test) board.setPosition(new Chess().fen());
    },
    exit() {
      active = false;
      if (test) clearInterval(test.timer);
      board.setArrows([]);
    },
  };
}

