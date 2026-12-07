// The game as a tree: the main line plus every "what if" you try.
// Each node is a position; node.children[0] is the main continuation,
// any other children are variations.

import { Chess, DEFAULT_POSITION } from "../vendor/chess.js";

let nextId = 1;

function makeNode(parent, move, fen) {
  return {
    id: nextId++,
    parent,
    move, // chess.js move object (san, from, to, color, promotion…) or null for the start
    uci: move ? move.from + move.to + (move.promotion ?? "") : null,
    fen,
    children: [],
    eval: null, // { cp, mate } from White's point of view, set by the engine
    best: null, // engine's best move (uci) in this position
    tag: null, // review verdict for the move that led here
    comment: "", // your note on this move
  };
}

export class GameTree {
  constructor(fen = DEFAULT_POSITION) {
    this.reset(fen);
  }

  reset(fen = DEFAULT_POSITION) {
    this.root = makeNode(null, null, fen);
    this.headers = {};
  }

  /** Play a move from `node`. Returns the resulting node, or null if illegal. */
  play(node, moveInput) {
    const chess = new Chess(node.fen);
    let move;
    try {
      move = chess.move(moveInput);
    } catch {
      return null;
    }
    const uci = move.from + move.to + (move.promotion ?? "");
    const existing = node.children.find((c) => c.uci === uci);
    if (existing) return existing;
    const child = makeNode(node, move, chess.fen());
    node.children.push(child);
    return child;
  }

  /** Nodes of the main line, starting with the root. */
  mainline() {
    const out = [this.root];
    let n = this.root;
    while (n.children.length) out.push((n = n.children[0]));
    return out;
  }

  isMainline(node) {
    for (let n = node; n.parent; n = n.parent) if (n.parent.children[0] !== n) return false;
    return true;
  }

  /** Make the line through `node` the main line. */
  promote(node) {
    for (let n = node; n.parent; n = n.parent) {
      const siblings = n.parent.children;
      const i = siblings.indexOf(n);
      if (i > 0) {
        siblings.splice(i, 1);
        siblings.unshift(n);
      }
    }
  }

  /** Delete `node` and everything after it. Returns its parent. */
  remove(node) {
    const parent = node.parent;
    if (!parent) return node;
    parent.children.splice(parent.children.indexOf(node), 1);
    return parent;
  }

  loadPgn(pgn) {
    const chess = new Chess();
    chess.loadPgn(pgn); // throws on bad PGN
    const headers = chess.getHeaders ? chess.getHeaders() : chess.header();
    const history = chess.history({ verbose: true });
    this.reset(headers.FEN || DEFAULT_POSITION);
    this.headers = headers;
    let n = this.root;
    const comments = new Map((chess.getComments?.() ?? []).map((c) => [c.fen, c.comment]));
    if (comments.has(this.root.fen)) this.root.comment = comments.get(this.root.fen);
    for (const m of history) {
      n = this.play(n, { from: m.from, to: m.to, promotion: m.promotion });
      if (comments.has(n.fen)) n.comment = comments.get(n.fen);
    }
  }

  toPgn() {
    const headers = {
      Event: "Analysis",
      Site: "Atlas Chess Analyzer",
      Date: new Date().toISOString().slice(0, 10).replaceAll("-", "."),
      White: "?",
      Black: "?",
      Result: "*",
      ...this.headers,
    };
    if (this.root.fen !== DEFAULT_POSITION) {
      headers.SetUp = "1";
      headers.FEN = this.root.fen;
    }
    const head = Object.entries(headers)
      .map(([k, v]) => `[${k} "${String(v).replaceAll('"', "'")}"]`)
      .join("\n");
    const body = moveText(this.root, true);
    return `${head}\n\n${body ? body + " " : ""}${headers.Result}\n`;
  }
}

const NAG = { inaccuracy: "?!", mistake: "?", blunder: "??" };

function moveNumber(node, force) {
  const [, turn, , , , full] = node.parent.fen.split(" ");
  if (turn === "w") return `${full}. `;
  return force ? `${full}... ` : "";
}

function san(node) {
  const note = node.comment ? ` {${node.comment.replace(/[{}]/g, "")}}` : "";
  return node.move.san + (NAG[node.tag] ?? "") + note;
}

function moveText(parent, force) {
  const parts = [];
  let cur = parent;
  while (cur.children.length) {
    const [main, ...variations] = cur.children;
    parts.push(moveNumber(main, force) + san(main));
    force = !!main.comment;
    for (const v of variations) {
      const rest = moveText(v, false);
      parts.push(`(${moveNumber(v, true)}${san(v)}${rest ? " " + rest : ""})`);
      force = true;
    }
    cur = main;
  }
  return parts.join(" ");
}
