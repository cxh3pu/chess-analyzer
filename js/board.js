// The chessboard: draws a position, lets you click or drag pieces, draws arrows.
// It knows nothing about the rules: whoever is using it says which moves are legal.
//
// Right-click a square to circle it; right-drag to draw your own arrow.
// A left click anywhere clears your drawings.

import { pieceHtml } from "./pieces.js";
import { GRADES, gradeMark } from "./judge.js";

const FILES = "abcdefgh";

export class Board {
  /**
   * opts.dests(square) → squares the piece on `square` may move to now
   * opts.onMove(from, to) → the user made a move
   * opts.onSquare(square) → the user clicked a square (for trainers; optional)
   */
  constructor(el, opts) {
    this.el = el;
    this.opts = opts;
    this.orientation = "w";
    this.pieces = new Map();
    this.selected = null;
    this.lastMove = null;
    this.check = null;
    this.arrows = [];
    this.drawings = []; // user's own arrows/circles
    this.marks = new Map(); // square → mark name (hint, good, bad, target)
    this.drag = null;
    this.rdrag = null;
    this.animate = true;
    this.lastWasDrag = false;
    this.badge = null; // { square, tag } move-quality badge
    this.premove = null; // { from, to } queued move
    this.showBadges = true;

    el.classList.add("board");
    el.dataset.orient = "w";
    el.innerHTML = `<div class="squares"></div><svg class="arrows" viewBox="0 0 8 8" aria-hidden="true"></svg><div class="badges" aria-live="polite"></div>`;
    this.badgesEl = el.querySelector(".badges");
    this.squaresEl = el.querySelector(".squares");
    this.arrowsEl = el.querySelector(".arrows");
    this.squareEls = new Map();
    for (let i = 0; i < 64; i++) {
      const sq = document.createElement("div");
      sq.className = "sq";
      this.squaresEl.appendChild(sq);
    }
    this.#layout();

    this.squaresEl.addEventListener("pointerdown", (e) => this.#down(e));
    this.squaresEl.addEventListener("contextmenu", (e) => e.preventDefault());
    window.addEventListener("pointermove", (e) => this.#move(e));
    window.addEventListener("pointerup", (e) => this.#up(e));
  }

  setOrientation(color) {
    this.orientation = color;
    this.el.dataset.orient = color;
    this.#layout();
    this.render();
    if (this.badge) this.setBadge(this.badge.square, this.badge.tag, { animate: false });
  }

  flip() {
    this.setOrientation(this.orientation === "w" ? "b" : "w");
  }

  /**
   * fen: position; lastMove: {from,to}; check: square of a king in check;
   * animate: slide the piece of lastMove into place
   */
  setPosition(fen, { lastMove = null, check = null, animate = false } = {}) {
    const prev = new Map(this.pieces);
    this.pieces.clear();
    const rows = fen.split(" ")[0].split("/");
    rows.forEach((row, r) => {
      let f = 0;
      for (const ch of row) {
        if (/\d/.test(ch)) f += Number(ch);
        else {
          const color = ch === ch.toUpperCase() ? "w" : "b";
          this.pieces.set(FILES[f] + (8 - r), { color, type: ch.toLowerCase() });
          f++;
        }
      }
    });
    this.lastMove = lastMove;
    this.check = check;
    this.selected = null;
    this.drawings = [];
    this.badge = null;
    this.badgesEl.innerHTML = "";
    this.render();
    if (animate && this.animate && lastMove && !this.lastWasDrag) this.#slide(lastMove.from, lastMove.to);
    // a real move was just played: tell whoever wants to read it aloud
    if (animate && lastMove && this.onMovePlayed) {
      const moved = this.pieces.get(lastMove.to);
      const before = prev.get(lastMove.from);
      if (moved && before && before.color === moved.color) {
        const fileJump = Math.abs(lastMove.from.charCodeAt(0) - lastMove.to.charCodeAt(0));
        this.onMovePlayed({
          color: moved.color,
          type: before.type,
          to: lastMove.to,
          capture: prev.has(lastMove.to) || (before.type === "p" && fileJump === 1),
          castle: before.type === "k" && fileJump === 2 ? (lastMove.to[0] === "g" ? "k" : "q") : null,
          promo: before.type === "p" && moved.type !== "p" ? moved.type : null,
          check: !!check,
          mate: false,
        });
      }
    }
    this.lastWasDrag = false;
  }

  setArrows(arrows) {
    this.arrows = arrows;
    this.#drawArrows();
  }

  /** marks: { square: "hint" | "good" | "bad" | "target" } */
  setMarks(marks = {}) {
    this.marks = new Map(Object.entries(marks));
    this.render();
  }

  /**
   * Puts a move-quality badge (brilliant, best, blunder…) on a square.
   * animate: pop it in, with an extra burst for brilliant/great and a jolt for blunders.
   */
  setBadge(square, tag, { animate = true } = {}) {
    this.badge = square && tag && GRADES[tag] ? { square, tag } : null;
    this.badgesEl.innerHTML = "";
    this.render();
    if (!this.badge || !this.showBadges) return;
    const g = GRADES[tag];
    let [x, y] = this.#center(square);
    const el = document.createElement("span");
    el.className = `mv-badge b-${tag}${animate ? " pop" : ""}`;
    el.style.cssText = `left:calc(${(x + 0.5) * 12.5}% - 5.4%);top:calc(${(y - 0.5) * 12.5}% + 0.4%);--c:${g.color}`;
    el.innerHTML = gradeMark(tag);
    el.title = g.label;
    this.badgesEl.appendChild(el);
    if (!animate) return;
    if (tag === "brilliant" || tag === "great") {
      const burst = document.createElement("span");
      burst.className = `mv-burst b-${tag}`;
      burst.style.cssText = `left:${(x - 0.5) * 12.5}%;top:${(y - 0.5) * 12.5}%;--c:${g.color}`;
      burst.innerHTML = "<i></i>".repeat(8);
      this.badgesEl.appendChild(burst);
      setTimeout(() => burst.remove(), 1100);
    }
    const sqEl = this.squareEls.get(square);
    sqEl?.classList.remove("flash");
    void sqEl?.offsetWidth;
    sqEl?.classList.add("flash");
  }

  /** premove: { from, to } or null — shown as a highlight until it's played or cancelled. */
  setPremove(premove) {
    this.premove = premove;
    this.render();
  }

  shake() {
    this.el.classList.remove("shake");
    void this.el.offsetWidth;
    this.el.classList.add("shake");
  }

  #slide(from, to) {
    const fromEl = this.squareEls.get(from);
    const toEl = this.squareEls.get(to);
    const piece = toEl?.querySelector(".piece");
    if (!fromEl || !piece) return;
    const a = fromEl.getBoundingClientRect();
    const b = toEl.getBoundingClientRect();
    piece.style.transition = "none";
    piece.style.transform = `translate(${a.left - b.left}px, ${a.top - b.top}px)`;
    piece.style.zIndex = 5;
    requestAnimationFrame(() => {
      piece.style.transition = "transform .18s ease-out";
      piece.style.transform = "";
    });
  }

  #layout() {
    const els = [...this.squaresEl.children];
    this.squareEls.clear();
    els.forEach((el, i) => {
      let rank = 8 - Math.floor(i / 8);
      let file = i % 8;
      if (this.orientation === "b") {
        rank = 9 - rank;
        file = 7 - file;
      }
      const name = FILES[file] + rank;
      el.dataset.square = name;
      el.classList.toggle("light", (file + rank) % 2 === 1);
      el.classList.toggle("dark", (file + rank) % 2 === 0);
      this.squareEls.set(name, el);
      el.dataset.file = i >= 56 ? FILES[file] : "";
      el.dataset.rank = i % 8 === 0 ? String(rank) : "";
    });
  }

  render() {
    const dests = this.selected ? this.opts.dests(this.selected) : [];
    for (const [name, el] of this.squareEls) {
      const piece = this.pieces.get(name);
      el.classList.toggle("last", !!this.lastMove && (this.lastMove.from === name || this.lastMove.to === name));
      el.classList.toggle("premove", !!this.premove && (this.premove.from === name || this.premove.to === name));
      const tint = this.showBadges && this.badge?.square === name ? this.badge.tag : null;
      el.dataset.tint = tint ?? "";
      if (tint) el.style.setProperty("--tint", GRADES[tint].color);
      el.classList.toggle("selected", this.selected === name);
      el.classList.toggle("in-check", this.check === name);
      el.classList.toggle("dest", dests.includes(name));
      el.classList.toggle("capture", dests.includes(name) && !!piece);
      for (const m of ["hint", "good", "bad", "target"]) el.classList.toggle("mark-" + m, this.marks.get(name) === m);
      const dragging = this.drag?.active && this.drag.from === name;
      const coords =
        (el.dataset.file ? `<span class="coord file">${el.dataset.file}</span>` : "") +
        (el.dataset.rank ? `<span class="coord rank">${el.dataset.rank}</span>` : "");
      el.innerHTML = coords + (piece ? pieceHtml(piece.color, piece.type, dragging ? "ghosted" : "") : "");
    }
    this.#drawArrows();
  }

  #center(sq) {
    let f = FILES.indexOf(sq[0]);
    let r = 8 - Number(sq[1]);
    if (this.orientation === "b") {
      f = 7 - f;
      r = 7 - r;
    }
    return [f + 0.5, r + 0.5];
  }

  #drawArrows() {
    const arrow = ({ from, to, opacity = 1, width = 0.16, cls = "" }) => {
      if (from === to) {
        const [cx, cy] = this.#center(from);
        return `<circle class="${cls}" cx="${cx}" cy="${cy}" r=".44" fill="none" stroke-width=".07" opacity="${opacity}"/>`;
      }
      const [x1, y1] = this.#center(from);
      const [x2, y2] = this.#center(to);
      const len = Math.hypot(x2 - x1, y2 - y1);
      const ux = (x2 - x1) / len;
      const uy = (y2 - y1) / len;
      const head = 0.38;
      const bx = x2 - ux * head;
      const by = y2 - uy * head;
      const px = -uy * width * 1.6;
      const py = ux * width * 1.6;
      const sx = x1 + ux * 0.2;
      const sy = y1 + uy * 0.2;
      return `<g class="${cls}" opacity="${opacity}">
          <line x1="${sx}" y1="${sy}" x2="${bx}" y2="${by}" stroke-width="${width}" stroke-linecap="round"/>
          <polygon points="${x2},${y2} ${bx + px},${by + py} ${bx - px},${by - py}"/>
        </g>`;
    };
    this.arrowsEl.innerHTML =
      this.arrows.map(arrow).join("") + this.drawings.map((d) => arrow({ ...d, cls: "user", width: 0.15, opacity: 0.8 })).join("");
  }

  #squareAt(x, y) {
    const el = document.elementFromPoint(x, y)?.closest?.(".sq");
    return el && this.squaresEl.contains(el) ? el.dataset.square : null;
  }

  /** Every move the current page would accept now: [{ from, to, type, promo }]. */
  candidates() {
    const out = [];
    for (const [sq, piece] of this.pieces)
      for (const to of this.opts.dests(sq))
        out.push({ from: sq, to, type: piece.type, promo: piece.type === "p" && (to[1] === "8" || to[1] === "1") });
    return out;
  }

  /** Makes a move as if the user had played it on the board (used by voice and typed moves). */
  userMove(from, to) {
    return this.#tryMove(from, to);
  }

  #tryMove(from, to) {
    if (this.opts.dests(from).includes(to)) {
      this.selected = null;
      this.render();
      this.opts.onMove(from, to);
      return true;
    }
    return false;
  }

  #down(e) {
    const sq = this.#squareAt(e.clientX, e.clientY);
    if (!sq) return;
    if (e.button === 2) {
      this.rdrag = { from: sq };
      return;
    }
    if (e.button !== 0) return;
    if (this.drawings.length) {
      this.drawings = [];
      this.#drawArrows();
    }
    this.opts.onSquare?.(sq);
    if (this.selected && this.selected !== sq && this.#tryMove(this.selected, sq)) return;
    if (this.opts.dests(sq).length) {
      e.preventDefault();
      this.selected = sq;
      this.drag = { from: sq, x: e.clientX, y: e.clientY, active: false, ghost: null };
    } else {
      this.selected = null;
    }
    this.render();
  }

  #move(e) {
    const d = this.drag;
    if (!d) return;
    if (!d.active && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) {
      d.active = true;
      const size = this.squareEls.get(d.from).getBoundingClientRect().width;
      const piece = this.pieces.get(d.from);
      const ghost = document.createElement("div");
      ghost.className = "drag-ghost";
      ghost.style.width = ghost.style.height = size + "px";
      ghost.innerHTML = pieceHtml(piece.color, piece.type);
      this.el.appendChild(ghost);
      d.ghost = ghost;
      d.size = size;
      this.render();
    }
    if (d.active) {
      const rect = this.el.getBoundingClientRect();
      d.ghost.style.transform = `translate(${e.clientX - rect.left - d.size / 2}px, ${e.clientY - rect.top - d.size / 2}px)`;
    }
  }

  #up(e) {
    if (this.rdrag && e.button === 2) {
      const to = this.#squareAt(e.clientX, e.clientY);
      const from = this.rdrag.from;
      this.rdrag = null;
      if (!to) return;
      const i = this.drawings.findIndex((d) => d.from === from && d.to === to);
      if (i >= 0) this.drawings.splice(i, 1);
      else this.drawings.push({ from, to });
      return this.#drawArrows();
    }
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    d.ghost?.remove();
    if (d.active) {
      const to = this.#squareAt(e.clientX, e.clientY);
      this.lastWasDrag = true;
      if (to && to !== d.from && this.#tryMove(d.from, to)) return;
      this.lastWasDrag = false;
      this.selected = null;
    }
    this.render();
  }
}
