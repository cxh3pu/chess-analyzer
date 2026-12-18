// GM Papi: the in-app coach who explains moves in plain words.
//
// Nothing here guesses: Papi reads Stockfish's lines and plays them forward
// on a board, noting what actually happens (checks, captures, discovered
// attacks, a piece taken back, material won or lost, checkmate), then says
// it the way a coach would. `explainLine` talks through one line; `compare`
// says why one move beats another.

import { Chess } from "../vendor/chess.js";
import { VALUE } from "./judge.js";
import { evalScore, formatEval, colorName, escapeHtml } from "./util.js";
import { botFace } from "./faces.js";
import { getProgress, listGames } from "./library.js";
import { strengthReport } from "./report.js";

const NAME = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };
const PLURAL = { p: "pawns", n: "knights", b: "bishops", r: "rooks", q: "queens" };
const other = (c) => (c === "w" ? "b" : "w");
const b = (s) => `<b>${escapeHtml(s)}</b>`;

// ---------------------------------------------------------------- the card

/** GM Papi saying `html` (already escaped where needed). */
export function papiCard(html, { title = "" } = {}) {
  return `<div class="papi">
    <div class="papi-face">${botFace("papi", "GM Papi")}</div>
    <div class="papi-say">
      <div class="papi-name"><span class="title-chip gm">GM</span> Papi${title ? `<span class="muted small"> · ${escapeHtml(title)}</span>` : ""}</div>
      <div class="papi-text">${html}</div>
    </div>
  </div>`;
}

// ---------------------------------------------------------------- reading a line

/** Plays `ucis` from `fen`, recording what each move does. */
function walk(fen, ucis, max = 12) {
  const c = new Chess(fen);
  const steps = [];
  for (const u of ucis.slice(0, max)) {
    const before = c.fen();
    let m;
    try {
      m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
    } catch {
      break;
    }
    steps.push({ m, before, after: c.fen(), check: c.inCheck(), mate: c.isCheckmate() });
  }
  return steps;
}

/** Enemy pieces worth something that `color`'s pieces attack, as "square:piece" keys. */
function attacked(fen, color) {
  const c = new Chess(fen);
  const out = new Map();
  for (const row of c.board())
    for (const p of row) {
      if (!p || p.color === color) continue;
      const by = c.attackers(p.square, color);
      if (by.length) out.set(p.square, { piece: p.type, by });
    }
  return out;
}

/** After `step`, pieces other than the one that moved that now hit something new: a discovered attack. */
function discovered(step) {
  const me = step.m.color;
  const before = attacked(step.before, me);
  const after = attacked(step.after, me);
  for (const [sq, t] of after) {
    if (t.piece === "p") continue;
    const newBy = t.by.filter((s) => s !== step.m.to && !(before.get(sq)?.by ?? []).includes(s));
    const piece = newBy.length && new Chess(step.after).get(newBy[0]);
    if (piece) return { attacker: piece.type, from: newBy[0], target: t.piece, on: sq };
  }
  return null;
}

/** Material captured by each side over the first `n` steps. */
function ledger(steps, me, n = steps.length) {
  const mine = [];
  const theirs = [];
  for (const s of steps.slice(0, n)) {
    if (!s.m.captured) continue;
    (s.m.color === me ? mine : theirs).push(s.m.captured);
  }
  const sum = (l) => l.reduce((t, p) => t + VALUE[p], 0);
  return { mine, theirs, net: sum(mine) - sum(theirs) };
}

/** "the queen", "a rook and a knight", "two pawns". */
function piecesText(list, { the = false } = {}) {
  if (!list.length) return "";
  const n = {};
  for (const p of list) n[p] = (n[p] ?? 0) + 1;
  const parts = Object.entries(n)
    .sort((a, b) => VALUE[b[0]] - VALUE[a[0]])
    .map(([p, k]) => (k === 1 ? `${the ? "the" : p === "q" ? "the" : "a"} ${NAME[p]}` : `${k === 2 ? "two" : k} ${PLURAL[p]}`));
  return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

/** Where the line settles: stop after the captures run out (no capture or check on the last move). */
function settle(steps, max = 8) {
  let n = Math.min(steps.length, max);
  while (n > 1 && n < steps.length && (steps[n - 1].m.captured || steps[n].m.captured)) n++;
  // a promotion just past the cut-off is the point of the line: include it
  const promo = steps.findIndex((s, i) => i < 12 && s.m.promotion);
  if (promo >= n) n = promo + 1;
  return Math.min(n, steps.length);
}

const sansOf = (steps, from, to) => {
  const out = [];
  steps.slice(from, to).forEach((s, i) => {
    const ply = from + i;
    const [, side, , , , full] = s.before.split(" ");
    if (side === "w") out.push(`${full}.${s.m.san}`);
    else out.push(ply === from ? `${full}…${s.m.san}` : s.m.san);
  });
  return out.join(" ");
};

/** The score from `me`'s side, in words. */
function standing(line, me) {
  if (!line) return "";
  if (line.mate != null && line.mate !== 0) {
    const forMe = (line.mate > 0) === (me === "w");
    return forMe ? `you force checkmate in ${Math.abs(line.mate)}` : `you get checkmated in ${Math.abs(line.mate)}`;
  }
  const s = evalScore(line) * (me === "w" ? 1 : -1);
  if (s >= 300) return "you're winning";
  if (s >= 120) return "you're clearly better";
  if (s >= 50) return "you're a little better";
  if (s > -50) return "the position is about equal";
  if (s > -120) return "you're a little worse";
  if (s > -300) return "you're clearly worse";
  return "you're losing";
}

/** What a quiet move is for: centre, development, castling, king safety. */
function idea(step) {
  const m = step.m;
  const me = m.color;
  const home = me === "w" ? "1" : "8";
  const [, , , , , full] = step.before.split(" ");
  if (m.san.startsWith("O-O")) return "castles, getting your king to safety and your rook into play";
  if (m.piece === "p" && ["d", "e"].includes(m.to[0]) && ["4", "5"].includes(m.to[1])) return "takes space in the centre";
  if ((m.piece === "n" || m.piece === "b") && m.from[1] === home) return `develops your ${NAME[m.piece]} toward the centre`;
  if (m.piece === "p" && ["f", "g", "h"].includes(m.to[0])) {
    const c = new Chess(step.before);
    const king = c.board().flat().find((p) => p && p.type === "k" && p.color === me)?.square;
    if (king && king[0] >= "e") return "loosens the pawns in front of your king, which can give the other side targets later";
  }
  const atHome = new Chess(step.before).board().flat().filter((p) => p && p.color === me && (p.type === "n" || p.type === "b") && p.square[1] === home).length;
  if (m.piece === "q" && Number(full) <= 8 && atHome >= 3) return "brings the queen out early, where it can be chased around while the other side develops";
  if (m.piece === "k" && !m.san.startsWith("O-O") && Number(full) <= 15 && m.from === (me === "w" ? "e1" : "e8")) return "moves the king and gives up castling";
  return "";
}

/** One sentence on what the first move itself does. */
function firstMoveText(steps, me) {
  const s = steps[0];
  if (!s) return "";
  const bits = [];
  if (s.m.captured) bits.push(`takes the ${NAME[s.m.captured]} on ${s.m.to}`);
  if (s.m.promotion) bits.push(`promotes to a ${NAME[s.m.promotion]}`);
  else if (s.m.piece === "p" && steps.some((t, i) => i < 12 && t.m.color === me && t.m.promotion && t.m.from[0] === s.m.to[0]))
    bits.push(`pushes the pawn toward promotion`);
  const d = discovered(s);
  if (d && s.m.piece !== d.attacker) bits.push(`moves the ${NAME[s.m.piece]} out of the way, so your ${NAME[d.attacker]} on ${d.from} now hits the ${NAME[d.target]} on ${d.on} (a discovered attack)`);
  if (s.mate) bits.push("is checkmate");
  else if (s.check) bits.push(`gives check, so ${colorName(other(me))} has to deal with that first`);
  if (!bits.length) {
    const i = idea(s);
    return i ? `${b(s.m.san)} ${i}.` : "";
  }
  return `${b(s.m.san)} ${bits.length === 1 ? bits[0] : `${bits.slice(0, -1).join(", ")} and ${bits.at(-1)}`}.`;
}

/** Their answer that changes things: taking back on a square you just captured on, or grabbing something loose. */
function replyText(steps, i) {
  const s = steps[i];
  const prev = steps[i - 1];
  if (prev && prev.m.color !== s.m.color && prev.m.captured && prev.m.to === s.m.to)
    return `${b(s.m.san)}: the ${NAME[s.m.piece]} on ${s.m.from} takes back on ${s.m.to}, so you don't keep what you took.`;
  return `${b(s.m.san)} takes your ${NAME[s.m.captured]} on ${s.m.to}.`;
}

/** The first capture by the other side in `steps` (from the 2nd move) that the `other` line has no match for. */
function keyReply(steps, me, otherSteps = null) {
  for (let i = 1; i < Math.min(steps.length, 8); i++) {
    const s = steps[i];
    if (s.m.color === me || !s.m.captured) continue;
    if (s.m.captured === "p" && !(steps[i - 1].m.captured && steps[i - 1].m.to === s.m.to && steps[i - 1].m.captured !== "p")) continue; // pawn swaps are noise
    const o = otherSteps?.[i];
    if (o && o.m.color === s.m.color && o.m.piece === s.m.piece && o.m.captured === s.m.captured) continue; // happens in both lines
    return { i, text: replyText(steps, i), step: s };
  }
  return null;
}

/** Where the piece that made reply `i` started the line: follow it back through its earlier moves. */
function originOf(steps, i) {
  let sq = steps[i].m.from;
  let j = i - 1;
  for (; j >= 0; j--) if (steps[j].m.to === sq && steps[j].m.color === steps[i].m.color) sq = steps[j].m.from;
  return sq;
}

/** In the other line, where did that same piece go instead? */
function whereInstead(steps, i, origin, color) {
  for (let j = 0; j < Math.min(i, steps.length); j++) if (steps[j].m.from === origin && steps[j].m.color === color) return steps[j].m.to;
  return null;
}

/** What material changes hands, as a phrase: "you win the queen for a knight". */
function materialText(steps, me) {
  const n = settle(steps);
  const led = ledger(steps, me, n);
  const capNet = led.net;
  // like-for-like trades cancel out: "a queen for a queen" is just a trade
  const mine = led.mine.slice();
  const theirs = [];
  for (const p of led.theirs) {
    const k = mine.indexOf(p);
    if (k >= 0) mine.splice(k, 1);
    else theirs.push(p);
  }
  const traded = led.mine.length - mine.length;
  const promos = steps.slice(0, n).filter((s) => s.m.promotion);
  const myPromo = promos.find((s) => s.m.color === me);
  const theirPromo = promos.find((s) => s.m.color !== me);
  const net = capNet + promos.reduce((t, s) => t + (s.m.color === me ? 1 : -1) * (VALUE[s.m.promotion] - 1), 0);
  if (!led.mine.length && !led.theirs.length && !promos.length) return { text: "", net: 0, n };
  if (!promos.length && led.mine.every((p) => p === "p") && led.theirs.every((p) => p === "p") && led.mine.length === led.theirs.length) return { text: "", net: 0, n };
  const bits = [];
  if (mine.length && !theirs.length) bits.push(`you win ${piecesText(mine)}`);
  else if (!mine.length && theirs.length) bits.push(`you lose ${piecesText(theirs)}`);
  else if (mine.length && capNet >= 2) bits.push(`you win ${piecesText(mine)} for ${piecesText(theirs)}`);
  else if (mine.length && capNet === 1) bits.push(`you win ${piecesText(mine)} but give ${piecesText(theirs)} for it, which is about even`);
  else if (mine.length && capNet <= -1) bits.push(`you give ${piecesText(theirs)} for ${piecesText(mine)}`);
  else if (mine.length) bits.push(`the trades leave material level (${piecesText(mine)} for ${piecesText(theirs)})`);
  else if (traded && led.mine.some((p) => p !== "p")) bits.push(`pieces are traded and material stays level`);
  if (traded && bits.length && !bits[0].startsWith("pieces") && !bits[0].startsWith("the trades")) bits[0] += ` once the trades are done`;
  if (myPromo) bits.push(`your pawn promotes to a ${NAME[myPromo.m.promotion]} (${myPromo.m.san})`);
  if (theirPromo) bits.push(`their pawn promotes to a ${NAME[theirPromo.m.promotion]} (${theirPromo.m.san})`);
  let text = bits.join(", and ");
  if (promos.length && (mine.length || theirs.length))
    text += net >= 2 ? `, so you come out well ahead` : net <= -2 ? `, so you come out behind` : `, which leaves things about even`;
  return { text, net, n };
}

// ---------------------------------------------------------------- what Papi says

/**
 * Talks through one engine line: what the move does, the forced or best reply,
 * what it wins or loses, and where it leaves you.
 * `line` = { pv: [uci…], cp | mate } with the score from White's side.
 */
export function explainLine(fen, line) {
  const me = fen.split(" ")[1];
  const steps = walk(fen, line.pv);
  if (!steps.length) return "";
  const out = [];
  const first = firstMoveText(steps, me);
  if (first) out.push(first);
  const reply = steps[1];
  if (reply) {
    if (steps[0].check) out.push(`${colorName(other(me))}'s best answer is ${b(reply.m.san)}${reply.m.captured ? `, taking your ${NAME[reply.m.captured]}` : ""}.`);
    const key = keyReply(steps, me);
    if (key && !(key.i === 1 && steps[0].check)) out.push(key.text);
  }
  const mat = materialText(steps, me);
  if (line.mate != null && line.mate !== 0) {
    if (steps.length > 1) out.push(`Then ${sansOf(steps, 1, Math.min(steps.length, Math.abs(line.mate) * 2))}.`);
  } else if (mat.text) out.push(`After ${sansOf(steps, 0, mat.n)}, ${mat.text}.`);
  out.push(`Stockfish: ${formatEval(line)}${me === "b" ? " (scores are from White's side)" : ""}, so ${standing(line, me)}.`);
  return out.join(" ");
}

/**
 * Why `better` beats `worse` from `fen` (both engine lines starting with the
 * move in question, scores from White's side). Papi says which is stronger and
 * by how much, what the better move achieves, and where the other falls short.
 */
export function compare(fen, better, worse) {
  const me = fen.split(" ")[1];
  const A = walk(fen, better.pv);
  const B = walk(fen, worse.pv);
  if (!A.length || !B.length) return "";
  let [a, bb] = [better, worse];
  let [sa, sb] = [A, B];
  // make sure "better" really is the better one for the side to move
  const score = (l) => evalScore(l) * (me === "w" ? 1 : -1);
  if (score(bb) > score(a)) [a, bb, sa, sb] = [bb, a, sb, sa];
  const sanA = sa[0].m.san;
  const sanB = sb[0].m.san;
  const gap = Math.abs(score(a) - score(bb));
  const out = [];
  out.push(
    gap < 40
      ? `${b(sanA)} and ${b(sanB)} are close: ${formatEval(a)} against ${formatEval(bb)}. Either is fine; here's the difference anyway.`
      : `${b(sanA)} is the stronger move: after it ${standing(a, me)} (${formatEval(a)}). After ${b(sanB)}, ${standing(bb, me)} (${formatEval(bb)}).`,
  );

  // what the better move does
  const whyA = [];
  const firstA = firstMoveText(sa, me);
  if (firstA) whyA.push(firstA);
  if (sa[0].check && sa[1]) whyA.push(`The reply is forced: ${b(sa[1].m.san)}.`);
  const matA = materialText(sa, me);
  if (a.mate != null && a.mate !== 0 && score(a) > 0) whyA.push(`From there it's checkmate in ${Math.abs(a.mate)}: ${sansOf(sa, 0, Math.abs(a.mate) * 2)}.`);
  else if (matA.text) whyA.push(`After ${sansOf(sa, 0, matA.n)}, ${matA.text}.`);
  if (!whyA.length) whyA.push(`Nothing is won straight away. It's about the position: Stockfish's line goes ${sansOf(sa, 0, Math.min(sa.length, 6))}, and your pieces end up working better.`);
  out.push(`<br><br><b>What ${escapeHtml(sanA)} does:</b> ${whyA.join(" ")}`);

  // where the other one falls short
  const whyB = [];
  const dA = discovered(sa[0]);
  const dB = discovered(sb[0]);
  if (dA && dB && sa[0].check && sb[0].check && dA.on === dB.on) whyB.push(`${b(sanB)} looks the same: it's also check, with the same discovered attack on the ${NAME[dB.target]}.`);
  else {
    const firstB = firstMoveText(sb, me);
    if (firstB) whyB.push(firstB);
  }
  const key = keyReply(sb, me, sa);
  if (key) {
    whyB.push(`But then ${key.text}`);
    // the piece that does it: where it came from, and where it went in the better line instead
    const origin = originOf(sb, key.i);
    const instead = whereInstead(sa, key.i, origin, key.step.m.color);
    if (origin !== key.step.m.from && instead && instead !== key.step.m.from)
      whyB.push(`That's the difference: after ${b(sanA)}, that ${NAME[key.step.m.piece]} has to go to ${instead} instead of ${key.step.m.from}, and from there it can't reach ${key.step.m.to}.`);
  }
  const matB = materialText(sb, me);
  if (bb.mate != null && bb.mate !== 0 && score(bb) < 0) whyB.push(`And it runs into checkmate: ${sansOf(sb, 0, Math.abs(bb.mate) * 2)}.`);
  else if (matB.text) whyB.push(`After ${sansOf(sb, 0, matB.n)}, ${matB.text}.`);
  else if (!key) whyB.push(`Nothing is lost straight away, but after ${sansOf(sb, 0, Math.min(sb.length, 6))} ${colorName(other(me))} has the easier game.`);
  out.push(`<br><br><b>Why not ${escapeHtml(sanB)}:</b> ${whyB.join(" ")}`);
  return out.join(" ");
}

// ---------------------------------------------------------------- helpers for callers

/** A line that starts with `uci`, from the engine's line for the position after it. */
export function lineAfter(uci, after) {
  if (!after) return null;
  return { pv: [uci, ...(after.pv ?? [])], cp: after.cp, mate: after.mate };
}

/** The engine's best line for the position after `uci`, as a line starting with `uci`. */
export async function lineFor(engine, fen, uci, depth = 14) {
  const c = new Chess(fen);
  try {
    c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  } catch {
    return null;
  }
  // checkmate on the board: score it as mate for the side that moved (scores are from White's side)
  if (c.isCheckmate()) return { pv: [uci], mate: c.turn() === "w" ? -1 : 1 };
  if (c.isGameOver()) return { pv: [uci], cp: 0 };
  const res = await engine.run(c.fen(), { depth });
  if (res.cancelled || !res.lines[0]) return null;
  return lineAfter(uci, res.lines[0]);
}

/**
 * GM Papi's card on why `best` beats `other` (or, without `other`, on what
 * `best` does). Lines are worked out with the engine when not given.
 */
export async function papiWhy(engine, fen, best, other = null, { bestLine = null, otherLine = null, title = "" } = {}) {
  bestLine ??= await lineFor(engine, fen, best);
  if (!bestLine) return "";
  if (!other || other === best) return papiCard(explainLine(fen, bestLine), { title });
  otherLine ??= await lineFor(engine, fen, other);
  if (!otherLine) return papiCard(explainLine(fen, bestLine), { title });
  return papiCard(compare(fen, bestLine, otherLine), { title });
}

/**
 * Shows GM Papi in `el` while `job` (a promise of card HTML) works, then his
 * answer. A newer call on the same element wins; an empty answer clears it.
 */
export async function papiFill(el, job) {
  if (!el) return;
  const token = (el.dataset.papi = String(Number(el.dataset.papi ?? 0) + 1));
  el.innerHTML = papiCard(`<span class="papi-wait">Looking at both moves…</span>`);
  let html = "";
  try {
    html = await job;
  } catch {
    html = "";
  }
  if (el.dataset.papi === token) el.innerHTML = html;
}

/** Clears GM Papi from `el` (and drops any answer still on its way). */
export function papiClear(el) {
  if (!el) return;
  el.dataset.papi = String(Number(el.dataset.papi ?? 0) + 1);
  el.innerHTML = "";
}

// ---------------------------------------------------------------- your title

/**
 * The title ladder, climbed with your estimated strength (the Home estimate
 * from your reviewed games). The top four use chess.com-style chess titles;
 * they're earned in this app, not awarded by FIDE.
 */
export const TITLES = [
  { at: 0, code: "", cls: "", name: "Beginner" },
  { at: 1000, code: "NV", cls: "nv", name: "Novice" },
  { at: 1400, code: "CL", cls: "cl", name: "Club player" },
  { at: 1800, code: "EX", cls: "ex", name: "Expert" },
  { at: 2200, code: "CM", cls: "cm", name: "Candidate Master" },
  { at: 2300, code: "FM", cls: "fm", name: "FIDE Master" },
  { at: 2400, code: "IM", cls: "im", name: "International Master" },
  { at: 2500, code: "GM", cls: "gm", name: "Grandmaster" },
];

/** Your title for `rating`, the next one, and how far along you are (0–100). */
export function titleFor(rating) {
  if (!rating) return null;
  let i = 0;
  while (i + 1 < TITLES.length && rating >= TITLES[i + 1].at) i++;
  const t = TITLES[i];
  const next = TITLES[i + 1] ?? null;
  const pct = next ? Math.round(((rating - t.at) / (next.at - t.at)) * 100) : 100;
  return { ...t, rating, next, toNext: next ? next.at - rating : 0, pct: Math.max(0, Math.min(100, pct)), toGM: Math.max(0, 2500 - rating) };
}

/** The little coloured chip ("CM", "GM"…), or "" for Beginner. */
export const titleChip = (t) => (t?.code ? `<span class="title-chip ${t.cls}" title="${escapeHtml(t.name)}">${t.code}</span>` : "");

let mine = null;
/** Remembers your current title so game screens can show it without re-reading every game. */
export function setMyTitle(rating) {
  mine = titleFor(rating);
  return mine;
}
/** Your current title (worked out from your games the first time it's needed). */
export function myTitle() {
  if (mine) return mine;
  try {
    const p = getProgress();
    return setMyTitle(strengthReport(listGames(), p.puzzle.history, p.puzzle.rating).estRating);
  } catch {
    return null;
  }
}
