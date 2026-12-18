// GM Papi: the in-app coach who explains moves in plain words.
//
// Nothing here guesses: Papi reads Stockfish's lines and plays them forward
// on a board, noting what actually happens (checks, captures, discovered
// attacks, a piece taken back, material won or lost, checkmate), then says
// it the way a coach would. `explainLine` talks through one line; `compare`
// says why one move beats another.

import { Chess } from "../vendor/chess.js";
import { VALUE, materialBalance } from "./judge.js";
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
export function papiCard(html, { title = "", ask = null } = {}) {
  return `<div class="papi">
    <div class="papi-face">${botFace("papi", "GM Papi")}</div>
    <div class="papi-say">
      <div class="papi-name"><span class="title-chip gm">GM</span> Papi${title ? `<span class="muted small"> · ${escapeHtml(title)}</span>` : ""}</div>
      <div class="papi-text">${html}</div>
      ${ask?.fen && ask?.best ? askBar(ask.fen, ask.best) : ""}
    </div>
  </div>`;
}

// ---------------------------------------------------------------- reading a line

/** Plays `ucis` from `fen`, recording what each move does. */
function walk(fen, ucis, max = 16) {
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
  if ((m.piece === "n" || m.piece === "b") && m.from[1] === home) return `develops your ${NAME[m.piece]}${m.piece === "n" && "cdef".includes(m.to[0]) ? " toward the centre" : ""}`;
  if (m.piece === "p" && ["f", "g", "h"].includes(m.to[0])) {
    const c = new Chess(step.before);
    const king = c.board().flat().find((p) => p && p.type === "k" && p.color === me)?.square;
    if (king && king[0] >= "f") return "loosens the pawns in front of your king, which can give the other side targets later";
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
    const quiet = [idea(s), ...threatText(s, me)].filter(Boolean);
    return quiet.length ? `${b(s.m.san)} ${joinAnd(quiet)}.` : "";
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
function materialText(steps, me, max = 8) {
  const n = settle(steps, max);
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

// ---------------------------------------------------------------- reading a quiet position
//
// For moves that win nothing straight away, Papi measures the position the
// line leads to: what each side threatens, how free the pieces are, king
// safety, the pawns, open files and the centre. Then he names the biggest
// differences.

const FILES = "abcdefgh";

/** `fen` with `color` to move (a "pass"), or null if that would be illegal. */
function withTurn(fen, color) {
  const f = fen.split(" ");
  if (f[1] === color) return fen;
  f[1] = color;
  f[3] = "-";
  try {
    const c = new Chess(f.join(" "));
    return c.fen();
  } catch {
    return null;
  }
}

/** The best capture `color` could make if it were their move: a piece left hanging or a cheap piece hitting a dear one. */
function threatOf(fen, color) {
  const f = withTurn(fen, color);
  if (!f) return null;
  const c = new Chess(f);
  if (c.inCheck()) return null;
  let best = null;
  for (const m of c.moves({ verbose: true })) {
    if (!m.captured || m.captured === "k") continue;
    const defended = new Chess(m.after).attackers(m.to, other(color)).length;
    const gain = defended ? VALUE[m.captured] - VALUE[m.piece] : VALUE[m.captured];
    if (gain >= 2 && (!best || gain > best.gain)) best = { gain, san: m.san, piece: m.captured, on: m.to };
  }
  return best;
}

/** Simple counts that describe a position from `me`'s side. */
function features(fen, me) {
  const c = new Chess(fen);
  const board = c.board().flat().filter(Boolean);
  const side = (col) => {
    const home = col === "w" ? "1" : "8";
    const pcs = board.filter((p) => p.color === col);
    const pawns = pcs.filter((p) => p.type === "p");
    const files = pawns.map((p) => p.square[0]);
    const foePawns = board.filter((p) => p.color !== col && p.type === "p");
    const king = pcs.find((p) => p.type === "k")?.square ?? "e1";
    const kf = FILES.indexOf(king[0]);
    const dir = col === "w" ? 1 : -1;
    const shield = pawns.filter((p) => Math.abs(FILES.indexOf(p.square[0]) - kf) <= 1 && (Number(p.square[1]) - Number(king[1])) * dir >= 1 && (Number(p.square[1]) - Number(king[1])) * dir <= 2).length;
    const passed = pawns.filter((p) => {
      const f = FILES.indexOf(p.square[0]);
      const r = Number(p.square[1]);
      return !foePawns.some((q) => Math.abs(FILES.indexOf(q.square[0]) - f) <= 1 && (Number(q.square[1]) - r) * dir > 0);
    }).length;
    const count = (f) => files.filter((x) => x === f).length;
    const doubled = [...new Set(files)].reduce((t, f) => t + Math.max(0, count(f) - 1), 0);
    const isolated = files.filter((f) => {
      const i = FILES.indexOf(f);
      return !files.includes(FILES[i - 1]) && !files.includes(FILES[i + 1]);
    }).length;
    const rooksOpen = pcs.filter((p) => (p.type === "r" || p.type === "q") && !files.includes(p.square[0]) && p.type === "r").length;
    const undeveloped = pcs.filter((p) => (p.type === "n" || p.type === "b") && p.square[1] === home && ["b", "c", "f", "g"].includes(p.square[0])).length;
    const castled = (king === (col === "w" ? "g1" : "g8") || king === (col === "w" ? "c1" : "c8") || king === (col === "w" ? "b1" : "b8") || king === (col === "w" ? "h1" : "h8"));
    const rights = (fen.split(" ")[2] ?? "").split("").filter((x) => (col === "w" ? /[KQ]/ : /[kq]/).test(x)).length;
    const centre = ["d4", "e4", "d5", "e5"].reduce((t, sq) => t + c.attackers(sq, col).length + (pcs.some((p) => p.square === sq && p.type === "p") ? 1 : 0), 0);
    const tf = withTurn(fen, col);
    const mobility = tf ? new Chess(tf).moves().length : 0;
    const bishops = pcs.filter((p) => p.type === "b").length;
    return { shield, passed, doubled, isolated, rooksOpen, undeveloped, castled, rights, centre, mobility, bishopPair: bishops >= 2, king, pieces: pcs.filter((p) => p.type !== "p" && p.type !== "k").length };
  };
  return { me: side(me), them: side(other(me)) };
}

/**
 * Plain-words reasons why position X (after the better move) is better for
 * `me` than position Y. Biggest first; at most `max`.
 */
function positionalReasons(X, Y, max = 3) {
  const r = [];
  const add = (weight, text) => r.push({ weight, text });
  const a = X.me, b = Y.me, ta = X.them, tb = Y.them;
  if (a.castled && !b.castled) add(5, "your king is castled and safe");
  if (!ta.castled && !ta.rights && (tb.castled || tb.rights)) add(5, "their king is stuck in the middle and can't castle any more");
  if (a.shield - b.shield >= 1 && a.castled) add(3, "the pawns in front of your king stay intact");
  if (tb.shield - ta.shield >= 1 && ta.castled) add(3, "their king's pawn cover gets torn open");
  if (b.undeveloped - a.undeveloped >= 1) add(3, `you get ${b.undeveloped - a.undeveloped === 1 ? "another piece" : `${b.undeveloped - a.undeveloped} more pieces`} out`);
  if (ta.undeveloped - tb.undeveloped >= 1) add(2, "their pieces stay stuck at home");
  if (a.passed > b.passed) add(4, "you get a passed pawn, one nothing can stop but pieces");
  if (tb.passed > ta.passed) add(4, "you don't give them a passed pawn");
  if (b.isolated > a.isolated) add(2, "you avoid an isolated pawn, one no other pawn can protect");
  if (b.doubled > a.doubled) add(2, "you avoid doubled pawns");
  if (ta.isolated + ta.doubled > tb.isolated + tb.doubled) add(2, "their pawns end up weak (isolated or doubled)");
  if (a.rooksOpen > b.rooksOpen) add(2, "your rook gets an open file");
  if (a.bishopPair && !b.bishopPair) add(2, "you keep both bishops");
  if (a.centre - b.centre >= 2) add(2, "you control the centre better");
  const mob = a.mobility - b.mobility;
  if (mob >= 5) add(mob >= 10 ? 4 : 2, `your pieces have more squares (${a.mobility} moves, against ${b.mobility} the other way)`);
  else if (tb.mobility - ta.mobility >= 6) add(2, `their pieces have fewer squares (${ta.mobility} moves, against ${tb.mobility} the other way)`);
  return r.sort((x, y) => y.weight - x.weight).slice(0, max).map((x) => x.text);
}

const joinAnd = (l) => (l.length <= 1 ? l[0] ?? "" : `${l.slice(0, -1).join(", ")} and ${l.at(-1)}`);

const DIRS = { b: [[1, 1], [1, -1], [-1, 1], [-1, -1]], r: [[1, 0], [-1, 0], [0, 1], [0, -1]] };
DIRS.q = [...DIRS.b, ...DIRS.r];

/** A pin made by the piece that just moved: { pinned, on, behind, at }. */
function pinBy(step) {
  const t = step.m.piece;
  if (!DIRS[t]) return null;
  const c = new Chess(step.after);
  const f0 = FILES.indexOf(step.m.to[0]);
  const r0 = Number(step.m.to[1]);
  for (const [df, dr] of DIRS[t]) {
    let first = null;
    for (let k = 1; k < 8; k++) {
      const f = f0 + df * k;
      const r = r0 + dr * k;
      if (f < 0 || f > 7 || r < 1 || r > 8) break;
      const sq = FILES[f] + r;
      const p = c.get(sq);
      if (!p) continue;
      if (p.color === step.m.color) break;
      if (!first) {
        if (p.type === "k") break;
        first = { ...p, sq };
        continue;
      }
      if (p.type === "k" || VALUE[p.type] > VALUE[first.type]) return { pinned: first.type, on: first.sq, behind: p.type, at: sq };
      break;
    }
  }
  return null;
}

/** Your long-range pieces that got more squares from a pawn move: "opens the diagonal for your bishop on c8". */
function opened(step) {
  if (step.m.piece !== "p") return null;
  const me = step.m.color;
  const count = (fen, sq) => {
    const f = withTurn(fen, me);
    return f ? new Chess(f).moves({ square: sq }).length : 0;
  };
  const c = new Chess(step.after);
  for (const p of c.board().flat()) {
    if (!p || p.color !== me || (p.type !== "b" && p.type !== "q")) continue;
    if (count(step.after, p.square) - count(step.before, p.square) >= 2)
      return `opens the ${p.type === "b" ? "diagonal" : "way"} for your ${NAME[p.type]} on ${p.square}`;
  }
  return null;
}

/** A piece of yours under attack that the move now protects. */
function protects(step) {
  const me = step.m.color;
  const c0 = new Chess(step.before);
  const c1 = new Chess(step.after);
  for (const p of c1.board().flat()) {
    if (!p || p.color !== me || p.type === "k" || p.square === step.m.to) continue;
    if (!c1.attackers(p.square, other(me)).length) continue;
    const was = c0.attackers(p.square, me).length;
    const now = c1.attackers(p.square, me);
    if (now.includes(step.m.to) && now.length > was) return `protects your ${NAME[p.type]} on ${p.square}`;
  }
  return null;
}

/** What the first move threatens next, or stops: "threatens Bxf7+", "stops Nxe4". */
function threatText(step, me) {
  const out = [];
  const pin = pinBy(step);
  if (pin) out.push(`pins the ${NAME[pin.pinned]} on ${pin.on} to the ${NAME[pin.behind]}${pin.behind === "k" ? ", so it can't move at all" : ", so moving it would lose the " + NAME[pin.behind]}`);
  const op = opened(step);
  if (op) out.push(op);
  const pr = protects(step);
  if (pr) out.push(pr);
  const before = threatOf(step.before, other(me)); // what they had
  const after = threatOf(step.after, other(me));
  if (before && (!after || after.gain < before.gain)) out.push(`stops their threat of ${b(before.san)}`);
  const mine = threatOf(step.after, me);
  const had = threatOf(withTurn(step.before, me) ?? step.before, me);
  if (mine && (!had || had.san !== mine.san) && !step.m.captured) out.push(`threatens ${b(mine.san)}, winning the ${NAME[mine.piece]}`);
  return out;
}

/** A quiet point to judge the line at: about `base` plies in, an even number (same side to move), not mid-exchange. */
function quietN(steps, base = 6) {
  let n = Math.min(base, steps.length);
  if (n % 2) n--;
  while (n + 2 <= steps.length && n < 12 && (steps[n - 1].m.captured || steps[n - 1].check || steps[n].m.captured)) n += 2;
  return n;
}

/** Where the line has settled: after `n` plies, an even number so the same side is to move. */
function endFen(steps, n) {
  const k = Math.min(n, steps.length);
  return k ? steps[k - 1].after : null;
}

// ---------------------------------------------------------------- the plan behind a line
//
// Stockfish's line is a plan written as moves. Papi follows one side's moves
// through it and names what they add up to: where the pieces are heading,
// pawn breaks, an attack on the king, pressure on a weak point, rooks on
// files, and endgame plans (king up, passed pawn on). Each item is checked
// on the board, never guessed from the move names.

const dist = (a, b) => Math.max(Math.abs(FILES.indexOf(a[0]) - FILES.indexOf(b[0])), Math.abs(Number(a[1]) - Number(b[1])));
const rel = (sq, col) => (col === "w" ? Number(sq[1]) : 9 - Number(sq[1])); // rank from that side

/** Where each of `col`'s pieces went over the line: [{ piece, path: [sq…] }] for pieces that moved. */
function routes(steps, col) {
  const at = new Map(); // current square -> route
  const out = [];
  for (const s of steps) {
    const m = s.m;
    if (m.color !== col) {
      at.delete(m.to); // one of ours captured
      continue;
    }
    if (m.san.startsWith("O-O")) continue;
    let r = at.get(m.from);
    if (!r) {
      r = { piece: m.piece, from: m.piece, path: [m.from] };
      out.push(r);
    }
    at.delete(m.from);
    r.path.push(m.to);
    r.piece = m.promotion ?? m.piece;
    at.set(m.to, r);
  }
  // still on the board at the end, started as that piece (not a promoted pawn), and went somewhere new
  return out.filter((r) => [...at.values()].includes(r) && r.from === r.piece && new Set(r.path).size === r.path.length);
}

function planOf(steps, col, max = 3) {
  if (steps.length < 3) return [];
  const foe = other(col);
  const start = new Chess(steps[0].before);
  const endFenStr = steps.at(-1).after;
  const end = new Chess(endFenStr);
  const pcs = (c, who) => c.board().flat().filter((p) => p && p.color === who);
  const kingOf = (c, who) => pcs(c, who).find((p) => p.type === "k")?.square;
  const items = [];
  const add = (w, t) => items.push({ w, t });
  const mine = steps.filter((s) => s.m.color === col);
  if (mine.length < 2) return [];
  const heavy = (c) => c.board().flat().filter((p) => p && !["p", "k"].includes(p.type)).length;
  const endgame = heavy(start) <= 6;

  // where the pieces are heading
  for (const r of routes(steps, col)) {
    const to = r.path.at(-1);
    if (r.piece === "p" || r.piece === "k") continue;
    const purpose = [];
    if (r.piece === "n" && rel(to, col) >= 4 && rel(to, col) <= 6) {
      const chased = pcs(end, foe).some((p) => p.type === "p" && Math.abs(FILES.indexOf(p.square[0]) - FILES.indexOf(to[0])) === 1 && (rel(p.square, col) > rel(to, col)));
      const backed = end.attackers(to, col).length > 0;
      if (!chased && backed) purpose.push(`an outpost on ${to}, where no pawn can chase it away`);
    }
    const fk = kingOf(end, foe);
    if (fk && dist(to, fk) <= 2 && !purpose.length) purpose.push(`close to their king`);
    if ((r.piece === "r" || r.piece === "q") && rel(to, col) === 7) purpose.push(`onto the seventh rank, behind their pawns`);
    if (r.path.length >= 3 || purpose.length)
      add(purpose.length ? 3 : 1, `${r.path.length >= 3 ? `reroute the ${NAME[r.piece]} ${r.path.join("–")}` : `put the ${NAME[r.piece]} on ${to}`}${purpose.length ? `, ${purpose[0].replace(/^an outpost on \w\d, /, "an outpost ")}` : ""}`);
  }

  // pawn breaks: a pawn push that hits one of their pawns (named together: "the pawn breaks c5 and f6")
  const breaks = [];
  mine.forEach((s, i) => {
    if (s.m.piece !== "p" || s.m.captured) return;
    const c = new Chess(s.after);
    const f = FILES.indexOf(s.m.to[0]);
    const ahead = col === "w" ? 1 : -1;
    const hits = [-1, 1].some((d) => {
      const sq = (FILES[f + d] ?? "") + (Number(s.m.to[1]) + ahead);
      const p = sq.length === 2 ? c.get(sq) : null;
      return p && p.type === "p" && p.color === foe;
    });
    if (hits) breaks.push({ san: s.m.san, i });
  });
  if (breaks.length)
    add(breaks.some((x) => x.i >= 1) ? 4 : 3, `${breaks[0].i >= 1 ? "prepare and play" : "play"} the pawn break${breaks.length > 1 ? "s" : ""} ${joinAnd(breaks.map((x) => x.san))}, to open the position`);

  // attack: pieces gather around their king
  const fk0 = kingOf(start, foe);
  const fk1 = kingOf(end, foe);
  if (fk0 && fk1 && !endgame) {
    const near = (c, k) => pcs(c, col).filter((p) => ["n", "b", "r", "q"].includes(p.type) && dist(p.square, k) <= 3).length;
    const n0 = near(start, fk0);
    const n1 = near(end, fk1);
    if (n1 - n0 >= 2 && n1 >= 3) add(5, `bring ${n1 - n0 === 2 ? "two more pieces" : `${n1 - n0} more pieces`} over toward their king for an attack`);
  }

  // pressure: one of their pieces or pawns attacked more times than it's defended (or by 3+ pieces)
  let target = null;
  for (const p of pcs(end, foe)) {
    if (p.type === "k") continue;
    const att = end.attackers(p.square, col).length;
    const def = end.attackers(p.square, foe).length;
    const before = start.get(p.square)?.color === foe ? start.attackers(p.square, col).length : 0;
    if (att >= 2 && att > before && (att > def || att >= 3) && (!target || VALUE[p.type] > VALUE[target.type])) target = { ...p, att };
  }
  if (target) add(4, `pile up on the ${NAME[target.type]} on ${target.square} (${target.att} pieces hitting it)`);

  // rooks: doubled on a file, or on an open file
  const rooks = pcs(end, col).filter((p) => p.type === "r");
  const startRooks = pcs(start, col).filter((p) => p.type === "r").map((p) => p.square);
  if (rooks.length === 2 && rooks[0].square[0] === rooks[1].square[0] && !(startRooks.length === 2 && startRooks[0][0] === startRooks[1][0]))
    add(3, `double the rooks on the ${rooks[0].square[0]}-file`);
  else {
    const pawnsOn = (file) => pcs(end, "w").concat(pcs(end, "b")).some((p) => p.type === "p" && p.square[0] === file);
    const r = rooks.find((p) => !pawnsOn(p.square[0]) && !startRooks.includes(p.square));
    if (r) add(2, `put a rook on the open ${r.square[0]}-file`);
  }

  // endgame: king up, passed pawn on
  if (endgame) {
    const k0 = kingOf(start, col);
    const k1 = kingOf(end, col);
    const centre = (sq) => Math.max(Math.abs(FILES.indexOf(sq[0]) - 3.5), Math.abs(Number(sq[1]) - 4.5));
    if (k0 && k1 && centre(k0) - centre(k1) >= 1.5) add(4, `bring your king into the game (${k0}–${k1}); in the endgame it's a fighting piece`);
    const pushes = mine.filter((s) => s.m.piece === "p");
    const files = [...new Set(pushes.map((s) => s.m.to[0]))];
    for (const f of files) {
      const n = pushes.filter((s) => s.m.to[0] === f).length;
      const sq = pushes.filter((s) => s.m.to[0] === f).at(-1).m.to;
      const blocked = pcs(end, foe).some((p) => p.type === "p" && Math.abs(FILES.indexOf(p.square[0]) - FILES.indexOf(f)) <= 1 && rel(p.square, col) > rel(sq, col));
      if (n >= 2 && !blocked) {
        add(5, `push the passed pawn on the ${f}-file (it reaches ${sq})`);
        break;
      }
    }
  }

  // trade down when ahead
  const ahead = materialBalance(steps[0].before, col) >= 2;
  const trades = steps.filter((s) => s.m.color === col && s.m.captured && s.m.captured !== "p").length;
  if (ahead && trades >= 2) add(3, `swap pieces off: when you're ahead, every trade makes your extra material count for more`);

  // space: pawns to the fifth rank
  const space = mine.filter((s) => s.m.piece === "p" && rel(s.m.to, col) === 5 && !s.m.captured);
  if (space.length && !endgame) add(1, `gain space with ${space.map((s) => s.m.san).join(" and ")}`);

  const seen = new Set();
  return items
    .sort((a, b) => b.w - a.w)
    .filter((x) => !seen.has(x.t) && seen.add(x.t))
    .slice(0, max)
    .map((x) => x.t);
}

/** "The plan: …" for `col` in this line, or "". */
function planText(steps, col, who = "your") {
  const p = planOf(steps.slice(0, 16), col);
  if (!p.length) return "";
  const lead = who === "your" ? "<b>The plan:</b> " : `<b>${who}:</b> `;
  return lead + p.map((t, i) => (i ? t : t.charAt(0).toUpperCase() + t.slice(1))).join("; ") + ".";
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
  } else if (mat.text && mat.net !== 0) out.push(`After ${sansOf(steps, 0, mat.n)}, ${mat.text}.`);
  if ((!mat.text || mat.net === 0) && !(line.mate != null && line.mate !== 0) && steps.length >= 2) {
    const n = quietN(steps);
    const why = n ? positionalReasons(features(endFen(steps, n), me), features(fen, me)) : [];
    if (why.length) out.push(`After ${sansOf(steps, 0, n)}, ${joinAnd(why)}.`);
  }
  const plan = line.mate != null && line.mate !== 0 ? "" : planText(steps, me);
  if (plan) out.push(`<br><br>${plan}<br><br>`);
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
  let matA = materialText(sa, me);
  if (matA.net < 0 && materialText(sa, me, 12).net >= 0) matA = { text: "", net: 0, n: matA.n }; // given back, then won back
  const levelA = !matA.text || matA.net === 0;
  if (a.mate != null && a.mate !== 0 && score(a) > 0) whyA.push(`From there it's checkmate in ${Math.abs(a.mate)}: ${sansOf(sa, 0, Math.abs(a.mate) * 2)}.`);
  else if (!levelA) whyA.push(`After ${sansOf(sa, 0, matA.n)}, ${matA.text}${matA.net < 0 ? ", but Stockfish thinks what you get for it is worth more" : ""}.`);
  if (levelA && !(a.mate != null && a.mate !== 0)) {
    // nothing won: compare where the two lines lead
    const n = quietN(sa);
    const nb = quietN(sb);
    const X = n ? features(endFen(sa, n), me) : null;
    const Y = nb ? features(endFen(sb, nb), me) : null;
    const why = X && Y ? positionalReasons(X, Y) : [];
    if (why.length) whyA.push(`Nothing is won straight away; it's about the position. Compare where the lines lead: after ${sansOf(sa, 0, n)}, ${joinAnd(why)}.`);
    else if (!whyA.length) whyA.push(`Nothing is won straight away; it's about the position. Stockfish's line goes ${sansOf(sa, 0, Math.min(sa.length, 6))}.`);
  }
  out.push(`<br><br><b>What ${escapeHtml(sanA)} does:</b> ${whyA.join(" ")}`);
  const planA = a.mate != null && a.mate !== 0 ? "" : planText(sa, me);
  if (planA) out.push(`<br><br>${planA}`);

  // where the other one falls short
  const whyB = [];
  const dA = discovered(sa[0]);
  const dB = discovered(sb[0]);
  if (dA && dB && sa[0].check && sb[0].check && dA.on === dB.on) whyB.push(`${b(sanB)} looks the same: it's also check, with the same discovered attack on the ${NAME[dB.target]}.`);
  else {
    const firstB = firstMoveText(sb, me);
    if (firstB) whyB.push(firstB);
  }
  const matB = materialText(sb, me);
  const costs = matB.text && (matB.net < 0 || matA.net - matB.net >= 2); // B ends up with less than A
  const key = costs ? keyReply(sb, me, sa) : null;
  if (key) {
    whyB.push(`But then ${key.text}`);
    // the piece that does it: where it came from, and where it went in the better line instead
    const origin = originOf(sb, key.i);
    const instead = whereInstead(sa, key.i, origin, key.step.m.color);
    if (origin !== key.step.m.from && instead && instead !== key.step.m.from)
      whyB.push(`That's the difference: after ${b(sanA)}, that ${NAME[key.step.m.piece]} has to go to ${instead} instead of ${key.step.m.from}, and from there it can't reach ${key.step.m.to}.`);
  }
  if (bb.mate != null && bb.mate !== 0 && score(bb) < 0) whyB.push(`And it runs into checkmate: ${sansOf(sb, 0, Math.abs(bb.mate) * 2)}.`);
  else if (costs) whyB.push(`After ${sansOf(sb, 0, matB.n)}, ${matB.text}${matB.net >= 2 ? `, less than ${b(sanA)} gets you` : ""}.`);
  else if (!key) {
    // what it allows: their threat right after, or the position the line leads to
    const lets = threatOf(sb[0].after, other(me));
    const na = quietN(sa);
    const n = quietN(sb);
    const worse = n && na ? positionalReasons(features(endFen(sa, na), me), features(endFen(sb, n), me), 2) : [];
    const not = worse.map((t) => t
      .replace(/^your king is castled and safe$/, "your king doesn't get castled")
      .replace(/^you get (another piece|\d+ more pieces) out$/, "you fall behind in development")
      .replace(/^their king is stuck.*$/, "their king gets to safety")
      .replace(/^the pawns in front of your king stay intact$/, "your king's pawn cover gets loosened")
      .replace(/^their king's pawn cover gets torn open$/, "their king stays well covered")
      .replace(/^their pieces stay stuck at home$/, "their pieces get out easily")
      .replace(/^you get a passed pawn, one nothing can stop but pieces$/, "you don't get the passed pawn")
      .replace(/^you don't give them a passed pawn$/, "they get a passed pawn")
      .replace(/^you avoid an isolated pawn.*$/, "you're left with an isolated pawn")
      .replace(/^you avoid doubled pawns$/, "you're left with doubled pawns")
      .replace(/^their pawns end up weak.*$/, "their pawns stay healthy")
      .replace(/^your rook gets an open file$/, "your rook has no open file")
      .replace(/^you keep both bishops$/, "you give up the bishop pair")
      .replace(/^you control the centre better$/, "you give up the centre")
      .replace(/^your pieces have more squares.*$/, "your pieces have fewer squares")
      .replace(/^their pieces have fewer squares.*$/, "their pieces get more room"));
    if (lets) whyB.push(`It lets ${colorName(other(me))} play ${b(lets.san)}, winning the ${NAME[lets.piece]}${lets.gain < VALUE[lets.piece] ? " for less" : ""}.`);
    else if (not.length) whyB.push(`Nothing is lost straight away, but after ${sansOf(sb, 0, n)}, ${joinAnd(not)}.`);
    else whyB.push(`Nothing is lost straight away, but after ${sansOf(sb, 0, Math.min(sb.length, 6))} ${colorName(other(me))} has the easier game.`);
  }
  out.push(`<br><br><b>Why not ${escapeHtml(sanB)}:</b> ${whyB.join(" ")}`);
  if (!costs && !(bb.mate != null && bb.mate !== 0)) {
    const theirs = planText(sb, other(me), `${colorName(other(me))}'s plan after ${escapeHtml(sanB)}`);
    if (theirs) out.push(`<br><br>${theirs}`);
  }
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
  const ask = { fen, best };
  if (!other || other === best) return papiCard(explainLine(fen, bestLine), { title, ask });
  otherLine ??= await lineFor(engine, fen, other);
  if (!otherLine) return papiCard(explainLine(fen, bestLine), { title, ask });
  return papiCard(compare(fen, bestLine, otherLine), { title, ask });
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

// ---------------------------------------------------------------- follow-up questions
//
// Under each of Papi's cards: "What if they reply…?", "Why not…?" and
// "What's their threat?". Every answer is worked out with Stockfish on the
// spot and explained the same way as the card. One click handler serves
// every card in the app, so callers only pass { fen, best } to papiCard.

let askEngine = null;
let askAfter = null;
/** The engine Papi uses for follow-ups, and what to do once he's done with it (e.g. restart the analysis). */
export function setPapiEngine(engine, after = null) {
  askEngine = engine;
  askAfter = after;
}

function askBar(fen, best) {
  return `<div class="papi-ask" data-fen="${escapeHtml(fen)}" data-best="${escapeHtml(best)}">
    <div class="papi-qs"><span class="muted small">Ask Papi:</span>
      <button class="btn tiny" data-q="reply">What if they reply…?</button>
      <button class="btn tiny" data-q="whynot">Why not another move…?</button>
      <button class="btn tiny" data-q="threat">What's their threat?</button>
    </div>
    <div class="papi-pick" hidden></div>
    <div class="papi-answers"></div>
  </div>`;
}

const sanOf = (fen, uci) => {
  try {
    const c = new Chess(fen);
    return c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san;
  } catch {
    return uci;
  }
};
const fenAfter = (fen, uci) => {
  const c = new Chess(fen);
  c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  return c;
};
const toUci = (m) => m.from + m.to + (m.promotion ?? "");

/** Legal moves as chips: checks and captures first. `star` marks the engine's choice. */
function chips(fen, kind, star = null, skip = null) {
  const c = new Chess(fen);
  const ms = c
    .moves({ verbose: true })
    .filter((m) => toUci(m) !== skip)
    .sort((a, b) => (toUci(b) === star) - (toUci(a) === star) || /[+#]/.test(b.san) - /[+#]/.test(a.san) || !!b.captured - !!a.captured);
  if (!ms.length) return `<span class="muted small">No moves here.</span>`;
  return `<span class="muted small">${kind === "reply" ? "Pick their reply:" : "Pick your move:"}</span> ${ms
    .map((m) => `<button class="chip${toUci(m) === star ? " star" : ""}" data-pick="${kind}" data-uci="${toUci(m)}" title="${toUci(m) === star ? "Stockfish's choice" : ""}">${escapeHtml(m.san)}${toUci(m) === star ? " ★" : ""}</button>`)
    .join("")}`;
}

/** Adds an answer card under the questions, while Stockfish works. */
async function answer(box, title, job) {
  const list = box.querySelector(".papi-answers");
  const el = document.createElement("div");
  list.append(el);
  el.innerHTML = papiCard(`<span class="papi-wait">Thinking…</span>`, { title });
  el.scrollIntoView({ block: "nearest", behavior: "smooth" });
  let html = "";
  try {
    html = await job();
  } catch {
    html = "";
  }
  el.innerHTML = papiCard(html || "I couldn't work that out just now. Try again in a moment.", { title });
  askAfter?.();
}

async function bestLineAt(fen, depth = 14) {
  const res = await askEngine.run(fen, { depth });
  if (res.cancelled) throw new Error("cancelled");
  return res.lines[0] ?? null;
}

/** "What if they reply X?" after your best move: your best answer, explained. */
async function whatIfReply(fen, best, reply) {
  const c1 = fenAfter(fen, best);
  const c2 = fenAfter(c1.fen(), reply);
  const lead = `After ${b(sanOf(fen, best))} ${b(sanOf(c1.fen(), reply))}`;
  if (c2.isCheckmate()) return `${lead} it's checkmate. That reply loses for you, so ${b(sanOf(fen, best))} needs a second look.`;
  if (c2.isGameOver()) return `${lead} the game is drawn.`;
  const line = await bestLineAt(c2.fen());
  if (!line?.pv?.[0]) return "";
  return `${lead}, your best answer is ${b(sanOf(c2.fen(), line.pv[0]))}. ${explainLine(c2.fen(), line)}`;
}

/** "What's their threat?": what they'd play if it were their move now. */
async function theirThreat(fen) {
  const me = fen.split(" ")[1];
  const them = other(me);
  if (new Chess(fen).inCheck()) return `You're in check, so the threat is right there: you have to deal with the check first.`;
  const nf = withTurn(fen, them);
  if (!nf) return "";
  const line = await bestLineAt(nf, 12);
  if (!line?.pv?.[0]) return "";
  const steps = walk(nf, line.pv);
  const first = steps[0];
  const out = [`If it were ${colorName(them)}'s move, they'd play ${b(first.m.san)}.`];
  const score = evalScore(line) * (me === "w" ? 1 : -1); // from your side
  if (line.mate != null && line.mate !== 0 && (line.mate > 0) === (them === "w")) out.push(`That's checkmate in ${Math.abs(line.mate)}: ${sansOf(steps, 0, Math.abs(line.mate) * 2 - 1)}. Whatever you play has to stop it.`);
  else {
    const grab = threatOf(fen, them);
    if (first.m.captured) out.push(`It takes your ${NAME[first.m.captured]} on ${first.m.to}.`);
    else if (first.check) out.push(`It's check.`);
    else if (grab) out.push(`The thing to watch is ${b(grab.san)}, which would win your ${NAME[grab.piece]}.`);
    const pin = pinBy(first);
    if (pin) out.push(`It pins your ${NAME[pin.pinned]} on ${pin.on} to the ${NAME[pin.behind]}.`);
    const plan = planOf(steps.slice(0, 12), them, 2);
    if (plan.length) out.push(`Their idea after that: ${joinAnd(plan)}.`);
    if (score > 150 && !first.m.captured && !grab) out.push(`It's not dangerous: even if they got that move, you'd still be better.`);
  }
  return out.join(" ");
}

if (typeof document !== "undefined") {
  document.addEventListener("click", (e) => {
    const box = e.target.closest?.(".papi-ask");
    if (!box || !askEngine) return;
    const { fen, best } = box.dataset;
    const pick = box.querySelector(".papi-pick");
    const q = e.target.closest("[data-q]")?.dataset.q;
    if (q === "reply") {
      pick.hidden = false;
      const after = fenAfter(fen, best).fen();
      pick.innerHTML = `<span class="muted small">After ${escapeHtml(sanOf(fen, best))}.</span> ` + chips(after, "reply");
      // mark Stockfish's expected reply once it's known
      bestLineAt(after, 10)
        .then((l) => {
          if (pick.hidden || !l?.pv?.[0] || !pick.querySelector('[data-pick="reply"]')) return;
          pick.innerHTML = `<span class="muted small">After ${escapeHtml(sanOf(fen, best))}.</span> ` + chips(after, "reply", l.pv[0]);
        })
        .catch(() => {})
        .finally(() => askAfter?.());
      return;
    }
    if (q === "whynot") {
      pick.hidden = false;
      pick.innerHTML = chips(fen, "whynot", null, best);
      return;
    }
    if (q === "threat") {
      pick.hidden = true;
      answer(box, "What's their threat?", () => theirThreat(fen));
      return;
    }
    const chip = e.target.closest("[data-pick]");
    if (!chip) return;
    const uci = chip.dataset.uci;
    pick.hidden = true;
    if (chip.dataset.pick === "reply") {
      const after = fenAfter(fen, best).fen();
      answer(box, `What if ${sanOf(after, uci)}?`, () => whatIfReply(fen, best, uci));
    } else {
      answer(box, `Why not ${sanOf(fen, uci)}?`, async () => {
        const A = await lineFor(askEngine, fen, best);
        const B = await lineFor(askEngine, fen, uci);
        if (!A || !B) return "";
        return compare(fen, A, B);
      });
    }
  });
}
