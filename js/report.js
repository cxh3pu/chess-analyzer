// Works out how well you play from your reviewed games and puzzles:
// accuracy by game phase, what kind of mistakes you make, an estimated
// rating, and what to practise next.
//
// All numbers are estimates from Stockfish's evaluation of your moves.
// They get more reliable the more reviewed games there are.

import { Chess } from "../vendor/chess.js";
import { winPct, evalScore, uciToMove, uciToSan } from "./util.js";
import { gradeMove, badTag } from "./judge.js";

/**
 * Grades each move of a main line whose nodes already carry eval and best
 * (from a review): sets node.drop (winning chances lost) and node.tag.
 * isBook(fen) says whether a position is a known opening position.
 */
export function classifyLine(line, isBook = () => false) {
  for (const [i, node] of line.slice(1).entries()) {
    const before = winPct(node.parent.eval);
    const after = winPct(node.eval);
    node.drop = Math.max(0, node.move.color === "w" ? before - after : after - before);
    const beforeLine = node.parent.eval && { ...node.parent.eval, pv: node.parent.eval.pv ?? (node.parent.best ? [node.parent.best] : []) };
    const g = gradeMove({
      fen: node.parent.fen,
      uci: node.uci,
      before: beforeLine ? [beforeLine] : [],
      after: node.eval,
      book: i < 30 && isBook(node.fen),
    });
    // the cut-offs come from Settings → Analysis → Move grading
    node.tag = badTag(node.drop) ?? (node.uci === node.parent.best && g.tag === "excellent" ? "best" : g.tag);
    // A miss: the opponent's last move was a mistake or blunder that left you clearly better,
    // and your move gave a real part of that back without being a blunder itself
    const theirs = node.parent.move ? node.parent.tag : null;
    const yourChances = node.move.color === "w" ? before : 100 - before;
    if ((node.tag === "inaccuracy" || node.tag === "mistake") && (theirs === "mistake" || theirs === "blunder") && yourChances >= 60) node.tag = "miss";
  }
}

const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
export const PHASES = ["opening", "middlegame", "endgame"];
export const PHASE_NAME = { opening: "Opening", middlegame: "Middlegame", endgame: "Endgame" };

/** "opening" for the first 12 moves (unless it's already an endgame), "endgame" when few pieces are left. */
export function phaseOf(fen, ply) {
  const board = fen.split(" ")[0];
  let material = 0;
  let queens = 0;
  for (const ch of board) {
    const t = ch.toLowerCase();
    if ("nbrq".includes(t)) material += VALUE[t];
    if (t === "q") queens++;
  }
  if (material <= 26 || (queens === 0 && material <= 32)) return "endgame";
  if (ply <= 24) return "opening";
  return "middlegame";
}

const clampCp = (e) => Math.max(-1000, Math.min(1000, evalScore(e)));
export const moveAccuracy = (drop) => Math.min(100, Math.max(0, 103.1668 * Math.exp(-0.04354 * drop) - 3.1669));

/** Rough rating from average centipawn loss. A guide, not an official rating. */
export function ratingFromAcpl(acpl) {
  if (acpl == null) return null;
  const r = 3100 * Math.exp(-0.01 * acpl);
  return Math.round(Math.min(2700, Math.max(400, r)) / 50) * 50;
}

function isCapture(fen, uci) {
  if (!uci) return false;
  try {
    return !!new Chess(fen).move(uciToMove(uci)).captured;
  } catch {
    return false;
  }
}

/**
 * One record per move of a reviewed main line (nodes must have eval, best, drop, tag).
 * Kept small so hundreds of games fit in the browser's storage.
 */
export function moveRecords(line, clocks = null) {
  const out = [];
  const timed = clocks && clocks.length >= line.length - 1;
  for (const node of line.slice(1)) {
    const mover = node.move.color;
    const sign = mover === "w" ? 1 : -1;
    const ply = out.length + 1;
    const before = node.parent.eval;
    const after = node.eval;
    const cpl = Math.max(0, (clampCp(before) - clampCp(after)) * sign);
    const err = node.tag === "mistake" || node.tag === "blunder" || node.tag === "miss";
    out.push({
      ply,
      c: mover,
      ph: phaseOf(node.parent.fen, ply),
      cpl: Math.round(cpl),
      drop: Math.round(node.drop ?? 0),
      tag: node.tag ?? null,
      // the best move won material or mated and you missed it
      missedWin: err && (isCapture(node.parent.fen, node.parent.best) || (before?.mate ?? 0) * sign > 0) ? 1 : 0,
      missedMate: (before?.mate ?? 0) * sign > 0 && !((after?.mate ?? 0) * sign > 0) && !(after?.mate === 0) ? 1 : 0,
      // after your move the opponent could take something / mate you
      hung: err && isCapture(node.fen, node.best) ? 1 : 0,
      allowedMate: (after?.mate ?? 0) * sign < 0 && !((before?.mate ?? 0) * sign < 0) ? 1 : 0,
      win: Math.round(mover === "w" ? winPct(after) : 100 - winPct(after)), // your winning chances after the move
      ...(timed ? { t: clocks[ply - 1] } : {}), // seconds left on your clock after the move
    });
  }
  return out;
}

/** Summary of one side's play in one game. */
export function gameSummary(records, color) {
  const mine = records.filter((r) => r.c === color);
  if (!mine.length) return null;
  const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const phases = {};
  for (const ph of PHASES) {
    const rs = mine.filter((r) => r.ph === ph);
    phases[ph] = rs.length ? { acc: Math.round(avg(rs.map((r) => moveAccuracy(r.drop)))), n: rs.length, acpl: Math.round(avg(rs.map((r) => r.cpl))) } : null;
  }
  const acpl = Math.round(avg(mine.map((r) => Math.min(r.cpl, 1000))));
  const count = (k) => mine.filter((r) => r.tag === k).length;
  return {
    moves: mine.length,
    acc: Math.round(avg(mine.map((r) => moveAccuracy(r.drop)))),
    acpl,
    rating: ratingFromAcpl(acpl),
    phases,
    best: count("best") + count("brilliant") + count("great"),
    brilliant: count("brilliant"),
    inaccuracies: count("inaccuracy"),
    mistakes: count("mistake"),
    misses: count("miss"),
    blunders: count("blunder"),
    missedWin: mine.reduce((a, r) => a + r.missedWin, 0),
    missedMate: mine.reduce((a, r) => a + r.missedMate, 0),
    hung: mine.reduce((a, r) => a + r.hung, 0),
    allowedMate: mine.reduce((a, r) => a + r.allowedMate, 0),
    peak: Math.max(...mine.map((r) => r.win)),
    low: Math.min(...mine.map((r) => r.win)),
    // mistakes and blunders made with under 30 seconds left (games with clock times only)
    ...(mine.some((r) => r.t != null)
      ? { timed: 1, timeErr: mine.filter((r) => r.t != null && r.t < 30 && (r.tag === "mistake" || r.tag === "blunder" || r.tag === "miss")).length }
      : {}),
  };
}

// ---------------------------------------------------------------- saved reviews, turning points, reasons

/** Clock times from a PGN with [%clk h:mm:ss] comments (Chess.com, Lichess): seconds left after each move, or null. */
export function clocksFromPgn(pgn) {
  const out = [...String(pgn).matchAll(/\[%clk\s+(\d+):(\d+):(\d+(?:\.\d+)?)\]/g)].map((m) => Math.round(+m[1] * 3600 + +m[2] * 60 + +m[3]));
  return out.length ? out : null;
}

/** The engine's verdict on every position of a reviewed main line, small enough to keep with the game. */
export function encodeEvals(line) {
  return line.map((n) => {
    const e = n.eval ?? { cp: 0 };
    const v = e.mate != null ? (e.mate === 0 ? `m0${e.winner ?? ""}` : `m${e.mate}`) : Math.round(e.cp ?? 0);
    return n.best ? [v, n.best] : [v];
  });
}

/** Puts saved verdicts back on a main line. False if they don't fit (the moves changed). */
export function applyEvals(line, evals) {
  if (!Array.isArray(evals) || evals.length !== line.length) return false;
  for (const [i, node] of line.entries()) {
    const [v, best] = evals[i];
    node.eval = typeof v === "number" ? { cp: v } : v.startsWith("m0") ? { mate: 0, winner: v.slice(2) || undefined } : { mate: Number(v.slice(1)) };
    node.best = best ?? null;
  }
  return true;
}

/** Your winning chances (0–100) at a node, from `color`'s side. */
const chancesFor = (node, color) => (color === "w" ? winPct(node.eval) : 100 - winPct(node.eval));

/**
 * Where a game went wrong for `color`:
 *  turn  – the move that decided it: after it you never got back to level, or, if you didn't lose, your worst move
 *  began – the first move of the slide before it, when the position started to get worse (null if it went in one move)
 */
export function turningPoints(line, color) {
  const mine = line.slice(1).filter((n) => n.move.color === color && n.eval && n.parent.eval);
  if (!mine.length) return { turn: null, began: null };
  const last = chancesFor(line[line.length - 1], color);
  let turn = null;
  if (last < 40) {
    // the last of your moves that took you from level-or-better to worse, for good
    for (let i = mine.length - 1; i >= 0; i--) {
      const n = mine[i];
      if (chancesFor(n.parent, color) >= 45 && chancesFor(n, color) < 45 && (n.drop ?? 0) >= 10) {
        const rest = line.slice(line.indexOf(n) + 1);
        if (rest.every((x) => !x.eval || chancesFor(x, color) < 50)) turn = n;
        break;
      }
    }
  }
  if (!turn) {
    const worst = [...mine].sort((a, b) => (b.drop ?? 0) - (a.drop ?? 0))[0];
    if ((worst.drop ?? 0) >= 20) turn = worst;
  }
  if (!turn) return { turn: null, began: null };
  // walk back over your moves while each one lost a little ground, up to ten moves
  const idx = mine.indexOf(turn);
  let began = null;
  for (let i = idx - 1; i >= 0 && idx - i <= 10; i--) {
    if ((mine[i].drop ?? 0) >= 5) began = mine[i];
    else break;
  }
  // only worth showing if the slide itself cost something
  if (began && chancesFor(began.parent, color) - chancesFor(turn.parent, color) < 8) began = null;
  return { turn, began };
}

/** Plain-words reason a move of yours was bad, from the engine's verdicts. */
export function errorReason(node) {
  const color = node.move.color;
  const sign = color === "w" ? 1 : -1;
  const before = node.parent.eval ?? {};
  const after = node.eval ?? {};
  const reply = node.best ? uciToSan(node.fen, node.best) : null;
  const best = node.parent.best ? uciToSan(node.parent.fen, node.parent.best) : null;
  if ((before.mate ?? 0) * sign > 0 && !((after.mate ?? 0) * sign > 0))
    return `You had a forced mate in ${before.mate * sign}, starting with ${best}.`;
  if ((after.mate ?? 0) * sign < 0 && !((before.mate ?? 0) * sign < 0))
    return `This lets your opponent force mate in ${Math.abs(after.mate)}${reply ? `, starting with ${reply}` : ""}.`;
  if (node.best && isCapture(node.fen, node.best)) return `It leaves something to be taken: ${reply}.`;
  if (node.parent.best && isCapture(node.parent.fen, node.parent.best) && (node.drop ?? 0) >= 20) return `You missed a chance to win material with ${best}.`;
  if (reply) return `Your opponent's best answer is ${reply}, and your position gets worse.`;
  return "";
}

/** Short strengths / weaknesses for one game. */
/** name: null for your own play, or "White" / "Black" when the report is about the other side. */
export function gameTakeaways(s, name = null) {
  const Y = name ?? "You";
  const Yr = name ? `${name}'s` : "Your";
  const good = [];
  const bad = [];
  const ranked = PHASES.filter((p) => s.phases[p] && s.phases[p].n >= 3).sort((a, b) => s.phases[b].acc - s.phases[a].acc);
  if (ranked.length >= 2) {
    const top = ranked[0];
    const low = ranked[ranked.length - 1];
    if (s.phases[top].acc >= 80) good.push(`Strong ${PHASE_NAME[top].toLowerCase()} (${s.phases[top].acc}% accuracy).`);
    if (s.phases[top].acc - s.phases[low].acc >= 8) bad.push(`${Yr} ${PHASE_NAME[low].toLowerCase()} was the weak part (${s.phases[low].acc}%).`);
  }
  if (!s.blunders && s.moves >= 10) good.push(name ? "No blunders." : "No blunders — well done.");
  if (s.blunders >= 2) bad.push(name ? `${s.blunders} blunders.` : `${s.blunders} blunders. Before each move, ask: what does my opponent's last move attack?`);
  if (s.hung) bad.push(`${Y} left material to be taken ${s.hung} time${s.hung > 1 ? "s" : ""}.`);
  if (s.missedWin) bad.push(`${Y} missed ${s.missedWin} chance${s.missedWin > 1 ? "s" : ""} to win material or mate.`);
  if (s.allowedMate) bad.push(`${Y} walked into a forced checkmate.`);
  if (s.peak >= 85 && s.low >= 40) good.push(`${Y} built a winning position and kept control.`);
  if (s.peak >= 85 && s.low < 40) bad.push(`${Y} had a winning position but let it slip.`);
  if (s.low <= 15 && s.peak >= 50) good.push("Good fight-back from a bad position.");
  if (s.acc >= 90) good.push(`Excellent accuracy: ${s.acc}%.`);
  return { good, bad };
}

/**
 * The full report across all your reviewed games (against the computer and imported),
 * plus puzzle themes. games: saved games with .summary; puzzleHistory: progress.puzzle.history
 */
export function strengthReport(games, puzzleHistory, puzzleRating) {
  const reviewed = games.filter((g) => g.you && g.summary).slice(0, 50); // newest 50
  const n = reviewed.length;
  const sum = (f) => reviewed.reduce((a, g) => a + (f(g) ?? 0), 0);
  const report = { games: n, good: [], bad: [], tips: [] };

  // puzzle themes
  const themes = new Map();
  for (const h of puzzleHistory) {
    for (const t of h.themes ?? []) {
      if (["short", "long", "veryLong", "oneMove", "middlegame", "opening", "endgame", "crushing", "advantage", "mate", "master", "masterVsMaster"].includes(t)) continue;
      const s = themes.get(t) ?? { won: 0, n: 0 };
      s.n++;
      if (h.won) s.won++;
      themes.set(t, s);
    }
  }
  report.themes = [...themes.entries()].filter(([, s]) => s.n >= 4).map(([t, s]) => ({ theme: t, n: s.n, pct: Math.round((s.won / s.n) * 100) }));
  report.puzzleRating = puzzleRating;

  // results by level
  const outcome = (g) => (g.result === "1/2-1/2" ? "draw" : g.result === "*" ? null : (g.result === "1-0") === (g.you === "w") ? "win" : "loss");
  report.outcome = outcome;

  if (!n) return report;

  const acpl = sum((g) => g.summary.acpl) / n;
  report.acc = Math.round(sum((g) => g.summary.acc) / n);
  report.acpl = Math.round(acpl);
  report.estRating = ratingFromAcpl(acpl);
  report.phases = {};
  for (const ph of PHASES) {
    const gs = reviewed.filter((g) => g.summary.phases[ph]);
    const moves = gs.reduce((a, g) => a + g.summary.phases[ph].n, 0);
    report.phases[ph] = moves
      ? { acc: Math.round(gs.reduce((a, g) => a + g.summary.phases[ph].acc * g.summary.phases[ph].n, 0) / moves), n: moves }
      : null;
  }
  const per = (k) => sum((g) => g.summary[k]) / n;
  report.rates = { blunders: per("blunders"), mistakes: per("mistakes"), hung: per("hung"), missedWin: per("missedWin"), allowedMate: per("allowedMate"), missedMate: per("missedMate") };
  const totalErr = sum((g) => g.summary.blunders + g.summary.mistakes) || 1;
  const winning = reviewed.filter((g) => g.summary.peak >= 85);
  const converted = winning.filter((g) => outcome(g) === "win").length;
  const losing = reviewed.filter((g) => g.summary.low <= 15);
  const saved = losing.filter((g) => outcome(g) !== "loss").length;
  const wins = reviewed.filter((g) => outcome(g) === "win");
  const levelWins = wins.filter((g) => g.level != null);
  report.bestWinLevel = levelWins.length ? Math.max(...levelWins.map((g) => g.level)) : null;

  const tentative = n < 5 ? " (early read — play more games to confirm)" : "";
  const go = (text, mode, args = {}) => report.tips.push({ text, mode, args });

  // ---- phases
  const ph = PHASES.filter((p) => report.phases[p] && report.phases[p].n >= 8).sort((a, b) => report.phases[b].acc - report.phases[a].acc);
  if (ph.length >= 2) {
    const top = ph[0];
    const low = ph[ph.length - 1];
    if (report.phases[top].acc >= 75) report.good.push(`Your ${PHASE_NAME[top].toLowerCase()} is your best phase (${report.phases[top].acc}% accuracy).`);
    if (report.phases[top].acc - report.phases[low].acc >= 6) {
      report.bad.push(`Your ${PHASE_NAME[low].toLowerCase()} is your weakest phase (${report.phases[low].acc}% vs ${report.phases[top].acc}%)${tentative}.`);
      if (low === "opening") go("Drill your openings so the first moves come automatically.", "openings");
      if (low === "middlegame") go("Middlegame puzzles train calculation and tactics.", "puzzles", { theme: "middlegame" });
      if (low === "endgame") go("Practise the classic endgames until you can win them every time.", "endgames");
    }
  }

  // ---- mistake types
  if (report.rates.blunders >= 1) {
    report.bad.push(`About ${report.rates.blunders.toFixed(1)} blunders per game${tentative}. This costs the most points at every level.`);
    go("Hanging-piece puzzles teach you to spot loose pieces — yours and theirs.", "puzzles", { theme: "hangingPiece" });
  } else if (n >= 3 && report.rates.blunders < 0.5) report.good.push("You rarely blunder — under one every two games.");

  const hungShare = sum((g) => g.summary.hung) / totalErr;
  if (sum((g) => g.summary.hung) >= 2 && hungShare >= 0.3)
    report.bad.push(`${Math.round(hungShare * 100)}% of your mistakes leave a piece that can be taken. Check every piece is defended before you move.`);
  const missShare = sum((g) => g.summary.missedWin) / totalErr;
  if (sum((g) => g.summary.missedWin) >= 2 && missShare >= 0.3) {
    report.bad.push(`You often miss chances to win material (${Math.round(missShare * 100)}% of your mistakes). Look for checks, captures and threats first.`);
    go("Fork and pin puzzles sharpen your tactical eye.", "puzzles", { theme: "fork" });
  }
  if (sum((g) => g.summary.missedMate) >= 1) {
    report.bad.push(`You missed a forced checkmate ${sum((g) => g.summary.missedMate)} time(s).`);
    go("Mate-in-2 puzzles train you to finish the game.", "puzzles", { theme: "mateIn2" });
  }
  if (sum((g) => g.summary.allowedMate) >= 2) {
    report.bad.push("Your king gets caught too often. Keep defenders near it and watch the back rank.");
    go("Back-rank mate puzzles show the patterns to avoid.", "puzzles", { theme: "backRankMate" });
  }

  // ---- conversion and defence
  if (winning.length >= 2) {
    const pct = Math.round((converted / winning.length) * 100);
    if (pct >= 75) report.good.push(`You convert winning positions: ${converted} of ${winning.length} won.`);
    else {
      report.bad.push(`You only won ${converted} of ${winning.length} games where you were clearly winning. Trade pieces and simplify when ahead.`);
      go("Endgame practice turns advantages into wins.", "endgames");
    }
  }
  if (losing.length >= 2 && saved / losing.length >= 0.4) report.good.push(`Tough defender: you saved ${saved} of ${losing.length} lost-looking games.`);
  if (report.acc >= 85) report.good.push(`High overall accuracy (${report.acc}%).`);
  if (report.bestWinLevel != null && report.bestWinLevel >= 5) report.good.push(`You've beaten the computer at level ${report.bestWinLevel}.`);

  // ---- puzzle themes
  const strongT = report.themes.filter((t) => t.n >= 8 && t.pct >= 75).sort((a, b) => b.pct - a.pct).slice(0, 2);
  const weakT = report.themes.filter((t) => t.n >= 6 && t.pct <= 45).sort((a, b) => a.pct - b.pct).slice(0, 2);
  for (const t of strongT) report.good.push(`Puzzles: you're strong at ${t.theme.replace(/([A-Z])/g, " $1").toLowerCase()} (${t.pct}% of ${t.n}).`);
  for (const t of weakT) {
    report.bad.push(`Puzzles: ${t.theme.replace(/([A-Z])/g, " $1").toLowerCase()} trips you up (${t.pct}% of ${t.n}).`);
    go(`More ${t.theme.replace(/([A-Z])/g, " $1").toLowerCase()} puzzles.`, "puzzles", { theme: t.theme });
  }

  // ---- time trouble (games with clock times: imported from Chess.com or Lichess)
  const timed = reviewed.filter((g) => g.summary.timed);
  const timedErr = timed.reduce((a, g) => a + g.summary.blunders + g.summary.mistakes, 0);
  const lowTime = timed.reduce((a, g) => a + (g.summary.timeErr ?? 0), 0);
  report.time = timed.length ? { games: timed.length, errors: timedErr, lowTime } : null;
  if (timed.length >= 3 && timedErr >= 4) {
    const pct = Math.round((lowTime / timedErr) * 100);
    if (pct >= 30) report.bad.push(`${pct}% of your mistakes in timed games come with under 30 seconds left. Spend less time early on so you have time at the end.`);
    else if (pct <= 10) report.good.push("Time trouble isn't costing you: few mistakes come with the clock nearly out.");
  }

  // ---- openings: your results and accuracy in the ones you play most
  const byOpening = new Map();
  for (const g of games.filter((x) => x.you && x.opening)) {
    const name = g.opening.split(":")[0].trim();
    const s = byOpening.get(name) ?? { name, n: 0, win: 0, draw: 0, loss: 0, acc: [] };
    s.n++;
    const o = outcome(g);
    if (o) s[o]++;
    if (g.summary?.phases?.opening) s.acc.push(g.summary.phases.opening.acc);
    byOpening.set(name, s);
  }
  report.openings = [...byOpening.values()]
    .filter((s) => s.n >= 2)
    .sort((a, b) => b.n - a.n)
    .slice(0, 8)
    .map((s) => ({ ...s, score: Math.round(((s.win + s.draw / 2) / Math.max(1, s.win + s.draw + s.loss)) * 100), acc: s.acc.length ? Math.round(s.acc.reduce((a, b) => a + b, 0) / s.acc.length) : null }));
  const weakOpening = report.openings.filter((o) => o.n >= 4 && o.score <= 35).sort((a, b) => a.score - b.score)[0];
  if (weakOpening) {
    report.bad.push(`The ${weakOpening.name} goes badly for you: ${weakOpening.score}% score from ${weakOpening.n} games.`);
    go(`Drill the ${weakOpening.name} in the opening trainer.`, "openings");
  }

  if (!report.tips.length) go("Keep playing reviewed games at a level that wins about half the time.", "analysis");
  return report;
}
