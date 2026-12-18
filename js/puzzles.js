// Puzzles: ~3,700 real positions from the Lichess puzzle database
// (public domain). Your puzzle rating goes up and down as you solve them.

import { openVideo } from "./video.js";
import { papiWhy, papiFill, papiClear } from "./papi.js";
import { Chess } from "../vendor/chess.js";
import { getProgress, updateProgress } from "./library.js";
import { play, playMove } from "./sound.js";
import { $, colorName, uciToMove, moveToUci, checkSquare, resolveMove, isPromoOpen, legalDests, uciToSan, toast } from "./util.js";

export const THEME_NAMES = {
  mateIn1: "Mate in 1", mateIn2: "Mate in 2", mateIn3: "Mate in 3", mateIn4: "Mate in 4", mate: "Any checkmate",
  fork: "Forks", pin: "Pins", skewer: "Skewers", discoveredAttack: "Discovered attacks", doubleCheck: "Double check",
  hangingPiece: "Hanging pieces", trappedPiece: "Trapped pieces", sacrifice: "Sacrifices", deflection: "Deflection",
  attraction: "Attraction", clearance: "Clearance", interference: "Interference", intermezzo: "In-between moves",
  xRayAttack: "X-ray attacks", capturingDefender: "Remove the defender", quietMove: "Quiet moves",
  defensiveMove: "Defensive moves", zugzwang: "Zugzwang", promotion: "Promotion", underPromotion: "Under-promotion",
  backRankMate: "Back-rank mates", smotheredMate: "Smothered mates", kingsideAttack: "Kingside attacks",
  queensideAttack: "Queenside attacks", exposedKing: "Exposed king", advancedPawn: "Advanced pawns",
  opening: "Opening", middlegame: "Middlegame", endgame: "Endgame", rookEndgame: "Rook endgames",
  pawnEndgame: "Pawn endgames", queenEndgame: "Queen endgames", knightEndgame: "Knight endgames",
  bishopEndgame: "Bishop endgames", oneMove: "One-movers", short: "Short (2 moves)", long: "Long (3+ moves)",
  veryLong: "Very long", crushing: "Win big", advantage: "Get an advantage", equality: "Save the game",
};
export const nice = (t) => THEME_NAMES[t] ?? t.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase());

export function createPuzzles(ctx) {
  const { board } = ctx;
  let all = null;
  let puzzle = null; // { id, fen, moves[], rating, themes[] }
  let chess = null;
  let step = 0; // index into moves of the next move expected
  let result = null; // null (not finished) | "solved" | "failed"
  let scored = false;
  const scoredIds = new Set(); // a retry doesn't change your rating again
  let busy = false;
  let active = false;
  let replay = false; // replaying a finished puzzle: no rating change
  let autoTimer = null;
  let byId = null;
  let firstWrong = null; // { fen, uci, best }: your first wrong try, for GM Papi
  let firstAsk = null; // { fen, best }: the first position you had to solve
  const settings = () => ctx.settings;

  async function load() {
    if (all) return;
    const rows = await (await fetch("data/puzzles.json")).json();
    all = rows.map(([id, fen, moves, rating, themes]) => ({ id, fen, moves: moves.split(" "), rating, themes: themes.split(" ") }));
    byId = new Map(all.map((p) => [p.id, p]));
    const counts = new Map();
    for (const p of all) for (const t of p.themes) counts.set(t, (counts.get(t) ?? 0) + 1);
    const options = [...counts.entries()].filter(([, n]) => n >= 25).sort((a, b) => nice(a[0]).localeCompare(nice(b[0])));
    $("#pz-theme").innerHTML =
      `<option value="">All themes (${all.length})</option>` +
      options.map(([t, n]) => `<option value="${t}">${nice(t)} (${n})</option>`).join("");
  }

  function pick() {
    const prog = getProgress().puzzle;
    const target = prog.rating + Number($("#pz-difficulty").value);
    const theme = $("#pz-theme").value;
    const seen = new Set(prog.seen);
    let pool = all.filter((p) => (!theme || p.themes.includes(theme)) && !seen.has(p.id));
    if (!pool.length) pool = all.filter((p) => !theme || p.themes.includes(theme));
    pool.sort((a, b) => Math.abs(a.rating - target) - Math.abs(b.rating - target));
    const near = pool.slice(0, 25);
    return near[Math.floor(Math.random() * near.length)];
  }

  function cancelAuto() {
    clearTimeout(autoTimer);
    autoTimer = null;
  }

  /** Puzzles you've finished, oldest first (one entry per puzzle, latest result). */
  function done() {
    const seen = new Map();
    for (const h of getProgress().puzzle.history) {
      seen.delete(h.id);
      seen.set(h.id, h);
    }
    return [...seen.values()];
  }

  function start(p, { again = false } = {}) {
    cancelAuto();
    replay = again || (!scoredIds.has(p.id) && done().some((h) => h.id === p.id));
    puzzle = p;
    chess = new Chess(p.fen);
    step = 0;
    firstWrong = null;
    firstAsk = null;
    papiClear($("#pz-papi"));
    result = null;
    scored = scoredIds.has(p.id);
    busy = true;
    const solver = chess.turn() === "w" ? "b" : "w";
    board.setOrientation(solver);
    board.setMarks({});
    board.setArrows([]);
    board.setPosition(chess.fen());
    renderStats();
    renderMode();
    status(`Get ready…`);
    $("#pz-info").textContent = "";
    setTimeout(() => {
      if (puzzle !== p || !active) return;
      opponentMove();
      busy = false;
      firstAsk = { fen: chess.fen(), best: puzzle.moves[step] };
      status(`Find the best move for ${colorName(solver)}.`);
    }, 600);
  }

  function opponentMove() {
    const m = chess.move(uciToMove(puzzle.moves[step++]));
    board.setPosition(chess.fen(), { lastMove: m, check: checkSquare(chess), animate: true });
    playMove(m, chess.inCheck());
  }

  async function onMove(from, to) {
    const move = await resolveMove(chess.fen(), from, to);
    if (!move) return board.render();
    const expected = puzzle.moves[step];
    const trial = new Chess(chess.fen());
    const m = trial.move(move);
    const uci = moveToUci(m);
    // Any checkmate counts on the last move, even if it isn't the listed one
    const ok = uci === expected || (step === puzzle.moves.length - 1 && trial.isCheckmate());
    if (!ok) {
      firstWrong ??= { fen: chess.fen(), uci, best: expected };
      board.setPosition(trial.fen(), { lastMove: m });
      play("bad");
      board.shake();
      busy = true;
      setTimeout(() => {
        if (!active) return;
        board.setPosition(chess.fen(), { lastMove: lastMoveOf(chess), check: checkSquare(chess) });
        busy = false;
      }, 500);
      score(false);
      status(`<span class="tag-blunder">${m.san} isn't it.</span> Try again, or use Hint / Show solution.`);
      return;
    }
    chess.move(move);
    step++;
    board.setPosition(chess.fen(), { lastMove: m, check: checkSquare(chess), animate: true });
    board.setMarks({});
    playMove(m, chess.inCheck());
    if (step >= puzzle.moves.length) return solved();
    status(`<span class="tag-best">Good move!</span> Keep going…`);
    busy = true;
    setTimeout(() => {
      if (!active || !puzzle) return;
      opponentMove();
      busy = false;
      status(`Your move again.`);
    }, 450);
  }

  function lastMoveOf(c) {
    const h = c.history({ verbose: true });
    return h[h.length - 1] ?? null;
  }

  function solved() {
    const first = !scored;
    score(true);
    play("good");
    const head =
      result === "solved" && first ? `<span class="tag-best">Solved!</span>` : `<span class="tag-best">Solved</span> (not on the first try).`;
    revealInfo();
    if (firstWrong) return papiNow(head); // you tried something else first: GM Papi says why it didn't work
    offerPapi(head);
    if (settings().puzzleAutoNext) {
      const p = puzzle;
      status(`${head} Next puzzle coming… <button class="link-btn" id="pz-stay">Stay here</button>`);
      $("#pz-stay").onclick = () => {
        cancelAuto();
        status(`${head} Press Next when you're ready.`);
      };
      autoTimer = setTimeout(() => active && puzzle === p && next(), settings().puzzleDelay);
    } else status(`${head} Press Next when you're ready.`);
  }

  /** Records the first result only, like Lichess. */
  function score(won) {
    if (scored) return;
    scored = true;
    scoredIds.add(puzzle.id);
    result = won ? "solved" : "failed";
    if (replay) return; // practice run of a finished puzzle
    updateProgress((p) => {
      const pz = p.puzzle;
      const games = pz.solved + pz.failed;
      const k = games < 20 ? 40 : 20;
      const expected = 1 / (1 + 10 ** ((puzzle.rating - pz.rating) / 400));
      const before = pz.rating;
      pz.rating = Math.max(400, Math.round(pz.rating + k * ((won ? 1 : 0) - expected)));
      if (won) {
        pz.solved++;
        pz.streak++;
        pz.bestStreak = Math.max(pz.bestStreak, pz.streak);
      } else {
        pz.failed++;
        pz.streak = 0;
      }
      pz.history = [...pz.history, { id: puzzle.id, rating: pz.rating, won, at: Date.now(), pr: puzzle.rating, themes: puzzle.themes }].slice(-500);
      pz.seen = [...pz.seen, puzzle.id].slice(-1500);
      const diff = pz.rating - before;
      if (settings().showRatingToast) toast(`Puzzle rating ${pz.rating} (${diff >= 0 ? "+" : ""}${diff})`);
    });
    renderStats();
  }

  function hint() {
    if (!puzzle || busy || step >= puzzle.moves.length) return;
    const from = puzzle.moves[step].slice(0, 2);
    board.setMarks({ [from]: "hint" });
    score(false);
    status(replay ? `Move the highlighted piece.` : `Move the highlighted piece. (A hint counts as a miss.)`);
  }

  async function showSolution() {
    if (!puzzle || busy || step >= puzzle.moves.length) return;
    score(false);
    busy = true;
    board.setMarks({});
    const p = puzzle;
    while (step < p.moves.length && puzzle === p && active) {
      const san = uciToSan(chess.fen(), p.moves[step]);
      opponentMove();
      status(`Solution: ${san}`);
      await new Promise((r) => setTimeout(r, 800));
    }
    busy = false;
    if (puzzle === p) {
      status(`That was the solution. Press Retry to play it yourself, or Next puzzle.`);
      revealInfo();
      if (firstWrong) papiNow(null);
      else offerPapi(null);
    }
  }

  /** GM Papi explains now: why the solution beats your first try (or what the solution does). */
  function papiNow(head) {
    cancelAuto();
    if (head) status(`${head} Press Next when you're ready.`);
    const q = firstWrong ?? firstAsk;
    if (!q) return;
    papiFill($("#pz-papi"), papiWhy(ctx.engine, q.fen, q.best, firstWrong?.uci ?? null, { title: firstWrong ? "the solution vs your try" : "the solution" }));
  }

  /** A button to ask GM Papi why the solution works. */
  function offerPapi(head) {
    if (!firstAsk) return;
    papiClear($("#pz-papi"));
    $("#pz-papi").innerHTML = `<button class="btn small" id="pz-ask-papi"><span class="title-chip gm">GM</span> Papi: why does this work?</button>`;
    $("#pz-ask-papi").onclick = () => papiNow(autoTimer ? head : null);
  }

  function revealInfo() {
    $("#pz-info").innerHTML = `Puzzle rated ${puzzle.rating} · ${puzzle.themes.map(nice).join(", ")} · <a href="https://lichess.org/training/${puzzle.id}" target="_blank" rel="noopener">see on Lichess</a>`;
  }

  function status(html) {
    $("#pz-status").innerHTML = html;
  }

  function renderStats() {
    const pz = getProgress().puzzle;
    $("#pz-rating").textContent = pz.rating;
    $("#pz-streak").textContent = pz.streak;
    $("#pz-solved").textContent = pz.solved;
    $("#pz-history").innerHTML = pz.history
      .slice(-30)
      .map((h) => `<button class="dot ${h.won ? "won" : "lost"}" data-replay="${h.id}" title="${h.won ? "Solved" : "Missed"} · your rating ${h.rating} · tap to replay"></button>`)
      .join("");
    renderList();
    $("#pz-prev").disabled = !prevOf();
  }

  function renderList() {
    if (!byId) return;
    const list = done().slice(-40).reverse();
    $("#pz-list").innerHTML = list.length
      ? list
          .map((h) => {
            const p = byId.get(h.id);
            if (!p) return "";
            const cur = puzzle?.id === h.id ? " current" : "";
            return `<div class="pz-row${cur}">
              <span class="result ${h.won ? "win" : "loss"}">${h.won ? "✓" : "✗"}</span>
              <span class="muted small">${p.rating}</span>
              <span class="small">${p.themes.filter((t) => !["short", "long", "veryLong", "oneMove", "middlegame", "opening", "endgame", "crushing", "advantage"].includes(t)).slice(0, 3).map(nice).join(", ") || nice(p.themes[0])}</span>
              <button class="btn small" data-replay="${h.id}">${cur ? "Retry" : "Replay"}</button>
            </div>`;
          })
          .join("")
      : `<p class="muted small">Puzzles you finish show up here so you can go back to them.</p>`;
  }

  function renderMode() {
    const note = $("#pz-mode-note");
    note.hidden = !replay;
    if (replay) {
      note.innerHTML = `Replaying a finished puzzle — your rating won't change. <button class="link-btn" id="pz-new">Back to new puzzles</button>`;
      $("#pz-new").onclick = next;
    }
  }

  /** The finished puzzle before the one on the board. */
  function prevOf() {
    const list = done();
    const i = puzzle ? list.findIndex((h) => h.id === puzzle.id) : -1;
    const h = i === -1 ? list.at(-1) : list[i - 1];
    return h && byId?.get(h.id);
  }

  async function replayId(id) {
    await load();
    const p = byId.get(id);
    if (p) start(p, { again: true });
  }

  async function next() {
    cancelAuto();
    await load();
    const p = pick();
    if (!p) return status("No puzzles match that theme.");
    start(p);
  }

  $("#pz-next").onclick = next;
  $("#pz-prev").onclick = () => {
    const p = prevOf();
    if (p) start(p, { again: true });
  };
  $("#pz-auto").onchange = (e) => {
    ctx.settings.puzzleAutoNext = e.target.checked;
    ctx.saveSettings();
    if (!e.target.checked) cancelAuto();
  };
  $("[data-panel=puzzles]").addEventListener("click", (e) => {
    const b = e.target.closest("[data-replay]");
    if (b) replayId(b.dataset.replay);
    else if (e.target.closest("button") && !e.target.closest("#pz-stay")) cancelAuto();
  });
  $("#pz-hint").onclick = hint;
  $("#pz-solution").onclick = showSolution;
  $("#pz-retry").onclick = () => puzzle && start(puzzle);
  $("#pz-theme").onchange = next;

  // GM Papi's tactics videos: watch one, then practise that theme
  $("#pz-videos").closest(".card").addEventListener("click", (e) => {
    const b = e.target.closest("[data-video], [data-clip]");
    if (!b) return;
    const theme = b.dataset.theme;
    const rush = !!b.dataset.clip;
    const name = b.textContent.trim();
    openVideo(b.dataset.clip ?? `tactic-${b.dataset.video}`, b.dataset.clip?.startsWith("mate-") ? `${name} mate`.replace("mate mate", "mate") : rush && !name.startsWith("Defence") && !b.dataset.clip.startsWith("theme-") ? `Puzzle rush: ${name.toLowerCase()}` : name, {
      label: "Practise these puzzles",
      practise: async () => {
        await load();
        const sel = $("#pz-theme");
        if (![...sel.options].some((o) => o.value === theme)) sel.add(new Option(nice(theme), theme));
        sel.value = theme;
        next();
      },
    });
  });
  $("#pz-difficulty").onchange = next;
  $("#pz-analyse").onclick = () => {
    if (!puzzle) return;
    const c = new Chess(puzzle.fen);
    c.move(uciToMove(puzzle.moves[0]));
    ctx.switchMode("analysis", { fen: c.fen(), orientation: c.turn() });
  };

  return {
    dests(sq) {
      if (!puzzle || busy || isPromoOpen() || step >= puzzle.moves.length) return [];
      if (chess.get(sq)?.color !== chess.turn()) return [];
      return legalDests(chess.fen(), sq);
    },
    onMove,
    async enter(args = {}) {
      active = true;
      $("#pz-auto").checked = !!settings().puzzleAutoNext;
      if (args.theme) {
        await load();
        const sel = $("#pz-theme");
        if (![...sel.options].some((o) => o.value === args.theme)) sel.add(new Option(nice(args.theme), args.theme));
        sel.value = args.theme;
        return next();
      }
      renderStats();
      if (puzzle && chess && step > 0) {
        board.setOrientation(new Chess(puzzle.fen).turn() === "w" ? "b" : "w");
        board.setPosition(chess.fen(), { lastMove: lastMoveOf(chess), check: checkSquare(chess) });
      } else await next();
    },
    exit() {
      active = false;
      busy = false;
      cancelAuto();
      board.setMarks({});
    },
    onSettingsChanged(name) {
      if (name === "puzzleAutoNext") $("#pz-auto").checked = !!settings().puzzleAutoNext;
    },
  };
}
