// Your Rival: an opponent that measures how strong you really are, then always
// plays a little stronger — and aims at your weak spots. Win and it stretches
// further; lose and it eases off, so you're always at the edge of your ability.
//
// Strength = an adaptive tactics test + the "played like" rating of your
// reviewed games, then corrected after every Rival game (Elo on the result,
// nudged by how accurately you played).

import { Chess } from "../vendor/chess.js";
import { getProgress, updateProgress, listGames } from "./library.js";
import { strengthReport } from "./report.js";
import { play } from "./sound.js";
import { $, uciToMove, moveToUci, checkSquare, resolveMove, isPromoOpen, toast, escapeHtml, colorName } from "./util.js";
import { botFace } from "./faces.js";

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const TEST_ITEMS = 12;
const STEPS = [400, 300, 250, 200, 150, 150, 100, 100, 75, 75, 50, 50];
const TEST_SECONDS = 60;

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

const confidence = (s) => Math.round(clamp(350 / Math.sqrt(1 + s.games + (s.tested ? 3 : 0)), 40, 350) / 10) * 10;

/** The Rival as a bot for the Play page. */
export function rivalBot() {
  const s = rivalState();
  const prior = priorEstimate();
  const you = s.rating ?? prior.estimate;
  const rating = clamp(Math.round((you + s.stretch) / 10) * 10, 300, 3200);
  return { id: "rival", rival: true, name: "Rival", rating, focus: weakness(prior.report), hello: hello(s) };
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
      : "Take the 5-minute strength test first so it starts at the right level.";
    $("#rv-play").textContent = s.games ? "Play your Rival" : "Play your Rival";
    $("#rv-test").textContent = s.tested ? "Retake the strength test" : "Take the strength test";
    $("#rv-test").classList.toggle("primary", !s.tested);
    $("#rv-play").classList.toggle("primary", s.tested);
    drawChart(s.history);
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

  // ---------------------------------------------------------------- strength test

  async function startTest() {
    const all = await loadPuzzles();
    const prior = priorEstimate();
    test = { level: clamp(prior.estimate + 150, 700, 2400), i: 0, used: new Set(), log: [], all };
    $("#rv-start-card").hidden = true;
    $("#rv-test-card").hidden = false;
    nextItem();
  }

  function nextItem() {
    clearInterval(test.timer);
    if (test.i >= TEST_ITEMS) return finishTest();
    // the unused position nearest your current level
    let item = null;
    let gap = Infinity;
    for (const p of test.all) {
      if (test.used.has(p.id)) continue;
      const g = Math.abs(p.rating - test.level) + Math.random() * 40;
      if (g < gap) {
        gap = g;
        item = p;
      }
    }
    test.used.add(item.id);
    const chess = new Chess(item.fen);
    const first = chess.move(uciToMove(item.moves[0]));
    test.item = item;
    test.chess = chess;
    test.answer = item.moves[1];
    test.locked = false;
    board.setOrientation(chess.turn());
    board.setPosition(chess.fen(), { lastMove: { from: first.from, to: first.to }, check: checkSquare(chess), animate: true });
    board.setArrows([]);
    test.deadline = Date.now() + TEST_SECONDS * 1000;
    test.timer = setInterval(tickTest, 250);
    tickTest();
  }

  function tickTest() {
    if (!test) return;
    const left = Math.max(0, Math.ceil((test.deadline - Date.now()) / 1000));
    $("#rv-test-progress").textContent = `${test.i + 1} of ${TEST_ITEMS}`;
    $("#rv-test-status").textContent = `${colorName(test.chess.turn())} to move. Find the best move. ${left}s`;
    if (left <= 0 && !test.locked) answerTest(null);
  }

  function answerTest(uci) {
    if (!test || test.locked) return;
    test.locked = true;
    clearInterval(test.timer);
    let right = uci === test.answer;
    if (!right && uci) {
      const c = new Chess(test.chess.fen());
      c.move(uciToMove(uci));
      right = c.isCheckmate();
    }
    const step = STEPS[test.i] ?? 50;
    test.log.push({ rating: test.item.rating, right });
    test.level = clamp(test.level + (right ? step : -step), 400, 2900);
    test.i++;
    if (right) play("good");
    else {
      play("bad");
      board.setArrows([{ from: test.answer.slice(0, 2), to: test.answer.slice(2, 4) }]);
    }
    $("#rv-test-status").textContent = right ? "✓ Correct" : uci ? "✗ Not the best move. The arrow shows it." : "✗ Time's up. The arrow shows the best move.";
    setTimeout(() => test && active && nextItem(), right ? 700 : 1800);
  }

  function finishTest() {
    const t = test;
    test = null;
    // tactics level: the average of where the staircase settled
    const tail = [];
    const lvl = t.level;
    for (let i = t.log.length - 1; i >= 0 && tail.length < 4; i--) tail.push(t.log[i].rating);
    const tactics = Math.round((tail.reduce((a, b) => a + b, 0) / tail.length + lvl) / 2);
    const prior = priorEstimate();
    // one-move tactics flatter everyone a little; real games pull it back to earth
    const estimate = prior.games ? Math.round(0.5 * (tactics - 100) + 0.5 * prior.games) : tactics - 150;
    const rating = clamp(Math.round(estimate / 10) * 10, 300, 2800);
    save((s) => {
      s.rating = s.games >= 10 ? Math.round(0.7 * s.rating + 0.3 * rating) : rating; // later retests don't throw away your games
      s.tested = true;
      s.history = [...s.history, { at: Date.now(), rating: s.rating, test: true }].slice(-200);
    });
    const right = t.log.filter((x) => x.right).length;
    $("#rv-test-card").hidden = true;
    $("#rv-start-card").hidden = false;
    $("#rv-result").hidden = false;
    $("#rv-result").innerHTML = `<b>Your strength: ${rivalState().rating}</b> <span class="muted small">(± ${confidence(rivalState())})</span><br>
      <span class="muted small">Tactics test: ${right}/${TEST_ITEMS} right, settled around ${tactics}.
      ${prior.games ? `Your reviewed games play like ~${prior.games}.` : "Play and review a few games to make this more accurate."}
      Every Rival game sharpens the estimate.</span>`;
    board.setArrows([]);
    play("end");
    render();
  }

  function stopTest() {
    if (!test) return;
    clearInterval(test.timer);
    test = null;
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
      if (!test || test.locked || isPromoOpen()) return [];
      return test.chess.moves({ square: sq, verbose: true }).map((m) => m.to);
    },
    async onMove(from, to) {
      if (!test || test.locked) return;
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
      if (test) {
        test.locked = false;
        test.deadline = Date.now() + TEST_SECONDS * 1000;
        board.setOrientation(test.chess.turn());
        board.setPosition(test.chess.fen(), { check: checkSquare(test.chess) });
        clearInterval(test.timer);
        test.timer = setInterval(tickTest, 250);
      } else board.setPosition(new Chess().fen());
    },
    exit() {
      active = false;
      if (test) clearInterval(test.timer);
      board.setArrows([]);
    },
  };
}

