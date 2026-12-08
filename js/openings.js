// Openings: courses that teach a few openings move by move (courses.js), and
// a drill for any of 3,800+ named lines (Lichess opening list, public domain).

import { Chess } from "../vendor/chess.js";
import { getProgress, updateProgress } from "./library.js";
import { createCourses } from "./courses.js";
import { play, playMove } from "./sound.js";
import { $, uciToMove, moveToUci, checkSquare, resolveMove, isPromoOpen, legalDests, loadOpenings, escapeHtml, toast } from "./util.js";

const keyOf = (o) => `${o.eco} ${o.name}`;

export function createOpenings(ctx) {
  const { board } = ctx;
  let list = [];
  let opening = null;
  let chess = null;
  let step = 0;
  let side = "w";
  let mistakes = 0;
  let wrongHere = 0;
  let busy = false;
  let active = false;
  let tab = "courses"; // courses | lines

  const courses = createCourses(ctx, {
    root: "#cs-root",
    onLines(family, side) {
      $("#op-search").value = family;
      $("#op-side").value = side;
      setTab("lines");
    },
  });

  function showTab() {
    for (const b of document.querySelectorAll("#op-tabs [data-op]")) {
      b.classList.toggle("on", b.dataset.op === tab);
      b.setAttribute("aria-selected", String(b.dataset.op === tab));
    }
    for (const v of document.querySelectorAll("[data-opview]")) v.hidden = v.dataset.opview !== tab;
  }

  function setTab(t) {
    if (t === tab) return;
    if (tab === "courses") courses.exit();
    else linesExit();
    tab = t;
    showTab();
    if (tab === "courses") courses.enter();
    else linesEnter();
  }

  async function linesEnter() {
    await renderList();
    board.setArrows([]);
    if (opening) {
      board.setOrientation(side);
      board.setPosition(chess.fen(), { lastMove: lastMove(), check: checkSquare(chess) });
      if (step < opening.uci.length) advance();
    } else {
      board.setOrientation($("#op-side").value);
      board.setPosition(new Chess().fen());
    }
  }

  function linesExit() {
    busy = false;
    board.setMarks({});
  }

  document.querySelector("#op-tabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-op]");
    if (b) setTab(b.dataset.op);
  });

  async function renderList() {
    list = await loadOpenings();
    const q = $("#op-search").value.trim().toLowerCase();
    const favs = new Set(getProgress().openings.favourites);
    const onlyFavs = $("#op-favs-only").checked;
    const drills = getProgress().openings.drills;
    const rows = list
      .filter((o) => (!onlyFavs || favs.has(keyOf(o))) && (!q || o.name.toLowerCase().includes(q) || o.eco.toLowerCase() === q))
      .slice(0, 120);
    $("#op-list").innerHTML =
      rows
        .map((o) => {
          const k = keyOf(o);
          const d = drills[k];
          return `<div class="op-row ${opening === o ? "current" : ""}" data-key="${escapeHtml(k)}">
            <button class="star ${favs.has(k) ? "on" : ""}" title="Add to / remove from my list">★</button>
            <span class="eco">${o.eco}</span>
            <span class="op-name">${escapeHtml(o.name)}</span>
            <span class="muted small">${o.uci.length} plies${d ? ` · ✓${d.clean}/${d.done}` : ""}</span>
          </div>`;
        })
        .join("") || `<p class="muted">No openings found.</p>`;
  }

  const find = (k) => list.find((o) => keyOf(o) === k);

  function start(o) {
    opening = o;
    side = $("#op-side").value;
    chess = new Chess();
    step = 0;
    mistakes = 0;
    wrongHere = 0;
    board.setOrientation(side);
    board.setMarks({});
    board.setArrows([]);
    board.setPosition(chess.fen());
    $("#op-drill-card").hidden = false;
    $("#op-title").textContent = `${o.eco} · ${o.name}`;
    renderLine();
    renderList();
    advance();
  }

  /** Plays the opponent's moves until it's your turn or the line ends. */
  function advance() {
    if (step >= opening.uci.length) return finish();
    if (chess.turn() !== side) {
      busy = true;
      setTimeout(() => {
        if (!active || !opening || tab !== "lines") return;
        const m = chess.move(uciToMove(opening.uci[step++]));
        board.setPosition(chess.fen(), { lastMove: m, check: checkSquare(chess), animate: true });
        playMove(m, chess.inCheck());
        busy = false;
        renderLine();
        advance();
      }, 350);
      return;
    }
    status(`Your move. (${opening.uci.length - step} plies left in this line)`);
  }

  async function onMove(from, to) {
    const move = await resolveMove(chess.fen(), from, to);
    if (!move) return board.render();
    const trial = new Chess(chess.fen());
    const m = trial.move(move);
    if (moveToUci(m) !== opening.uci[step]) {
      mistakes++;
      wrongHere++;
      play("bad");
      board.shake();
      board.setPosition(chess.fen(), { lastMove: lastMove(), check: checkSquare(chess) });
      if (wrongHere >= 2) board.setMarks({ [opening.uci[step].slice(0, 2)]: "hint" });
      return status(`<span class="tag-mistake">${m.san} isn't the book move.</span> Try again${wrongHere >= 2 ? " — the piece to move is highlighted" : ""}.`);
    }
    chess.move(move);
    step++;
    wrongHere = 0;
    board.setMarks({});
    board.setPosition(chess.fen(), { lastMove: m, check: checkSquare(chess), animate: true });
    playMove(m, chess.inCheck());
    renderLine();
    advance();
  }

  function lastMove() {
    const h = chess.history({ verbose: true });
    return h[h.length - 1] ?? null;
  }

  function finish() {
    const k = keyOf(opening);
    updateProgress((p) => {
      const d = (p.openings.drills[k] ??= { done: 0, clean: 0 });
      d.done++;
      if (!mistakes) d.clean++;
    });
    play("good");
    status(
      `<span class="tag-best">Line complete${mistakes ? ` with ${mistakes} slip${mistakes > 1 ? "s" : ""}` : " — no mistakes!"}</span>
       <div class="row"><button class="btn small primary" id="op-continue">Play on vs computer</button>
       <button class="btn small" id="op-again">Again</button></div>`,
    );
    $("#op-continue").onclick = () => ctx.switchMode("analysis", { fen: chess.fen(), play: true, color: side });
    $("#op-again").onclick = () => start(opening);
    renderList();
  }

  function renderLine() {
    const c = new Chess();
    const parts = opening.uci.map((u, i) => {
      const fen = c.fen();
      const m = c.move(uciToMove(u));
      const num = fen.split(" ")[1] === "w" ? `${fen.split(" ")[5]}. ` : "";
      const mine = m.color === side;
      const shown = i < step;
      return `${num}<span class="${shown ? "done" : mine ? "todo" : "theirs"}">${shown ? m.san : mine ? "?" : "…"}</span>`;
    });
    $("#op-line").innerHTML = parts.join(" ");
  }

  function status(html) {
    $("#op-status").innerHTML = html;
  }

  $("#op-search").addEventListener("input", () => {
    clearTimeout(renderList.t);
    renderList.t = setTimeout(renderList, 150);
  });
  $("#op-favs-only").onchange = renderList;
  $("#op-side").onchange = () => opening && start(opening);
  $("#op-list").addEventListener("click", (e) => {
    const row = e.target.closest(".op-row");
    if (!row) return;
    const k = row.dataset.key;
    if (e.target.closest(".star")) {
      updateProgress((p) => {
        const f = new Set(p.openings.favourites);
        f.has(k) ? f.delete(k) : f.add(k);
        p.openings.favourites = [...f];
      });
      return renderList();
    }
    start(find(k));
  });
  $("#op-hint").onclick = () => {
    if (!opening || step >= opening.uci.length || chess.turn() !== side) return;
    board.setMarks({ [opening.uci[step].slice(0, 2)]: "hint" });
    mistakes++;
  };
  $("#op-restart").onclick = () => opening && start(opening);
  $("#op-random").onclick = () => {
    const favs = getProgress().openings.favourites;
    if (!favs.length) return toast("Star ★ some openings first to build your list.");
    const o = find(favs[Math.floor(Math.random() * favs.length)]);
    if (o) start(o);
  };
  $("#op-analyse").onclick = () => opening && ctx.switchMode("analysis", { pgn: chess.pgn(), orientation: side });

  return {
    dests(sq) {
      if (tab === "courses") return courses.dests(sq);
      if (!opening || busy || isPromoOpen() || step >= opening.uci.length || chess.turn() !== side) return [];
      return legalDests(chess.fen(), sq);
    },
    onMove(from, to) {
      return tab === "courses" ? courses.onMove(from, to) : onMove(from, to);
    },
    async enter(args = {}) {
      active = true;
      if (args.tab === "courses" || args.tab === "lines") tab = args.tab;
      if (args.course) tab = "courses";
      showTab();
      if (tab === "courses") {
        courses.enter();
        if (args.course) courses.open(args.course);
        return;
      }
      await linesEnter();
    },
    exit() {
      active = false;
      courses.exit();
      linesExit();
    },
  };
}
