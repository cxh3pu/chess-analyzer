// "Set up position": place pieces anywhere, then analyse or play from there.

import { validateFen, DEFAULT_POSITION } from "../vendor/chess.js";
import { pieceHtml } from "./pieces.js";
import { $, $$ } from "./util.js";

const EMPTY = "8/8/8/8/8/8/8/8";
const FILES = "abcdefgh";

export function createEditor(ctx) {
  const { board } = ctx;
  let grid = new Map(); // square → "P", "k", …
  let tool = "P"; // FEN letter, or "x" to erase

  function fromFen(fen) {
    grid = new Map();
    const [placement, turn, castling] = fen.split(" ");
    placement.split("/").forEach((row, r) => {
      let f = 0;
      for (const ch of row) {
        if (/\d/.test(ch)) f += Number(ch);
        else grid.set(FILES[f++] + (8 - r), ch);
      }
    });
    $("#editor-turn").value = turn ?? "w";
    for (const cb of $$("#editor-castling input")) cb.checked = (castling ?? "").includes(cb.value);
  }

  function placement() {
    const rows = [];
    for (let r = 8; r >= 1; r--) {
      let row = "";
      let empty = 0;
      for (const f of FILES) {
        const p = grid.get(f + r);
        if (p) {
          if (empty) row += empty;
          row += p;
          empty = 0;
        } else empty++;
      }
      rows.push(row + (empty || ""));
    }
    return rows.join("/");
  }

  /** Builds a FEN and drops castling rights that the pieces don't allow. */
  function toFen() {
    const has = (sq, p) => grid.get(sq) === p;
    const rights = $$("#editor-castling input")
      .filter((cb) => cb.checked)
      .map((cb) => cb.value)
      .filter((r) =>
        ({
          K: has("e1", "K") && has("h1", "R"),
          Q: has("e1", "K") && has("a1", "R"),
          k: has("e8", "k") && has("h8", "r"),
          q: has("e8", "k") && has("a8", "r"),
        })[r],
      )
      .join("");
    return `${placement()} ${$("#editor-turn").value} ${rights || "-"} - 0 1`;
  }

  function render() {
    const fen = toFen();
    board.setPosition(fen);
    $("#editor-fen").value = fen;
    const check = validateFen(fen);
    $("#editor-error").textContent = check.ok ? "" : check.error;
    $("#editor-analyse").disabled = $("#editor-play").disabled = !check.ok;
  }

  function renderPalette() {
    const pieces = ["K", "Q", "R", "B", "N", "P", "k", "q", "r", "b", "n", "p"];
    $("#editor-palette").innerHTML =
      pieces
        .map((p) => {
          const color = p === p.toUpperCase() ? "w" : "b";
          return `<button class="pal ${tool === p ? "active" : ""}" data-tool="${p}">${pieceHtml(color, p.toLowerCase())}</button>`;
        })
        .join("") + `<button class="pal eraser ${tool === "x" ? "active" : ""}" data-tool="x" title="Eraser">✕</button>`;
  }

  $("#editor-palette").addEventListener("click", (e) => {
    const b = e.target.closest("[data-tool]");
    if (!b) return;
    tool = b.dataset.tool;
    renderPalette();
  });
  $("#editor-turn").onchange = render;
  $("#editor-castling").onchange = render;
  $("#editor-fen").onchange = (e) => {
    const fen = e.target.value.trim();
    if (validateFen(fen).ok || fen.split(" ")[0].split("/").length === 8) {
      fromFen(fen);
      render();
    }
  };
  $("#editor-start").onclick = () => {
    fromFen(DEFAULT_POSITION);
    render();
  };
  $("#editor-clear").onclick = () => {
    fromFen(`${EMPTY} w - - 0 1`);
    render();
  };
  $("#editor-analyse").onclick = () => ctx.switchMode("analysis", { fen: toFen() });
  $("#editor-play").onclick = () => ctx.switchMode("analysis", { fen: toFen(), play: true });
  $("#editor-cancel").onclick = () => ctx.switchMode("analysis");

  return {
    dests: () => [],
    onMove() {},
    onSquare(sq) {
      if (tool === "x" || grid.get(sq) === tool) grid.delete(sq);
      else {
        // only one king of each colour
        if (tool === "K" || tool === "k") for (const [s, p] of grid) if (p === tool) grid.delete(s);
        grid.set(sq, tool);
      }
      render();
    },
    enter(args = {}) {
      fromFen(args.fen ?? DEFAULT_POSITION);
      renderPalette();
      render();
    },
    exit() {},
  };
}
