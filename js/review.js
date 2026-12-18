// Learn → Mistakes: your own mistakes, back on a schedule until you stop making them.

import { papiWhy, papiFill, papiClear } from "./papi.js";
import { Chess } from "../vendor/chess.js";
import { listCards, dueCards, answer, removeCard, bankStats, logActivity, INTERVALS, MASTERED } from "./bank.js";
import { play } from "./sound.js";
import { $, uciToMove, moveToUci, checkSquare, resolveMove, isPromoOpen, winPct, uciToSan, colorName, escapeHtml, ask, evalScore, formatEval } from "./util.js";

export function createReview(ctx) {
  const { board, engine } = ctx;
  let active = false;
  let queue = [];
  let card = null;
  let practice = false; // extra practice doesn't move cards on the schedule
  let state = "idle"; // idle | ask | checking | done
  let tries = 0;
  let doneCount = 0;

  function renderStats() {
    const s = bankStats();
    $("#mb-due").textContent = s.due;
    $("#mb-learning").textContent = s.learning;
    $("#mb-mastered").textContent = s.mastered;
    $("#mb-total").textContent = s.total;
    $("#mb-start").textContent = s.due ? `Review ${s.due} due` : "Nothing due";
    $("#mb-start").disabled = !s.due;
    $("#mb-practice").hidden = !s.total;
    $("#mb-empty").hidden = !!s.total;
  }

  function status(html) {
    $("#mb-status").innerHTML = html;
  }

  function start(extra = false) {
    practice = extra;
    doneCount = 0;
    if (extra) {
      const all = listCards();
      queue = all.sort(() => Math.random() - 0.5).slice(0, 10);
    } else queue = dueCards();
    if (!queue.length) return finish();
    $("#mb-session").hidden = false;
    nextCard();
  }

  function nextCard() {
    engine.stop();
    trial = null;
    $("#mb-try").hidden = true;
    $("#mb-trial").hidden = true;
    $("#mb-main").hidden = false;
    papiClear($("#mb-papi"));
    card = queue.shift() ?? null;
    if (!card) return finish();
    tries = 0;
    state = "ask";
    const c = new Chess(card.fen);
    board.setOrientation(c.turn());
    board.setPosition(card.fen, { check: checkSquare(c) });
    board.setArrows([]);
    board.setMarks({});
    const from = card.source === "coach" ? "a coach game" : card.date ? `your game on ${card.date}` : "one of your games";
    status(`<b>${colorName(c.turn())} to move.</b> In ${escapeHtml(from)} you played <b>${escapeHtml(card.san ?? "")}</b> here, which was a ${escapeHtml(card.tag ?? "mistake")}. Find the better move.`);
    $("#mb-card-info").textContent = `${queue.length} left after this · box ${card.box} of ${MASTERED}`;
    $("#mb-show").hidden = false;
    $("#mb-next").hidden = true;
    $("#mb-open").hidden = !card.gameId;
  }

  async function check(uci) {
    const c = new Chess(card.fen);
    const m = c.move(uciToMove(uci));
    board.setPosition(c.fen(), { lastMove: m, check: checkSquare(c), animate: true });
    if (uci === card.best || c.isCheckmate()) return solved(m.san, true);
    state = "checking";
    status(`Checking <b>${m.san}</b>…`);
    // compare your move with the best move, both from the side to move
    const bestFen = (() => {
      const b = new Chess(card.fen);
      b.move(uciToMove(card.best));
      return b.fen();
    })();
    const mine = await engine.run(c.fen(), { depth: 13 });
    const best = mine.cancelled ? null : await engine.run(bestFen, { depth: 13 });
    if (!active || state !== "checking" || !best || best.cancelled) return;
    const pct = (res) => (res.lines[0] ? winPct(res.lines[0]) : 50);
    const mover = m.color;
    const loss = mover === "w" ? pct(best) - pct(mine) : pct(mine) - pct(best);
    if (loss < 6) return solved(m.san, false, uci);
    tries++;
    play("bad");
    board.shake?.();
    state = "ask";
    board.setPosition(card.fen, { check: checkSquare(new Chess(card.fen)) });
    if (tries >= 2) board.setMarks({ [card.best.slice(0, 2)]: "hint" });
    status(`<span class="tag-mistake">${m.san} isn't good enough</span>. Try again.${tries >= 2 ? ` <span class="muted">Hint: the piece on ${card.best.slice(0, 2)}.</span>` : ""}`);
  }

  function solved(san, exact, uci = null) {
    state = "done";
    play("good");
    const first = tries === 0;
    let msg = `<span class="tag-best">${san}: ${exact ? "the best move." : "that works too."}</span>`;
    if (!exact && uci) {
      // a close alternative still shows the best move: back to the position, best move bright, yours faint
      board.setPosition(card.fen, { check: checkSquare(new Chess(card.fen)) });
      board.setArrows([
        { from: card.best.slice(0, 2), to: card.best.slice(2, 4) },
        { from: uci.slice(0, 2), to: uci.slice(2, 4), cls: "alt", width: 0.12, opacity: 0.75 },
      ]);
      msg += ` The best move was <b>${escapeHtml(uciToSan(card.fen, card.best))}</b>, the bright arrow. Yours is the faint one.`;
    }
    if (!practice) {
      const c = answer(card.id, first);
      if (first && c) msg += ` <span class="muted">${c.box >= MASTERED ? "Mastered. " : ""}Next time: in ${INTERVALS[c.box]} day${INTERVALS[c.box] === 1 ? "" : "s"}.</span>`;
      else msg += ` <span class="muted">Took more than one try, so you'll see it again soon.</span>`;
      if (!first) queue.push({ ...card });
    } else logActivity("mistakes");
    doneCount++;
    status(msg);
    showNext();
    // GM Papi: why the best move beats yours (or, if you found it, beats your game move)
    const other = !exact && uci ? uci : card.played;
    papiFill($("#mb-papi"), papiWhy(ctx.engine, card.fen, card.best, other && other !== card.best ? other : null, { title: !exact && uci ? "best move vs yours" : other ? "best move vs your game move" : "" }));
  }

  function reveal() {
    if (!card || state === "done") return;
    state = "done";
    board.setPosition(card.fen, { check: checkSquare(new Chess(card.fen)) });
    board.setArrows([{ from: card.best.slice(0, 2), to: card.best.slice(2, 4) }]);
    status(`The better move was <b>${uciToSan(card.fen, card.best)}</b>. Work out why. You'll see this position again in a few minutes.`);
    if (!practice) {
      answer(card.id, false);
      queue.push({ ...card });
    }
    showNext();
    papiFill($("#mb-papi"), papiWhy(ctx.engine, card.fen, card.best, card.played && card.played !== card.best ? card.played : null, { title: card.played ? "best move vs your game move" : "" }));
  }

  function showNext() {
    $("#mb-try").hidden = !card;
    $("#mb-try-mine").hidden = !card?.played || card.played === card.best;
    $("#mb-show").hidden = true;
    $("#mb-next").hidden = false;
    $("#mb-next").textContent = queue.length ? "Next" : "Finish";
    renderStats();
  }

  function finish() {
    card = null;
    trial = null;
    $("#mb-try").hidden = true;
    $("#mb-trial").hidden = true;
    $("#mb-main").hidden = false;
    state = "idle";
    $("#mb-session").hidden = true;
    board.setArrows([]);
    board.setMarks({});
    board.setPosition(new Chess().fen());
    const s = bankStats();
    status(
      doneCount
        ? `Finished: ${doneCount} position${doneCount === 1 ? "" : "s"} reviewed. ${s.due ? `${s.due} still due.` : "All caught up for today."}`
        : s.total
          ? "Nothing due right now. Come back tomorrow, or practise a few anyway."
          : "Your bank is empty. It fills up after your first reviewed game.",
    );
    renderStats();
  }

  // ---------------------------------------------------------------- play it out
  // Once the answer shows: play on from the best move, or from the move you played
  // in the game, to see why one is better. The engine answers with the other side's
  // strongest reply (or you play that side yourself), and each of your moves is graded.
  let trial = null; // { which, side, fens, moves, replies, last, pre, gradeFor, thinking, saved }
  const cur = () => trial.fens[trial.fens.length - 1];
  const other = (c) => (c === "w" ? "b" : "w");

  function startTrial(which) {
    const uci = which === "best" ? card.best : card.played;
    if (!uci || state !== "done") return;
    const c = new Chess(card.fen);
    const m = c.move(uciToMove(uci));
    if (!m) return;
    trial = {
      which,
      side: m.color,
      fens: [card.fen, c.fen()],
      moves: [m],
      replies: true,
      last: null,
      pre: null,
      gradeFor: null,
      thinking: false,
      saved: { status: $("#mb-status").innerHTML, arrows: board.arrows?.slice() ?? [] },
    };
    state = "trial";
    board.setArrows([]);
    board.setMarks({});
    $("#mb-main").hidden = true;
    $("#mb-try").hidden = true;
    $("#mb-trial").hidden = false;
    step();
  }

  function showTrialPosition(animate) {
    const c = new Chess(cur());
    board.setPosition(cur(), { lastMove: trial.moves.at(-1), check: checkSquare(c), animate });
  }

  /** After any move: show it, then the engine replies, or gets ready to grade your next move. */
  function step() {
    showTrialPosition(true);
    const c = new Chess(cur());
    if (!c.isGameOver()) {
      if (c.turn() !== trial.side && trial.replies) return engineReply();
      if (c.turn() === trial.side) analyseBefore();
      else if (trial.gradeFor) gradeOnly();
    }
    renderTrial();
  }

  // the best move and score where it's your turn, to grade the move you then play
  function analyseBefore() {
    const t = trial;
    const fen = cur();
    t.pre = null;
    engine.run(fen, { movetime: 1000 }).then((res) => {
      if (trial !== t || res.cancelled || cur() !== fen || !res.lines[0]) return;
      t.pre = { fen, best: res.best, line: res.lines[0] };
    });
  }

  // you moved before the engine finished looking at the position: look now, so the move still gets a grade
  async function ensureBefore(t) {
    const g = t.gradeFor;
    if (!g || t.pre?.fen === g.before) return;
    const res = await engine.run(g.before, { movetime: 800 });
    if (trial === t && !res.cancelled && res.lines[0]) t.pre = { fen: g.before, best: res.best, line: res.lines[0] };
  }

  async function engineReply() {
    const t = trial;
    const fen = cur();
    t.thinking = true;
    renderTrial();
    await ensureBefore(t);
    if (trial !== t || cur() !== fen) return;
    engine.run(fen, { movetime: 1500 }).then((res) => {
      if (trial !== t || cur() !== fen) return;
      t.thinking = false;
      if (res.cancelled || !active) return renderTrial();
      grade(fen, res.lines[0]);
      if (!res.best) return renderTrial();
      const c = new Chess(fen);
      const m = c.move(uciToMove(res.best));
      t.fens.push(c.fen());
      t.moves.push(m);
      step();
    });
  }

  // playing both sides: no reply, so look at the position only to grade your move
  async function gradeOnly() {
    const t = trial;
    const fen = cur();
    await ensureBefore(t);
    if (trial !== t || cur() !== fen) return;
    engine.run(fen, { movetime: 1000 }).then((res) => {
      if (trial !== t || res.cancelled || cur() !== fen) return;
      grade(fen, res.lines[0]);
      renderTrial();
    });
  }

  /** How much your move gave away: the score before it against the engine's score after it. */
  function grade(afterFen, after) {
    const g = trial.gradeFor;
    if (!g || g.after !== afterFen) return;
    trial.gradeFor = null;
    const pre = trial.pre;
    if (!pre || pre.fen !== g.before || !after) return;
    const sign = trial.side === "w" ? 1 : -1;
    const loss = Math.max(0, (evalScore(pre.line) - evalScore(after)) * sign);
    const bestSan = pre.best && pre.best !== g.uci ? uciToSan(g.before, pre.best) : null;
    const [cls, word] =
      loss <= 25 || !bestSan ? ["best", "as good as the engine's choice"]
      : loss <= 70 ? ["good", `good. ${bestSan} was a little better`]
      : loss <= 180 ? ["inaccuracy", `inaccurate. ${bestSan} was better`]
      : ["mistake", `a mistake. ${bestSan} was much better`];
    trial.last = { san: g.san, cls, word, score: formatEval(after) };
  }

  function canMoveInTrial() {
    if (state !== "trial" || trial.thinking || isPromoOpen()) return false;
    const c = new Chess(cur());
    return !c.isGameOver() && (c.turn() === trial.side || !trial.replies);
  }

  async function trialMove(from, to) {
    if (!canMoveInTrial()) return board.render();
    const before = cur();
    const mv = await resolveMove(before, from, to);
    if (!mv || state !== "trial" || cur() !== before) return board.render();
    const c = new Chess(before);
    const m = c.move(mv);
    if (!m) return board.render();
    trial.fens.push(c.fen());
    trial.moves.push(m);
    if (m.color === trial.side) {
      trial.last = null;
      trial.gradeFor = { before, after: c.fen(), san: m.san, uci: moveToUci(m) };
    }
    step();
  }

  function renderTrial() {
    if (!trial) return;
    const t = trial;
    const c = new Chess(cur());
    const me = colorName(t.side);
    const them = colorName(other(t.side));
    let now;
    if (c.isCheckmate()) now = `Checkmate. ${colorName(other(c.turn()))} wins.`;
    else if (c.isGameOver()) now = "It's a draw.";
    else if (t.thinking) now = `${them} is thinking…`;
    else if (c.turn() === t.side) now = `Your move as ${me}.`;
    else now = `Play ${them}'s reply yourself: the move you expected, or the one that worries you.`;
    status(
      `<b>Playing it out: ${t.which === "best" ? "the best move" : "your game move"}, ${escapeHtml(t.moves[0].san)}</b>` +
        `<br><span class="muted">${t.replies ? `The engine answers with ${them}'s strongest reply. To test a reply you expected, play ${them} yourself.` : `You play both sides. Try the reply you expected, then find the answer to it.`}</span>` +
        (t.last ? `<br><span class="tag-${t.last.cls} trial-grade">${escapeHtml(t.last.san)}: ${escapeHtml(t.last.word)}.</span> <span class="muted">Score ${t.last.score}.</span>` : "") +
        `<br>${now}`,
    );
    $("#mb-replies").textContent = t.replies ? `I'll play ${them}` : `Engine plays ${them}`;
    $("#mb-undo").disabled = t.fens.length <= 2 || t.thinking;
  }

  function endTrial() {
    if (!trial) return;
    const saved = trial.saved;
    trial = null;
    engine.stop();
    state = "done";
    board.setPosition(card.fen, { check: checkSquare(new Chess(card.fen)) });
    board.setArrows(saved.arrows);
    status(saved.status);
    $("#mb-trial").hidden = true;
    $("#mb-main").hidden = false;
    showNext();
  }

  $("#mb-try-best").onclick = () => startTrial("best");
  $("#mb-try-mine").onclick = () => startTrial("mine");
  $("#mb-trial-back").onclick = endTrial;
  $("#mb-restart").onclick = () => {
    engine.stop();
    trial.thinking = false;
    trial.fens = trial.fens.slice(0, 2);
    trial.moves = trial.moves.slice(0, 1);
    trial.last = trial.gradeFor = null;
    step();
  };
  $("#mb-undo").onclick = () => {
    if (trial.fens.length <= 2) return;
    engine.stop();
    trial.thinking = false;
    // back to the last position where it was your move (or the start of the line)
    do {
      trial.fens.pop();
      trial.moves.pop();
    } while (trial.fens.length > 2 && new Chess(cur()).turn() !== trial.side);
    trial.last = trial.gradeFor = null;
    step();
  };
  $("#mb-replies").onclick = () => {
    trial.replies = !trial.replies;
    step();
  };

  $("#mb-start").onclick = () => start(false);
  $("#mb-practice").onclick = () => start(true);
  $("#mb-show").onclick = reveal;
  $("#mb-next").onclick = nextCard;
  $("#mb-stop").onclick = finish;
  $("#mb-open").onclick = () => card?.gameId && ctx.switchMode("analysis", { gameId: card.gameId, review: false });
  $("#mb-delete").onclick = async () => {
    if (!card || !(await ask({ title: "Remove this position?", text: "It leaves your mistakes bank and won't come back for practice.", ok: "Remove it", danger: true }))) return;
    removeCard(card.id);
    nextCard();
    renderStats();
  };

  return {
    dests(sq) {
      if (state === "trial") return canMoveInTrial() ? new Chess(cur()).moves({ square: sq, verbose: true }).map((m) => m.to) : [];
      if (state !== "ask" || !card || isPromoOpen()) return [];
      return new Chess(card.fen).moves({ square: sq, verbose: true }).map((m) => m.to);
    },
    async onMove(from, to) {
      if (state === "trial") return trialMove(from, to);
      if (state !== "ask") return;
      const mv = await resolveMove(card.fen, from, to);
      if (!mv) return board.render();
      check(moveToUci(mv));
    },
    enter() {
      active = true;
      renderStats();
      if (trial) {
        // came back while playing a line out
        board.setOrientation(trial.side);
        trial.thinking = false;
        step();
      } else if (card) {
        // came back mid-session
        const c = new Chess(card.fen);
        board.setOrientation(c.turn());
        board.setPosition(card.fen, { check: checkSquare(c) });
        if (state === "checking") state = "ask";
      } else {
        board.setPosition(new Chess().fen());
        finish();
        if (bankStats().due) status(`You have <b>${bankStats().due}</b> position${bankStats().due === 1 ? "" : "s"} to review. Each one is a position where you went wrong.`);
      }
    },
    exit() {
      active = false;
      engine.stop();
      board.setArrows([]);
      board.setMarks({});
    },
  };
}
