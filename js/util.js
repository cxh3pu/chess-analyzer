// Helpers shared by every mode.

import { Chess } from "../vendor/chess.js";
import { pieceHtml } from "./pieces.js";

export const $ = (s, root = document) => root.querySelector(s);
export const $$ = (s, root = document) => [...root.querySelectorAll(s)];

export const turnOf = (fen) => fen.split(" ")[1];
export const colorName = (c) => (c === "w" ? "White" : "Black");
export const uciToMove = (u) => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
export const moveToUci = (m) => m.from + m.to + (m.promotion ?? "");
export const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export function kingSquare(chess, color) {
  for (const row of chess.board()) for (const p of row) if (p && p.type === "k" && p.color === color) return p.square;
  return null;
}

/** Board highlight info for a chess.js instance. */
export function checkSquare(chess) {
  return chess.inCheck() ? kingSquare(chess, chess.turn()) : null;
}

/** Single number for an evaluation { cp, mate, winner }, White's point of view. */
export function evalScore(e) {
  if (!e) return 0;
  if (e.mate != null) {
    if (e.mate === 0) return e.winner === "w" ? 10000 : -10000;
    return e.mate > 0 ? 10000 : -10000;
  }
  return e.cp;
}

/** Chance of winning for White, 0–100 (the curve Lichess uses). */
export function winPct(e) {
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * evalScore(e))) - 1);
}

export function formatEval(e) {
  if (!e) return "";
  if (e.mate != null) return e.mate === 0 ? "#" : (e.mate > 0 ? "#" : "#-") + Math.abs(e.mate);
  const v = e.cp / 100;
  return (v > 0 ? "+" : "") + v.toFixed(2);
}

/** Engine line (uci moves) → numbered SAN, first move in bold. */
export function pvToSan(fen, pv, max = 12) {
  const chess = new Chess(fen);
  const out = [];
  for (const [i, u] of pv.slice(0, max).entries()) {
    const [, t, , , , full] = chess.fen().split(" ");
    let m;
    try {
      m = chess.move(uciToMove(u));
    } catch {
      break;
    }
    const num = t === "w" ? `${full}. ` : i === 0 ? `${full}… ` : "";
    out.push(i === 0 ? `${num}<b>${m.san}</b>` : num + m.san);
  }
  return out.join(" ");
}

export function uciToSan(fen, uci) {
  try {
    return new Chess(fen).move(uciToMove(uci)).san;
  } catch {
    return uci;
  }
}

// ------------------------------------------------------------------ promotion picker

let promoOpen = false;
export const isPromoOpen = () => promoOpen;

/** Asks which piece to promote to. Resolves to "q" | "r" | "b" | "n", or null if cancelled. */
let nextPromotion = null;
/** The next promotion is already decided (e.g. said by voice): skip the picker once. */
export const setNextPromotion = (p) => (nextPromotion = p);

export function pickPromotion(color) {
  if (nextPromotion) {
    const p = nextPromotion;
    nextPromotion = null;
    return Promise.resolve(p);
  }
  return new Promise((resolve) => {
    const el = $("#promotion");
    promoOpen = true;
    el.hidden = false;
    el.innerHTML =
      `<div class="choices">` +
      ["q", "r", "b", "n"].map((p) => `<button data-p="${p}">${pieceHtml(color, p)}</button>`).join("") +
      `</div>`;
    // The tap that moved the pawn opens the picker on pointerdown, and its own click then lands
    // on the backdrop. Only a press that starts on the picker counts, so that click can't cancel it.
    let pressed = false;
    el.onpointerdown = () => (pressed = true);
    el.onclick = (e) => {
      const b = e.target.closest("button");
      if (!pressed) return;
      el.hidden = true;
      promoOpen = false;
      resolve(b ? b.dataset.p : null);
    };
  });
}

/** Works out the move for a from/to drag, asking about promotion when needed. */
export async function resolveMove(fen, from, to) {
  const chess = new Chess(fen);
  const options = chess.moves({ square: from, verbose: true }).filter((m) => m.to === to);
  if (!options.length) return null;
  let promotion;
  if (options.some((m) => m.promotion)) {
    promotion = await pickPromotion(options[0].color);
    if (!promotion) return null;
  }
  return { from, to, promotion };
}

export function legalDests(fen, square) {
  return new Chess(fen).moves({ square, verbose: true }).map((m) => m.to);
}

// ------------------------------------------------------------------ openings

let openings = null;
let byPosition = null;

export async function loadOpenings() {
  if (openings) return openings;
  const rows = await (await fetch("data/openings.json")).json();
  openings = rows.map(([eco, name, uci, epd]) => ({ eco, name, uci: uci.split(" "), epd }));
  byPosition = new Map();
  for (const o of openings) if (!byPosition.has(o.epd)) byPosition.set(o.epd, o);
  return openings;
}

/** Opening name for a position, or null. Call loadOpenings() first. */
export function openingAt(fen) {
  return byPosition?.get(fen.split(" ").slice(0, 4).join(" ")) ?? null;
}

// ------------------------------------------------------------------ ask / tell (in place of confirm and alert)

/**
 * A question in the app's own style. Resolves true for the main button, false for Cancel,
 * Esc or a tap outside. danger: the main button is red (for losing or deleting something).
 */
export function ask({ title, text = "", ok = "OK", cancel = "Cancel", danger = false }) {
  return new Promise((resolve) => {
    let d = $("#dlg-ask");
    if (!d) {
      d = document.createElement("dialog");
      d.id = "dlg-ask";
      d.className = "ask";
      d.setAttribute("aria-labelledby", "dlg-ask-title");
      document.body.append(d);
      // a tap on the dimmed area outside the box cancels
      d.addEventListener("click", (e) => {
        const r = d.getBoundingClientRect();
        if (e.target === d && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) d.finish?.(false);
      });
    }
    d.innerHTML = `<form method="dialog">
        <h2 id="dlg-ask-title">${escapeHtml(title)}</h2>
        ${text ? `<p>${escapeHtml(text)}</p>` : ""}
        <menu>${cancel ? `<button value="cancel" class="btn">${escapeHtml(cancel)}</button>` : ""}<button value="ok" class="btn ${danger ? "danger solid" : "primary"}">${escapeHtml(ok)}</button></menu>
      </form>`;
    // answer from the button itself, not the "close" event, which some browsers deliver late or not at all
    let done = false;
    d.finish = (yes) => {
      if (done) return;
      done = true;
      if (d.open) d.close();
      resolve(yes);
    };
    d.querySelector("form").addEventListener("submit", (e) => {
      e.preventDefault();
      d.finish(e.submitter?.value === "ok");
    });
    d.oncancel = (e) => {
      e.preventDefault(); // Esc
      d.finish(false);
    };
    d.onkeydown = (e) => e.key === "Escape" && (e.preventDefault(), d.finish(false));
    d.onclose = () => d.finish(false);
    d.showModal();
    // for anything that loses or deletes, Enter means "Cancel"
    (d.querySelector(danger && cancel ? "button[value=cancel]" : "button[value=ok]")).focus();
  });
}

/** A message with one OK button. */
export const tell = (title, text = "") => ask({ title, text, cancel: null });

// ------------------------------------------------------------------ toast

export function toast(text, ms = 2200) {
  const el = $("#toast");
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (el.hidden = true), ms);
}

export function download(filename, text, type = "text/plain") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}
