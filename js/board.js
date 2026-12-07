// The chessboard: draws a position, lets you click or drag pieces, draws arrows.
// It knows nothing about the rules: the app tells it which moves are legal.

const FILES = "abcdefgh";
// Solid glyphs for both sides; colour comes from the theme. ︎ stops emoji rendering.
export const GLYPH = { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" };

export class Board {
  /**
   * opts.dests(square) → array of target squares the piece on `square` may move to now
   * opts.onMove(from, to) → called when the user makes a move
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
    this.drag = null;

    el.classList.add("board");
    el.innerHTML = `<div class="squares"></div><svg class="arrows" viewBox="0 0 8 8" aria-hidden="true"></svg>`;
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
    window.addEventListener("pointermove", (e) => this.#move(e));
    window.addEventListener("pointerup", (e) => this.#up(e));
  }

  setOrientation(color) {
    this.orientation = color;
    this.#layout();
    this.render();
  }

  flip() {
    this.setOrientation(this.orientation === "w" ? "b" : "w");
  }

  /** fen: position; lastMove: {from,to}; check: square of a king in check */
  setPosition(fen, { lastMove = null, check = null } = {}) {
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
    this.render();
  }

  setArrows(arrows) {
    this.arrows = arrows;
    this.#drawArrows();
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
      // coordinates on the outer edge
      const bottom = i >= 56;
      const left = i % 8 === 0;
      el.dataset.file = bottom ? FILES[file] : "";
      el.dataset.rank = left ? String(rank) : "";
    });
  }

  render() {
    const dests = this.selected ? this.opts.dests(this.selected) : [];
    for (const [name, el] of this.squareEls) {
      const piece = this.pieces.get(name);
      el.classList.toggle("last", !!this.lastMove && (this.lastMove.from === name || this.lastMove.to === name));
      el.classList.toggle("selected", this.selected === name);
      el.classList.toggle("in-check", this.check === name);
      el.classList.toggle("dest", dests.includes(name));
      el.classList.toggle("capture", dests.includes(name) && !!piece);
      const dragging = this.drag?.active && this.drag.from === name;
      const coords =
        (el.dataset.file ? `<span class="coord file">${el.dataset.file}</span>` : "") +
        (el.dataset.rank ? `<span class="coord rank">${el.dataset.rank}</span>` : "");
      el.innerHTML =
        coords +
        (piece
          ? `<span class="piece ${piece.color === "w" ? "white" : "black"}${dragging ? " ghosted" : ""}">${GLYPH[piece.type]}︎</span>`
          : "");
    }
    this.#drawArrows();
  }

  #drawArrows() {
    const center = (sq) => {
      let f = FILES.indexOf(sq[0]);
      let r = 8 - Number(sq[1]);
      if (this.orientation === "b") {
        f = 7 - f;
        r = 7 - r;
      }
      return [f + 0.5, r + 0.5];
    };
    this.arrowsEl.innerHTML = this.arrows
      .map(({ from, to, opacity = 1, width = 0.16 }) => {
        const [x1, y1] = center(from);
        const [x2, y2] = center(to);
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
        return `<g opacity="${opacity}">
          <line x1="${sx}" y1="${sy}" x2="${bx}" y2="${by}" stroke-width="${width}" stroke-linecap="round"/>
          <polygon points="${x2},${y2} ${bx + px},${by + py} ${bx - px},${by - py}"/>
        </g>`;
      })
      .join("");
  }

  #squareAt(x, y) {
    const el = document.elementFromPoint(x, y)?.closest?.(".sq");
    return el && this.squaresEl.contains(el) ? el.dataset.square : null;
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
    if (e.button !== 0) return;
    const sq = this.#squareAt(e.clientX, e.clientY);
    if (!sq) return;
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
      ghost.innerHTML = `<span class="piece ${piece.color === "w" ? "white" : "black"}">${GLYPH[piece.type]}︎</span>`;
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
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    d.ghost?.remove();
    if (d.active) {
      const to = this.#squareAt(e.clientX, e.clientY);
      if (to && to !== d.from && this.#tryMove(d.from, to)) return;
      this.selected = null; // dropped off-target: cancel
    }
    this.render();
  }
}
