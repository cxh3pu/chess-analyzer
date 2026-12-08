// Grades a single move (brilliant … blunder) and explains it in plain words,
// using Stockfish's lines from before and after the move.
//
// Everything here works from engine output, so the explanations are only as
// good as the search depth.

import { Chess } from "../vendor/chess.js";
import { winPct, evalScore, uciToMove, formatEval } from "./util.js";

export const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const NAME = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };

/** Badge look for each grade. sym = what's drawn on the board. */
export const GRADES = {
  brilliant: { sym: "!!", label: "Brilliant", color: "#1baca6", good: true },
  great: { sym: "!", label: "Great move", color: "#5c8bb0", good: true },
  best: { sym: "★", label: "Best move", color: "#81b64c", good: true },
  excellent: { sym: "✓", label: "Excellent", color: "#81b64c", good: true },
  good: { sym: "+", label: "Good", color: "#77915f", good: true },
  book: { sym: "≡", label: "Book move", color: "#a88865", good: true },
  inaccuracy: { sym: "?!", label: "Inaccuracy", color: "#e2b93b", good: false },
  mistake: { sym: "?", label: "Mistake", color: "#e88a2a", good: false },
  miss: { sym: "✗", label: "Miss", color: "#e8607a", good: false },
  blunder: { sym: "??", label: "Blunder", color: "#e5534b", good: false },
};
// miss: your opponent's last move gave you a real chance and your move let it go (set in a review)
export const BAD = ["inaccuracy", "mistake", "miss", "blunder"];

// The white mark drawn on each grade's coloured disc (our own drawings, 20 x 20).
const MARK_TEXT = (t, size = 11) =>
  `<text x="10" y="${10 + size * 0.36}" text-anchor="middle" font-size="${size}" font-weight="800" font-family="Roboto, Arial, sans-serif" letter-spacing="-.6" fill="#fff">${t}</text>`;
const MARKS = {
  brilliant: MARK_TEXT("!!"),
  great: MARK_TEXT("!", 12),
  best: `<path fill="#fff" d="M10 3.4l2 4.3 4.7.5-3.5 3.2 1 4.6L10 13.6l-4.2 2.4 1-4.6-3.5-3.2 4.7-.5z"/>`,
  excellent: `<path fill="#fff" d="M4.6 9.2h2.6v6.6H4.6zM8.4 15.8V9.4l2.7-4.5c.3-.5 1-.7 1.5-.3.4.3.6.9.4 1.4l-.9 2.6h3c.9 0 1.6.8 1.4 1.7l-1 4.3c-.2.7-.8 1.2-1.5 1.2z"/>`,
  good: `<path fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="M5.6 10.4l3 3 5.8-6.4"/>`,
  book: `<path fill="#fff" d="M10 6.4C8.6 5.4 6.6 5 4.4 5.2v9.2c2.2-.2 4.2.2 5.6 1.2 1.4-1 3.4-1.4 5.6-1.2V5.2c-2.2-.2-4.2.2-5.6 1.2z"/><path stroke="currentColor" stroke-width=".9" d="M10 6.6v8.6"/>`,
  inaccuracy: MARK_TEXT("?!", 10.5),
  mistake: MARK_TEXT("?", 12),
  blunder: MARK_TEXT("??", 10.5),
  miss: `<path fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" d="M6.4 6.4l7.2 7.2M13.6 6.4l-7.2 7.2"/>`,
};
/** The white mark alone, for a disc that is already coloured (board badges, panel labels). */
export function gradeMark(tag) {
  const g = GRADES[tag];
  return g ? `<svg viewBox="0 0 20 20" aria-hidden="true" style="color:${g.color}">${MARKS[tag] ?? ""}</svg>` : "";
}
/** A small coloured icon with its mark, for move lists. */
export function gradeIcon(tag) {
  const g = GRADES[tag];
  return g
    ? `<svg class="g-icon" viewBox="0 0 20 20" role="img" aria-label="${g.label}" style="color:${g.color}"><title>${g.label}</title><circle cx="10" cy="10" r="10" fill="${g.color}"/>${MARKS[tag] ?? ""}</svg>`
    : "";
}

/**
 * How much winning chances a move must lose to be an inaccuracy, mistake or
 * blunder. "atlas" flags only the moves that really cost you; "chesscom" uses
 * lower cut-offs, close to what Chess.com shows (it isn't an exact match).
 */
export const GRADING = { atlas: [10, 20, 30], chesscom: [5, 10, 20] };
let cuts = GRADING.atlas;
export function setGrading(name) {
  cuts = GRADING[name] ?? GRADING.atlas;
}
/**
 * A move that would be an inaccuracy or mistake is a miss when the opponent's last move
 * handed you a chance: it cost them enough to be a mistake or blunder (theirDrop) and left
 * you at 60% or better (yourChances, before your move). Blunders stay blunders.
 */
export function missOr(tag, yourChances, theirDrop) {
  const gift = badTag(theirDrop ?? 0);
  return (tag === "inaccuracy" || tag === "mistake") && (gift === "mistake" || gift === "blunder") && yourChances >= 60 ? "miss" : tag;
}

/** "inaccuracy", "mistake", "blunder", or null if the drop is small enough. */
export function badTag(drop) {
  return drop >= cuts[2] ? "blunder" : drop >= cuts[1] ? "mistake" : drop >= cuts[0] ? "inaccuracy" : null;
}
export const TOP = ["brilliant", "great", "best"];

/** Material for `color` minus the other side, in pawns. */
export function materialBalance(fen, color) {
  let m = 0;
  for (const ch of fen.split(" ")[0]) {
    const t = ch.toLowerCase();
    if (!VALUE[t]) continue;
    m += (ch === t ? -1 : 1) * VALUE[t] * (color === "w" ? 1 : -1);
  }
  return m;
}

/** Plays uci moves from fen; returns { fens, sans, moves } (stops at the first illegal one). */
export function playLine(fen, ucis) {
  const c = new Chess(fen);
  const out = { fens: [], sans: [], moves: [] };
  for (const u of ucis) {
    let m;
    try {
      m = c.move(uciToMove(u));
    } catch {
      break;
    }
    out.moves.push(m);
    out.sans.push(m.san);
    out.fens.push(c.fen());
  }
  return out;
}

/** Numbered SAN like "12…Nxe5 13.Qd4" for a line starting at fen. */
export function lineText(fen, ucis, max = 8) {
  const c = new Chess(fen);
  let [, t, , , , full] = fen.split(" ");
  full = Number(full);
  const parts = [];
  for (const [i, u] of ucis.slice(0, max).entries()) {
    let m;
    try {
      m = c.move(uciToMove(u));
    } catch {
      break;
    }
    if (t === "w") parts.push(`${full}.${m.san}`);
    else parts.push(i === 0 ? `${full}…${m.san}` : m.san);
    if (t === "b") full++;
    t = t === "w" ? "b" : "w";
  }
  return parts.join(" ");
}

const moverWin = (e, color) => (color === "w" ? winPct(e) : 100 - winPct(e));

/**
 * Grades a move.
 *  fen      position before the move
 *  uci      the move played
 *  before   engine lines for `fen` (best first; 2+ lines lets us spot "great" only-moves)
 *  after    engine line for the position after the move (lines[0])
 *  book     true if the position after is a known opening
 * Returns { tag, drop, winBefore, winAfter, sacrifice }.
 */
export function gradeMove({ fen, uci, before, after, book = false }) {
  const color = fen.split(" ")[1];
  const best = before?.[0];
  const winBefore = moverWin(best, color);
  const winAfter = after ? moverWin(after, color) : winBefore;
  const drop = Math.max(0, winBefore - winAfter);
  const isBest = best?.pv?.[0] === uci;

  // Sacrifice: after the opponent's best reply (and ours) we're down 2+ points of material
  let sacrifice = false;
  if (after?.pv?.length) {
    const m0 = materialBalance(fen, color);
    const seq = playLine(fen, [uci, ...after.pv.slice(0, 3)]);
    const m1 = seq.fens[1] ? materialBalance(seq.fens[1], color) : m0;
    const m2 = seq.fens[2] ? materialBalance(seq.fens[2], color) : m1;
    const m3 = seq.fens[3] ? materialBalance(seq.fens[3], color) : m2;
    sacrifice = m1 <= m0 - 2 && Math.max(m2, m3) <= m0 - 2;
  }

  let tag;
  if (book && drop < 5) tag = "book";
  else if ((isBest || drop < 2) && sacrifice && winAfter >= 50 && winBefore < 97) tag = "brilliant";
  else if (isBest || drop < 1) {
    const second = before?.[1];
    const gap = second ? winBefore - moverWin(second, color) : 0;
    tag = gap >= 15 && winBefore < 97 && winBefore > 25 ? "great" : "best";
  } else if (badTag(drop)) tag = badTag(drop);
  else if (drop < 3) tag = "excellent";
  else tag = "good";
  return { tag, drop, winBefore, winAfter, sacrifice, isBest };
}

/** "a knight", "two pawns", … from a material difference by piece type. */
function lossWords(fenA, fenB, color) {
  const count = (fen) => {
    const n = { p: 0, n: 0, b: 0, r: 0, q: 0 };
    for (const ch of fen.split(" ")[0]) {
      const t = ch.toLowerCase();
      if (t in n && (ch === t) === (color === "b")) n[t]++;
    }
    return n;
  };
  const a = count(fenA);
  const b = count(fenB);
  const lost = Object.keys(a)
    .filter((t) => a[t] > b[t])
    .sort((x, y) => VALUE[y] - VALUE[x])
    .map((t) => (a[t] - b[t] === 1 ? `a ${NAME[t]}` : `${a[t] - b[t]} ${NAME[t]}s`));
  return lost.length ? lost.join(" and ") : null;
}

const mateIn = (e, color) => (e?.mate != null && e.mate !== 0 ? (e.mate > 0 ? 1 : -1) * (color === "w" ? 1 : -1) * Math.abs(e.mate) : null);

/**
 * Plain-words explanation of a move.
 * Returns { title, why, refute: uci[] (what happens after your move), better: uci[] (best line from before) }.
 */
export function explainMove({ fen, uci, grade, before, after }) {
  const color = fen.split(" ")[1];
  const g = GRADES[grade.tag];
  const san = playLine(fen, [uci]).sans[0] ?? uci;
  const afterFen = playLine(fen, [uci]).fens[0];
  const best = before?.[0];
  const bestUci = best?.pv?.[0];
  const bestSan = bestUci ? playLine(fen, [bestUci]).sans[0] : null;
  const refute = after?.pv?.slice(0, 8) ?? [];
  const better = best?.pv?.slice(0, 8) ?? [];
  const evalAfter = after ? formatEval(after) : "";
  const res = { title: `${san} — ${g.label}`, why: "", refute, better, san, bestSan, afterFen };

  if (g.good) {
    if (grade.tag === "brilliant") {
      const seq = playLine(fen, [uci, ...refute.slice(0, 3)]);
      const gave = lossWords(fen, seq.fens.at(-1) ?? afterFen, color) ?? "material";
      res.why = `You give up ${gave}, but it works: ${lineText(afterFen, refute, 6) || "the position holds"}. The engine agrees (${evalAfter}).`;
    } else if (grade.tag === "great") {
      const second = before?.[1];
      res.why = `The only good move here. The next best, ${playLine(fen, [second.pv[0]]).sans[0]}, would be ${formatEval(second)} instead of ${formatEval(best)}.`;
    } else if (grade.tag === "best") res.why = `That's the engine's top choice (${evalAfter}).`;
    else if (grade.tag === "book") res.why = `A known opening move.`;
    else
      res.why = bestSan && bestSan !== san ? `Solid. ${bestSan} was a little better (${formatEval(best)}), but this keeps you on track.` : `Solid move.`;
    return res;
  }

  // ---- why it's bad
  const theirMate = mateIn(after, color);
  const ourMateBefore = mateIn(best, color);
  const reply = refute[0] ? playLine(afterFen, [refute[0]]) : null;
  const replyMove = reply?.moves[0];
  const parts = [];

  if (theirMate != null && theirMate < 0) {
    parts.push(`It lets your opponent force checkmate in ${Math.abs(theirMate)}: ${lineText(afterFen, refute, Math.abs(theirMate) * 2)}.`);
  } else {
    if (replyMove?.captured && replyMove.to === playLine(fen, [uci]).moves[0]?.to) {
      parts.push(`Your ${NAME[playLine(fen, [uci]).moves[0].piece]} on ${replyMove.to} can simply be taken: ${replyMove.san}.`);
    } else if (replyMove?.captured) {
      parts.push(`It leaves your ${NAME[replyMove.captured]} on ${replyMove.to} unprotected: ${replyMove.san}.`);
    }
    // material after the refutation (stop at 6 plies)
    const seq = playLine(afterFen, refute.slice(0, 6));
    const end = seq.fens.at(-1);
    if (end) {
      const net = materialBalance(end, color) - materialBalance(fen, color);
      const lost = lossWords(fen, end, color);
      const won = lossWords(fen, end, color === "w" ? "b" : "w");
      if (net <= -1 && lost)
        parts.push(
          `After ${lineText(afterFen, refute, 6)}, ${won ? `you've given up ${lost} for ${won}` : `you're down ${lost}`} — ${-net} point${net === -1 ? "" : "s"} of material behind.`,
        );
    }
    if (ourMateBefore != null && ourMateBefore > 0) parts.push(`You missed a forced checkmate in ${ourMateBefore} starting with ${bestSan}.`);
    else if (bestUci) {
      const bm = playLine(fen, [bestUci]).moves[0];
      if (bm?.captured) parts.push(`${bestSan} was better — it wins a ${NAME[bm.captured]}.`);
    }
    if (!parts.length)
      parts.push(
        `No piece is lost straight away, but your position gets worse: your winning chances go from ${Math.round(grade.winBefore)}% to ${Math.round(grade.winAfter)}%. The engine's idea after this: ${lineText(afterFen, refute, 6)}.`,
      );
  }
  if (bestSan && !(ourMateBefore > 0)) parts.push(`Better was ${bestSan} (${formatEval(best)}).`);
  res.why = parts.join(" ");
  return res;
}

/** Board-friendly version of a white-POV eval for a status line, e.g. "you're +1.2". */
export function forYou(e, color) {
  if (!e) return "";
  const s = evalScore(e) * (color === "w" ? 1 : -1);
  if (e.mate != null) return s > 0 ? "you have a forced mate" : "they have a forced mate";
  const v = s / 100;
  return Math.abs(v) < 0.3 ? "about equal" : v > 0 ? `you're +${v.toFixed(1)}` : `you're ${v.toFixed(1)}`;
}
