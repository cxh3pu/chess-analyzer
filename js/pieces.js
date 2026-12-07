// Draws a piece in the chosen set.

import CLASSIC from "./piece-classic.js";

const GLYPH = { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" };
let current = "classic";

export function setPieceSet(key) {
  current = key;
}

/** HTML for one piece. color: "w" | "b", type: "k" "q" "r" "b" "n" "p". */
export function pieceHtml(color, type, extraClass = "") {
  const cls = `piece ${color === "w" ? "white" : "black"} ${extraClass}`;
  if (current === "classic") return `<span class="${cls} svg">${CLASSIC[color + type]}</span>`;
  if (current === "unicode") return `<span class="${cls} glyph">${GLYPH[type]}︎</span>`;
  return `<span class="${cls} img"><img src="vendor/pieces/${current}/${color}${type.toUpperCase()}.svg" alt="" draggable="false"></span>`;
}

/** Preview HTML for a set (used in the Settings gallery). */
export function previewHtml(key) {
  const prev = current;
  current = key;
  const html = pieceHtml("w", "n") + pieceHtml("b", "q");
  current = prev;
  return html;
}
