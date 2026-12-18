// "Play & analyse": play the computer or move freely, try other moves,
// review a game, practise your mistakes.

import { papiCard, explainLine, compare, lineAfter, titleChip, myTitle, papiWhy } from "./papi.js";
import { narrate, hush, cardWords } from "./narrate.js";
import { Chess, validateFen } from "../vendor/chess.js";
import { GameTree } from "./tree.js";
import { saveGame, getGame, updateProgress } from "./library.js";
import { moveRecords, gameSummary, gameTakeaways, classifyLine, PHASES, PHASE_NAME, encodeEvals, applyEvals, turningPoints, errorReason } from "./report.js";
import { gradeMove, GRADES, BAD, gradeMark, gradeIcon } from "./judge.js";
import { BOTS } from "../config.js";
import { botMove, recordBotResult } from "./bots.js";
import { addMistakes } from "./bank.js";
import { rivalBot, rivalMove, recordRivalResult, rivalReviewed } from "./rival.js";
import { play, playMove } from "./sound.js";
import { botFace } from "./faces.js";
import { courseFor } from "./courses-data.js";
import { leftRepertoire } from "./courses.js";
import {
  $, colorName, turnOf, uciToMove, moveToUci, checkSquare, winPct, evalScore, formatEval, pvToSan, uciToSan,
  resolveMove, isPromoOpen, legalDests, loadOpenings, openingAt, toast, download, escapeHtml, ask, tell,
} from "./util.js";

export function createAnalysis(ctx) {
  const { board, engine } = ctx;
  const settings = () => ctx.settings;

  const tree = new GameTree();
  let current = tree.root;
  let mode = "analysis"; // "play" or "analysis"
  let playerColor = "w";
  let level = 6;
  let resigned = null;
  let flagged = null; // colour that ran out of time
  let engineOn = true;
  let autoReply = false;
  let thinking = false;
  let thinkToken = 0;
  let reviewing = false;
  let reviewed = false;
  let shownLines = [];
  let hintsUsed = 0;
  let gameId = null;
  let bot = null; // the bot you're playing (from config BOTS), or null for the plain level slider
  let reportColor = null; // whose play the game report is about (you, in games vs the computer)
  let savedOnEnd = false;
  let drill = null; // guided review state
  let trial = null; // "try it out" from the guided review: { resume, node, side, start, which, replies, last, pending, grade }
  const partial = new Map(); // fen → the engine's latest line while a search is still running
  let gameClocks = null; // seconds left after each move, for imported games that had a clock
  let reviewFor = null; // which side the report and guided review look at; null = yours (or White on a free board)
  const ERR_TAGS = ["blunder", "miss", "mistake", "inaccuracy"];
  let active = false;
  let premove = null; // { from, to } your move queued while the computer thinks
  const cache = new Map(); // fen → { lines, best, depth, legal }

  // clock
  let clock = null; // { w, b, inc, running: colour|null, last }
  let clockTimer = null;

  loadOpenings().then(() => active && renderOpening());

  // ---------------------------------------------------------------- state helpers

  function tip() {
    const line = tree.mainline();
    return line[line.length - 1];
  }

  function termOf(node) {
    if (node.term !== undefined) return node.term;
    const path = [];
    for (let n = node; n.parent; n = n.parent) path.unshift(n.uci);
    const c = new Chess(tree.root.fen);
    for (const u of path) c.move(uciToMove(u));
    let term = null;
    if (c.isCheckmate()) {
      const winner = c.turn() === "w" ? "b" : "w";
      term = { text: `Checkmate — ${colorName(winner)} wins`, eval: { mate: 0, winner }, result: winner === "w" ? "1-0" : "0-1", winner };
    } else if (c.isStalemate()) term = { text: "Draw by stalemate", eval: { cp: 0 }, result: "1/2-1/2" };
    else if (c.isInsufficientMaterial()) term = { text: "Draw — not enough pieces to checkmate", eval: { cp: 0 }, result: "1/2-1/2" };
    else if (c.isThreefoldRepetition()) term = { text: "Draw by repetition", eval: { cp: 0 }, result: "1/2-1/2" };
    else if (c.isDrawByFiftyMoves()) term = { text: "Draw by the 50-move rule", eval: { cp: 0 }, result: "1/2-1/2" };
    node.term = term;
    return term;
  }

  const gameInProgress = () => mode === "play" && !resigned && !flagged && !termOf(tip());
  const computerToMoveAt = (node) => gameInProgress() && node === tip() && turnOf(node.fen) !== playerColor;
  const engineVisible = () => !(gameInProgress() && !settings().helpDuringPlay);

  function pgnResult() {
    if (resigned) return resigned === "w" ? "0-1" : "1-0";
    if (flagged) return flagged === "w" ? "0-1" : "1-0";
    return termOf(tip())?.result ?? "*";
  }

  // ---------------------------------------------------------------- board hooks

  function dests(square) {
    if (isPromoOpen()) return [];
    if (drill) return drill.locked ? [] : legalDests(drill.fen, square);
    if (computerToMoveAt(current)) return canPremove() ? premoveDests(square) : [];
    return legalDests(current.fen, square);
  }

  const canPremove = () => settings().premoves && mode === "play" && current === tip() && gameInProgress();

  /** Squares your piece could go to once it's your turn (as if it were your move now). */
  function premoveDests(square) {
    const parts = current.fen.split(" ");
    if (parts[1] === playerColor) return [];
    parts[1] = playerColor;
    parts[3] = "-";
    try {
      const c = new Chess(parts.join(" "), { skipValidation: true });
      if (c.get(square)?.color !== playerColor) return [];
      return c.moves({ square, verbose: true }).map((m) => m.to);
    } catch {
      return [];
    }
  }

  function setPremove(pm) {
    premove = pm;
    board.setPremove(pm);
  }

  /** Called after the computer moves: plays your queued move if it's still legal. */
  function playPremove() {
    const pm = premove;
    setPremove(null);
    if (!pm || !gameInProgress() || current !== tip() || turnOf(current.fen) !== playerColor) return false;
    const c = new Chess(current.fen);
    const options = c.moves({ square: pm.from, verbose: true }).filter((m) => m.to === pm.to);
    if (!options.length) {
      toast("Premove cancelled — it isn't legal any more");
      return false;
    }
    const node = tree.play(current, { from: pm.from, to: pm.to, promotion: options[0].promotion ? "q" : undefined });
    if (!node) return false;
    clockMoved(node.move.color);
    goTo(node, true);
    return true;
  }

  async function onMove(from, to) {
    if (drill) return drillMove(from, to);
    if (computerToMoveAt(current)) {
      if (canPremove()) setPremove({ from, to });
      return;
    }
    const move = await resolveMove(current.fen, from, to);
    if (!move) return refresh();
    const wasTip = current === tip();
    const node = tree.play(current, move);
    if (!node) return;
    if (mode === "play" && wasTip && tree.isMainline(node)) clockMoved(node.move.color);
    if (trial) {
      if (node.move.color === trial.side) {
        trial.last = null;
        trial.grade = node;
      }
      trial.pending = node;
      return goTo(node, true);
    }
    goTo(node, true);
    maybeAutoReply(node);
  }

  function goTo(node, animate = false) {
    if (!node) return;
    current = node;
    refresh(animate);
  }

  function maybeAutoReply(node) {
    if (trial || !autoReply || !engineOn || !engineVisible() || reviewing || thinking) return;
    if (mode === "play" && gameInProgress() && tree.isMainline(node)) return;
    if (termOf(node)) return;
    engine.run(node.fen, { movetime: 800 }).then((res) => {
      if (res.cancelled || !res.best || current !== node || !active) return;
      goTo(tree.play(node, uciToMove(res.best)), true);
    });
  }

  async function computerMove(node) {
    const token = ++thinkToken;
    thinking = true;
    renderStatus();
    const res = bot ? await (bot.rival ? rivalMove(engine, node.fen, bot) : botMove(engine, node.fen, bot)) : await engine.run(node.fen, { movetime: settings().computerThinkMs, skill: level });
    if (token !== thinkToken) return;
    thinking = false;
    if (res.cancelled || !res.best || tip() !== node || !gameInProgress()) return active && refresh();
    const wasHere = current === node;
    const child = tree.play(node, uciToMove(res.best));
    clockMoved(child.move.color);
    if (wasHere) current = child;
    refresh(wasHere);
    if (premove) setTimeout(() => active && playPremove(), wasHere && settings().animate ? 200 : 0);
  }

  // ---------------------------------------------------------------- clock

  function startClock(tc) {
    stopClock();
    clock = null;
    if (!tc || tc === "none") return renderClocks();
    const [min, inc] = tc.split("+").map(Number);
    clock = { w: min * 60000, b: min * 60000, inc: inc * 1000, running: null, last: 0 };
    renderClocks();
  }

  function clockMoved(color) {
    if (!clock || !gameInProgress()) return;
    tickClock();
    clock[color] += clock.inc;
    clock.running = color === "w" ? "b" : "w";
    clock.last = performance.now();
    clearInterval(clockTimer);
    clockTimer = setInterval(tickClock, 100);
    if (!gameInProgress()) stopClock();
  }

  function tickClock() {
    if (!clock?.running) return;
    const now = performance.now();
    clock[clock.running] -= now - clock.last;
    clock.last = now;
    if (clock[clock.running] <= 0) {
      clock[clock.running] = 0;
      flagged = clock.running;
      stopClock();
      thinkToken++;
      thinking = false;
      engine.stop();
      return refresh();
    }
    renderClocks();
  }

  function stopClock() {
    clearInterval(clockTimer);
    clockTimer = null;
    if (clock) clock.running = null;
  }

  function renderClocks() {
    const top = $("#clock-top");
    const bottom = $("#clock-bottom");
    const show = active && !!clock && mode === "play";
    top.hidden = bottom.hidden = !show;
    if (!show) return;
    const fmt = (ms) => {
      const s = Math.ceil(ms / 1000);
      return ms < 10000 ? (ms / 1000).toFixed(1) : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
    };
    const bottomColor = board.orientation;
    const topColor = bottomColor === "w" ? "b" : "w";
    for (const [el, c] of [[top, topColor], [bottom, bottomColor]]) {
      el.innerHTML = `${c === playerColor ? `${titleChip(myTitle())} You` : "Computer"} · ${fmt(clock[c])}`;
      el.classList.toggle("running", clock.running === c);
      el.classList.toggle("low", clock[c] < 20000);
    }
  }

  // ---------------------------------------------------------------- engine

  function scheduleEngine() {
    if (!active || drill) return;
    const t = tip();
    if (computerToMoveAt(t)) {
      if (!thinking) computerMove(t);
      return;
    }
    if (thinking || reviewing) return;
    if (trial && trial.replies && trial.pending === current && turnOf(current.fen) !== trial.side && !termOf(current)) return trialReply(current);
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
    if (hit && hit.depth >= settings().depth && hit.lines.length >= Math.min(settings().lines, hit.legal ?? 99)) {
      return showLines(node, hit);
    }
    showLines(node, hit ?? null);
    const legal = new Chess(node.fen).moves().length;
    engine
      .run(node.fen, { depth: settings().depth, multipv: settings().lines }, (lines, depth) => {
        if (lines[0]) partial.set(node.fen, lines[0]);
        if (current === node && active && !drill) showLines(node, { lines, depth });
      })
      .then((res) => {
        if (res.cancelled || !res.lines.length) return;
        if (trial?.grade === node) {
          gradeTrial(node, res.lines[0]);
          renderTrial();
        }
        const entry = { lines: res.lines, best: res.best, depth: settings().depth, legal };
        cache.set(node.fen, entry);
        if (!reviewed) node.eval = res.lines[0];
        node.best ??= res.best;
        if (current === node && active && !drill) showLines(node, entry);
      });
  }

  let papiFen = null; // the position GM Papi is talking about
  function showLines(node, data) {
    const el = $("#engine-lines");
    if (papiFen && node.fen !== papiFen) {
      papiFen = null;
      $("#papi-box").innerHTML = "";
    }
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
          <button class="btn tiny why-line" data-i="${i}" title="${i ? `GM Papi: why the top move is better than this one` : `GM Papi: what this move does`}">Why?</button>
          <button class="btn tiny add-line" data-i="${i}" title="Add the whole line to your moves">+ line</button>
        </div>`,
      )
      .join("");
    setEvalBar(data.lines[0]);
    board.setArrows(
      settings().showArrows
        ? data.lines
            .filter((l) => l.pv[0])
            .map((l, i) => ({ from: l.pv[0].slice(0, 2), to: l.pv[0].slice(2, 4), opacity: i === 0 ? 0.9 : 0.35, width: i === 0 ? 0.16 : 0.1 }))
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
    bar.classList.toggle("idle", !e); // engine hidden or off: greyed out rather than a misleading 50/50
    bar.title = e ? "Who's better: White fills from the bottom" : "Evaluation hidden (engine off, or hidden while you play)";
    label.textContent = !e ? "" : e.mate === 0 ? (e.winner === "w" ? "1-0" : "0-1") : formatEval(e).replace("+", "");
    const whiteAhead = pct >= 50;
    label.style.top = whiteAhead ? "auto" : "4px";
    label.style.bottom = whiteAhead ? "4px" : "auto";
    label.style.color = whiteAhead ? "#333" : "#ddd";
    bar.style.transform = board.orientation === "b" ? "rotate(180deg)" : "";
    label.style.transform = board.orientation === "b" ? "rotate(180deg)" : "";
  }

  async function hint() {
    if (!gameInProgress() || current !== tip() || turnOf(current.fen) !== playerColor || thinking) return;
    const node = current;
    let best = cache.get(node.fen)?.best;
    if (!best) {
      $("#btn-hint").disabled = true;
      const res = await engine.run(node.fen, { movetime: 1200 });
      $("#btn-hint").disabled = false;
      if (res.cancelled || current !== node) return;
      best = res.best;
    }
    if (!best) return;
    hintsUsed++;
    board.setArrows([{ from: best.slice(0, 2), to: best.slice(2, 4), opacity: 0.9 }]);
    toast(`Hint used (${hintsUsed} this game)`);
    setTimeout(() => current === node && !engineVisible() && board.setArrows([]), 3000);
  }

  // ---------------------------------------------------------------- review

  async function runReview() {
    if (reviewing) return;
    reviewing = true;
    reviewed = false;
    drill = null;
    trial = null;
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
      if (hit && hit.depth >= settings().reviewDepth) {
        node.eval = hit.lines[0];
        node.best = hit.best;
      } else {
        const res = await engine.run(node.fen, { depth: settings().reviewDepth, multipv: 1 });
        if (res.cancelled || !active) {
          reviewing = false;
          $("#review-progress").textContent = "stopped";
          return active && refresh();
        }
        node.eval = res.lines[0] ?? { cp: 0 };
        node.best = res.best;
        if (!hit) cache.set(node.fen, { lines: res.lines, best: res.best, depth: settings().reviewDepth, legal: 1 });
      }
      renderGraph();
    }
    classify(line);
    reviewing = false;
    reviewed = true;
    $("#review-progress").textContent = "";
    persistGame(true);
    bankMistakes();
    if (mode === "play" && bot?.rival && reportColor && gameId) {
      const summary = gameSummary(moveRecords(tree.mainline(), gameClocks), reportColor);
      rivalReviewed(gameId, summary);
    }
    play("end");
    refresh();
  }

  function classify(line) {
    classifyLine(line, (fen) => !!openingAt(fen));
  }

  function accuracy(color) {
    const nodes = tree.mainline().slice(1).filter((n) => n.move.color === color);
    if (!nodes.length) return null;
    const v = nodes.map((n) => Math.min(100, Math.max(0, 103.1668 * Math.exp(-0.04354 * (n.drop ?? 0)) - 3.1669)));
    return Math.round(v.reduce((a, b) => a + b, 0) / v.length);
  }

  function renderSummary() {
    const line = tree.mainline().slice(1);
    const by = { w: line.filter((n) => n.move.color === "w"), b: line.filter((n) => n.move.color === "b") };
    const count = (nodes, tag) => nodes.filter((n) => n.tag === tag).length;
    const acc = (c) => (accuracy(c) == null ? "–" : accuracy(c) + "%");
    const rows = [
      ["Accuracy", acc("w"), acc("b")],
      [`<span class="tag-best">Best moves</span>`, count(by.w, "best"), count(by.b, "best")],
      [`<span class="tag-inaccuracy">Inaccuracies ?!</span>`, count(by.w, "inaccuracy"), count(by.b, "inaccuracy")],
      [`<span class="tag-mistake">Mistakes ?</span>`, count(by.w, "mistake"), count(by.b, "mistake")],
      [`<span class="tag-miss">Misses</span>`, count(by.w, "miss"), count(by.b, "miss")],
      [`<span class="tag-blunder">Blunders ??</span>`, count(by.w, "blunder"), count(by.b, "blunder")],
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
        node.tag === "blunder" || node.tag === "mistake" || node.tag === "miss"
          ? `<circle cx="${x(i)}" cy="${y(node)}" r="1.1" fill="${GRADES[node.tag].color}"/>`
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
    if (drill || !reviewed || !n.move || !tree.isMainline(n) || !n.parent.best) return (el.innerHTML = "");
    const words = {
      brilliant: "brilliant", great: "a great move", best: "the best move", excellent: "excellent", good: "good",
      book: "a book move", inaccuracy: "an inaccuracy", mistake: "a mistake", blunder: "a blunder",
      miss: "a miss: your opponent's last move gave you a chance, and this let it go",
    };
    const bestSan = uciToSan(n.parent.fen, n.parent.best);
    const g = GRADES[n.tag];
    if (g?.good && (n.tag !== "excellent" && n.tag !== "good" || n.uci === n.parent.best))
      return (el.innerHTML = `<span class="grade" style="--c:${g.color}"><i>${gradeMark(n.tag)}</i>${n.move.san} is ${words[n.tag]}.</span>`);
    const what = g ? `<span class="grade" style="--c:${g.color}"><i>${gradeMark(n.tag)}</i>${n.move.san} is ${words[n.tag]}.</span>` : `${n.move.san} is fine.`;
    el.innerHTML = `${what} Best was <b>${bestSan}</b>. <button class="btn small" id="btn-try-best">Try it</button>`;
    $("#btn-try-best").onclick = () => goTo(tree.play(n.parent, uciToMove(n.parent.best)), true);
  }

  // ---------------------------------------------------------------- practise my mistakes

  /** Your mistakes from a reviewed game go to Learn → Mistakes, to come back until fixed. */
  function bankMistakes() {
    if (!reportColor) return;
    const list = tree
      .mainline()
      .slice(1)
      .filter((n) => (n.tag === "mistake" || n.tag === "blunder" || n.tag === "miss") && n.parent.best && n.move.color === reportColor)
      .map((n) => ({ fen: n.parent.fen, best: n.parent.best, played: n.uci, san: n.move.san, tag: n.tag, source: "game", gameId, date: tree.headers.Date }));
    const added = addMistakes(list);
    if (added) setTimeout(() => toast(`${added} mistake${added === 1 ? "" : "s"} added to Learn → Mistakes. They'll come back until you fix them.`, 4000), 1200);
  }

  /** Whose moves the report and guided review look at: the side picked, else yours, else White. */
  function reviewSide() {
    return reviewFor ?? reportColor ?? (mode === "play" ? playerColor : "w");
  }

  /** "You" when the side is yours, otherwise "White" / "Black". */
  const isYou = (c) => !!reportColor && c === reportColor;
  const who = (c) => (isYou(c) ? "You" : colorName(c));
  const whose = (c) => (isYou(c) ? "your" : `${colorName(c)}'s`);

  function setReviewSide(c) {
    if (drill) stopDrill();
    reviewFor = c;
    board.setOrientation(c);
    refresh();
  }

  /** In the report: where your game left your repertoire (Learn → Openings → My repertoire). */
  function repNote(line, side, you) {
    if (!you) return "";
    const r = leftRepertoire(line.slice(1).map((n) => n.move.san), side);
    if (!r) return "";
    const name = `<b>${escapeHtml(r.course.name)}</b>`;
    const btn = `<button class="btn small" data-course="${r.course.id}">Practise it</button>`;
    const text =
      r.by === "you"
        ? `You left your ${name} at <b>${r.label} ${escapeHtml(r.played)}</b>. Your repertoire plays ${r.expected.map((s) => `<b>${escapeHtml(s)}</b>`).join(" or ")}.`
        : r.by === "them"
          ? `Your opponent left your ${name} at <b>${r.label} ${escapeHtml(r.played)}</b>, a move the course doesn't cover. From there you were on your own.`
          : `You followed your ${name} to the end of its line, up to ${r.label}`;
    return `<div class="rep-note${r.by === "you" ? " off" : ""}"><span>${text}${r.by ? "" : "."}</span>${r.by === "you" ? btn : ""}</div>`;
  }

  /** Engine score for the side that moved (mate counts as 10000), before and after the move. */
  function scoreSwing(n) {
    const s = (e) => evalScore(e) * (n.move.color === "w" ? 1 : -1);
    return [s(n.parent.eval), s(n.eval)];
  }

  /**
   * Every move of the side under review that could have been better, in game order: each
   * graded inaccuracy, mistake, miss or blunder, plus moves that lost a pawn or more (100
   * centipawns) even when the grade didn't change. Grades follow winning chances, so once a
   * game is won or lost a dropped rook or walking into mate barely moves them.
   */
  function mistakeNodes() {
    const side = reviewSide();
    const improvable = (n) => {
      if (ERR_TAGS.includes(n.tag)) return true;
      if (!n.eval || !n.parent.eval) return false;
      const [before, after] = scoreSwing(n);
      if (before >= 10000 && after < 10000) return true; // let a forced mate go
      return before - after >= 100 && after < 500; // still far ahead after it: not worth a stop
    };
    return tree
      .mainline()
      .slice(1)
      .filter((n) => n.move.color === side && n.parent.best && n.parent.best !== n.uci && improvable(n));
  }

  function moveLabel(n) {
    const [, t, , , , full] = n.parent.fen.split(" ");
    return `${full}${t === "w" ? "." : "…"} ${n.move.san}`;
  }

  /** Winning chances (0–100) for the side that moved into `node`, before and after. */
  function chanceSwing(n) {
    const c = n.move.color;
    const pct = (x) => Math.round(c === "w" ? winPct(x.eval) : 100 - winPct(x.eval));
    return [pct(n.parent), pct(n)];
  }

  /** Every move of the side under review, in game order. */
  function allNodes() {
    const side = reviewSide();
    return tree.mainline().slice(1).filter((n) => n.move.color === side);
  }

  /** The engine's own choice (or a book move): nothing to guess, the review just says so. */
  const playedBest = (n) => !n.parent.best || n.uci === n.parent.best || ["book", "best", "great", "brilliant"].includes(n.tag);

  /**
   * Guided review, in game order. all: every move you played (best moves are shown, the rest
   * are to guess); otherwise only the moves that could have been better.
   */
  function startDrill(all = false) {
    const list = all ? allNodes() : mistakeNodes();
    if (!list.length) return toast(all ? "No moves to review yet." : "Nothing to review: no moves that needed improving in this game.");
    engine.stop();
    const side = reviewSide();
    drill = { list, all, flagged: new Set(mistakeNodes()), side, i: 0, limit: list.length, tries: 0, fen: null, locked: false, found: 0, seen: 0, good: 0, revealed: false, points: turningPoints(tree.mainline(), side) };
    loadDrillPosition();
    renderPanels();
    if (matchMedia("(max-width: 900px)").matches) scrollTo({ top: 0, behavior: "smooth" });
    else $("#mistake-drill").scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  function drillTitle(node) {
    const g = GRADES[node.tag];
    const name = g ? `${gradeIcon(node.tag)} <span style="color:${g.color}">${g.label}</span>` : `<span class="tag-improve">${playedBest(node) ? "Played" : "Could be better"}</span>`;
    return `${name} · ${drill.i + 1} of ${drill.limit}`;
  }

  function pointNote(node) {
    if (node === drill.points.turn) return `<p class="drill-point">This is where the game turned.</p>`;
    if (node === drill.points.began) return `<p class="drill-point">This is where it started to slip, ${drill.points.turn ? `before ${moveLabel(drill.points.turn)}` : "before the big mistake"}.</p>`;
    return "";
  }

  function loadDrillPosition() {
    const node = drill.list[drill.i];
    drill.fen = node.parent.fen;
    drill.tries = 0;
    drill.locked = false;
    drill.revealed = false;
    drill.alt = null;
    const chess = new Chess(drill.fen);
    board.setOrientation(chess.turn());
    board.setPosition(drill.fen, { lastMove: node.parent.move ? node.parent.move : null, check: checkSquare(chess) });
    board.setArrows([]);
    board.setMarks({});
    if (playedBest(node)) {
      // nothing to find: show the move that was played and go on
      drill.revealed = drill.locked = true;
      drill.good++;
      board.setArrows([{ from: node.uci.slice(0, 2), to: node.uci.slice(2, 4) }]);
      const what =
        node.tag === "book" ? "a book move, the known way to play this opening"
        : !node.parent.best ? "a move the engine didn't check"
        : node.tag === "brilliant" ? "the best move, and a brilliant one"
        : node.tag === "great" ? "the best move, and the only good one here"
        : "the best move";
      return renderDrill(`${pointNote(node)}<p>${who(drill.side)} played <b>${moveLabel(node)}</b>: ${what}.</p>`);
    }
    drill.seen++;
    const [b, a] = chanceSwing(node);
    const you = isYou(drill.side);
    // when the game was already decided the chances hardly move, so give the engine's score instead
    const cost =
      b - a >= 5
        ? `${you ? "Your" : `${colorName(drill.side)}'s`} winning chances went from ${b}% to ${a}%.`
        : `The engine's score went from ${formatEval(node.parent.eval)} to ${formatEval(node.eval)}.`;
    const close = !drill.flagged.has(node) ? "Close, but there was a better move. " : "";
    renderDrill(
      `${pointNote(node)}<p>${who(drill.side)} played <b>${moveLabel(node)}</b> here. ${close}${cost}</p><p>Find a better move for ${colorName(chess.turn())}.</p>`,
    );
  }

  function renderDrill(msg, actions = null) {
    const el = $("#mistake-drill");
    el.hidden = !drill;
    if (!drill) return;
    const node = drill.list[drill.i];
    const lastShown = drill.i + 1 >= drill.limit;
    const btns = actions ?? [
      !drill.revealed && `<button class="btn small" data-drill="show">Show the answer</button>`,
      `<button class="btn small${drill.revealed ? " primary" : ""}" data-drill="next">${lastShown ? "Finish" : "Next move"}</button>`,
      `<button class="btn small" data-drill="stop">Stop</button>`,
    ];
    el.innerHTML = `
      <div class="drill-head"><b>${node ? drillTitle(node) : "Guided review"}</b>${node ? `<span class="muted small">move ${node.parent.fen.split(" ")[5]}</span>` : ""}</div>
      ${msg}
      <div class="row">${btns.filter(Boolean).join("")}</div>`;
    renderStatus();
  }

  async function drillMove(from, to) {
    if (drill.revealed) return board.render();
    const move = await resolveMove(drill.fen, from, to);
    if (!move) return board.render();
    const node = drill.list[drill.i];
    const best = node.parent.best;
    const chess = new Chess(drill.fen);
    const m = chess.move(move);
    board.setPosition(chess.fen(), { lastMove: m, check: checkSquare(chess) });
    const uci = moveToUci(m);
    if (uci === best) return drillSolved(m.san, true);
    if (uci === node.uci) {
      play("bad");
      board.shake();
      board.setPosition(drill.fen, { lastMove: node.parent.move ?? null, check: checkSquare(new Chess(drill.fen)) });
      return renderDrill(`${pointNote(node)}<p>That's the move ${isYou(drill.side) ? "you" : colorName(drill.side)} played in the game. Look for something else.</p>`);
    }
    // Not the engine's top move: accept it if it's nearly as good
    drill.locked = true;
    renderDrill(`<p>Checking <b>${m.san}</b>…</p>`);
    const res = await engine.run(chess.fen(), { depth: 14 });
    if (!drill || drill.list[drill.i] !== node) return;
    const mover = m.color;
    const after = res.lines[0] ? winPct(res.lines[0]) : 50;
    const bestPct = winPct(node.parent.eval);
    const loss = mover === "w" ? bestPct - after : after - bestPct;
    // in a decided game the chances barely move, so the score has to hold up too
    const sign = mover === "w" ? 1 : -1;
    const scoreAfter = res.lines[0] ? evalScore(res.lines[0]) * sign : 0;
    const scoreLoss = evalScore(node.parent.eval) * sign - scoreAfter;
    // and it has to beat the move that was played (which may have been nearly best already)
    const [pb, pa] = scoreSwing(node);
    const better = scoreLoss <= 30 || scoreLoss < pb - pa - 20;
    if (chess.isCheckmate() || (loss < 7 && better && (scoreLoss < 100 || scoreAfter >= 500))) return drillSolved(m.san, false, uci);
    drill.tries++;
    drill.locked = false;
    play("bad");
    board.shake();
    board.setPosition(drill.fen, { lastMove: node.parent.move ?? null, check: checkSquare(new Chess(drill.fen)) });
    renderDrill(
      `${pointNote(node)}<p><span class="tag-mistake">${m.san} isn't good enough.</span> Try again.` +
        (drill.tries >= 2 ? ` <span class="muted">Hint: move the piece on ${best.slice(0, 2)}.</span>` : "") +
        `</p>`,
    );
    if (drill.tries >= 2) board.setMarks({ [best.slice(0, 2)]: "hint" });
  }

  function drillSolved(san, exact, uci = null) {
    play("good");
    updateProgress((p) => p.mistakes.fixed++);
    drill.found++;
    drill.alt = exact ? null : uci;
    reveal(`<p><span class="tag-best">${san}: ${exact ? "the best move." : "that works too."}</span>${drill.alt ? ` <span class="muted">The best move is the bright arrow, yours the faint one.</span>` : ""}</p>`);
  }

  /** GM Papi on why `best` beats the game move `mine` here, from the review's own lines. */
  // ---------------------------------------------------------------- Papi's live replay of a game

  let replay = null; // { paused, skip, quiet }
  const STOP = Symbol("stop");
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const BAD_WORD = { blunder: "a blunder", mistake: "a mistake", miss: "a missed chance" };

  function endReplay() {
    replay = null;
    hush();
    $("#replay-box").hidden = true;
    $("#replay-papi").innerHTML = "";
    refresh();
  }

  async function startReplay() {
    const line = tree.mainline();
    if (line.length < 3 || !reviewed) return;
    hush();
    const me = (replay = { paused: false, skip: false, quiet: replay?.quiet ?? false });
    const you = reportColor ?? "w";
    const them = you === "w" ? "b" : "w";
    const box = $("#replay-box");
    box.hidden = false;
    $("#replay-pause").textContent = "Pause";
    $("#replay-quiet").textContent = me.quiet ? "Voice on" : "Voice off";
    const alive = () => {
      if (replay !== me || !active) throw STOP;
    };
    const hold = async () => {
      while (me.paused) {
        await sleep(200);
        alive();
      }
    };
    const say = async (html, words = null) => {
      alive();
      $("#replay-text").innerHTML = html;
      await hold();
      await narrate(words ?? html.replace(/<[^>]+>/g, ""), { quiet: me.quiet });
      alive();
      await hold();
    };
    const numOf = (n) => `${Math.ceil(line.indexOf(n) / 2)}${n.move.color === "w" ? "." : "…"}`;
    const sanOf = (fen, uci) => {
      try {
        return new Chess(fen).move(uciToMove(uci)).san;
      } catch {
        return uci;
      }
    };
    try {
      goTo(line[0]);
      const opening = lastOpening(line[line.length - 1])?.name;
      const g = gameId ? getGame(gameId) : null;
      const rival = g?.bot === "rival";
      const opp = rival ? "your Rival" : g?.bot === "coach" ? `the computer (level ${g.level})` : escapeHtml((you === "w" ? tree.headers.Black : tree.headers.White) || "your opponent");
      const Opp = rival ? "Your Rival" : g?.bot === "coach" ? "The computer" : opp;
      await say(`Your game against ${opp}, with ${colorName(you)}.${opening ? ` The opening: ${escapeHtml(opening)}.` : ""} Let's look at the moments that mattered.`);
      for (let i = 1; i < line.length; i++) {
        const node = line[i];
        goTo(node, true);
        $("#replay-move").textContent = `${numOf(node)}${node.move.san}`;
        await sleep(me.skip ? 120 : 1000);
        alive();
        await hold();
        const best = node.parent.best;
        if (node.move.color === you && BAD_WORD[node.tag] && best) {
          me.skip = false;
          const bestSan = sanOf(node.parent.fen, best);
          goTo(node.parent);
          board.setArrows([{ from: best.slice(0, 2), to: best.slice(2, 4) }]);
          await say(`<b>${numOf(node)}${escapeHtml(node.move.san)}</b> was ${BAD_WORD[node.tag]}. Better was <b>${escapeHtml(bestSan)}</b>, the arrow.`);
          $("#replay-papi").innerHTML = papiCard(`<span class="papi-wait">Looking at both moves…</span>`);
          const mine = moveToUci(node.move);
          const html = await papiWhy(engine, node.parent.fen, best, mine).catch(() => "");
          alive();
          $("#replay-papi").innerHTML = html;
          if (html) await say($("#replay-text").innerHTML, cardWords(html));
          await sleep(600);
          goTo(node, true);
        } else if (node.move.color === them && node.tag === "blunder") {
          me.skip = false;
          const reply = node.best;
          if (reply) board.setArrows([{ from: reply.slice(0, 2), to: reply.slice(2, 4) }]);
          const punished = line[i + 1] && moveToUci(line[i + 1].move) === reply;
          await say(`${Opp} blundered with <b>${numOf(node)}${escapeHtml(node.move.san)}</b>.${reply ? ` The punishment was <b>${escapeHtml(sanOf(node.fen, reply))}</b>${punished ? ", and you found it!" : "."}` : ""}`);
        }
      }
      const r = pgnResult();
      const won = r === (you === "w" ? "1-0" : "0-1");
      const acc = accuracy(you);
      $("#replay-papi").innerHTML = "";
      await say(`${r === "1/2-1/2" ? "A draw." : r === "*" ? "The game wasn't finished." : won ? "You won!" : `${Opp} won this one.`}${acc != null ? ` Your accuracy: ${acc}%.` : ""} Your mistakes from this game are waiting in Learn → Mistakes.`);
      await sleep(1500);
      if (replay === me) endReplay();
    } catch (e) {
      if (e !== STOP) throw e;
    }
  }

  $("#replay-pause").onclick = () => {
    if (!replay) return;
    replay.paused = !replay.paused;
    if (replay.paused) hush();
    $("#replay-pause").textContent = replay.paused ? "Resume" : "Pause";
  };
  $("#replay-skip").onclick = () => {
    if (!replay) return;
    replay.skip = true;
    hush();
  };
  $("#replay-quiet").onclick = () => {
    if (!replay) return;
    replay.quiet = !replay.quiet;
    if (replay.quiet) hush();
    $("#replay-quiet").textContent = replay.quiet ? "Voice on" : "Voice off";
  };
  $("#replay-stop").onclick = () => replay && endReplay();

  function papiAbout(fen, best, mine, node, fallback = null) {
    const bestLine = node.parent.eval?.pv?.[0] === best ? node.parent.eval : fallback?.pv?.[0] === best ? fallback : null;
    const mineLine = mine && node.eval?.pv ? lineAfter(mine, node.eval) : null;
    try {
      if (bestLine && mineLine && mine !== best) return papiCard(compare(fen, bestLine, mineLine), { title: "best move vs yours", ask: { fen, best } });
      if (bestLine) return papiCard(explainLine(fen, bestLine), { ask: { fen, best } });
    } catch {}
    return "";
  }

  /** Shows the best move, the line that follows, and what went wrong with yours. */
  async function reveal(lead = "") {
    const node = drill.list[drill.i];
    drill.revealed = true;
    drill.locked = true;
    const best = node.parent.best;
    const chess = new Chess(drill.fen);
    board.setPosition(drill.fen, { lastMove: node.parent.move ?? null, check: checkSquare(chess) });
    board.setMarks({});
    board.setArrows([
      { from: best.slice(0, 2), to: best.slice(2, 4) },
      ...(drill.alt ? [{ from: drill.alt.slice(0, 2), to: drill.alt.slice(2, 4), cls: "alt", width: 0.12, opacity: 0.75 }] : []),
    ]);
    const why = errorReason(node);
    const mine = node.move ? node.move.from + node.move.to + (node.move.promotion ?? "") : null;
    let papi = papiAbout(drill.fen, best, mine, node);
    const body = (line) =>
      `${lead}${pointNote(node)}
      <p>Best was <b>${uciToSan(drill.fen, best)}</b>.${line ? ` The line: <span class="pv">${line}</span>` : ""}</p>
      ${why ? `<p><b>${node.move.san}</b> ${{ blunder: "was a blunder", miss: "was a miss", mistake: "was a mistake", inaccuracy: "was an inaccuracy" }[node.tag] ?? "could have been better"}. ${why}</p>` : ""}
      ${papi}
      <div class="row"><button class="btn small primary" data-drill="try-best">Play the best move out</button><button class="btn small" data-drill="try-mine">Play my move out</button><button class="btn small" data-drill="see">See it in the game</button></div>`;
    const pv = node.parent.eval?.pv;
    if (pv?.length > 1) return renderDrill(body(pvToSan(drill.fen, pv, 8)));
    renderDrill(body(`<span class="muted">working it out…</span>`));
    const res = await engine.run(drill.fen, { depth: 14 });
    if (!drill || drill.list[drill.i] !== node || res.cancelled) return;
    if (!papi) papi = papiAbout(drill.fen, best, mine, node, res.lines[0]);
    renderDrill(body(res.lines[0]?.pv?.length ? pvToSan(drill.fen, res.lines[0].pv, 8) : ""));
  }

  function finishDrill() {
    const { found, seen, list, limit } = drill;
    const left = list.length - limit;
    play("end");
    const points = drill.points;
    const where = points.turn
      ? `<p>The game turned at <b>${moveLabel(points.turn)}</b>${points.began ? `, and it started to slip at <b>${moveLabel(points.began)}</b>` : ""}.</p>`
      : "";
    drill.done = true;
    const you = isYou(drill.side);
    if (gameId && you) saveGame({ id: gameId, guided: true });
    const other = drill.side === "w" ? "b" : "w";
    const good = drill.good ? `<p>${drill.good} of ${you ? "your" : `${colorName(drill.side)}'s`} ${list.length} moves were already the best${drill.good === list.length ? "" : " (or a book move)"}.</p>` : "";
    renderDrill(
      `${seen ? `<p>You found ${found} of ${seen} better moves for ${you ? "yourself" : colorName(drill.side)}.</p>` : ""}${good}${where}
      ${you ? `<p class="muted small">Your mistakes and blunders from this game are in Learn → Mistakes and come back on later days until you get them right.</p>` : ""}
      <p><button class="btn small" data-drill="other">Now review ${whose(other)} moves</button></p>`,
      [
        left > 0 && `<button class="btn small primary" data-drill="more">Keep going: ${left} smaller one${left === 1 ? "" : "s"}</button>`,
        `<button class="btn small${left > 0 ? "" : " primary"}" data-drill="stop">Done</button>`,
      ],
    );
    $("#mistake-drill .drill-head").innerHTML = "<b>Guided review done</b>";
  }

  function drillAction(what) {
    if (!drill) return;
    if (what === "stop") return stopDrill();
    if (what === "show") return reveal();
    if (what === "other") {
      const all = drill.all;
      setReviewSide(drill.side === "w" ? "b" : "w");
      return startDrill(all);
    }
    if (what === "try-best") return startTrial("best");
    if (what === "try-mine") return startTrial("mine");
    if (what === "see") {
      const node = drill.list[drill.i];
      stopDrill();
      return goTo(node);
    }
    if (what === "more") {
      drill.limit = drill.list.length;
      drill.i++;
      return loadDrillPosition();
    }
    if (what === "next") {
      if (drill.i + 1 >= drill.limit) return finishDrill();
      drill.i++;
      loadDrillPosition();
    }
  }

  function stopDrill() {
    engine.stop();
    drill = null;
    board.setMarks({});
    board.setArrows([]);
    $("#mistake-drill").hidden = true;
    board.setOrientation(reviewFor ?? reportColor ?? (mode === "play" ? playerColor : board.orientation));
    refresh();
  }

  // ---------------------------------------------------------------- saving

  function persistGame(force = false) {
    const moves = tree.mainline().length - 1;
    if (!moves) return;
    if (mode !== "play" && !gameId && !force) return;
    tree.headers.Result = pgnResult();
    const known = (v) => v && !/^\?+$/.test(v) && !v.includes("?");
    const summary = reviewed && reportColor ? gameSummary(moveRecords(tree.mainline(), gameClocks), reportColor) : undefined;
    const entry = {
      id: gameId ?? undefined,
      date: known(tree.headers.Date) ? tree.headers.Date : new Date().toISOString().slice(0, 10).replaceAll("-", "."),
      white: known(tree.headers.White) ? tree.headers.White : "White",
      black: known(tree.headers.Black) ? tree.headers.Black : "Black",
      result: pgnResult(),
      you: reportColor ?? undefined,
      level: mode === "play" && !bot ? level : undefined,
      bot: mode === "play" && bot ? bot.id : undefined,
      botRating: mode === "play" && bot ? bot.rating : undefined,
      hints: mode === "play" ? hintsUsed : undefined,
      moves,
      opening: lastOpening(tip())?.name ?? "",
      accuracy: reviewed ? { w: accuracy("w"), b: accuracy("b") } : undefined,
      summary,
      evals: reviewed ? encodeEvals(tree.mainline()) : undefined,
      pgn: tree.toPgn(),
    };
    for (const k of Object.keys(entry)) if (entry[k] === undefined) delete entry[k];
    gameId = saveGame(entry);
  }

  function onGameEnd() {
    if (mode !== "play" || savedOnEnd || gameInProgress()) return;
    savedOnEnd = true;
    stopClock();
    play("end");
    if (ctx.gameBlind) {
      ctx.setGameBlind(null);
      setTimeout(() => toast("Game over. Here's the board."), 300);
    }
    persistGame();
    if (bot?.rival && tree.mainline().length > 2) {
      const r = recordRivalResult(bot, pgnResult(), playerColor);
      if (r) setTimeout(() => toast(`Your strength: ${r.rating} (${r.diff >= 0 ? "+" : ""}${r.diff}). Your Rival will play at ${r.next} next.`, 4500), 600);
    } else if (bot && tree.mainline().length > 2) {
      const r = recordBotResult(bot, pgnResult(), playerColor);
      if (r) setTimeout(() => toast(`Your bot rating: ${r.rating} (${r.diff >= 0 ? "+" : ""}${r.diff})`, 3500), 600);
    }
    if (settings().autoReview && tree.mainline().length > 2) setTimeout(() => active && !reviewing && !reviewed && runReview(), 400);
  }

  // ---------------------------------------------------------------- game report (games vs the computer)

  function renderGameReport() {
    const el = $("#game-report");
    if (!reviewed || drill) return (el.hidden = true);
    const side = reviewSide();
    const line = tree.mainline();
    const s = gameSummary(moveRecords(line, gameClocks), side);
    if (!s) return (el.hidden = true);
    const pts = turningPoints(line, side);
    const toLook = mistakeNodes().length;
    el.hidden = false;
    const you = isYou(side);
    const t = gameTakeaways(s, you ? null : colorName(side));
    const res = pgnResult();
    const won = (res === "1-0") === (side === "w");
    const outcome = res === "1/2-1/2" ? "Draw" : res === "*" ? "Unfinished" : you ? (won ? "You won" : "You lost") : `${colorName(won ? side : side === "w" ? "b" : "w")} won`;
    const sideBtn = (c) => `<button data-side="${c}" class="${c === side ? "on" : ""}" aria-pressed="${c === side}">${colorName(c)}${isYou(c) ? " (you)" : ""}</button>`;
    const moments = line
      .slice(1)
      .filter((n) => n.move.color === side && (n.tag === "blunder" || n.tag === "mistake" || n.tag === "miss"))
      .sort((a, b) => (b.drop ?? 0) - (a.drop ?? 0))
      .slice(0, 3);
    el.innerHTML = `
      <div class="card-head"><strong>Game report</strong><span class="muted small">${outcome}${level != null && mode === "play" ? ` · level ${level}` : ""}</span></div>
      <div class="side-pick"><span class="muted small">Report for</span><div class="segmented small" role="group" aria-label="Report for">${sideBtn("w")}${sideBtn("b")}</div></div>
      <div class="report-grid">
        <div><b>${s.acc}%</b><span>accuracy</span></div>
        <div><b>~${s.rating}</b><span>played like</span></div>
        <div><b>${s.blunders}/${s.mistakes}</b><span>blunders/mistakes</span></div>
      </div>
      <div class="bars">${PHASES.map((p) =>
        s.phases[p] ? `<div class="bar"><span>${PHASE_NAME[p]}</span><span class="fill"><i style="width:${s.phases[p].acc}%"></i></span><b>${s.phases[p].acc}%</b></div>` : "",
      ).join("")}</div>
      <ul class="points">
        ${t.good.map((x) => `<li class="good">${x}</li>`).join("")}
        ${t.bad.map((x) => `<li class="bad">${x}</li>`).join("")}
        ${!t.good.length && !t.bad.length ? `<li>A steady game with no big swings.</li>` : ""}
      </ul>
      ${repNote(line, side, you)}
      ${pts.turn ? `<div class="where"><b>Where it went wrong${you ? "" : ` for ${colorName(side)}`}</b>
        ${pts.began ? `<button data-node="${pts.began.id}"><span class="muted small">Started to slip</span><span class="tag-${pts.began.tag ?? "inaccuracy"}">${moveLabel(pts.began)}</span></button>` : ""}
        <button data-node="${pts.turn.id}"><span class="muted small">The game turned</span><span class="tag-${pts.turn.tag ?? "mistake"}">${moveLabel(pts.turn)}</span></button></div>` : ""}
      <div class="row"><button class="btn primary" id="btn-guided-all">Guided review: every move ${you ? "you" : colorName(side)} played</button>${toLook ? `<button class="btn" id="btn-guided">Only the ${toLook} to improve</button>` : ""}</div>
      ${toLook ? "" : `<p class="muted small">No moves by ${you ? "you" : colorName(side)} that needed improving in this game.</p>`}
      ${moments.length ? `<div class="muted small">Key moments — tap to look:</div><div class="moments">${moments
        .map((n) => `<button data-node="${n.id}"><span class="tag-${n.tag}">${moveLabel(n)}${n.tag === "blunder" ? "??" : "?"}</span> — best was ${uciToSan(n.parent.fen, n.parent.best)}</button>`)
        .join("")}</div>` : ""}
      <div class="row"><button class="btn small" id="btn-full-report">My full strength report</button></div>
      <p class="muted small">"Played like" is a rough estimate from how much each move lost.</p>`;
    $("#btn-full-report").onclick = () => ctx.switchMode("stats", { tab: "report" });
    if ($("#btn-guided")) $("#btn-guided").onclick = () => startDrill(false);
    $("#btn-guided-all").onclick = () => startDrill(true);
    el.querySelectorAll("[data-side]").forEach((b) => (b.onclick = () => setReviewSide(b.dataset.side)));
    el.querySelectorAll("[data-node]").forEach((b) => (b.onclick = () => goTo(findNode(Number(b.dataset.node)))));
    el.querySelectorAll(".rep-note [data-course]").forEach((b) => (b.onclick = () => ctx.switchMode("openings", { course: b.dataset.course })));
  }

  // ---------------------------------------------------------------- rendering

  function lastOpening(node) {
    for (let n = node; n; n = n.parent) {
      const o = openingAt(n.fen);
      if (o) return o;
    }
    return null;
  }

  function renderOpening() {
    const o = lastOpening(current);
    const el = $("#opening-name");
    if (!o) return (el.textContent = "");
    const side = reportColor ?? (mode === "play" ? playerColor : board.orientation);
    const c = courseFor(o.name, side) ?? courseFor(o.name);
    el.innerHTML = `${escapeHtml(o.eco)} · ${escapeHtml(o.name)}${c && !gameInProgress() ? ` <button class="link" data-go="openings" data-course="${c.id}">Learn the ${escapeHtml(c.name)}</button>` : ""}`;
    const b = el.querySelector("[data-course]");
    if (b) b.onclick = (e) => {
      e.stopPropagation();
      ctx.switchMode("openings", { course: b.dataset.course });
    };
  }

  /** The breadcrumb above the panel, and which top-bar button is lit. */
  function renderCrumb() {
    const known = (v) => v && !/^\?+$/.test(v);
    let parent = "Analyse";
    let here = "Analysis board";
    if (mode === "play") {
      parent = "Play";
      here = bot ? `${bot.name} (${bot.rating})` : `Computer, level ${level}`;
    } else if (tree.root.children.length && (known(tree.headers.White) || known(tree.headers.Black))) {
      here = `${tree.headers.White ?? "White"} vs ${tree.headers.Black ?? "Black"}`;
    }
    if (drill) here = "Guided review";
    $("#an-crumb-parent").textContent = parent;
    $("#an-crumb-parent").dataset.go = parent === "Play" ? "play" : "analysis";
    $("#an-crumb").textContent = here;
    ctx.refreshNav?.();
  }

  function refresh(animate = false) {
    if (!active) return;
    if (drill) return renderPanels();
    const chess = new Chess(current.fen);
    board.setPosition(current.fen, {
      lastMove: current.move ? { from: current.move.from, to: current.move.to } : null,
      check: checkSquare(chess),
      animate,
    });
    if (animate && current.move) playMove(current.move, chess.inCheck());
    board.setArrows([]);
    if (reviewed && current.move && current.tag && tree.isMainline(current)) board.setBadge(current.move.to, current.tag, { animate: true });
    if (premove && !canPremove()) setPremove(null);
    if (mode === "play" && !gameInProgress()) onGameEnd();
    renderStatus();
    renderMoves();
    renderPanels();
    renderOpening();
    renderClocks();
    const c = $("#comment");
    if (document.activeElement !== c) c.value = current.comment ?? "";
    c.disabled = !current.move;
    scheduleEngine();
  }

  function renderStatus() {
    renderStatusText();
    const el = $("#status");
    if (mode === "play" && bot && !drill) el.insertAdjacentHTML("afterbegin", `<span class="status-av">${botFace(bot.id, bot.name)}</span>`);
  }

  function renderStatusText() {
    const el = $("#status");
    if (drill) return (el.textContent = "Guided review: find the better move");
    const t = turnOf(current.fen);
    if (mode === "play") {
      if (resigned) return (el.textContent = `You resigned — ${colorName(resigned === "w" ? "b" : "w")} wins.`);
      if (flagged) return (el.textContent = `${flagged === playerColor ? "You ran" : "The computer ran"} out of time — ${colorName(flagged === "w" ? "b" : "w")} wins.`);
      const over = termOf(tip());
      const them = bot ? bot.name.split(" ")[0] : "The computer";
      if (over) {
        const end = over.winner ? (over.winner === playerColor ? "You win! " : `${them} wins. `) : "";
        return (el.textContent = `${end}${over.text}.`);
      }
      if (thinking && current === tip()) return (el.textContent = `${them} is thinking…`);
      if (current !== tip()) return (el.textContent = "You're looking at an earlier position. Press End to go back to the game.");
      return (el.textContent = `Your move (${colorName(t)})` + (bot ? ` · vs ${them} ${bot.rating}` : ""));
    }
    const over = termOf(current);
    el.textContent = over ? over.text : `${colorName(t)} to move`;
  }

  function renderMoves() {
    const el = $("#moves");
    const mv = (node, force) => {
      const [, t, , , , full] = node.parent.fen.split(" ");
      const num = t === "w" ? `<span class="num">${full}.</span>` : force ? `<span class="num">${full}…</span>` : "";
      const cls = ["mv", node === current ? "current" : "", node.tag ? `tag-${node.tag}` : ""].join(" ");
      const mark = node.tag ? gradeIcon(node.tag) : "";
      const note = node.comment ? `<span class="note" title="${escapeHtml(node.comment)}">✎</span>` : "";
      return `${num}<span class="${cls}" data-id="${node.id}">${node.move.san}${mark}${note}</span> `;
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
    keepInView(el, el.querySelector(".current"));
  }

  /** Scrolls only the move list to show the current move. scrollIntoView would also scroll
   *  the page, and on phones (list below the board) that pushed the board up after every move. */
  function keepInView(list, item) {
    if (!item) return;
    const r = item.getBoundingClientRect();
    const box = list.getBoundingClientRect();
    if (r.top < box.top) list.scrollTop += r.top - box.top;
    else if (r.bottom > box.bottom) list.scrollTop += r.bottom - box.bottom;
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
    $("#play-bar").hidden = !inProgress || !!drill;
    $("#btn-hint").hidden = !settings().allowHints;
    $("#btn-takeback").hidden = !settings().allowTakeback;
    $("#start-box").hidden = mode !== "analysis" || hasMoves || !!drill;
    renderGameReport();
    $("#engine-hidden").hidden = visible;
    $("#engine-lines").hidden = !visible;
    $("#engine-buttons").hidden = !visible;
    $("#btn-best").disabled = !engineOn || thinking || reviewing || !!termOf(current) || computerToMoveAt(current) || !!drill;
    $("#board-tools").hidden = inProgress || !!drill || !!trial;
    for (const b of document.querySelectorAll("#view-side [data-view]")) {
      b.classList.toggle("on", b.dataset.view === board.orientation);
      b.setAttribute("aria-pressed", String(b.dataset.view === board.orientation));
    }
    for (const b of document.querySelectorAll("#board-tools [data-playfrom], #board-tools [data-gamefrom]")) b.disabled = !!termOf(current);
    renderCrumb();
    $("#reply-state").textContent = autoReply ? "on" : "off";
    $("#btn-review").hidden = !hasMoves || inProgress || reviewing || !!drill || !!trial;
    $("#btn-review").textContent = reviewed ? "Review again" : "Review this game";
    $("#review-box").hidden = !(reviewing || reviewed);
    const toLook = reviewed ? mistakeNodes().length : 0;
    $("#btn-mistakes").hidden = !reviewed || !!drill || !!trial;
    $("#btn-mistakes").textContent = `Guided review of every one of ${whose(reviewSide())} moves`;
    $("#btn-mistakes-only").hidden = !reviewed || !!drill || !!trial || !toLook;
    $("#btn-mistakes-only").textContent = `Only the ${toLook} to improve`;
    $("#variation-tools").hidden = tree.isMainline(current) || !!drill;
    $("#nav-back").disabled = $("#nav-start").disabled = !current.parent || !!drill;
    $("#nav-fwd").disabled = $("#nav-end").disabled = !current.children.length || !!drill;
    $("#graph").toggleAttribute("hidden", !!drill);
    $("#review-summary").hidden = !!drill;
    if (reviewing || reviewed) renderGraph();
    if (reviewed) renderSummary();
    renderVerdict();
    if (!drill) $("#mistake-drill").hidden = true;
    renderTrial();
  }

  // ---------------------------------------------------------------- try it out (from the guided review)
  // Play a position out from the best move (or from your own move) to see the reply and answer it.
  // The engine plays the other side with its best reply, or you play it yourself to test the reply
  // you had in mind. Each of your moves is graded against the engine.

  /** On the analysis board: play on from the position on the board, as either colour, against the engine. */
  function startTrialHere(color) {
    engine.stop();
    board.setMarks({});
    board.setArrows([]);
    // from the last move of the game, new moves would join the game itself: remember to take them off again
    const atEnd = !current.children.length && tree.isMainline(current);
    trial = { resume: null, node: null, side: color, start: current, which: "here", atEnd, replies: true, last: null, pending: current, grade: null, thinking: false };
    board.setOrientation(color);
    goTo(current, true);
    if (matchMedia("(max-width: 900px)").matches) scrollTo({ top: 0, behavior: "smooth" });
  }

  function startTrial(which) {
    const node = drill.list[drill.i];
    const resume = drill;
    engine.stop();
    drill = null;
    board.setMarks({});
    board.setArrows([]);
    $("#mistake-drill").hidden = true;
    const start = which === "best" ? tree.play(node.parent, uciToMove(node.parent.best)) : node;
    trial = { resume, node, side: node.move.color, start, which, replies: true, last: null, pending: start, grade: null, thinking: false };
    board.setOrientation(trial.side);
    goTo(start, true);
    if (matchMedia("(max-width: 900px)").matches) scrollTo({ top: 0, behavior: "smooth" });
  }

  function endTrial() {
    const t = trial;
    trial = null;
    engine.stop();
    $("#trial-card").hidden = true;
    if (!t) return refresh();
    // from the analysis board: back to where you started; the moves stay as side lines
    if (!t.resume) {
      if (t.atEnd) for (const c of [...t.start.children]) tree.remove(c);
      return goTo(t.start, true);
    }
    // back to the same position in the guided review, with its answer showing
    drill = t.resume;
    const { seen, good } = drill;
    loadDrillPosition();
    Object.assign(drill, { seen, good });
    if (!drill.revealed) reveal();
    renderPanels();
  }

  /** The engine's best reply for the other side, from a position you just moved into. */
  function trialReply(node) {
    const t = trial;
    t.pending = null;
    t.thinking = true;
    renderTrial();
    engine.run(node.fen, { movetime: 1500 }).then((res) => {
      if (trial !== t) return;
      t.thinking = false;
      if (res.cancelled || !active) return renderTrial();
      if (t.grade === node && res.lines[0]) gradeTrial(node, res.lines[0]);
      if (!res.best || current !== node) return renderTrial();
      goTo(tree.play(node, uciToMove(res.best)), true);
    });
  }

  /** How much your move gave away, from the score before it and the engine's line after it. */
  function gradeTrial(node, after) {
    trial.grade = null;
    const sign = trial.side === "w" ? 1 : -1;
    const prev = cache.get(node.parent.fen);
    const before = prev?.lines[0] ?? partial.get(node.parent.fen) ?? node.parent.eval;
    if (!before) return;
    const loss = Math.max(0, (evalScore(before) - evalScore(after)) * sign);
    const best = prev?.best ?? node.parent.best;
    const bestSan = best && best !== node.uci ? uciToSan(node.parent.fen, best) : null;
    const [cls, word] =
      loss <= 25 || !bestSan ? ["best", "as good as the engine's choice"]
      : loss <= 70 ? ["good", `good. ${bestSan} was a little better`]
      : loss <= 180 ? ["inaccuracy", `inaccurate. ${bestSan} was better`]
      : ["mistake", `a mistake. ${bestSan} was much better`];
    trial.last = { san: node.move.san, cls, word, score: formatEval(after) };
  }

  function renderTrial() {
    const el = $("#trial-card");
    el.hidden = !trial;
    if (!trial) return;
    const you = colorName(trial.side);
    const them = colorName(trial.side === "w" ? "b" : "w");
    const over = termOf(current);
    const msg = over
      ? `${over.text}.`
      : trial.thinking ? `${them} is thinking…`
      : turnOf(current.fen) === trial.side ? `Your move as ${you}.`
      : trial.replies ? `${them} to move.`
      : `Play ${them}'s reply yourself: the move you expected, or the one that worries you.`;
    const here = trial.which === "here";
    const san = here ? "" : trial.which === "best" ? uciToSan(trial.node.parent.fen, trial.node.parent.best) : trial.node.move.san;
    const last = trial.last
      ? `<p class="trial-grade"><span class="tag-${trial.last.cls}">${escapeHtml(trial.last.san)}: ${escapeHtml(trial.last.word)}.</span> <span class="muted">Score ${trial.last.score}.</span></p>`
      : "";
    el.innerHTML = `
      <div class="drill-head"><b>${here ? "Playing it out from here" : `Try it out: ${trial.which === "best" ? "the best move" : "your move"}, ${escapeHtml(san)}`}</b><span class="muted small">you play ${you}</span></div>
      <p class="muted small">${trial.replies
        ? `The engine answers with ${them}'s strongest reply. To test a reply you had in mind, play ${them} yourself.`
        : `You play both sides. Make the ${them} move you expected, then find the answer as ${you}.`}</p>
      ${last}
      <p>${msg}</p>
      <div class="row">
        <button class="btn small" data-trial="replies">${trial.replies ? `I'll play ${them}` : `Engine plays ${them}`}</button>
        <button class="btn small" data-trial="undo"${current === trial.start ? " disabled" : ""}>Take back</button>
        <button class="btn small" data-trial="restart">Start again</button>
        <button class="btn small primary" data-trial="back">${here ? "Back to the position" : "Back to the review"}</button>
      </div>`;
  }

  function trialAction(what) {
    if (!trial) return;
    if (what === "back") return endTrial();
    if (what === "restart") {
      engine.stop();
      trial.thinking = false;
      trial.last = null;
      trial.pending = trial.start;
      return goTo(trial.start);
    }
    if (what === "undo") {
      // back to the last position where it was your move
      engine.stop();
      trial.thinking = false;
      let n = current.parent;
      while (n && n !== trial.start && turnOf(n.fen) !== trial.side) n = n.parent;
      trial.last = null;
      trial.pending = n ?? trial.start; // if it's the other side's move there, the engine answers again
      return goTo(n ?? trial.start);
    }
    if (what === "replies") {
      trial.replies = !trial.replies;
      if (trial.replies) trial.pending = current;
      else engine.stop();
      trial.thinking = false;
      return refresh();
    }
  }


  // ---------------------------------------------------------------- games

  function resetGameState() {
    ctx.setGameBlind(null);
    thinkToken++;
    thinking = false;
    engine.stop();
    stopClock();
    clock = null;
    resigned = null;
    flagged = null;
    reviewed = false;
    reviewing = false;
    hintsUsed = 0;
    gameId = null;
    savedOnEnd = false;
    drill = null;
    trial = null;
    reviewFor = null;
    board.setMarks({});
  }

  function newGame({ newMode, color, fen, tc, botId = null, botObj = null, blind = null }) {
    resetGameState();
    if (newMode === "play") ctx.setGameBlind(blind);
    bot = newMode === "play" ? botObj ?? (botId ? BOTS.find((b) => b.id === botId) ?? null : null) : null;
    mode = newMode;
    playerColor = color;
    reportColor = newMode === "play" ? color : null;
    level = settings().computerLevel;
    tree.reset(fen);
    const date = new Date().toISOString().slice(0, 10).replaceAll("-", ".");
    if (mode === "play") {
      const cpu = bot ? `${bot.name} (${bot.rating})` : `Computer (level ${level})`;
      tree.headers = color === "w" ? { White: "You", Black: cpu, Date: date } : { White: cpu, Black: "You", Date: date };
      if (tc && tc !== "none") tree.headers.TimeControl = tc;
      startClock(tc);
    }
    current = tree.root;
    board.setOrientation(mode === "play" ? color : turnOf(tree.root.fen));
    refresh();
  }

  function loadPgnText(text, id = null) {
    resetGameState();
    if (validateFen(text).ok) tree.reset(text);
    else tree.loadPgn(text);
    gameId = id;
    reportColor = null;
    gameClocks = null;
    mode = "analysis";
    board.setOrientation("w");
    current = tip();
  }

  function takeBack() {
    if (!gameInProgress()) return;
    thinkToken++;
    thinking = false;
    engine.stop();
    let t = tip();
    do {
      if (!t.parent) break;
      t = tree.remove(t);
    } while (turnOf(t.fen) !== playerColor);
    current = t;
    if (clock) {
      clock.running = turnOf(t.fen);
      clock.last = performance.now();
    }
    refresh();
  }

  function resign() {
    if (!gameInProgress()) return;
    thinkToken++;
    thinking = false;
    engine.stop();
    resigned = playerColor;
    refresh();
  }

  // ---------------------------------------------------------------- dialogs & events

  function setupDialogs() {
    const dlg = $("#dlg-new");
    const form = dlg.querySelector("form");
    const lvl = form.elements.level;
    const syncPlayOpts = () => ($("#new-play-opts").disabled = form.elements.mode.value !== "play");
    lvl.oninput = () => ($("#new-level-out").textContent = lvl.value);
    form.addEventListener("change", syncPlayOpts);
    const openNew = (blind) => {
      $("#new-title").textContent = blind === "off" ? "New game" : "Blindfold game";
      form.elements.mode.value = "play";
      form.elements.blind.value = blind;
      lvl.value = settings().computerLevel;
      $("#new-level-out").textContent = lvl.value;
      form.elements.help.checked = settings().helpDuringPlay;
      form.elements.time.value = settings().timeControl;
      form.elements.fen.value = "";
      syncPlayOpts();
      dlg.showModal();
    };
    $("#btn-new").onclick = () => openNew("off");
    $("#btn-new-blind").onclick = () => openNew(settings().lastBlindfold ?? "all");
    $("#btn-start-blind").onclick = () => openNew(settings().lastBlindfold ?? "all");
    dlg.addEventListener("close", () => {
      if (dlg.returnValue !== "ok") return;
      const f = form.elements;
      const fen = f.fen.value.trim();
      if (fen && !validateFen(fen).ok) return tell("That position isn't valid", validateFen(fen).error);
      ctx.settings.computerLevel = Number(f.level.value);
      ctx.settings.helpDuringPlay = f.help.checked;
      ctx.settings.timeControl = f.time.value;
      ctx.saveSettings();
      let color = f.color.value;
      if (color === "random") color = Math.random() < 0.5 ? "w" : "b";
      const blind = f.mode.value === "play" ? f.blind.value : "off";
      if (blind !== "off") ctx.settings.lastBlindfold = blind;
      ctx.saveSettings();
      newGame({ newMode: f.mode.value, color, fen: fen || undefined, tc: f.mode.value === "play" ? f.time.value : "none", blind });
      if (blind !== "off") toast(blind === "all" ? "Blindfold game. Tap a square to pick up its piece, or type or say your move." : "Blindfold game. The opponent's pieces are hidden.", 3500);
    });

    const imp = $("#dlg-import");
    const impForm = imp.querySelector("form");
    $("#btn-import").onclick = () => {
      impForm.elements.text.value = "";
      $("#import-error").textContent = "";
      imp.showModal();
    };
    impForm.addEventListener("submit", (e) => {
      if (e.submitter?.value !== "ok") return;
      const text = impForm.elements.text.value.trim();
      if (!text) return;
      try {
        loadPgnText(text);
      } catch (err) {
        e.preventDefault();
        $("#import-error").textContent = "Couldn't read that. Check it's a complete PGN or FEN. (" + err.message + ")";
        return;
      }
      refresh();
    });

    const exp = $("#dlg-export");
    $("#btn-export").onclick = () => {
      tree.headers.Result = pgnResult();
      $("#export-pgn").value = tree.toPgn();
      $("#export-fen").value = current.fen;
      exp.showModal();
    };
    $("#btn-copy-pgn").onclick = async () => {
      await navigator.clipboard.writeText($("#export-pgn").value);
      toast("PGN copied");
    };
    $("#btn-download-pgn").onclick = () =>
      download(`game-${new Date().toISOString().slice(0, 10)}.pgn`, $("#export-pgn").value, "application/x-chess-pgn");
    $("#btn-save-game").onclick = () => {
      persistGame(true);
      toast("Saved to My games");
    };
  }

  function setupEvents() {
    $("#nav-start").onclick = () => goTo(tree.root);
    $("#nav-back").onclick = () => goTo(current.parent);
    $("#nav-fwd").onclick = () => goTo(current.children[0], true);
    $("#nav-end").onclick = () => {
      let n = current;
      while (n.children.length) n = n.children[0];
      goTo(n);
    };
    $("#btn-takeback").onclick = takeBack;
    $("#btn-resign").onclick = async () => {
      if (await ask({ title: "Resign this game?", text: "It counts as a loss.", ok: "Resign", cancel: "Keep playing", danger: true })) resign();
    };
    $("#btn-hint").onclick = hint;
    $("#btn-review").onclick = runReview;
    $("#btn-mistakes").onclick = () => startDrill(true);
    $("#btn-mistakes-only").onclick = () => startDrill(false);
    $("#mistake-drill").addEventListener("click", (e) => {
      const b = e.target.closest("[data-drill]");
      if (b) drillAction(b.dataset.drill);
    });
    $("#trial-card").addEventListener("click", (e) => {
      const b = e.target.closest("[data-trial]");
      if (b && !b.disabled) trialAction(b.dataset.trial);
    });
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
      if (best) goTo(tree.play(current, uciToMove(best)), true);
    };
    $("#view-side").addEventListener("click", (e) => {
      const b = e.target.closest("[data-view]");
      if (!b) return;
      board.setOrientation(b.dataset.view);
      refresh();
    });
    $("#board-tools").addEventListener("click", (e) => {
      const g = e.target.closest("[data-gamefrom]");
      if (g) {
        // a proper game from this position, at your computer level, reviewed at the end like any other
        const fen = current.fen;
        const color = g.dataset.gamefrom;
        newGame({ newMode: "play", color, fen, tc: "none" });
        return toast(`You play ${colorName(color)} from here${turnOf(fen) === color ? "" : ". The computer moves first"}`);
      }
      const b = e.target.closest("[data-playfrom]");
      if (!b) return;
      startTrialHere(b.dataset.playfrom);
    });
    $("#btn-clear-board").onclick = async () => {
      if (gameInProgress() && !(await ask({ title: "Leave this game?", text: "The game in progress will be left unfinished.", ok: "Leave it", cancel: "Keep playing" }))) return;
      resetGameState();
      mode = "analysis";
      reportColor = null;
      tree.reset();
      tree.headers = {};
      current = tree.root;
      board.setOrientation("w");
      refresh();
    };
    $("#btn-editor").onclick = () => ctx.switchMode("editor", { fen: current.fen });
    $("#comment").addEventListener("input", (e) => {
      current.comment = e.target.value;
      clearTimeout(setupEvents.t);
      setupEvents.t = setTimeout(renderMoves, 400);
      if (gameId) persistGame();
    });

    $("#moves").addEventListener("click", (e) => {
      const id = e.target.closest(".mv")?.dataset.id;
      if (id) goTo(findNode(Number(id)));
    });

    $("#engine-lines").addEventListener("click", (e) => {
      const why = e.target.closest(".why-line");
      if (why) {
        const i = Number(why.dataset.i);
        const lines = shownLines.slice();
        if (!lines[i]?.pv[0]) return;
        papiFen = current.fen;
        const ask = { fen: current.fen, best: (lines[0]?.pv[0] ? lines[0] : lines[i]).pv[0] };
        $("#papi-box").innerHTML =
          i === 0 || !lines[0]?.pv[0]
            ? papiCard(explainLine(current.fen, lines[i]), { ask })
            : papiCard(compare(current.fen, lines[0], lines[i]), { ask });
        return;
      }
      const add = e.target.closest(".add-line");
      const line = shownLines[(add ?? e.target.closest(".line"))?.dataset.i];
      if (!line?.pv[0]) return;
      if (add) {
        let n = current;
        for (const u of line.pv.slice(0, 16)) n = tree.play(n, uciToMove(u)) ?? n;
        renderMoves();
        return toast("Line added — press → to step through it");
      }
      goTo(tree.play(current, uciToMove(line.pv[0])), true);
    });

    $("#graph").addEventListener("click", (e) => {
      const line = tree.mainline();
      const rect = e.currentTarget.getBoundingClientRect();
      const i = Math.round(((e.clientX - rect.left) / rect.width) * (line.length - 1));
      goTo(line[Math.max(0, Math.min(line.length - 1, i))]);
    });
  }

  function quickGame() {
    const color = Math.random() < 0.5 ? "w" : "b";
    newGame({ newMode: "play", color, tc: settings().timeControl });
    toast(`You're ${colorName(color)} · level ${settings().computerLevel}`);
  }

  $("#play-menu").addEventListener("click", (e) => {
    if (e.target.closest(".menu-list button")) $("#play-menu").open = false;
  });
  document.addEventListener("click", (e) => {
    if (!e.target.closest("#play-menu")) $("#play-menu").open = false;
  });
  $("#btn-start-play").onclick = quickGame;

  setupDialogs();
  setupEvents();

  return {
    inProgress: () => gameInProgress(),
    navName: () => (mode === "play" ? "play" : "analysis"),
    onFlip: () => refresh(),
    currentFen: () => current.fen,
    reanalyse: () => active && !drill && analyseCurrent(),
    quickGame,
    openNewGameDialog: () => $("#btn-new").click(),
    openBlindGameDialog: () => $("#btn-new-blind").click(),
    dests,
    onMove,
    enter(args = {}) {
      active = true;
      if (args.gameId) {
        const g = getGame(args.gameId);
        if (g) {
          loadPgnText(g.pgn, g.id);
          if (g.you) board.setOrientation(g.you);
          reportColor = g.you ?? null;
          gameClocks = g.clocks ?? null;
          level = g.level ?? level;
          const line = tree.mainline();
          if (g.evals && applyEvals(line, g.evals)) {
            // reviewed before: the saved verdicts come straight back
            classify(line);
            reviewed = true;
            refresh();
            if (args.guided) setTimeout(() => active && startDrill(), 200);
            if (args.replay) setTimeout(() => active && startReplay(), 200);
          } else if (g.you && args.review !== false) {
            // not reviewed yet, or reviewed before verdicts were kept
            setTimeout(async () => {
              if (!active || reviewing || reviewed) return;
              await runReview();
              if (args.guided && reviewed && active) startDrill();
              if (args.replay && reviewed && active) startReplay();
            }, 300);
          }
        }
      } else if (args.rival) {
        const r = rivalBot();
        newGame({ newMode: "play", color: args.color ?? "w", tc: args.tc ?? "none", botObj: r, blind: args.blind });
        toast(`Rival (${r.rating}): “${r.hello}”`, 3000);
      } else if (args.botId) {
        newGame({ newMode: "play", color: args.color ?? "w", tc: args.tc ?? "none", botId: args.botId, blind: args.blind });
        const b = BOTS.find((x) => x.id === args.botId);
        if (b?.hello) toast(`${b.name}: “${b.hello}”`, 3000);
      } else if (args.pgn) {
        loadPgnText(args.pgn);
        if (args.orientation) board.setOrientation(args.orientation);
      } else if (args.fen) {
        if (args.play) newGame({ newMode: "play", color: args.color ?? turnOf(args.fen), fen: args.fen, tc: "none" });
        else {
          resetGameState();
          mode = "analysis";
          tree.reset(args.fen);
          current = tree.root;
          board.setOrientation(args.orientation ?? turnOf(args.fen));
        }
      } else {
        board.setOrientation(mode === "play" ? playerColor : board.orientation);
      }
      if (gameInProgress()) ctx.pauseGameBlind(false);
      if (clock?.running && gameInProgress()) {
        clock.last = performance.now();
        clockTimer ??= setInterval(tickClock, 100);
      }
      refresh();
    },
    onSquare(sq) {
      // tap an empty square or an opponent's piece to cancel a premove
      if (premove && !board.selected && new Chess(current.fen).get(sq)?.color !== playerColor) setPremove(null);
    },
    exit() {
      if (replay) {
        replay = null;
        hush();
        $("#replay-box").hidden = true;
      }
      active = false;
      ctx.pauseGameBlind(true);
      setPremove(null);
      engine.stop();
      if (thinking) {
        thinkToken++;
        thinking = false;
      }
      // pause the clock while away
      clearInterval(clockTimer);
      clockTimer = null;
      tickClock();
      $("#clock-top").hidden = $("#clock-bottom").hidden = true;
      board.setArrows([]);
      board.setMarks({});
    },
    onKey(e) {
      if (drill) return false;
      const keys = {
        ArrowLeft: () => goTo(current.parent),
        ArrowRight: () => goTo(current.children[0], true),
        Home: () => goTo(tree.root),
        End: () => $("#nav-end").click(),
        f: () => $("#btn-flip").click(),
      };
      if (!keys[e.key]) return false;
      keys[e.key]();
      return true;
    },
    onSettingsChanged(name) {
      if (["depth", "lines", "helpDuringPlay", "showArrows", "allowHints", "allowTakeback"].includes(name)) refresh();
    },
  };
}
