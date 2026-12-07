// Wires everything together: board, engine, move tree, review, settings.

import { Chess, validateFen } from "../vendor/chess.js";
import { THEMES, DEFAULTS } from "../config.js";
import { Engine } from "./engine.js";
import { GameTree } from "./tree.js";
import { Board, GLYPH } from "./board.js";

const $ = (s) => document.querySelector(s);
const STORE = "chess-analyzer-settings-v1";

const COLOR_LABELS = {
  light: "Light squares",
  dark: "Dark squares",
  lastMove: "Last move",
  selected: "Selected piece / legal moves",
  check: "King in check",
  arrow: "Best-move arrow",
  whitePiece: "White pieces",
  blackPiece: "Black pieces",
  page: "Page background",
  panel: "Panel background",
  text: "Text",
  muted: "Secondary text",
  accent: "Accent (buttons)",
};

// ------------------------------------------------------------------ settings

let settings = loadSettings();

function loadSettings() {
  try {
    return { ...DEFAULTS, custom: {}, ...JSON.parse(localStorage.getItem(STORE) || "{}") };
  } catch {
    return { ...DEFAULTS, custom: {} };
  }
}

function saveSettings() {
  localStorage.setItem(STORE, JSON.stringify(settings));
}

function themeColors() {
  return { ...(THEMES[settings.theme] ?? Object.values(THEMES)[0]), ...settings.custom };
}

function applyLook() {
  const root = document.documentElement;
  const colors = themeColors();
  for (const key of Object.keys(COLOR_LABELS)) root.style.setProperty(`--${key}`, colors[key]);
  root.style.setProperty("--piece-size", settings.pieceSize / 100);
  boardEl.classList.toggle("show-coords", settings.showCoords);
  document.body.classList.toggle("hide-evalbar", !settings.showEvalBar);
}

// ------------------------------------------------------------------ state

const tree = new GameTree();
let current = tree.root;
let mode = "analysis"; // "play" (vs computer) or "analysis" (free board)
let playerColor = "w";
let resigned = null; // colour that resigned
let engineOn = true;
let autoReply = false;
let thinking = false; // computer is choosing its move
let thinkToken = 0;
let reviewing = false;
let reviewed = false;
let promoOpen = false;
let shownLines = [];
const cache = new Map(); // fen → { lines, best, depth }

const engine = new Engine("vendor/stockfish/stockfish-19-lite-single.js");
const boardEl = $("#board");
const board = new Board(boardEl, { dests, onMove: userMove });

// ------------------------------------------------------------------ helpers

const turn = (fen) => fen.split(" ")[1];
const colorName = (c) => (c === "w" ? "White" : "Black");
const uciToMove = (u) => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });

function tip() {
  const line = tree.mainline();
  return line[line.length - 1];
}

/** Replays the game up to `node` so repetition draws are detected. Cached on the node. */
function termOf(node) {
  if (node.term !== undefined) return node.term;
  const path = [];
  for (let n = node; n.parent; n = n.parent) path.unshift(n.uci);
  const c = new Chess(tree.root.fen);
  for (const u of path) c.move(uciToMove(u));
  let term = null;
  if (c.isCheckmate()) {
    const winner = c.turn() === "w" ? "b" : "w";
    term = { text: `Checkmate — ${colorName(winner)} wins`, eval: { mate: 0, winner }, result: winner === "w" ? "1-0" : "0-1" };
  } else if (c.isStalemate()) term = { text: "Draw by stalemate", eval: { cp: 0 }, result: "1/2-1/2" };
  else if (c.isInsufficientMaterial()) term = { text: "Draw — not enough pieces to checkmate", eval: { cp: 0 }, result: "1/2-1/2" };
  else if (c.isThreefoldRepetition()) term = { text: "Draw by repetition", eval: { cp: 0 }, result: "1/2-1/2" };
  else if (c.isDrawByFiftyMoves()) term = { text: "Draw by the 50-move rule", eval: { cp: 0 }, result: "1/2-1/2" };
  node.term = term;
  return term;
}

function gameInProgress() {
  return mode === "play" && !resigned && !termOf(tip());
}

function computerToMoveAt(node) {
  return gameInProgress() && node === tip() && turn(node.fen) !== playerColor;
}

function engineVisible() {
  return !(gameInProgress() && !settings.helpDuringPlay);
}

/** Single number for an evaluation, White's point of view. */
function score(e) {
  if (!e) return 0;
  if (e.mate != null) {
    if (e.mate === 0) return e.winner === "w" ? 10000 : -10000;
    return e.mate > 0 ? 10000 : -10000;
  }
  return e.cp;
}

/** Chance of winning for White, 0–100 (the curve Lichess uses). */
function winPct(e) {
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * score(e))) - 1);
}

function formatEval(e) {
  if (!e) return "";
  if (e.mate != null) return e.mate === 0 ? "#" : (e.mate > 0 ? "#" : "#-") + Math.abs(e.mate);
  const v = e.cp / 100;
  return (v > 0 ? "+" : "") + v.toFixed(2);
}

function kingSquare(chess, color) {
  for (const row of chess.board()) for (const p of row) if (p && p.type === "k" && p.color === color) return p.square;
  return null;
}

function pvToSan(fen, pv, max = 12) {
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

// ------------------------------------------------------------------ moving

function dests(square) {
  if (promoOpen || computerToMoveAt(current)) return [];
  const chess = new Chess(current.fen);
  return chess.moves({ square, verbose: true }).map((m) => m.to);
}

async function userMove(from, to) {
  const chess = new Chess(current.fen);
  const options = chess.moves({ square: from, verbose: true }).filter((m) => m.to === to);
  if (!options.length) return;
  let promotion;
  if (options.some((m) => m.promotion)) {
    promotion = await pickPromotion(options[0].color);
    if (!promotion) return refresh();
  }
  const node = tree.play(current, { from, to, promotion });
  if (!node) return;
  goTo(node);
  maybeAutoReply(node);
}

function pickPromotion(color) {
  return new Promise((resolve) => {
    const el = $("#promotion");
    promoOpen = true;
    el.hidden = false;
    el.innerHTML =
      `<div class="choices">` +
      ["q", "r", "b", "n"]
        .map((p) => `<button data-p="${p}"><span class="piece ${color === "w" ? "white" : "black"}">${GLYPH[p]}︎</span></button>`)
        .join("") +
      `</div>`;
    el.onclick = (e) => {
      const b = e.target.closest("button");
      el.hidden = true;
      promoOpen = false;
      resolve(b ? b.dataset.p : null);
    };
  });
}

function goTo(node) {
  if (!node) return;
  current = node;
  refresh();
}

function maybeAutoReply(node) {
  if (!autoReply || !engineOn || !engineVisible() || reviewing || thinking) return;
  if (mode === "play" && gameInProgress() && tree.isMainline(node)) return; // the computer opponent answers anyway
  if (termOf(node)) return;
  engine.run(node.fen, { movetime: 800 }).then((res) => {
    if (res.cancelled || !res.best || current !== node) return;
    goTo(tree.play(node, uciToMove(res.best)));
  });
}

async function computerMove(node) {
  const token = ++thinkToken;
  thinking = true;
  renderStatus();
  const res = await engine.run(node.fen, { movetime: settings.computerThinkMs, skill: settings.computerLevel });
  if (token !== thinkToken) return; // a new game or take-back happened meanwhile
  thinking = false;
  if (res.cancelled || !res.best || tip() !== node || !gameInProgress()) return refresh();
  const wasHere = current === node;
  const child = tree.play(node, uciToMove(res.best));
  if (wasHere) current = child;
  refresh();
}

// ------------------------------------------------------------------ engine analysis

function scheduleEngine() {
  const t = tip();
  if (computerToMoveAt(t)) {
    if (!thinking) computerMove(t);
    return; // analysis waits until the computer has moved
  }
  if (thinking || reviewing) return;
  analyseCurrent();
}

function analyseCurrent() {
  const node = current;
  if (!engineOn || !engineVisible()) {
    engine.stop();
    return showLines(node, null);
  }
  const over = termOf(node);
  if (over) {
    engine.stop();
    return showLines(node, { over });
  }
  const hit = cache.get(node.fen);
  if (hit && hit.depth >= settings.depth && hit.lines.length >= Math.min(settings.lines, hit.legal ?? 99)) {
    return showLines(node, hit);
  }
  showLines(node, hit ?? null);
  const legal = new Chess(node.fen).moves().length;
  engine
    .run(node.fen, { depth: settings.depth, multipv: settings.lines }, (lines, depth) => {
      if (current === node) showLines(node, { lines, depth });
    })
    .then((res) => {
      if (res.cancelled || !res.lines.length) return;
      const entry = { lines: res.lines, best: res.best, depth: settings.depth, legal };
      cache.set(node.fen, entry);
      if (!reviewed) node.eval = res.lines[0];
      node.best ??= res.best;
      if (current === node) showLines(node, entry);
    });
}

function showLines(node, data) {
  const el = $("#engine-lines");
  const depthEl = $("#engine-depth");
  shownLines = [];
  if (!engineOn || !engineVisible()) {
    el.innerHTML = engineOn ? "" : `<div class="muted">Analysis is off.</div>`;
    depthEl.textContent = "";
    setEvalBar(null);
    return board.setArrows([]);
  }
  if (data?.over) {
    el.innerHTML = `<div class="muted">${data.over.text}</div>`;
    depthEl.textContent = "";
    setEvalBar(data.over.eval);
    return board.setArrows([]);
  }
  if (!data || !data.lines.length) {
    el.innerHTML = `<div class="muted">Thinking…</div>`;
    return;
  }
  shownLines = data.lines;
  depthEl.textContent = `depth ${data.depth}`;
  el.innerHTML = data.lines
    .map(
      (l, i) => `<div class="line" data-i="${i}" title="Click to play this move">
        <span class="score">${formatEval(l)}</span>
        <span class="pv">${pvToSan(node.fen, l.pv)}</span>
      </div>`,
    )
    .join("");
  setEvalBar(data.lines[0]);
  board.setArrows(
    settings.showArrows
      ? data.lines
          .filter((l) => l.pv[0])
          .map((l, i) => ({
            from: l.pv[0].slice(0, 2),
            to: l.pv[0].slice(2, 4),
            opacity: i === 0 ? 0.9 : 0.35,
            width: i === 0 ? 0.16 : 0.1,
          }))
          .reverse()
      : [],
  );
}

function setEvalBar(e) {
  const bar = $("#evalbar");
  const white = bar.querySelector(".evalbar-white");
  const label = bar.querySelector(".evalbar-label");
  const pct = e ? winPct(e) : 50;
  white.style.height = pct + "%";
  label.textContent = e ? formatEval(e).replace("+", "") : "";
  const whiteAhead = pct >= 50;
  label.style.top = whiteAhead ? "auto" : "4px";
  label.style.bottom = whiteAhead ? "4px" : "auto";
  label.style.color = whiteAhead ? "#333" : "#ddd";
  // With Black at the bottom, fill from the top instead
  bar.style.transform = board.orientation === "b" ? "rotate(180deg)" : "";
  label.style.transform = board.orientation === "b" ? "rotate(180deg)" : "";
}

// ------------------------------------------------------------------ review

async function runReview() {
  if (reviewing) return;
  reviewing = true;
  reviewed = false;
  engine.stop();
  const line = tree.mainline();
  for (const n of line) n.tag = null;
  renderPanels();
  for (const [i, node] of line.entries()) {
    $("#review-progress").textContent = `analysing move ${i} of ${line.length - 1}…`;
    const over = termOf(node);
    if (over) {
      node.eval = over.eval;
      node.best = null;
      continue;
    }
    const hit = cache.get(node.fen);
    if (hit && hit.depth >= settings.reviewDepth) {
      node.eval = hit.lines[0];
      node.best = hit.best;
    } else {
      const res = await engine.run(node.fen, { depth: settings.reviewDepth, multipv: 1 });
      if (res.cancelled) {
        reviewing = false;
        $("#review-progress").textContent = "stopped";
        return refresh();
      }
      node.eval = res.lines[0] ?? { cp: 0 };
      node.best = res.best;
      if (!hit) cache.set(node.fen, { lines: res.lines, best: res.best, depth: settings.reviewDepth, legal: 1 });
    }
    renderGraph();
  }
  classify(line);
  reviewing = false;
  reviewed = true;
  $("#review-progress").textContent = "";
  refresh();
}

function classify(line) {
  for (const node of line.slice(1)) {
    const before = winPct(node.parent.eval);
    const after = winPct(node.eval);
    const drop = Math.max(0, node.move.color === "w" ? before - after : after - before);
    node.drop = drop;
    node.tag =
      node.uci === node.parent.best ? "best" : drop >= 30 ? "blunder" : drop >= 20 ? "mistake" : drop >= 10 ? "inaccuracy" : null;
  }
}

function renderSummary() {
  const line = tree.mainline().slice(1);
  const stats = { w: [], b: [] };
  for (const n of line) stats[n.move.color].push(n);
  const acc = (nodes) => {
    if (!nodes.length) return "–";
    const v = nodes.map((n) => Math.min(100, Math.max(0, 103.1668 * Math.exp(-0.04354 * (n.drop ?? 0)) - 3.1669)));
    return (v.reduce((a, b) => a + b, 0) / v.length).toFixed(0) + "%";
  };
  const count = (nodes, tag) => nodes.filter((n) => n.tag === tag).length;
  const rows = [
    ["Accuracy", acc(stats.w), acc(stats.b)],
    [`<span class="tag-best">Best moves</span>`, count(stats.w, "best"), count(stats.b, "best")],
    [`<span class="tag-inaccuracy">Inaccuracies ?!</span>`, count(stats.w, "inaccuracy"), count(stats.b, "inaccuracy")],
    [`<span class="tag-mistake">Mistakes ?</span>`, count(stats.w, "mistake"), count(stats.b, "mistake")],
    [`<span class="tag-blunder">Blunders ??</span>`, count(stats.w, "blunder"), count(stats.b, "blunder")],
  ];
  $("#review-summary").innerHTML =
    `<span></span><span class="h">White</span><span class="h">Black</span>` +
    rows.map((r) => r.map((c) => `<span>${c}</span>`).join("")).join("");
}

function renderGraph() {
  const svg = $("#graph");
  const line = tree.mainline();
  const n = line.length;
  if (n < 2) return (svg.innerHTML = "");
  const x = (i) => (i / (n - 1)) * 100;
  const y = (node) => 30 - ((node.eval ? winPct(node.eval) : 50) / 100) * 30;
  const pts = line.map((node, i) => `${x(i)},${y(node)}`).join(" ");
  const ci = line.indexOf(current);
  const dots = line
    .map((node, i) =>
      node.tag === "blunder" || node.tag === "mistake"
        ? `<circle cx="${x(i)}" cy="${y(node)}" r="1.1" fill="${node.tag === "blunder" ? "#e5534b" : "#e88a2a"}" vector-effect="non-scaling-stroke"/>`
        : "",
    )
    .join("");
  svg.innerHTML = `
    <polygon points="0,30 ${pts} 100,30" fill="rgba(240,240,240,.85)"/>
    <line x1="0" y1="15" x2="100" y2="15" stroke="rgba(128,128,128,.6)" stroke-width=".3" vector-effect="non-scaling-stroke"/>
    ${ci >= 0 ? `<line x1="${x(ci)}" y1="0" x2="${x(ci)}" y2="30" stroke="var(--accent)" stroke-width="2" vector-effect="non-scaling-stroke"/>` : ""}
    ${dots}`;
}

function renderVerdict() {
  const el = $("#move-verdict");
  const n = current;
  if (!reviewed || !n.move || !tree.isMainline(n) || !n.parent.best) return (el.innerHTML = "");
  const words = { best: "the best move", inaccuracy: "an inaccuracy", mistake: "a mistake", blunder: "a blunder" };
  const bestSan = pvToSan(n.parent.fen, [n.parent.best], 1).replace(/<\/?b>/g, "").replace(/^\S+\s/, "");
  if (n.tag === "best") return (el.innerHTML = `<span class="tag-best">${n.move.san} is ${words.best}.</span>`);
  const what = n.tag ? `<span class="tag-${n.tag}">${n.move.san} is ${words[n.tag]}.</span>` : `${n.move.san} is fine.`;
  el.innerHTML = `${what} Best was <b>${bestSan}</b>. <button class="btn small" id="btn-try-best">Try it</button>`;
  $("#btn-try-best").onclick = () => goTo(tree.play(n.parent, uciToMove(n.parent.best)));
}

// ------------------------------------------------------------------ rendering

function refresh() {
  const chess = new Chess(current.fen);
  board.setPosition(current.fen, {
    lastMove: current.move ? { from: current.move.from, to: current.move.to } : null,
    check: chess.inCheck() ? kingSquare(chess, chess.turn()) : null,
  });
  board.setArrows([]);
  renderStatus();
  renderMoves();
  renderPanels();
  scheduleEngine();
}

function renderStatus() {
  const el = $("#status");
  const t = turn(current.fen);
  if (mode === "play") {
    if (resigned) return (el.textContent = `You resigned — ${colorName(resigned === "w" ? "b" : "w")} wins. Review the game below.`);
    const over = termOf(tip());
    if (over) {
      const youWon = over.eval.winner === playerColor;
      const end = over.eval.winner ? (youWon ? "You win! " : "The computer wins. ") : "";
      return (el.textContent = `${end}${over.text}.`);
    }
    if (thinking && current === tip()) return (el.textContent = "Computer is thinking…");
    if (current !== tip()) return (el.textContent = "Looking at an earlier position — press End (⏭) to return to the game.");
    return (el.textContent = `Your move (${colorName(t)})`);
  }
  const over = termOf(current);
  el.textContent = over ? over.text : `${colorName(t)} to move`;
}

function renderMoves() {
  const el = $("#moves");
  const nag = { inaccuracy: "?!", mistake: "?", blunder: "??" };
  const mv = (node, force) => {
    const [, t, , , , full] = node.parent.fen.split(" ");
    const num = t === "w" ? `<span class="num">${full}.</span>` : force ? `<span class="num">${full}…</span>` : "";
    const cls = ["mv", node === current ? "current" : "", node.tag ? `tag-${node.tag}` : ""].join(" ");
    const mark = nag[node.tag] ? `<span class="nag">${nag[node.tag]}</span>` : "";
    return `${num}<span class="${cls}" data-id="${node.id}">${node.move.san}${mark}</span> `;
  };
  const walk = (parent, force) => {
    let html = "";
    let cur = parent;
    while (cur.children.length) {
      const [main, ...vars] = cur.children;
      html += mv(main, force);
      force = false;
      for (const v of vars) {
        html += `<span class="variation">${mv(v, true)}${walk(v, false)}</span>`;
        force = true;
      }
      cur = main;
    }
    return html;
  };
  el.innerHTML = walk(tree.root, true) || `<span class="muted">No moves yet — make a move on the board.</span>`;
  el.querySelector(".current")?.scrollIntoView({ block: "nearest" });
}

function findNode(id, from = tree.root) {
  if (from.id === id) return from;
  for (const c of from.children) {
    const f = findNode(id, c);
    if (f) return f;
  }
  return null;
}

function renderPanels() {
  const inProgress = gameInProgress();
  const visible = engineVisible();
  const hasMoves = tree.root.children.length > 0;
  $("#play-bar").hidden = !inProgress;
  $("#engine-hidden").hidden = visible;
  $("#engine-lines").hidden = !visible;
  $("#btn-best").disabled = !visible || !engineOn || thinking || reviewing || !!termOf(current) || computerToMoveAt(current);
  $("#btn-reply").disabled = !visible;
  $("#reply-state").textContent = autoReply ? "on" : "off";
  $("#btn-review").hidden = !hasMoves || inProgress || reviewing;
  $("#btn-review").textContent = reviewed ? "Review again" : "Review this game";
  $("#review-box").hidden = !(reviewing || reviewed);
  $("#variation-tools").hidden = tree.isMainline(current);
  $("#nav-back").disabled = $("#nav-start").disabled = !current.parent;
  $("#nav-fwd").disabled = $("#nav-end").disabled = !current.children.length;
  if (reviewing || reviewed) renderGraph();
  if (reviewed) renderSummary();
  renderVerdict();
}

// ------------------------------------------------------------------ games

function newGame({ newMode, color, fen }) {
  thinkToken++;
  thinking = false;
  engine.stop();
  mode = newMode;
  playerColor = color;
  resigned = null;
  reviewed = false;
  reviewing = false;
  tree.reset(fen);
  if (mode === "play") {
    tree.headers =
      color === "w"
        ? { White: "You", Black: `Computer (level ${settings.computerLevel})` }
        : { White: `Computer (level ${settings.computerLevel})`, Black: "You" };
  }
  current = tree.root;
  board.setOrientation(mode === "play" ? color : "w");
  refresh();
}

function takeBack() {
  if (!gameInProgress()) return;
  thinkToken++;
  thinking = false;
  engine.stop();
  let t = tip();
  // remove moves until it's your turn again, taking back at least one of yours
  do {
    if (!t.parent) break;
    t = tree.remove(t);
  } while (turn(t.fen) !== playerColor);
  current = t;
  refresh();
}

function resign() {
  if (!gameInProgress()) return;
  thinkToken++;
  thinking = false;
  engine.stop();
  resigned = playerColor;
  tree.headers.Result = playerColor === "w" ? "0-1" : "1-0";
  refresh();
}

function pgnResult() {
  if (resigned) return resigned === "w" ? "0-1" : "1-0";
  return termOf(tip())?.result ?? "*";
}

// ------------------------------------------------------------------ dialogs

function setupNewDialog() {
  const dlg = $("#dlg-new");
  const form = dlg.querySelector("form");
  const level = form.elements.level;
  const syncPlayOpts = () => ($("#new-play-opts").disabled = form.elements.mode.value !== "play");
  level.oninput = () => ($("#new-level-out").textContent = level.value);
  form.addEventListener("change", syncPlayOpts);
  $("#btn-new").onclick = () => {
    level.value = settings.computerLevel;
    $("#new-level-out").textContent = level.value;
    form.elements.help.checked = settings.helpDuringPlay;
    form.elements.fen.value = "";
    syncPlayOpts();
    dlg.showModal();
  };
  dlg.addEventListener("close", () => {
    if (dlg.returnValue !== "ok") return;
    const f = form.elements;
    const fen = f.fen.value.trim();
    if (fen && !validateFen(fen).ok) return alert("That FEN isn't a valid position: " + validateFen(fen).error);
    settings.computerLevel = Number(f.level.value);
    settings.helpDuringPlay = f.help.checked;
    saveSettings();
    let color = f.color.value;
    if (color === "random") color = Math.random() < 0.5 ? "w" : "b";
    newGame({ newMode: f.mode.value, color, fen: fen || undefined });
  });
}

function setupImportDialog() {
  const dlg = $("#dlg-import");
  const form = dlg.querySelector("form");
  $("#btn-import").onclick = () => {
    form.elements.text.value = "";
    $("#import-error").textContent = "";
    dlg.showModal();
  };
  form.addEventListener("submit", (e) => {
    if (e.submitter?.value !== "ok") return;
    const text = form.elements.text.value.trim();
    if (!text) return;
    try {
      thinkToken++;
      thinking = false;
      engine.stop();
      if (validateFen(text).ok) tree.reset(text);
      else tree.loadPgn(text);
    } catch (err) {
      e.preventDefault();
      $("#import-error").textContent = "Couldn't read that. Check it's a complete PGN or FEN. (" + err.message + ")";
      return;
    }
    mode = "analysis";
    resigned = null;
    reviewed = false;
    reviewing = false;
    board.setOrientation("w");
    current = tip();
    refresh();
  });
}

function setupExportDialog() {
  const dlg = $("#dlg-export");
  $("#btn-export").onclick = () => {
    tree.headers.Result = pgnResult();
    $("#export-pgn").value = tree.toPgn();
    $("#export-fen").value = current.fen;
    dlg.showModal();
  };
  $("#btn-copy-pgn").onclick = async () => {
    await navigator.clipboard.writeText($("#export-pgn").value);
    $("#btn-copy-pgn").textContent = "Copied ✓";
    setTimeout(() => ($("#btn-copy-pgn").textContent = "Copy PGN"), 1500);
  };
  $("#btn-download-pgn").onclick = () => {
    const blob = new Blob([$("#export-pgn").value], { type: "application/x-chess-pgn" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `game-${new Date().toISOString().slice(0, 10)}.pgn`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
}

/** Turns any CSS colour into { hex, alpha } so it fits an <input type="color">. */
function splitColor(css) {
  const ctx = document.createElement("canvas").getContext("2d");
  ctx.fillStyle = css;
  const v = ctx.fillStyle; // "#rrggbb" or "rgba(r, g, b, a)"
  if (v.startsWith("#")) return { hex: v, alpha: 1 };
  const [r, g, b, a] = v.match(/[\d.]+/g).map(Number);
  return { hex: "#" + [r, g, b].map((n) => n.toString(16).padStart(2, "0")).join(""), alpha: a ?? 1 };
}

function setupSettingsDialog() {
  const dlg = $("#dlg-settings");
  const form = $("#settings-form");
  const select = $("#theme-select");
  select.innerHTML = Object.entries(THEMES)
    .map(([key, t]) => `<option value="${key}">${t.name}</option>`)
    .join("");

  const buildPickers = () => {
    const colors = themeColors();
    $("#color-pickers").innerHTML = Object.entries(COLOR_LABELS)
      .map(([key, label]) => `<span>${label}</span><input type="color" data-color="${key}" value="${splitColor(colors[key]).hex}">`)
      .join("");
  };

  const fill = () => {
    for (const el of form.elements) {
      if (!el.name || !(el.name in settings)) continue;
      if (el.type === "checkbox") el.checked = settings[el.name];
      else el.value = settings[el.name];
    }
    form.querySelectorAll("[data-out]").forEach((o) => (o.textContent = settings[o.dataset.out]));
    buildPickers();
  };

  $("#btn-settings").onclick = () => {
    fill();
    dlg.showModal();
  };

  form.addEventListener("input", (e) => {
    const el = e.target;
    if (el.dataset.color) {
      const { alpha } = splitColor(themeColors()[el.dataset.color]);
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(el.value.slice(i, i + 2), 16));
      settings.custom[el.dataset.color] = alpha < 1 ? `rgba(${r}, ${g}, ${b}, ${alpha})` : el.value;
    } else if (el.name in settings) {
      settings[el.name] = el.type === "checkbox" ? el.checked : el.type === "range" ? Number(el.value) : el.value;
      if (el.name === "theme") {
        settings.custom = {};
        buildPickers();
      }
      form.querySelectorAll(`[data-out="${el.name}"]`).forEach((o) => (o.textContent = settings[el.name]));
    }
    saveSettings();
    applyLook();
  });

  // Engine-related settings take effect once the slider is released
  form.addEventListener("change", (e) => {
    if (["depth", "lines", "helpDuringPlay", "showArrows"].includes(e.target.name)) refresh();
  });

  $("#btn-reset-settings").onclick = () => {
    settings = { ...DEFAULTS, custom: {} };
    saveSettings();
    applyLook();
    fill();
    refresh();
  };
}

// ------------------------------------------------------------------ events

function setupEvents() {
  $("#nav-start").onclick = () => goTo(tree.root);
  $("#nav-back").onclick = () => goTo(current.parent);
  $("#nav-fwd").onclick = () => goTo(current.children[0]);
  $("#nav-end").onclick = () => {
    let n = current;
    while (n.children.length) n = n.children[0];
    goTo(n);
  };
  $("#btn-flip").onclick = () => {
    board.flip();
    refresh();
  };
  $("#btn-takeback").onclick = takeBack;
  $("#btn-resign").onclick = () => confirm("Resign this game?") && resign();
  $("#btn-review").onclick = runReview;
  $("#btn-promote").onclick = () => {
    tree.promote(current);
    refresh();
  };
  $("#btn-delete").onclick = () => goTo(tree.remove(current));
  $("#engine-toggle").onchange = (e) => {
    engineOn = e.target.checked;
    refresh();
  };
  $("#btn-reply").onclick = () => {
    autoReply = !autoReply;
    renderPanels();
  };
  $("#btn-best").onclick = () => {
    const best = cache.get(current.fen)?.best ?? shownLines[0]?.pv[0];
    if (best) {
      const node = tree.play(current, uciToMove(best));
      goTo(node);
    }
  };

  $("#moves").addEventListener("click", (e) => {
    const id = e.target.closest(".mv")?.dataset.id;
    if (id) goTo(findNode(Number(id)));
  });

  $("#engine-lines").addEventListener("click", (e) => {
    const line = shownLines[e.target.closest(".line")?.dataset.i];
    if (line?.pv[0]) goTo(tree.play(current, uciToMove(line.pv[0])));
  });

  $("#graph").addEventListener("click", (e) => {
    const line = tree.mainline();
    const rect = e.currentTarget.getBoundingClientRect();
    const i = Math.round(((e.clientX - rect.left) / rect.width) * (line.length - 1));
    goTo(line[Math.max(0, Math.min(line.length - 1, i))]);
  });

  document.addEventListener("keydown", (e) => {
    if (document.querySelector("dialog[open]") || e.target.matches("input, textarea, select")) return;
    const keys = {
      ArrowLeft: () => goTo(current.parent),
      ArrowRight: () => goTo(current.children[0]),
      Home: () => goTo(tree.root),
      End: () => $("#nav-end").click(),
      f: () => $("#btn-flip").click(),
    };
    if (keys[e.key]) {
      e.preventDefault();
      keys[e.key]();
    }
  });
}

// ------------------------------------------------------------------ start

applyLook();
setupNewDialog();
setupImportDialog();
setupExportDialog();
setupSettingsDialog();
setupEvents();
refresh();
