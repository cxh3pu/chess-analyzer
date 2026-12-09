// Learn → Mistakes: your own mistakes, back on a schedule until you stop making them.

import { Chess } from "../vendor/chess.js";
import { listCards, dueCards, answer, removeCard, bankStats, logActivity, INTERVALS, MASTERED } from "./bank.js";
import { play } from "./sound.js";
import { $, uciToMove, moveToUci, checkSquare, resolveMove, isPromoOpen, winPct, uciToSan, colorName, escapeHtml, ask } from "./util.js";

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
  }

  function showNext() {
    $("#mb-show").hidden = true;
    $("#mb-next").hidden = false;
    $("#mb-next").textContent = queue.length ? "Next" : "Finish";
    renderStats();
  }

  function finish() {
    card = null;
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
      if (state !== "ask" || !card || isPromoOpen()) return [];
      return new Chess(card.fen).moves({ square: sq, verbose: true }).map((m) => m.to);
    },
    async onMove(from, to) {
      if (state !== "ask") return;
      const mv = await resolveMove(card.fen, from, to);
      if (!mv) return board.render();
      check(moveToUci(mv));
    },
    enter() {
      active = true;
      renderStats();
      if (card) {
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
