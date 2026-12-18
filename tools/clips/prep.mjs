// Prepares the opening lesson clips: turns each course's main line into
// narrated segments (what to say, the position to show, the move to animate)
// and writes an HTML sheet of the pieces and GM Papi's portrait for the
// renderer to rasterise. Run: node tools/clips/prep.mjs
//
// Nothing here calls the internet: the words come from the course text in
// js/courses-data.js (checked against the masters database), the positions
// from chess.js.

import { writeFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const out = join(here, "work");
mkdirSync(out, { recursive: true });

const { COURSES } = await import(pathToFileURL(join(root, "js", "courses-data.js")));
const { Chess } = await import(pathToFileURL(join(root, "vendor", "chess.js")));
const { botFace } = await import(pathToFileURL(join(root, "js", "faces.js")));

const PIECE = { K: "king", Q: "queen", R: "rook", B: "bishop", N: "knight" };

/** SAN as Papi says it: "Nf3" -> "knight f3", "exd5" -> "e takes d5", "O-O" -> "castles". */
function sayMove(san) {
  const s = san.replace(/^\.+/, "").replace(/[!?]+$/, "");
  if (/^O-O-O/.test(s)) return "castles queenside" + (s.endsWith("+") ? ", check" : "");
  if (/^O-O/.test(s)) return "castles" + (s.endsWith("+") ? ", check" : "");
  const m = s.match(/^([KQRBN])?([a-h])?([1-8])?(x)?([a-h][1-8])(=([QRBN]))?([+#])?$/);
  if (!m) return s;
  const [, piece, fromFile, fromRank, capture, to, , promo, check] = m;
  let words = piece ? PIECE[piece] : capture ? fromFile : "";
  if (piece && (fromFile || fromRank)) words += ` ${fromFile ?? ""}${fromRank ?? ""}`;
  words += capture ? ` takes ${to}` : ` ${to}`;
  if (promo) words += `, promoting to a ${PIECE[promo]}`;
  if (check === "+") words += ", check";
  if (check === "#") words += ", checkmate";
  return words.trim();
}

/** Course text made speakable: moves inside sentences read as words, no "1." or "..." */
function speak(text) {
  return text
    .replace(/\b\d+\.(\.\.)?\s*/g, "")
    .replace(/\.\.\.(?=[A-Za-z])/g, "")
    .replace(/…/g, "")
    .replace(/\b(O-O-O|O-O|[KQRBN][a-h]?[1-8]?x?[a-h][1-8][+#]?|[a-h]x[a-h][1-8][+#]?)(?=[\s,.;:)!?]|$)/g, (m) => sayMove(m))
    .replace(/\s+/g, " ")
    .trim();
}

const sideName = (s) => (s === "w" ? "White" : "Black");

const clips = [];
for (const course of COURSES) {
  const line = course.lines[0];
  const c = new Chess();
  const segs = [];
  const fen0 = c.fen();
  segs.push({
    kind: "intro",
    fen: fen0,
    say: `I'm G M Papi. This is the ${course.name}, for ${sideName(course.side)}. ${speak(course.tagline)}`,
    show: course.tagline,
  });
  if (line.idea) segs.push({ kind: "idea", fen: fen0, say: `The main line. ${speak(line.idea)}`, show: line.idea });
  const sans = [];
  for (const mv of line.moves) {
    const [san, why] = Array.isArray(mv) ? mv : [mv, ""];
    const before = c.fen();
    const m = c.move(san);
    sans.push(m.san);
    segs.push({
      kind: "move",
      before,
      fen: c.fen(),
      from: m.from,
      to: m.to,
      san: m.san,
      ply: sans.length,
      moves: [...sans],
      say: `${sayMove(m.san)}. ${speak(why || "")}`.trim(),
      show: why || "",
    });
  }
  const end = c.fen();
  segs.push({ kind: "head", fen: end, moves: [...sans], say: "The ideas to remember.", show: "The ideas to remember" });
  for (const idea of course.ideas ?? []) segs.push({ kind: "idea", fen: end, moves: [...sans], say: speak(idea), show: idea });
  if (course.avoid?.length) segs.push({ kind: "idea", fen: end, moves: [...sans], say: `One thing to avoid. ${speak(course.avoid[0])}`, show: `Avoid: ${course.avoid[0]}` });
  segs.push({
    kind: "outro",
    fen: end,
    moves: [...sans],
    say: `Now play it yourself. Open Learn, then Openings, and practise the ${course.name} until it's automatic. Good luck!`,
    show: `Practise it: Learn → Openings → ${course.name}`,
  });
  clips.push({ id: course.id, name: course.name, side: course.side, line: line.name, kind: "opening", segments: segs });
}

// the other lines of each course: one shorter clip per line
for (const course of COURSES) {
  course.lines.forEach((line, i) => {
    if (i === 0) return;
    const c = new Chess();
    const fen0 = c.fen();
    const segs = [{
      kind: "intro", fen: fen0, head: line.name,
      say: `I'm G M Papi. ${course.name}, for ${sideName(course.side)}: ${speak(line.name)}. ${speak(line.idea || "")}`.trim(),
      show: line.idea || course.tagline,
    }];
    const sans = [];
    for (const mv of line.moves) {
      const [san, why] = Array.isArray(mv) ? mv : [mv, ""];
      const before = c.fen();
      const m = c.move(san);
      sans.push(m.san);
      segs.push({ kind: "move", before, fen: c.fen(), from: m.from, to: m.to, san: m.san, ply: sans.length, moves: [...sans], say: `${sayMove(m.san)}. ${speak(why || "")}`.trim(), show: why || "" });
    }
    segs.push({
      kind: "outro", fen: c.fen(), moves: [...sans],
      say: `That's the line. Now learn it on the board, then practise it from memory.`,
      show: `Learn it: Learn → Openings → ${course.name} → ${line.name}`,
    });
    clips.push({ id: `${course.id}-${i + 1}`, name: course.name, side: course.side, line: line.name, kind: "opening", segments: segs });
  });
}

// traps inside the courses that have no clip of their own in traps.mjs
const TRAP_CLIP = { "Elephant": "trap-elephant", "Noah's Ark": "trap-noahs-ark", "smothered mate": "trap-caro-smother", "Legal's mate": "trap-legal" };
for (const course of COURSES) {
  (course.traps ?? []).forEach((trap, i) => {
    if (Object.keys(TRAP_CLIP).some((k) => trap.name.includes(k))) return;
    const c = new Chess();
    const segs = [{ kind: "intro", fen: c.fen(), head: trap.name.replace(/ \(.*\)$/, ""), say: `I'm G M Papi. A trap in the ${course.name}: ${speak(trap.name.replace(/ \(.*\)$/, ""))}.`, show: trap.name }];
    const sans = [];
    for (const mv of trap.moves) {
      const [san, why] = Array.isArray(mv) ? mv : [mv, ""];
      const before = c.fen();
      const m = c.move(san);
      sans.push(m.san);
      segs.push({ kind: "move", before, fen: c.fen(), from: m.from, to: m.to, san: m.san, ply: sans.length, moves: [...sans], say: `${sayMove(m.san)}. ${speak(why || "")}`.trim(), show: why || "" });
    }
    if (trap.note) segs.push({ kind: "head", fen: c.fen(), moves: [...sans], head: "Remember", say: speak(trap.note), show: trap.note });
    segs.push({ kind: "outro", fen: c.fen(), moves: [...sans], say: "Now you know it, it won't catch you.", show: "Set it, and never fall for it" });
    clips.push({ id: `${course.id}-trap-${i + 1}`, name: course.name, side: course.side, kind: "trap", segments: segs });
  });
}

// tactics: one worked example per theme
const { TACTICS } = await import(pathToFileURL(join(here, "tactics.mjs")));
const { ENDGAME_CLIPS } = await import(pathToFileURL(join(here, "endgames.mjs")));
const { STRATEGY } = await import(pathToFileURL(join(here, "strategy.mjs")));
const { ATTACKS } = await import(pathToFileURL(join(here, "attacks.mjs")));
const { TRAPS } = await import(pathToFileURL(join(here, "traps.mjs")));
const { CHECKMATES } = await import(pathToFileURL(join(here, "checkmates.mjs")));
const worked = [
  ...TACTICS.map((t) => ({ ...t, kind: "tactic", today: t.name.toLowerCase(), outro: `Now practise it. Open Puzzles and choose the ${t.name.replace(/^The /, "").toLowerCase()} theme. Good luck!`, outroShow: `Practise it: Puzzles → theme: ${t.name.replace(/^The /, "")}` })),
  ...STRATEGY.map((t) => ({ ...t, kind: "strategy", today: t.name.toLowerCase(), outro: `Look for this in your own games. When Papi explains a move, he'll point it out too.`, outroShow: "Look for it in your games" })),
  ...ATTACKS.map((t) => ({ ...t, kind: "attack", today: t.name.replace(/^The /, "the ").toLowerCase(), outro: `Try it yourself. Look for these patterns in your own games, and Papi will point them out too.`, outroShow: "Look for it in your games" })),
  ...TRAPS.map((t) => ({ ...t, kind: "trap", today: t.name.replace(/^The /, "the "), outro: "Now you know it, you won't fall for it, and you might catch someone else.", outroShow: "Set it, and never fall for it" })),
  ...CHECKMATES.map((t) => ({ ...t, kind: "endgame", today: t.name.replace(/^The /, "the "), outro: "Now try it yourself against the computer. It will defend as well as it can.", outroShow: "Try it: Learn → Basic checkmates" })),
  ...ENDGAME_CLIPS.map((t) => ({ ...t, id: t.id, kind: "endgame", today: t.name.replace(/^The /, "the "), outro: `Now play it yourself. Open Learn, then Endgames, and try the ${t.name.replace(/^The /, "")} against Stockfish.`, outroShow: `Practise it: Learn → Endgames → ${t.name.replace(/^The /, "")}` })),
];
for (const t of worked) {
  const c = new Chess(t.fen);
  const segs = [];
  segs.push({ kind: "intro", fen: t.fen, say: `I'm G M Papi. Today: ${t.today}. ${speak(t.intro)}`, show: t.intro, head: t.name });
  segs.push({ kind: "idea", fen: t.fen, say: speak(t.setup), show: t.setup, arrows: t.arrows ?? [], head: "Your move" });
  const sans = [];
  const startPly = (Number(t.fen.split(" ")[5]) - 1) * 2 + (t.fen.split(" ")[1] === "b" ? 1 : 0);
  for (const [san, said, arrows] of t.moves) {
    const before = c.fen();
    const m = c.move(san);
    const say = said ?? (sayMove(m.san).charAt(0).toUpperCase() + sayMove(m.san).slice(1) + ".");
    sans.push(m.san);
    segs.push({ kind: "move", before, fen: c.fen(), from: m.from, to: m.to, san: m.san, ply: startPly + sans.length, moves: [...sans], say: speak(say), show: say, arrows: arrows ?? [] });
  }
  const end = c.fen();
  segs.push({ kind: "head", fen: end, moves: [...sans], say: "How to find it in your games.", show: "How to find it in your games" });
  for (const tip of t.tips) segs.push({ kind: "idea", fen: end, moves: [...sans], say: speak(tip), show: tip });
  segs.push({ kind: "outro", fen: end, moves: [...sans], say: t.outro, show: t.outroShow });
  clips.push({ id: `${t.kind}-${t.id}`, name: t.name, side: t.side, kind: t.kind, segments: segs });
}
const { rushClips } = await import(pathToFileURL(join(here, "rush.mjs")));
clips.push(...rushClips(Chess, sayMove, JSON.parse(readFileSync(join(root, "data", "puzzles.json"), "utf8"))));
writeFileSync(join(out, "clips.json"), JSON.stringify(clips, null, 1));

// pieces and Papi on one transparent sheet: 12 pieces at 200px, then the portrait
const names = ["wK", "wQ", "wR", "wB", "wN", "wP", "bK", "bQ", "bR", "bB", "bN", "bP"];
const cells = names
  .map((n) => `<div class="c">${readFileSync(join(root, "vendor", "pieces", "cburnett", `${n}.svg`), "utf8").replace(/<\?xml[^>]*>/, "")}</div>`)
  .join("");
writeFileSync(
  join(out, "sheet.html"),
  `<!doctype html><html><head><style>
  html,body{margin:0;background:transparent}
  .c{position:absolute;width:200px;height:200px}
  .c svg{width:200px;height:200px;display:block}
  #papi{position:absolute;left:0;top:200px;width:200px;height:200px}
  #papi svg{width:200px;height:200px;display:block}
  </style></head><body>
  ${cells}
  <div id="papi">${botFace("papi", "GM Papi")}</div>
  <script>document.querySelectorAll('.c').forEach((d,i)=>{d.style.left=(i*200)+'px';d.style.top='0px'});</script>
  </body></html>`,
);
console.log(`${clips.length} clips, ${clips.reduce((t, c) => t + c.segments.length, 0)} segments`);
for (const c of clips) console.log(`  ${c.id}: ${c.segments.length} segments — ${c.segments[2]?.say.slice(0, 70)}`);
