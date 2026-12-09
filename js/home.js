// Home: one place to start — play, puzzles, training — with your latest numbers.

import { listGames, getProgress } from "./library.js";
import { strengthReport } from "./report.js";
import { bankStats, activityOn, streak, recentDays, dayKey } from "./bank.js";
import { rivalBot } from "./rival.js";
import { $, escapeHtml, ask } from "./util.js";
import { status as syncStatus, sendLink, onSyncChange } from "./cloud.js";
import { load, save } from "./store.js";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

export const outcomeOf = (g) =>
  !g.you ? "" : g.result === "1/2-1/2" ? "draw" : g.result === "*" ? "unfinished" : (g.result === "1-0") === (g.you === "w") ? "win" : "loss";

/** One saved game as a row, used on Home and in Stats → Games. */
export function gameRow(g, { remove = false } = {}) {
  const o = outcomeOf(g);
  const label = { win: "Won", loss: "Lost", draw: "Draw", unfinished: "Unfinished" }[o] ?? g.result;
  const bits = [
    g.date,
    `${g.moves} moves`,
    g.level != null ? `level ${g.level}` : "",
    g.site ? { lichess: "Lichess", chesscom: "Chess.com" }[g.site] : "",
    g.summary ? `${g.summary.acc}% accuracy` : g.you ? "not reviewed" : "",
    g.guided ? "guided review done" : "",
    g.opening,
  ].filter(Boolean);
  return `<div class="game-row" data-id="${g.id}">
    <span class="result ${o}">${label}</span>
    <span class="g-main"><b>${escapeHtml(g.white)}</b> vs <b>${escapeHtml(g.black)}</b>
      <span class="muted small">${bits.map(escapeHtml).join(" · ")}</span></span>
    ${g.you ? `<button class="btn small${g.guided ? "" : " primary"}" data-act="guided" title="Your worst moves first: find the better move">Review</button>` : ""}
    <button class="btn small" data-act="open">Open</button>
    ${remove ? `<button class="btn small" data-act="delete" title="Delete" aria-label="Delete">✕</button>` : ""}
  </div>`;
}

export function createHome(ctx, analysis) {
  const today = () => new Date().toDateString();

  // ---------------------------------------------------------------- sign-in card
  // shown until you sign in; "Not now" hides it for two weeks (the top bar's person icon still opens it)
  function renderAccount() {
    const until = load("hideSignIn", 0);
    $("#home-acct").hidden = syncStatus().signedIn || Date.now() < until;
  }
  onSyncChange(() => document.body.dataset.mode === "home" && renderAccount());
  $("#home-acct-later").onclick = () => {
    save("hideSignIn", Date.now() + 14 * 86400000);
    renderAccount();
  };
  $("#home-acct-form").onsubmit = async (e) => {
    e.preventDefault();
    const email = $("#home-acct-email").value.trim();
    const msg = $("#home-acct-msg");
    if (!email) return;
    $("#home-acct-send").disabled = true;
    msg.className = "small";
    msg.textContent = "Sending…";
    try {
      await sendLink(email);
      msg.textContent = `Check ${email} for an email from Supabase Auth and tap the link in it on this device. It can take a minute; look in spam too.`;
    } catch (err) {
      msg.className = "small tag-mistake";
      msg.textContent = /rate|too many|security purposes/i.test(err.message) ? "Too many sign-in emails were sent recently. Wait a few minutes and try again." : `Couldn't send the email: ${err.message}`;
    } finally {
      $("#home-acct-send").disabled = false;
    }
  };

  function render() {
    renderAccount();
    const games = listGames();
    const p = getProgress();
    const pz = p.puzzle;
    const r = strengthReport(games, pz.history, pz.rating);

    $("#home-pz-rating").textContent = pz.rating;
    $("#home-pz-today").textContent = pz.history.filter((h) => h.at && new Date(h.at).toDateString() === today()).length;
    $("#home-pz-streak").textContent = pz.streak;
    $("#home-co-good").textContent = p.coach.moves ? `${Math.round((p.coach.good / p.coach.moves) * 100)}%` : "–";
    $("#home-ch-rec").textContent = p.challenge.best;
    $("#home-co-games").textContent = p.coach.games;

    const vsCpu = games.filter((g) => g.you);
    $("#home-games").textContent = vsCpu.length;
    $("#home-est").textContent = r.estRating ? `~${r.estRating}` : "–";
    $("#home-acc").textContent = r.acc != null ? `${r.acc}%` : "–";
    $("#home-focus").textContent = r.games
      ? r.bad[0] ?? r.good[0] ?? "No clear weak spot yet. Keep playing reviewed games."
      : "Play a game against the computer. It's reviewed at the end, and your strength report starts here.";

    const inGame = analysis.inProgress();
    $("#home-resume").hidden = !inGame;
    $("#home-quick").textContent = inGame ? "New quick game" : "Quick game";
    $("#home-play-sub").textContent = `Level ${ctx.settings.computerLevel} of 20${ctx.settings.timeControl !== "none" ? ` · ${ctx.settings.timeControl}` : ""}. ${
      ctx.settings.autoReview ? "You get a full review when the game ends." : "Review the game from the Play page when it ends."
    }`;

    renderPlan(games, pz);

    $("#home-recent").innerHTML =
      games.slice(0, 5).map((g) => gameRow(g)).join("") || `<p class="muted">No games yet. Your games against the computer are saved here automatically.</p>`;
  }

  // Four things a day, every day. Small and steady beats big and rare.
  function renderPlan(games, pz) {
    const now = new Date().toDateString();
    const act = activityOn();
    const bank = bankStats();
    const rival = rivalBot();
    const rivalTested = getProgress().rival?.tested;
    const puzzles = pz.history.filter((h) => h.at && new Date(h.at).toDateString() === now).length;
    const serious = games.some((g) => g.saved && new Date(g.saved).toDateString() === now && g.you && (g.summary || g.online || g.bot));
    const trained = ["openings", "endgames", "coords", "coach", "challenge"].some((k) => act[k]);
    const items = [
      { done: puzzles >= 10, title: "Solve 10 puzzles", note: `${Math.min(puzzles, 10)} of 10 done today`, go: `data-go="puzzles"`, btn: "Puzzles" },
      {
        done: bank.due === 0,
        title: "Review your mistakes",
        note: bank.total ? (bank.due ? `${bank.due} position${bank.due === 1 ? "" : "s"} from your games due today` : `Nothing due · ${bank.mastered} of ${bank.total} mastered`) : "Positions you got wrong in reviewed games appear here",
        go: `data-go="mistakes"`, btn: "Review",
      },
      {
        done: serious,
        title: "Play a full game and review it",
        note: rivalTested
          ? `A longer game against your Rival (now ${rival.rating}) or a friend, with a review at the end`
          : "Take the Rival's strength test, then play a longer game against it",
        go: `data-go="rival"`, btn: "Rival",
      },
      { done: trained, title: "Practise one skill", note: "An opening line, an endgame, a coach game or the best-move challenge", go: `data-go="learn"`, btn: "Learn" },
    ];
    const n = items.filter((i) => i.done).length;
    $("#home-plan").innerHTML = items
      .map((i) => `<div class="plan-item${i.done ? " done" : ""}"><span class="tick">${i.done ? "✓" : ""}</span><span class="pi-text"><b>${i.title}</b><span class="muted small">${escapeHtml(i.note)}</span></span><button class="btn small" ${i.go}>${i.btn}</button></div>`)
      .join("");
    $("#home-plan-count").textContent = n === items.length ? "All done for today" : `${n} of ${items.length} done`;
    // puzzles and games from before the training log existed count too
    const known = new Map();
    for (const t of [...pz.history.map((h) => h.at), ...games.map((g) => g.saved && Date.parse(g.saved))]) {
      if (!t) continue;
      const d = dayKey(t);
      known.set(d, (known.get(d) ?? 0) + 1);
    }
    const s = streak(new Set(known.keys()));
    $("#home-streak").textContent = s.days ? `${s.days}-day streak${s.best > s.days ? ` · best ${s.best}` : ""}` : s.best ? `Best streak: ${s.best} days` : "Start your streak today";
    $("#home-days").innerHTML = recentDays(28, known)
      .map((d) => `<span class="day l${d.count === 0 ? 0 : d.count < 5 ? 1 : d.count < 15 ? 2 : 3}" title="${d.day}: ${d.count} training actions"></span>`)
      .join("");
  }

  $("#home-quick").onclick = async () => {
    if (analysis.inProgress() && !(await ask({ title: "Start a new game?", text: "The one in progress will be left unfinished.", ok: "Start a new game", cancel: "Keep playing" }))) return;
    ctx.switchMode("analysis");
    analysis.quickGame();
  };
  $("#home-blind").onclick = () => {
    ctx.switchMode("analysis");
    analysis.openBlindGameDialog();
  };
  $("#home-new").onclick = () => {
    ctx.switchMode("analysis");
    analysis.openNewGameDialog();
  };
  $("#home-resume").onclick = () => ctx.switchMode("analysis");
  $("#home-analyse").onclick = () => {
    if (analysis.inProgress()) return ctx.switchMode("analysis");
    ctx.switchMode("analysis", { fen: START, orientation: "w" });
  };
  $("#home-recent").addEventListener("click", (e) => {
    const id = e.target.closest(".game-row")?.dataset.id;
    if (id && e.target.closest("[data-act=open]")) ctx.switchMode("analysis", { gameId: id });
    if (id && e.target.closest("[data-act=guided]")) ctx.switchMode("analysis", { gameId: id, guided: true });
  });

  return {
    dests: () => [],
    onMove() {},
    enter: render,
    exit() {},
  };
}
