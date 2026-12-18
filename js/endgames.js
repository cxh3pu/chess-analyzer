// Endgame practice: classic positions you must win (or hold) against
// full-strength Stockfish. Positions were checked with the engine.

import { openVideo } from "./video.js";
import { Chess } from "../vendor/chess.js";
import { getProgress, updateProgress } from "./library.js";
import { play, playMove } from "./sound.js";
import { $, colorName, uciToMove, checkSquare, resolveMove, isPromoOpen, legalDests, evalScore, toast } from "./util.js";

// Add your own: copy a line. side = the colour you play. goal = "win" or "draw".
export const ENDGAMES = [
  { id: "kq", level: "Basic", title: "Queen checkmate", goal: "win", side: "w", fen: "8/8/8/4k3/8/8/8/4K2Q w - - 0 1",
    tip: "Use the queen to box the king in (a knight's move away), then bring your king up. Watch out for stalemate!" },
  { id: "kr", level: "Basic", title: "Rook checkmate", goal: "win", side: "w", fen: "8/8/8/4k3/8/8/8/R3K3 w - - 0 1",
    tip: "Cut the king off with the rook, walk your king up for opposition, then check along the edge." },
  { id: "kbb", level: "Intermediate", title: "Two bishops checkmate", goal: "win", side: "w", fen: "8/8/8/4k3/8/8/8/2B1KB2 w - - 0 1",
    tip: "Bishops side by side make a wall. Push the king into a corner." },
  { id: "kp6", level: "Basic", title: "King on the 6th", goal: "win", side: "w", fen: "3k4/8/3K4/3P4/8/8/8/8 w - - 0 1",
    tip: "With your king on the 6th in front of the pawn, it's always a win. Don't push too early — use the king." },
  { id: "kpkey", level: "Basic", title: "Key squares", goal: "win", side: "w", fen: "4k3/8/4K3/4P3/8/8/8/8 w - - 0 1",
    tip: "Keep the opposition: king in front of the pawn, pawn follows." },
  { id: "kpout", level: "Intermediate", title: "Win with the outside king", goal: "win", side: "w", fen: "8/2k5/8/1K6/1P6/8/8/8 w - - 0 1",
    tip: "Get your king ahead of the pawn before pushing it." },
  { id: "kpdef1", level: "Basic", title: "Stop the pawn (defend)", goal: "draw", side: "b", fen: "8/8/8/4k3/8/8/4P3/4K3 b - - 0 1",
    tip: "Stay in front of the pawn and take the opposition when the white king comes up." },
  { id: "kpdef2", level: "Intermediate", title: "Opposition defence", goal: "draw", side: "b", fen: "8/8/3k4/8/3PK3/8/8/8 w - - 0 1",
    tip: "Face the white king with one square between you. Retreat straight back, not to the side." },
  { id: "lucena", level: "Advanced", title: "Lucena position", goal: "win", side: "w", fen: "1K1k4/1P6/8/8/8/8/r7/2R5 w - - 0 1",
    tip: "\"Build a bridge\": put your rook on the 4th rank so it can block checks later." },
  { id: "philidor", level: "Advanced", title: "Philidor defence", goal: "draw", side: "b", fen: "4k3/r7/8/4PK2/8/8/8/1R6 b - - 0 1",
    tip: "Keep your rook on the 6th rank until the pawn advances, then check from behind." },
  { id: "pawns", level: "Intermediate", title: "Equal pawns — don't lose", goal: "draw", side: "w", fen: "6k1/5ppp/8/8/8/8/5PPP/6K1 w - - 0 1",
    tip: "Centralise your king first. Don't create weaknesses." },
  { id: "kbn", level: "Expert", title: "Bishop + knight checkmate", goal: "win", side: "w", fen: "8/8/8/4k3/8/8/8/1N2KB2 w - - 0 1",
    tip: "Only the corner matching your bishop's colour works. Drive the king there (the 'W' manoeuvre)." },
];

const HOLD_MOVES = 30;
const VIDEOS = new Set(["kq", "kr", "kbb", "kpkey", "lucena", "philidor"]); // GM Papi's video lessons (videos/endgame-<id>.mp4) // moves you must survive in a "draw" endgame

export function createEndgames(ctx) {
  const { board, engine } = ctx;
  let eg = null;
  let chess = null;
  let thinking = false;
  let token = 0;
  let over = false;
  let myMoves = 0;
  let hints = 0;
  let active = false;

  function renderList() {
    const done = getProgress().endgames;
    $("#eg-list").innerHTML = ENDGAMES.map(
      (e) => `<button class="eg-row ${eg === e ? "current" : ""}" data-id="${e.id}">
        <span class="eg-check">${done[e.id]?.done ? "✓" : ""}</span>
        <span class="eg-title">${e.title}</span>
        <span class="badge">${e.goal === "win" ? "Win" : "Hold"}</span>
        <span class="muted small">${e.level}</span>
      </button>`,
    ).join("");
  }

  function start(e) {
    token++;
    engine.stop();
    eg = e;
    $("#eg-watch").hidden = !VIDEOS.has(e.id);
    chess = new Chess(e.fen);
    over = false;
    thinking = false;
    myMoves = 0;
    hints = 0;
    board.setOrientation(e.side);
    board.setMarks({});
    board.setArrows([]);
    board.setPosition(chess.fen(), { check: checkSquare(chess) });
    $("#eg-controls").hidden = false;
    $("#eg-title").textContent = e.title;
    $("#eg-goal").textContent = `You play ${colorName(e.side)}. Goal: ${e.goal === "win" ? "checkmate" : `hold the draw (survive ${HOLD_MOVES} moves or reach a draw)`}. Tip: ${e.tip}`;
    updateProgress((p) => {
      (p.endgames[e.id] ??= { done: false, tries: 0 }).tries++;
    });
    renderList();
    next();
  }

  function next() {
    if (checkEnd()) return;
    if (chess.turn() !== eg.side) return computerMove();
    status(`Your move (${colorName(eg.side)}).`);
  }

  async function computerMove() {
    const t = ++token;
    thinking = true;
    status("Stockfish is thinking…");
    const res = await engine.run(chess.fen(), { movetime: 600 });
    if (t !== token || !active) return;
    thinking = false;
    if (!res.best) return;
    const m = chess.move(uciToMove(res.best));
    board.setPosition(chess.fen(), { lastMove: m, check: checkSquare(chess), animate: true });
    playMove(m, chess.inCheck());
    // The engine's own evaluation tells us if the result has slipped
    const e = res.lines[0];
    if (e && !over) {
      const forMe = evalScore(e) * (eg.side === "w" ? 1 : -1);
      if (eg.goal === "win" && forMe < 60 && !e.mate) return fail("The win has slipped away — the position is a draw now.");
      if (eg.goal === "draw" && forMe < -500) return fail("Stockfish is winning now.");
    }
    next();
  }

  function checkEnd() {
    if (chess.isCheckmate()) {
      return chess.turn() === eg.side ? fail("You were checkmated.") : succeed("Checkmate!");
    }
    if (chess.isDraw() || chess.isStalemate()) {
      const why = chess.isStalemate() ? "Stalemate" : chess.isInsufficientMaterial() ? "Not enough pieces to mate" : "Draw";
      return eg.goal === "draw" ? succeed(`${why} — you held it!`) : fail(`${why}. You needed to win.`);
    }
    if (eg.goal === "draw" && myMoves >= HOLD_MOVES) return succeed(`You survived ${HOLD_MOVES} moves — held!`);
    return false;
  }

  function succeed(msg) {
    over = true;
    play("good");
    updateProgress((p) => (p.endgames[eg.id].done = true));
    status(`<span class="tag-best">${msg}</span>${hints ? ` <span class="muted">(${hints} hint${hints > 1 ? "s" : ""})</span>` : ""}`);
    renderList();
    return true;
  }

  function fail(msg) {
    over = true;
    play("bad");
    status(`<span class="tag-blunder">${msg}</span> Press Restart to try again, or Take back.`);
    return true;
  }

  async function onMove(from, to) {
    const move = await resolveMove(chess.fen(), from, to);
    if (!move) return board.render();
    const m = chess.move(move);
    myMoves++;
    board.setMarks({});
    board.setArrows([]);
    board.setPosition(chess.fen(), { lastMove: m, check: checkSquare(chess), animate: true });
    playMove(m, chess.inCheck());
    next();
  }

  async function hint() {
    if (!eg || over || thinking || chess.turn() !== eg.side) return;
    const fen = chess.fen();
    status("Looking for a good move…");
    const res = await engine.run(fen, { movetime: 1000 });
    if (!active || chess.fen() !== fen || !res.best) return;
    hints++;
    board.setArrows([{ from: res.best.slice(0, 2), to: res.best.slice(2, 4) }]);
    status(`Try the arrow.`);
  }

  function takeBack() {
    if (!eg || thinking) return;
    token++;
    engine.stop();
    // undo until it's your move again
    do {
      if (!chess.undo()) break;
    } while (chess.turn() !== eg.side);
    myMoves = Math.max(0, myMoves - 1);
    over = false;
    const h = chess.history({ verbose: true });
    board.setPosition(chess.fen(), { lastMove: h[h.length - 1] ?? null, check: checkSquare(chess) });
    next();
  }

  function status(html) {
    $("#eg-status").innerHTML = html;
  }

  $("#eg-list").addEventListener("click", (e) => {
    const id = e.target.closest(".eg-row")?.dataset.id;
    if (id) start(ENDGAMES.find((x) => x.id === id));
  });
  $("#eg-restart").onclick = () => eg && start(eg);
  $("#eg-watch").onclick = () => eg && VIDEOS.has(eg.id) && openVideo(`endgame-${eg.id}`, eg.title, { label: "Play it now", practise: () => start(eg) });
  $("#eg-hint").onclick = hint;
  $("#eg-takeback").onclick = takeBack;
  $("#eg-analyse").onclick = () => eg && ctx.switchMode("analysis", { fen: chess.fen(), orientation: eg.side });

  return {
    dests(sq) {
      if (!eg || over || thinking || isPromoOpen() || chess.turn() !== eg.side) return [];
      return legalDests(chess.fen(), sq);
    },
    onMove,
    enter() {
      active = true;
      renderList();
      if (eg) {
        board.setOrientation(eg.side);
        const h = chess.history({ verbose: true });
        board.setPosition(chess.fen(), { lastMove: h[h.length - 1] ?? null, check: checkSquare(chess) });
        if (!over) next();
      } else {
        board.setOrientation("w");
        board.setPosition(ENDGAMES[0].fen);
        status("Pick an endgame to practise");
      }
    },
    exit() {
      active = false;
      token++;
      thinking = false;
      engine.stop();
      board.setArrows([]);
      board.setMarks({});
    },
  };
}
