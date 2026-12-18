// GM Papi's puzzle rush clips: quick-fire puzzles from data/puzzles.json
// (Lichess puzzles, every solution already checked by Lichess). Each puzzle:
// the opponent's move, a few silent seconds with a countdown to find the
// answer, then the solution. Picks are fixed, spread across the rating range.

const THEME_SAY = {
  fork: "It's a fork: one piece attacks two.",
  pin: "It's a pin.",
  skewer: "A skewer: the big piece moves, and the one behind it falls.",
  discoveredAttack: "A discovered attack.",
  hangingPiece: "The piece was hanging. Just take it.",
  trappedPiece: "The piece is trapped.",
  capturingDefender: "Take the defender.",
  deflection: "A deflection: the defender is pulled away.",
  attraction: "Attraction: the king is dragged into the open.",
  doubleCheck: "Double check.",
  backRankMate: "A back-rank mate.",
  defensiveMove: "That's the defence. Everything holds.",
  intermezzo: "The in-between move.",
  promotion: "And the pawn promotes.",
  quietMove: "A quiet move, and it can't be stopped.",
  zugzwang: "Zugzwang: every move loses.",
};

export const RUSHES = [
  { id: "mate-in-one", name: "Rush: mate in one", count: 8, secs: 5, pick: (t) => t.includes("mateIn1"), lo: 500, hi: 1300, task: "find mate in one" },
  { id: "win-material", name: "Rush: win material", count: 8, secs: 8, pick: (t) => t.includes("short") && !t.includes("mate") && ["fork", "hangingPiece", "pin", "skewer", "discoveredAttack", "trappedPiece"].some((x) => t.includes(x)), lo: 700, hi: 1500, task: "find the move that wins material" },
  { id: "defence", name: "Defence: find the only move", count: 8, secs: 8, pick: (t) => t.includes("defensiveMove") && !t.includes("veryLong"), lo: 800, hi: 1500, task: "find the move that saves you" },
  { id: "defence-hard", name: "Defence: harder", count: 6, secs: 10, pick: (t) => t.includes("defensiveMove") && !t.includes("veryLong"), lo: 1500, hi: 2100, task: "find the move that saves you" },
  { id: "mate-in-three", name: "Rush: mate in three", count: 5, secs: 12, pick: (t) => t.includes("mateIn3"), lo: 900, hi: 1900, task: "find mate in three" },
  { id: "mate-in-two", name: "Rush: mate in two", count: 6, secs: 8, pick: (t) => t.includes("mateIn2"), lo: 900, hi: 1700, task: "find mate in two" },
];

// Mating patterns: what the pattern looks like, then three real puzzles
// (mate in one or two) where it happens.
const mate = (id, theme, name, intro) => ({
  id, name, count: 3, secs: 8, lo: 0, hi: 3000, task: "find the mate", kind: "mate", prefix: "mate", intro, theme,
  pick: (t) => t.includes(theme) && (t.includes("mateIn1") || t.includes("mateIn2")),
});
export const PATTERNS = [
  mate("smothered", "smotheredMate", "Smothered mate", "Smothered mate: a knight gives check, and the king can't move because its own pieces surround it. Often the queen is sacrificed first, to force a rook to block the king in."),
  mate("back-rank", "backRankMate", "Back-rank mate", "Back-rank mate: the king is stuck behind its own pawns, and a rook or queen checks along the back rank. One escape square, a luft, would have saved it."),
  mate("anastasia", "anastasiaMate", "Anastasia's mate", "Anastasia's mate: a knight takes away the king's escape squares, and a rook or queen mates along the edge, usually the h-file."),
  mate("arabian", "arabianMate", "Arabian mate", "The Arabian mate is over a thousand years old. A rook and knight work together in the corner: the knight guards the rook, and the rook mates next to the king."),
  mate("boden", "bodenMate", "Boden's mate", "Boden's mate: two bishops on crossing diagonals mate a king that has castled queenside, with its own pieces blocking it in."),
  mate("opera", "operaMate", "Opera mate", "The Opera mate is named after Morphy's famous game at the opera. A rook mates on the back rank, protected by a bishop from far away."),
  mate("epaulette", "epauletteMate", "Epaulette mate", "Epaulette mate: the king's own rooks sit on both sides of it, like shoulder pads, and a queen check in front of it is mate."),
  mate("pillsbury", "pillsburysMate", "Pillsbury's mate", "Pillsbury's mate: a rook mates on the g-file or the back rank, while a bishop on the long diagonal guards the escape square."),
];

// Theme puzzles: five real puzzles for one tactic, short ones first.
const theme = (id, t, name, intro, task = "find the winning move") => ({
  id, name, count: 5, secs: 10, lo: 0, hi: 2000, task, kind: "rush", prefix: "theme", intro, theme: t,
  pick: (ts) => ts.includes(t) && !ts.includes("veryLong") && !ts.includes("long"),
});
export const THEME_RUSHES = [
  theme("pin", "pin", "Pins", "A pin: a piece can't move, because something more valuable stands behind it. Attack the pinned piece, or pin it and win it."),
  theme("skewer", "skewer", "Skewers", "A skewer is a pin turned around: the valuable piece is in front. It has to move, and you take what's behind it."),
  theme("fork", "fork", "Forks", "A fork: one piece attacks two at once. Knights are the best at it, but every piece can fork."),
  theme("discovered", "discoveredAttack", "Discovered attacks", "A discovered attack: one piece moves out of the way, and the piece behind it attacks. The piece that moved can make its own threat too."),
  theme("deflection", "deflection", "Deflection", "Deflection: force a defender away from the square or piece it's guarding."),
  theme("attraction", "attraction", "Attraction", "Attraction: a sacrifice that drags a piece, usually the king, onto a square where it gets hit."),
  theme("intermezzo", "intermezzo", "In-between moves", "An in-between move: before taking back the obvious way, play a stronger move first, often a check or a threat."),
  theme("promotion", "promotion", "Promotion", "Pawns that reach the end become queens. Find the move that gets yours there, or stops theirs."),
  theme("quiet", "quietMove", "Quiet moves", "Not every winning move is a check or a capture. A quiet move makes a threat that can't be stopped.", "find the quiet winning move"),
  theme("zugzwang", "zugzwang", "Zugzwang", "Zugzwang: your opponent would love to pass, but they must move, and every move makes things worse.", "find the move that puts them in zugzwang"),
];

/** Builds the clips. `Chess`, `sayMove` and `puzzles` come from prep.mjs. */
export function rushClips(Chess, sayMove, puzzles) {
  const clips = [];
  for (const r of [...RUSHES, ...PATTERNS, ...THEME_RUSHES]) {
    const pool = puzzles
      .filter(([, , , rating, themes]) => rating >= r.lo && rating <= r.hi && r.pick(themes.split(" ")))
      .sort((a, b) => a[3] - b[3] || a[0].localeCompare(b[0]));
    const picks = Array.from({ length: r.count }, (_, i) => pool[Math.floor(((i + 0.5) * pool.length) / r.count)]);
    const segs = [];
    const first = new Chess(picks[0][1]);
    segs.push({
      kind: "intro", fen: first.fen(), head: r.intro ? r.name : "Puzzle rush",
      say: r.intro
        ? `I'm G M Papi. Today: ${r.name.toLowerCase()}. ${r.intro} Here are ${r.count === 3 ? "three" : "five"} games where it happened. Each time, ${r.task}. You get ${r.secs} seconds.`
        : r.id.startsWith("defence")
        ? `I'm G M Papi. Defence. Your opponent has a threat, and only one move holds. ${r.count} positions. Each time, look at what they threaten first, then ${r.task}. You get ${r.secs} seconds. Pause if you need longer.`
        : `I'm G M Papi. Puzzle rush! ${r.count} puzzles, quick fire. Each time, ${r.task}. You get ${r.secs} seconds. Pause the video if you need longer.`,
      show: r.intro ?? `${r.count} puzzles, quick fire. Each time, ${r.task}. You get ${r.secs} seconds: pause if you need longer.`,
    });
    picks.forEach(([, fen, moves, rating, themes], i) => {
      const c = new Chess(fen);
      const ucis = moves.split(" ");
      const mv = (u) => c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
      const opp = mv(ucis[0]);
      const me = c.turn();
      const side = me === "w" ? "White" : "Black";
      const theirs = me === "w" ? "Black" : "White";
      segs.push({
        kind: "move", fen: c.fen(), from: opp.from, to: opp.to, side: me, head: `Puzzle ${i + 1} of ${r.count}`,
        say: `Puzzle ${i + 1}. ${theirs} played ${sayMove(opp.san)}. ${side} to move.`,
        show: `${theirs} played ${opp.san}. ${side} to move: ${r.task}. (Rated ${rating})`,
      });
      segs.push({ kind: "think", fen: c.fen(), side: me, head: "Think…", say: "", pause: r.secs, count: r.secs, show: `${side} to move: ${r.task}.` });
      const sans = [];
      ucis.slice(1).forEach((u, j) => {
        const m = mv(u);
        sans.push(m.san);
        const mine = j % 2 === 0;
        const last = j === ucis.length - 2;
        let say = mine ? `${sayMove(m.san)}!` : `${theirs} plays ${sayMove(m.san)}.`;
        let show = mine ? `${m.san}!` : `${theirs}: ${m.san}`;
        if (last) {
          const tag = c.isCheckmate() ? "Checkmate!" : ((r.theme && THEME_SAY[r.theme]) || themes.split(" ").map((t) => THEME_SAY[t]).find(Boolean) || (m.captured ? "And that wins material." : "That's the winning move."));
          if (!c.isCheckmate()) say += ` ${tag}`;
          show += ` ${tag}`;
        }
        segs.push({ kind: "move", fen: c.fen(), from: m.from, to: m.to, side: me, head: m.san, moves: [...sans], say, show, arrows: mine ? [[m.from, m.to]] : [] });
      });
    });
    segs.push({
      kind: "outro", fen: new Chess(picks[picks.length - 1][1]).fen(), head: "How did you do?",
      say: `That's the rush. How many did you get out of ${r.count}? For more, open Puzzles and keep going.`,
      show: `How many did you get out of ${r.count}? For more: open Puzzles.`,
    });
    clips.push({ id: `${r.prefix ?? "rush"}-${r.id}`, name: r.name, side: "w", kind: r.kind ?? "rush", segments: segs });
  }
  return clips;
}
