// Home: one place to start — play, puzzles, training — with your latest numbers.

import { listGames, getProgress } from "./library.js";
import { strengthReport } from "./report.js";
import { $, escapeHtml } from "./util.js";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

export const outcomeOf = (g) =>
  !g.you ? "" : g.result === "1/2-1/2" ? "draw" : g.result === "*" ? "unfinished" : (g.result === "1-0") === (g.you === "w") ? "win" : "loss";

/** One saved game as a row, used on Home and in Stats → Games. */
export function gameRow(g, { remove = false } = {}) {
  const o = outcomeOf(g);
  const label = { win: "Won", loss: "Lost", draw: "Draw", unfinished: "Unfinished" }[o] ?? g.result;
  const bits = [
    g.date,
    `${g.moves} moves`,
    g.level != null ? `level ${g.level}` : "",
    g.summary ? `${g.summary.acc}% accuracy` : g.you ? "not reviewed" : "",
    g.opening,
  ].filter(Boolean);
  return `<div class="game-row" data-id="${g.id}">
    <span class="result ${o}">${label}</span>
    <span class="g-main"><b>${escapeHtml(g.white)}</b> vs <b>${escapeHtml(g.black)}</b>
      <span class="muted small">${bits.map(escapeHtml).join(" · ")}</span></span>
    <button class="btn small" data-act="open">${g.you && !g.summary ? "Review" : "Open"}</button>
    ${remove ? `<button class="btn small" data-act="delete" title="Delete" aria-label="Delete">✕</button>` : ""}
  </div>`;
}

export function createHome(ctx, analysis) {
  const today = () => new Date().toDateString();

  function render() {
    const games = listGames();
    const p = getProgress();
    const pz = p.puzzle;
    const r = strengthReport(games, pz.history, pz.rating);

    $("#home-pz-rating").textContent = pz.rating;
    $("#home-pz-today").textContent = pz.history.filter((h) => h.at && new Date(h.at).toDateString() === today()).length;
    $("#home-pz-streak").textContent = pz.streak;
    $("#home-co-good").textContent = p.coach.moves ? `${Math.round((p.coach.good / p.coach.moves) * 100)}%` : "–";
    $("#home-ch-rec").textContent = p.challenge.best;
    $("#home-co-games").textContent = p.coach.games;

    const vsCpu = games.filter((g) => g.you);
    $("#home-games").textContent = vsCpu.length;
    $("#home-est").textContent = r.estRating ? `~${r.estRating}` : "–";
    $("#home-acc").textContent = r.acc != null ? `${r.acc}%` : "–";
    $("#home-focus").textContent = r.games
      ? r.bad[0] ?? r.good[0] ?? "No clear weak spot yet — keep playing reviewed games."
      : "Play a game against the computer — it's reviewed at the end and your strength report starts here.";

    const inGame = analysis.inProgress();
    $("#home-resume").hidden = !inGame;
    $("#home-quick").textContent = inGame ? "New quick game" : "Quick game";
    $("#home-play-sub").textContent = `Level ${ctx.settings.computerLevel} of 20${ctx.settings.timeControl !== "none" ? ` · ${ctx.settings.timeControl}` : ""}. ${
      ctx.settings.autoReview ? "You get a full review when the game ends." : "Review the game from the Play page when it ends."
    }`;

    $("#home-recent").innerHTML =
      games.slice(0, 5).map((g) => gameRow(g)).join("") || `<p class="muted">No games yet. Your games against the computer are saved here automatically.</p>`;
  }

  $("#home-quick").onclick = () => {
    if (analysis.inProgress() && !confirm("Start a new game? The one in progress will be left unfinished.")) return;
    ctx.switchMode("analysis");
    analysis.quickGame();
  };
  $("#home-new").onclick = () => {
    ctx.switchMode("analysis");
    analysis.openNewGameDialog();
  };
  $("#home-resume").onclick = () => ctx.switchMode("analysis");
  $("#home-analyse").onclick = () => {
    if (analysis.inProgress()) return ctx.switchMode("analysis");
    ctx.switchMode("analysis", { fen: START, orientation: "w" });
  };
  $("#home-recent").addEventListener("click", (e) => {
    const id = e.target.closest(".game-row")?.dataset.id;
    if (id && e.target.closest("[data-act=open]")) ctx.switchMode("analysis", { gameId: id });
  });

  return {
    dests: () => [],
    onMove() {},
    enter: render,
    exit() {},
  };
}
