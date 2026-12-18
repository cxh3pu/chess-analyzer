// Coach game and Best-move challenge.
//
// Coach game: you play the computer and every move is graded. A bad move
// pauses the game; you can watch what it leads to, play it out yourself
// against full-strength Stockfish, see the better move, try another move,
// or keep it. Every scenario you open is kept in a list to look at again.
//
// Best-move challenge: play only the engine's best move against a
// full-strength opponent. A miss ends the streak and shows how your move
// unfolds next to how it could have gone.

import { papiCard, compare, lineAfter } from "./papi.js";
import { Chess } from "../vendor/chess.js";
import { getProgress, updateProgress, saveGame } from "./library.js";
import { addMistakes } from "./bank.js";
import { gradeMove, explainMove, GRADES, BAD, playLine, lineText, forYou, gradeMark, gradeIcon, missOr } from "./judge.js";
import { play, playMove } from "./sound.js";
import {
  $, $$, turnOf, colorName, uciToMove, moveToUci, checkSquare, resolveMove, isPromoOpen, legalDests,
  loadOpenings, openingAt, toast, escapeHtml, formatEval, ask,
} from "./util.js";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const SEVERITY = { inaccuracy: 1, mistake: 2, miss: 2, blunder: 3 };

export function createCoach(ctx) {
  const { board, engine } = ctx;
  const settings = () => ctx.settings;

  let sub = "coach"; // "coach" | "challenge"
  let active = false;
  let phase = "setup"; // setup | play | verdict | scenario | over
  let you = "w";
  let level = 6;
  let startFen = START;
  let fen = START; // current game position
  let hist = []; // [{ fen, uci, san, tag, by: "you"|"them" }]
  let lastWin = null; // your winning chances after your last move: the computer's reply is judged against it (for misses)
  let busy = false; // waiting on the engine
  let token = 0; // bumps to cancel async work
  let verdict = null; // { fen, uci, grade, expl, after }
  let tries = []; // moves tried in the current position: { uci, san, tag, expl, grade }
  let scenario = null; // { kind: "refute"|"better", base, ucis, i, timer, label } | { kind: "sandbox", fen, base, label, moves[] }
  let streak = 0;
  let found = 0;
  let strict = false;
  let pauseOn = "mistake";
  let savedAs = null; // the coach game's id in My games, so Papi can replay it later
  let saved = false;

  // ---------------------------------------------------------------- engine helpers

  const cache = new Map(); // `${fen}|${multipv}` → lines
  let inflight = null; // { key, promise }

  function analyse(f, multipv = 1, depth = settings().coachDepth) {
    const key = `${f}|${multipv}`;
    const hit = cache.get(key) ?? (multipv === 1 ? cache.get(`${f}|3`) : null);
    if (hit) return Promise.resolve(hit);
    if (inflight?.key === key) return inflight.promise;
    const promise = engine.run(f, { depth, multipv }).then((res) => {
      if (inflight?.key === key) inflight = null;
      if (res.cancelled) return null;
      cache.set(key, res.lines);
      return res.lines;
    });
    inflight = { key, promise };
    return promise;
  }

  /** Engine line for a finished position (mate / stalemate), or null. */
  function terminalLine(f) {
    const c = new Chess(f);
    if (c.isCheckmate()) return { mate: 0, winner: c.turn() === "w" ? "b" : "w", pv: [] };
    if (c.isDraw() || c.isStalemate()) return { cp: 0, pv: [] };
    return null;
  }

  async function grade(f, uci) {
    const t = token;
    const before = await analyse(f, 3);
    if (t !== token || !before) return null;
    const afterFen = playLine(f, [uci]).fens[0];
    let after = terminalLine(afterFen);
    if (!after) {
      const lines = await analyse(afterFen, 1);
      if (t !== token || !lines) return null;
      after = lines[0];
    }
    const g = gradeMove({ fen: f, uci, before, after, book: sub === "coach" && hist.length < 24 && !!openingAt(afterFen) });
    const expl = explainMove({ fen: f, uci, grade: g, before, after });
    return { grade: g, expl, after, before, afterFen };
  }

  // ---------------------------------------------------------------- board

  function show(f, { last = null, animate = false, badge = null } = {}) {
    const c = new Chess(f);
    board.setPosition(f, { lastMove: last, check: checkSquare(c), animate });
    board.setArrows([]);
    if (badge && last && settings().showBadges) board.setBadge(last.to, badge);
  }

  const lastOf = (f, uci) => (uci ? { from: uci.slice(0, 2), to: uci.slice(2, 4) } : null);

  function badgeSound(tag) {
    if (!settings().showBadges) return;
    if (tag === "brilliant") play("brilliant");
    else if (tag === "great") play("great");
    else if (tag === "blunder") play("blunder");
    else if (tag === "mistake" || tag === "miss") play("bad");
  }

  function gameOver(f) {
    const c = new Chess(f);
    if (c.isCheckmate()) return c.turn() === you ? "Checkmate. The computer wins." : "Checkmate. You win.";
    if (c.isStalemate()) return "Draw by stalemate.";
    if (c.isInsufficientMaterial()) return "Draw — not enough pieces left.";
    if (c.isThreefoldRepetition() || c.isDraw()) return "Draw.";
    return null;
  }

  // ---------------------------------------------------------------- setup

  function showSetup() {
    token++;
    engine.stop();
    stopScenario();
    phase = "setup";
    $("#co-setup").hidden = false;
    $("#co-play").hidden = true;
    for (const b of $$("#co-tabs [data-co]")) b.classList.toggle("on", b.dataset.co === sub);
    for (const el of $$("[data-co-only]")) el.hidden = el.dataset.coOnly !== sub;
    $("#co-go").textContent = sub === "coach" ? "Start coach game" : "Start the challenge";
    $("#co-level").value = level = settings().computerLevel;
    $("#co-level-out").textContent = level;
    renderRecord();
    show(fen === START || !hist.length ? START : fen);
  }

  function renderRecord() {
    const ch = getProgress().challenge;
    $("#co-rec").textContent = ch.best;
    $("#co-rec2").textContent = ch.best;
    $("#co-runs").textContent = ch.runs;
    $("#co-total").textContent = ch.total;
  }

  /** Keeps a coach game in My games (finished, or left with 10+ moves) so Papi can replay it. */
  function keepGame(result = "*") {
    if (sub !== "coach" || saved || hist.length < (result === "*" ? 20 : 4)) return;
    const c = new Chess(startFen);
    for (const h of hist) c.move(uciToMove(h.uci));
    const date = new Date().toISOString().slice(0, 10).replaceAll("-", ".");
    const white = you === "w" ? "You" : `Stockfish level ${level}`;
    const black = you === "b" ? "You" : `Stockfish level ${level}`;
    c.header("Event", "Coach game", "Date", date, "White", white, "Black", black, "Result", result);
    savedAs = saveGame({ id: savedAs ?? undefined, date, white, black, result, you, bot: "coach", level, moves: Math.ceil(hist.length / 2), opening: "", pgn: c.pgn() });
    saved = result !== "*";
  }

  async function begin() {
    if (phase !== "setup" && phase !== "over") keepGame();
    savedAs = null;
    saved = false;
    const pick = $("#co-color").value;
    you = pick === "random" ? (Math.random() < 0.5 ? "w" : "b") : pick;
    level = Number($("#co-level").value);
    pauseOn = $("#co-pause").value;
    strict = $("#co-strict").checked;
    startFen = START;
    if (sub === "challenge") {
      const from = $("#co-start").value;
      if (from === "opening") {
        const all = (await loadOpenings()).filter((x) => x.uci.length >= 4 && x.uci.length <= 12);
        const o = all[Math.floor(Math.random() * all.length)];
        const pos = o ? playLine(START, o.uci).fens.at(-1) : null;
        if (pos) {
          startFen = pos;
          toast(`${o.name}`);
        }
      } else if (from === "current" && ctx.currentFen?.()) startFen = ctx.currentFen();
      streak = 0;
      found = 0;
      updateProgress((p) => p.challenge.runs++);
    } else updateProgress((p) => p.coach.games++);
    token++;
    cache.clear();
    hist = [];
    lastWin = null;
    tries = [];
    verdict = null;
    fen = startFen;
    phase = "play";
    $("#co-setup").hidden = true;
    $("#co-play").hidden = false;
    for (const el of $$("[data-co-only]")) el.hidden = el.dataset.coOnly !== sub;
    $("#co-hint").hidden = sub !== "coach";
    board.setOrientation(you);
    show(fen);
    render();
    if (turnOf(fen) !== you) opponentMove();
    else prefetch();
  }

  function prefetch() {
    if (phase === "play" && turnOf(fen) === you && !gameOver(fen)) analyse(fen, 3);
  }

  // ---------------------------------------------------------------- your move

  async function yourMove(uci) {
    const before = fen;
    const san = playLine(before, [uci]).sans[0];
    const afterFen = playLine(before, [uci]).fens[0];
    busy = true;
    show(afterFen, { last: lastOf(before, uci), animate: true });
    playMove(new Chess(before).move(uciToMove(uci)), new Chess(afterFen).inCheck());
    status(`${san} — checking…`);
    const r = await grade(before, uci);
    busy = false;
    if (!r || !active) return;
    const { grade: g, expl } = r;
    // the computer's last move handed you a chance and this lets it go: a miss
    if (lastWin != null) {
      const tag = missOr(g.tag, g.winBefore, g.winBefore - lastWin);
      if (tag !== g.tag) {
        g.tag = tag;
        expl.why = `<b>A missed chance.</b> The computer's last move took you from ${Math.round(lastWin)}% to ${Math.round(g.winBefore)}% winning chances, and ${escapeHtml(san)} gives a lot of that back. ${expl.why}`;
      }
    }
    if (settings().showBadges) board.setBadge(uci.slice(2, 4), g.tag);
    badgeSound(g.tag);
    updateProgress((p) => {
      p.coach.moves++;
      if (GRADES[g.tag].good) p.coach.good++;
      else p.coach.bad++;
      if (g.tag === "brilliant") p.coach.brilliant++;
    });
    const bestUci = r.before?.[0]?.pv?.[0];
    if ((g.tag === "mistake" || g.tag === "blunder" || g.tag === "miss") && bestUci && bestUci !== uci)
      addMistakes([{ fen: before, best: bestUci, played: uci, san, tag: g.tag, source: "coach" }]);

    if (sub === "challenge") {
      const ok = g.isBest || g.tag === "brilliant" || g.tag === "great" || (!strict && g.drop < 2);
      if (ok) {
        streak++;
        found++;
        updateProgress((p) => {
          p.challenge.total++;
          if (streak > p.challenge.best) p.challenge.best = streak;
        });
        bump("#co-cur");
        lastWin = g.winAfter;
        commit(uci, san, g.tag);
        verdict = { fen: before, uci, ...r };
        renderVerdict(true);
        return afterCommit();
      }
      endStreak();
      if (GRADES[g.tag].good)
        expl.why = `Playable, but not the best. The engine's move was <b>${escapeHtml(expl.bestSan)}</b> (${formatEval(r.before[0])}); ${escapeHtml(
          expl.san,
        )} gives away about ${Math.max(1, Math.round(g.drop))}% of your winning chances. Watch both lines to see the difference.`;
      verdict = { fen: before, uci, ...r };
      tries.push({ uci, san, tag: g.tag, expl, grade: g, after: r.after });
      phase = "verdict";
      return render();
    }

    // coach
    // "miss" pauses only when you let a chance go (or blunder); the others pause at that grade and worse
    const stop = pauseOn === "miss" ? g.tag === "miss" || g.tag === "blunder" : BAD.includes(g.tag) && SEVERITY[g.tag] >= SEVERITY[pauseOn];
    verdict = { fen: before, uci, ...r };
    if (stop) {
      tries.push({ uci, san, tag: g.tag, expl, grade: g, after: r.after });
      phase = "verdict";
      if (g.tag === "blunder") board.shake();
      return render();
    }
    lastWin = g.winAfter;
    commit(uci, san, g.tag);
    renderVerdict(true);
    afterCommit();
  }

  function endStreak() {
    if (streak > 0) updateProgress((p) => (p.challenge.history = [...p.challenge.history, { streak, at: Date.now() }].slice(-200)));
    if (streak >= 3) toast(`Streak ended at ${streak}`);
    streak = 0;
    renderStreak();
  }

  function commit(uci, san, tag, by = "you") {
    hist.push({ fen, uci, san, tag, by });
    fen = playLine(fen, [uci]).fens[0];
    tries = [];
  }

  function afterCommit() {
    phase = "play";
    render();
    const over = gameOver(fen);
    if (over) return finish(over);
    setTimeout(() => active && phase === "play" && turnOf(fen) !== you && opponentMove(), 350);
  }

  // ---------------------------------------------------------------- opponent

  async function opponentMove() {
    const t = ++token;
    busy = true;
    renderStatus();
    const res =
      sub === "challenge"
        ? await engine.run(fen, { depth: Math.max(12, settings().coachDepth - 2) })
        : await engine.run(fen, { movetime: settings().computerThinkMs, skill: level });
    busy = false;
    if (t !== token || res.cancelled || !res.best || !active) return;
    if (phase === "verdict") return; // shouldn't happen, but never move over a paused game
    const before = fen;
    const m = new Chess(before).move(uciToMove(res.best));
    commit(res.best, m.san, null, "them");
    if (phase === "scenario") return renderMoves();
    show(fen, { last: lastOf(before, res.best), animate: true });
    playMove(m, new Chess(fen).inCheck());
    render();
    const over = gameOver(fen);
    if (over) return finish(over);
    prefetch();
  }

  function finish(text) {
    phase = "over";
    const c = new Chess(fen);
    keepGame(c.isCheckmate() ? (c.turn() === "w" ? "0-1" : "1-0") : "1/2-1/2");
    play("end");
    render();
    status(text);
  }

  // ---------------------------------------------------------------- after a bad move

  function tryAgain() {
    stopScenario();
    phase = "play";
    verdict = null;
    show(fen, { last: hist.length ? lastOf(null, hist.at(-1).uci) : null });
    render();
    status(`Your move again — find something better.`);
  }

  function keepMove() {
    stopScenario();
    const v = verdict;
    lastWin = v.grade.winAfter;
    commit(v.uci, v.expl.san, v.grade.tag);
    show(fen, { last: lastOf(null, v.uci) });
    if (settings().showBadges) board.setBadge(v.uci.slice(2, 4), v.grade.tag, { animate: false });
    afterCommit();
  }

  function playBest() {
    stopScenario();
    const v = verdict;
    const best = v.before[0].pv[0];
    const san = playLine(v.fen, [best]).sans[0];
    const before = fen;
    lastWin = v.grade.winBefore; // the best move keeps your chances
    commit(best, san, "best");
    show(fen, { last: lastOf(before, best), animate: true, badge: "best" });
    toast(`Played ${san} — the streak starts again from 0`);
    afterCommit();
  }

  // ---------------------------------------------------------------- scenarios

  /** Watch a line play out on the board. kind "refute" = after your move, "better" = the best move instead. */
  const returnPhase = () => (phase === "scenario" ? scenario?.ret ?? "play" : phase);

  function watch(kind, t = verdict) {
    const ret = returnPhase();
    stopScenario();
    const base = kind === "refute" ? t.afterFen ?? playLine(t.fen ?? fen, [t.uci]).fens[0] : t.fen ?? fen;
    const ucis = kind === "refute" ? t.expl.refute : t.expl.better;
    if (!ucis.length) return toast("Nothing more to show — the game is over in that line.");
    scenario = { kind, base, ucis, i: 0, ret, label: kind === "refute" ? `What happens after ${t.expl.san}` : `How it could have gone: ${t.expl.bestSan}`, from: t };
    phase = "scenario";
    updateProgress((p) => p.coach.scenarios++);
    const startLast = kind === "refute" ? lastOf(null, t.uci) : null;
    show(base, { last: startLast });
    if (kind === "refute" && settings().showBadges) board.setBadge(t.uci.slice(2, 4), t.tag ?? t.grade.tag, { animate: false });
    render();
    stepScenario(true);
  }

  function stepScenario(auto) {
    const s = scenario;
    if (!s || s.kind === "sandbox") return;
    clearTimeout(s.timer);
    const next = s.ucis[s.i];
    if (next) board.setArrows([{ from: next.slice(0, 2), to: next.slice(2, 4), opacity: 0.85 }]);
    renderScenario();
    if (!auto) return;
    s.timer = setTimeout(() => {
      if (scenario !== s || s.i >= s.ucis.length) return;
      advanceScenario(1);
      if (s.i < s.ucis.length) stepScenario(true);
      else renderScenario();
    }, s.i === 0 ? 700 : settings().scenarioMs);
  }

  function advanceScenario(d) {
    const s = scenario;
    if (!s || s.kind === "sandbox") return;
    clearTimeout(s.timer);
    s.i = Math.max(0, Math.min(s.ucis.length, s.i + d));
    const seq = playLine(s.base, s.ucis.slice(0, s.i));
    const f = seq.fens.at(-1) ?? s.base;
    const lastU = s.i ? s.ucis[s.i - 1] : null;
    show(f, { last: lastOf(null, lastU), animate: d > 0 });
    if (d > 0 && seq.moves.at(-1)) playMove(seq.moves.at(-1), new Chess(f).inCheck());
    if (s.kind === "better" && s.i === 1 && settings().showBadges) board.setBadge(s.ucis[0].slice(2, 4), "best", { animate: d > 0 });
    const next = s.ucis[s.i];
    board.setArrows(next ? [{ from: next.slice(0, 2), to: next.slice(2, 4), opacity: 0.85 }] : []);
    renderScenario();
  }

  function stopScenario() {
    if (scenario?.timer) clearTimeout(scenario.timer);
    if (scenario?.kind === "sandbox") token++;
    scenario = null;
    $("#co-scenario").hidden = true;
  }

  /** Play on yourself from a position against full-strength Stockfish. */
  function sandbox(fromFen, label, lastU) {
    const ret = returnPhase();
    stopScenario();
    // fens/ucis: every position and move so far, for Take back; replies: the engine plays the other side
    scenario = { kind: "sandbox", fen: fromFen, base: fromFen, label, moves: [], fens: [fromFen], ucis: [lastU], lastU, ret, replies: true, last: null };
    phase = "scenario";
    updateProgress((p) => p.coach.scenarios++);
    show(fromFen, { last: lastOf(null, lastU) });
    render();
    if (turnOf(fromFen) !== you) sandboxReply();
  }

  async function sandboxReply() {
    const s = scenario;
    const t = ++token;
    s.thinking = true;
    renderScenario();
    const res = await engine.run(s.fen, { movetime: 700 });
    if (t !== token || scenario !== s || res.cancelled || !res.best) return;
    s.thinking = false;
    const before = s.fen;
    const m = new Chess(before).move(uciToMove(res.best));
    s.fen = playLine(before, [res.best]).fens[0];
    s.moves.push(m.san);
    s.fens.push(s.fen);
    s.ucis.push(res.best);
    show(s.fen, { last: lastOf(null, res.best), animate: true });
    playMove(m, new Chess(s.fen).inCheck());
    renderScenario();
    sandboxEval();
  }

  async function sandboxMove(uci) {
    const s = scenario;
    const before = s.fen;
    const m = new Chess(before).move(uciToMove(uci));
    s.fen = playLine(before, [uci]).fens[0];
    s.moves.push(m.san);
    s.fens.push(s.fen);
    s.ucis.push(uci);
    show(s.fen, { last: lastOf(null, uci), animate: true });
    playMove(m, new Chess(s.fen).inCheck());
    if (m.color !== you) {
      // you played the other side yourself: no grade, just where it stands
      renderScenario();
      return sandboxEval();
    }
    s.last = null;
    renderScenario();
    if (gameOver(s.fen)) return renderScenario();
    // grade it (badge, and in words with the better move), then the engine answers
    const after = s.fen;
    s.grading = true;
    renderScenario();
    const r = await grade(before, uci);
    if (scenario !== s || s.fen !== after) return;
    s.grading = false;
    if (r) {
      if (settings().showBadges) {
        board.setBadge(uci.slice(2, 4), r.grade.tag);
        badgeSound(r.grade.tag);
      }
      s.lastEval = r.after;
      s.last = { san: m.san, tag: r.grade.tag, better: GRADES[r.grade.tag].good || r.expl.bestSan === m.san ? null : r.expl.bestSan, score: formatEval(r.after) };
    }
    renderScenario();
    if (s.replies && !gameOver(s.fen)) sandboxReply();
  }

  async function sandboxEval() {
    const s = scenario;
    if (gameOver(s.fen)) return renderScenario();
    const lines = await analyse(s.fen, 1, 12);
    if (scenario !== s || !lines) return;
    s.lastEval = lines[0];
    renderScenario();
  }

  function backToGame() {
    const ret = returnPhase();
    stopScenario();
    phase = ret === "verdict" && verdict && !hist.some((h) => h.fen === verdict.fen) ? "verdict" : ret === "over" ? "over" : "play";
    if (phase === "verdict") {
      show(verdict.afterFen, { last: lastOf(null, verdict.uci) });
      if (settings().showBadges) board.setBadge(verdict.uci.slice(2, 4), verdict.grade.tag, { animate: false });
    } else show(fen, { last: hist.length ? lastOf(null, hist.at(-1).uci) : null });
    if (phase === "play" && turnOf(fen) !== you && !gameOver(fen) && !busy) opponentMove();
    else prefetch();
    render();
    if (phase === "over") status(gameOver(fen) ?? "Game over");
  }

  // ---------------------------------------------------------------- render

  function status(html) {
    $("#co-status").innerHTML = html;
  }

  function renderStatus() {
    if (phase === "over") return;
    if (busy && turnOf(fen) !== you && phase === "play") return status(sub === "challenge" ? "Opponent (full strength) is thinking…" : "Computer is thinking…");
    if (phase === "play") return status(`Your move (${colorName(you)})${sub === "challenge" ? " — find the best one" : ""}`);
    if (phase === "verdict") return status(sub === "challenge" ? "Not the best move — streak over" : "Hold on — look at this first");
  }

  function gradeHtml(tag) {
    const g = GRADES[tag];
    return `<span class="grade" style="--c:${g.color}"><i>${gradeMark(tag)}</i>${g.label}</span>`;
  }

  /** The coach's words, in GM Papi's voice: why the best move beats yours, worked out from the lines. */
  function papiSays(v, good) {
    let text = "";
    try {
      const best = v.before?.[0];
      const mine = lineAfter(v.uci, v.after);
      if (!good && best?.pv?.[0] && mine && best.pv[0] !== v.uci) text = compare(v.fen, best, mine);
    } catch {}
    const best = v.before?.[0]?.pv?.[0];
    return papiCard(text || v.expl.why, { ask: best ? { fen: v.fen, best } : null });
  }

  function renderVerdict(brief = false) {
    const el = $("#co-verdict");
    if (!verdict) return (el.hidden = true);
    const { grade: g, expl } = verdict;
    const G = GRADES[g.tag];
    el.hidden = false;
    el.style.setProperty("--c", G.color);
    el.classList.remove("enter");
    void el.offsetWidth;
    el.classList.add("enter");
    const head = `<div class="card-head"><strong>${escapeHtml(expl.san)}</strong>${gradeHtml(g.tag)}</div>${papiSays(verdict, G.good)}`;
    if (brief || phase !== "verdict") {
      el.innerHTML = head + (G.good ? "" : `<div class="row"><button class="btn small" data-act="refute">Show what it leads to</button><button class="btn small" data-act="better">Show the better move</button></div>`);
      return;
    }
    const challenge = sub === "challenge";
    el.innerHTML = `${head}
      <div class="row">
        <button class="btn small primary" data-act="refute">▶ ${challenge ? "How my move unfolds" : "Show what happens"}</button>
        <button class="btn small" data-act="better">★ ${challenge ? "How it could have been" : "Show the better move"}</button>
      </div>
      <div class="row">
        <button class="btn small" data-act="sandbox-mine">Play it out myself</button>
        <button class="btn small" data-act="sandbox-best">Play on after the best move</button>
      </div>
      <div class="row">
        ${challenge ? `<button class="btn small primary" data-act="play-best">Continue with the best move</button><button class="btn small" data-act="again">Try another move</button><button class="btn small" data-act="restart">Restart</button>`
          : `<button class="btn small primary" data-act="again">Try another move</button><button class="btn small" data-act="keep">Keep my move</button>`}
      </div>`;
  }

  function renderTries() {
    const el = $("#co-tries");
    if (!tries.length) return (el.hidden = true);
    el.hidden = false;
    el.innerHTML = `<div class="card-head"><strong>Scenarios here</strong><span class="muted small">tap one to watch it again</span></div>
      <div class="scen-list">${tries
        .map(
          (t, i) => `<button data-try="${i}" data-kind="refute">${gradeHtml(t.tag)} <span>${escapeHtml(t.san)} → ${escapeHtml(lineText(t.expl.afterFen, t.expl.refute, 4))}</span></button>`,
        )
        .join("")}
        ${verdict?.expl.better.length ? `<button data-try="${tries.length - 1}" data-kind="better">${gradeHtml("best")} <span>${escapeHtml(lineText(verdict.fen, verdict.expl.better, 4))}</span></button>` : ""}
      </div>`;
  }

  function renderScenario() {
    const el = $("#co-scenario");
    const s = scenario;
    if (!s) return (el.hidden = true);
    el.hidden = false;
    if (s.kind === "sandbox") {
      const over = gameOver(s.fen);
      const them = colorName(you === "w" ? "b" : "w");
      const toMove = turnOf(s.fen);
      const now = over ? `<b>${over}</b>`
        : s.thinking ? "Stockfish is thinking…"
        : s.grading ? "Checking your move…"
        : toMove === you ? `Your move${s.lastEval ? ` · ${forYou(s.lastEval, you)}` : ""}`
        : s.replies ? `${them} to move.`
        : `Play ${them}'s reply yourself: the move you expected, or the one that worries you.`;
      const last = s.last ? `${gradeHtml(s.last.tag)} <b>${escapeHtml(s.last.san)}</b>${s.last.better ? `: <b>${escapeHtml(s.last.better)}</b> was better` : ""} <span class="muted small">Score ${s.last.score}.</span><br>` : "";
      el.innerHTML = `<b>Scenario:</b> ${escapeHtml(s.label)}<br>
        <span class="muted small">${s.moves.length ? escapeHtml(s.moves.join(" ")) : s.replies ? `You're playing on against full-strength Stockfish. To test a reply you expected, play ${them} yourself.` : `You play both sides.`}</span><br>
        ${last}${now}
        <div class="row">
          <button class="btn small" data-sc="replies">${s.replies ? `I'll play ${them}` : `Stockfish plays ${them}`}</button>
          <button class="btn small" data-sc="undo"${s.fens.length <= 1 ? " disabled" : ""}>Take back</button>
          <button class="btn small" data-sc="restart">Start again</button>
          <button class="btn small" data-sc="game"${over ? " disabled" : ""}>Play a game from here</button>
          <button class="btn small primary" data-sc="back">Back to the game</button>
        </div>`;
      return;
    }
    const seq = playLine(s.base, s.ucis);
    const shown = seq.sans.map((san, i) => (i < s.i ? `<b>${escapeHtml(san)}</b>` : `<span class="muted">${escapeHtml(san)}</span>`)).join(" ");
    const done = s.i >= s.ucis.length;
    const tail =
      s.kind === "refute"
        ? `Where this leads: ${forYou(s.from.after, you)}${s.from.after ? ` (${formatEval(s.from.after)})` : ""}. Try <b>Play on from here</b> to see if you can hold it.`
        : `With the best move instead: ${forYou(s.from.before?.[0], you)} (${formatEval(s.from.before?.[0])}).`;
    el.innerHTML = `<b>${escapeHtml(s.label)}</b><br>${shown}
      ${done ? `<p class="small">${tail}</p>` : ""}
      <div class="row">
        <button class="btn small" data-sc="prev" ${s.i === 0 ? "disabled" : ""}>◀</button>
        <button class="btn small" data-sc="next" ${done ? "disabled" : ""}>▶</button>
        <button class="btn small" data-sc="replay">Replay</button>
        <button class="btn small" data-sc="sandbox">Play on from here</button>
        <button class="btn small primary" data-sc="back">Back to the game</button>
      </div>`;
  }

  function renderStreak() {
    $("#co-cur").textContent = streak;
    $("#co-found").textContent = found;
    renderRecord();
  }

  function bump(sel) {
    const el = $(sel);
    el.classList.remove("bump");
    void el.offsetWidth;
    el.classList.add("bump");
  }

  function renderMoves() {
    const out = [];
    let [, t, , , , full] = startFen.split(" ");
    full = Number(full);
    hist.forEach((h, i) => {
      if (t === "w") out.push(`<span class="num">${full}.</span>`);
      else if (i === 0) out.push(`<span class="num">${full}…</span>`);
      const g = h.tag && GRADES[h.tag];
      out.push(`<span class="mv${h.by === "you" ? " mine" : ""}">${escapeHtml(h.san)}${g && h.by === "you" ? gradeIcon(h.tag) : ""}</span>`);
      if (t === "b") full++;
      t = t === "w" ? "b" : "w";
    });
    $("#co-moves").innerHTML = out.join(" ") || `<span class="muted small">No moves yet.</span>`;
    const mine = hist.filter((h) => h.by === "you" && h.tag);
    const good = mine.filter((h) => GRADES[h.tag].good).length;
    $("#co-score").textContent = mine.length ? `${good}/${mine.length} good moves` : "";
  }

  function render() {
    renderStatus();
    renderStreak();
    renderVerdict(phase !== "verdict");
    renderTries();
    renderScenario();
    renderMoves();
    $("#co-hint").disabled = phase !== "play" || busy;
    if (phase === "over") $("#co-verdict").hidden = !verdict;
  }

  // ---------------------------------------------------------------- events

  $("#co-tabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-co]");
    if (!b || b.dataset.co === sub) return;
    ctx.switchMode("coach", { tab: b.dataset.co });
  });
  $("#co-level").oninput = (e) => ($("#co-level-out").textContent = e.target.value);
  $("#co-go").onclick = begin;
  $("#co-new").onclick = async () => {
    if (phase === "play" && hist.length > 2 && !(await ask({ title: "Start a new game?", text: "This game ends here.", ok: "Start a new one", cancel: "Keep playing" }))) return;
    if (sub === "challenge" && streak) endStreak();
    showSetup();
  };
  $("#co-analyse").onclick = () => {
    const c = new Chess(startFen);
    for (const h of hist) c.move(uciToMove(h.uci));
    ctx.switchMode("analysis", { pgn: c.pgn(), orientation: you });
  };
  $("#co-hint").onclick = async () => {
    if (phase !== "play" || busy) return;
    const lines = await analyse(fen, 3);
    if (!lines?.[0] || phase !== "play") return;
    const u = lines[0].pv[0];
    board.setMarks({ [u.slice(0, 2)]: "hint" });
    toast("Move the highlighted piece");
  };

  $("#co-verdict").addEventListener("click", (e) => {
    const a = e.target.closest("[data-act]")?.dataset.act;
    if (!a || !verdict) return;
    const v = verdict;
    const t = { ...v, tag: v.grade.tag };
    if (a === "refute") watch("refute", t);
    else if (a === "better") watch("better", t);
    else if (a === "sandbox-mine") sandbox(v.afterFen, `playing on after your ${v.expl.san}`, v.uci);
    else if (a === "sandbox-best") {
      const b = v.before[0].pv[0];
      sandbox(playLine(v.fen, [b]).fens[0], `playing on after the best move, ${v.expl.bestSan}`, b);
    } else if (a === "again") tryAgain();
    else if (a === "keep") keepMove();
    else if (a === "play-best") playBest();
    else if (a === "restart") begin();
  });

  $("#co-tries").addEventListener("click", (e) => {
    const b = e.target.closest("[data-try]");
    if (!b) return;
    const t = tries[Number(b.dataset.try)];
    watch(b.dataset.kind, { fen: verdict.fen, uci: t.uci, expl: t.expl, tag: t.tag, before: verdict.before, after: t.after, afterFen: t.expl.afterFen });
  });

  $("#co-scenario").addEventListener("click", (e) => {
    const a = e.target.closest("[data-sc]")?.dataset.sc;
    const s = scenario;
    if (!a || !s) return;
    if (a === "back") return backToGame();
    if (a === "restart") return sandbox(s.base, s.label, s.lastU);
    if (a === "undo" && s.kind === "sandbox") {
      if (s.fens.length <= 1) return;
      token++; // drop a reply or grade on its way
      s.thinking = s.grading = false;
      // back to the last position where it was your move (or the start)
      do {
        s.fens.pop();
        s.ucis.pop();
        s.moves.pop();
      } while (s.fens.length > 1 && turnOf(s.fens.at(-1)) !== you);
      s.fen = s.fens.at(-1);
      s.last = s.lastEval = null;
      show(s.fen, { last: lastOf(null, s.ucis.at(-1)) });
      renderScenario();
      if (s.replies && turnOf(s.fen) !== you && !gameOver(s.fen)) sandboxReply();
      else sandboxEval();
      return;
    }
    if (a === "replies" && s.kind === "sandbox") {
      s.replies = !s.replies;
      if (!s.replies) {
        token++;
        s.thinking = false;
      } else if (turnOf(s.fen) !== you && !gameOver(s.fen)) return sandboxReply();
      return renderScenario();
    }
    // a proper game against the computer from this position (the coach game waits here)
    if (a === "game" && s.kind === "sandbox") return ctx.switchMode("analysis", { fen: s.fen, play: true, color: you });
    if (a === "prev") return advanceScenario(-1);
    if (a === "next") return advanceScenario(1);
    if (a === "replay") return watch(s.kind, s.from);
    if (a === "sandbox") {
      const seq = playLine(s.base, s.ucis.slice(0, s.i));
      return sandbox(seq.fens.at(-1) ?? s.base, `playing on from move ${s.i} of the line`, s.i ? s.ucis[s.i - 1] : null);
    }
  });

  // ---------------------------------------------------------------- mode interface

  return {
    dests(sq) {
      if (isPromoOpen() || busy) return [];
      if (phase === "play" && turnOf(fen) === you) return legalDests(fen, sq);
      if (phase === "scenario" && scenario?.kind === "sandbox" && !scenario.thinking && !scenario.grading && (turnOf(scenario.fen) === you || !scenario.replies) && !gameOver(scenario.fen))
        return legalDests(scenario.fen, sq);
      return [];
    },
    async onMove(from, to) {
      board.setMarks({});
      const base = phase === "scenario" ? scenario.fen : fen;
      const move = await resolveMove(base, from, to);
      if (!move) return board.render();
      const uci = moveToUci(move);
      if (phase === "scenario" && scenario?.kind === "sandbox") return sandboxMove(uci);
      if (phase === "play") return yourMove(uci);
    },
    enter(args = {}) {
      active = true;
      if (args.tab && args.tab !== sub) {
        const tab = args.tab;
        if (phase !== "setup" && phase !== "over" && hist.length) {
          // show the game first; switch only if you say so
          args = {};
          ask({ title: "Leave this game?", text: "The game in progress ends here.", ok: "Leave it", cancel: "Keep playing" }).then((yes) => {
            if (yes && active) {
              sub = tab;
              showSetup();
            }
          });
        } else {
          sub = tab;
          return showSetup();
        }
      }
      if (phase === "setup") return showSetup();
      board.setOrientation(you);
      if (scenario?.kind === "sandbox") return backToGame();
      backToGame();
    },
    exit() {
      active = false;
      token++;
      busy = false;
      if (scenario?.timer) clearTimeout(scenario.timer);
      engine.stop();
      board.setMarks({});
    },
    onKey(e) {
      if (phase !== "scenario" || scenario?.kind === "sandbox") return false;
      if (e.key === "ArrowRight") advanceScenario(1);
      else if (e.key === "ArrowLeft") advanceScenario(-1);
      else if (e.key === "Escape") backToGame();
      else return false;
      return true;
    },
  };
}
