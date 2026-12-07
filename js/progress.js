// "My games": saved games and practice stats, with backup and restore.

import { listGames, deleteGame, getProgress } from "./library.js";
import { exportAll, importAll } from "./store.js";
import { ENDGAMES } from "./endgames.js";
import { $, download, escapeHtml, toast } from "./util.js";

export function createProgress(ctx) {
  function render() {
    const games = listGames();
    const p = getProgress();
    const vsCpu = games.filter((g) => g.you);
    const outcome = (g) => (g.result === "1/2-1/2" ? "draw" : g.result === "*" ? "unfinished" : (g.result === "1-0") === (g.you === "w") ? "win" : "loss");
    const count = (o) => vsCpu.filter((g) => outcome(g) === o).length;
    const accs = vsCpu.map((g) => g.accuracy?.[g.you]).filter((a) => a != null);
    const avgAcc = accs.length ? Math.round(accs.reduce((a, b) => a + b, 0) / accs.length) + "%" : "–";
    const egDone = ENDGAMES.filter((e) => p.endgames[e.id]?.done).length;
    const drills = Object.values(p.openings.drills);
    const stats = [
      ["Games vs computer", vsCpu.length],
      ["Won / drawn / lost", `${count("win")} / ${count("draw")} / ${count("loss")}`],
      ["Average accuracy (reviewed games)", avgAcc],
      ["Puzzle rating", `${p.puzzle.rating} (best streak ${p.puzzle.bestStreak})`],
      ["Puzzles solved / missed", `${p.puzzle.solved} / ${p.puzzle.failed}`],
      ["Mistakes fixed in practice", p.mistakes.fixed],
      ["Openings practised", `${drills.length} (${drills.reduce((a, d) => a + d.done, 0)} runs)`],
      ["Endgames completed", `${egDone} of ${ENDGAMES.length}`],
      ["Coordinates best (White / Black side)", `${p.coords.best.w} / ${p.coords.best.b}`],
    ];
    $("#pr-stats").innerHTML = stats.map(([k, v]) => `<span class="muted">${k}</span><b>${v}</b>`).join("");

    const hist = p.puzzle.history.slice(-100);
    const svg = $("#pr-graph");
    if (hist.length > 1) {
      const rs = hist.map((h) => h.rating);
      const lo = Math.min(...rs) - 20;
      const hi = Math.max(...rs) + 20;
      const pts = rs.map((r, i) => `${(i / (rs.length - 1)) * 100},${30 - ((r - lo) / (hi - lo)) * 30}`).join(" ");
      svg.innerHTML = `<polyline points="${pts}" fill="none" stroke="var(--accent)" stroke-width="2" vector-effect="non-scaling-stroke"/>
        <text x="1" y="5" font-size="4" fill="var(--muted)">${hi - 20}</text><text x="1" y="29" font-size="4" fill="var(--muted)">${lo + 20}</text>`;
    } else svg.innerHTML = `<text x="2" y="17" font-size="4" fill="var(--muted)">Solve a few puzzles to see your rating graph</text>`;

    $("#pr-games").innerHTML =
      games
        .map((g) => {
          const o = g.you ? outcome(g) : "";
          const acc = g.accuracy && g.you ? ` · accuracy ${g.accuracy[g.you]}%` : "";
          return `<div class="game-row" data-id="${g.id}">
            <span class="result ${o}">${g.result}</span>
            <span class="g-main"><b>${escapeHtml(g.white)}</b> vs <b>${escapeHtml(g.black)}</b>
              <span class="muted small">${escapeHtml(g.date ?? "")} · ${g.moves} moves${acc}${g.hints ? ` · ${g.hints} hints` : ""}${g.opening ? ` · ${escapeHtml(g.opening)}` : ""}</span></span>
            <button class="btn small" data-act="open">Open</button>
            <button class="btn small" data-act="delete" title="Delete">✕</button>
          </div>`;
        })
        .join("") || `<p class="muted">No saved games yet. Play the computer, or use Export → Save to My games.</p>`;
  }

  $("#pr-games").addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]");
    const id = e.target.closest(".game-row")?.dataset.id;
    if (!b || !id) return;
    if (b.dataset.act === "open") return ctx.switchMode("analysis", { gameId: id });
    if (confirm("Delete this game?")) {
      deleteGame(id);
      render();
    }
  });
  $("#pr-export").onclick = () => {
    const games = listGames();
    if (!games.length) return toast("No games to download yet.");
    download(`my-games-${new Date().toISOString().slice(0, 10)}.pgn`, games.map((g) => g.pgn).join("\n\n"), "application/x-chess-pgn");
  };
  $("#pr-backup").onclick = () =>
    download(`chess-analyzer-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(exportAll(), null, 1), "application/json");
  $("#pr-restore").onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!confirm("Restore this backup? It replaces your current games, progress and settings.")) return;
      importAll(data);
      location.reload();
    } catch {
      toast("That file isn't a Chess Analyzer backup.");
    }
    e.target.value = "";
  };

  return {
    dests: () => [],
    onMove() {},
    enter() {
      ctx.board.setPosition("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");
      render();
    },
    exit() {},
  };
}
