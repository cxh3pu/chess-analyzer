// Works out how well you play from your reviewed games and puzzles:
// accuracy by game phase, what kind of mistakes you make, an estimated
// rating, and what to practise next.
//
// All numbers are estimates from Stockfish's evaluation of your moves.
// They get more reliable the more reviewed games there are.

import { Chess } from "../vendor/chess.js";
import { winPct, evalScore, uciToMove } from "./util.js";
import { gradeMove } from "./judge.js";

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
    // keep the review's own thresholds for the report numbers
    node.tag =
      node.drop >= 30 ? "blunder" : node.drop >= 20 ? "mistake" : node.drop >= 10 ? "inaccuracy" : node.uci === node.parent.best && g.tag === "excellent" ? "best" : g.tag;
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
export function moveRecords(line) {
  const out = [];
  for (const node of line.slice(1)) {
    const mover = node.move.color;
    const sign = mover === "w" ? 1 : -1;
    const ply = out.length + 1;
    const before = node.parent.eval;
    const after = node.eval;
    const cpl = Math.max(0, (clampCp(before) - clampCp(after)) * sign);
    const err = node.tag === "mistake" || node.tag === "blunder";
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
    blunders: count("blunder"),
    missedWin: mine.reduce((a, r) => a + r.missedWin, 0),
    missedMate: mine.reduce((a, r) => a + r.missedMate, 0),
    hung: mine.reduce((a, r) => a + r.hung, 0),
    allowedMate: mine.reduce((a, r) => a + r.allowedMate, 0),
    peak: Math.max(...mine.map((r) => r.win)),
    low: Math.min(...mine.map((r) => r.win)),
  };
}

/** Short strengths / weaknesses for one game. */
export function gameTakeaways(s) {
  const good = [];
  const bad = [];
  const ranked = PHASES.filter((p) => s.phases[p] && s.phases[p].n >= 3).sort((a, b) => s.phases[b].acc - s.phases[a].acc);
  if (ranked.length >= 2) {
    const top = ranked[0];
    const low = ranked[ranked.length - 1];
    if (s.phases[top].acc >= 80) good.push(`Strong ${PHASE_NAME[top].toLowerCase()} (${s.phases[top].acc}% accuracy).`);
    if (s.phases[top].acc - s.phases[low].acc >= 8) bad.push(`Your ${PHASE_NAME[low].toLowerCase()} was the weak part (${s.phases[low].acc}%).`);
  }
  if (!s.blunders && s.moves >= 10) good.push("No blunders — well done.");
  if (s.blunders >= 2) bad.push(`${s.blunders} blunders. Before each move, ask: what does my opponent's last move attack?`);
  if (s.hung) bad.push(`You left material to be taken ${s.hung} time${s.hung > 1 ? "s" : ""}.`);
  if (s.missedWin) bad.push(`You missed ${s.missedWin} chance${s.missedWin > 1 ? "s" : ""} to win material or mate.`);
  if (s.allowedMate) bad.push("You walked into a forced checkmate.");
  if (s.peak >= 85 && s.low >= 40) good.push("You built a winning position and kept control.");
  if (s.peak >= 85 && s.low < 40) bad.push("You had a winning position but let it slip.");
  if (s.low <= 15 && s.peak >= 50) good.push("Good fight-back from a bad position.");
  if (s.acc >= 90) good.push(`Excellent accuracy: ${s.acc}%.`);
  return { good, bad };
}

/**
 * The full report across all your reviewed games against the computer,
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
  report.bestWinLevel = wins.length ? Math.max(...wins.map((g) => g.level ?? 0)) : null;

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

  if (!report.tips.length) go("Keep playing reviewed games at a level that wins about half the time.", "analysis");
  return report;
}
