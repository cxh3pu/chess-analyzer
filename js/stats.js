// Stats: your own admin page — progress over time, the strength report,
// every saved game, and backup / reset tools.

import { listGames, deleteGame, getProgress, updateProgress } from "./library.js";
import { exportAll, importAll, save } from "./store.js";
import { strengthReport, PHASES, PHASE_NAME } from "./report.js";
import { ENDGAMES } from "./endgames.js";
import { nice } from "./puzzles.js";
import { gameRow, outcomeOf } from "./home.js";
import { $, $$, download, toast, escapeHtml, ask } from "./util.js";
import { fetchGames, saveImported, unreviewedImports, reviewGame, SITES } from "./import.js";
import { load, save as saveKey } from "./store.js";
import { status as syncStatus, sync, sendLink, signOut, deleteAccount, onSyncChange, takeLinkResult } from "./cloud.js";

const DAY = 86400000;
const dayKey = (d) => new Date(d).toDateString();
const gameTime = (g) => (g.saved ? Date.parse(g.saved) : Date.parse((g.date ?? "").replaceAll(".", "-")) || 0);

/** A simple line chart as SVG, drawn at the box's real pixel size so text stays crisp. */
function lineChart(el, values, { min, max, fmt = (v) => v, emptyText }) {
  if (values.length < 2) return (el.innerHTML = `<div class="empty">${emptyText}</div>`);
  const w = el.clientWidth || 300;
  const h = el.clientHeight || 170;
  const pad = { l: 36, r: 8, t: 10, b: 18 };
  const lo = min ?? Math.min(...values);
  const hi = max ?? Math.max(...values);
  const span = hi - lo || 1;
  const x = (i) => pad.l + (i / (values.length - 1)) * (w - pad.l - pad.r);
  const y = (v) => pad.t + (1 - (v - lo) / span) * (h - pad.t - pad.b);
  const pts = values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const grid = [lo, (lo + hi) / 2, hi]
    .map((v) => `<line x1="${pad.l}" x2="${w - pad.r}" y1="${y(v)}" y2="${y(v)}" stroke="currentColor" opacity=".12"/>
      <text x="${pad.l - 6}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="var(--muted)">${fmt(Math.round(v))}</text>`)
    .join("");
  const last = values.at(-1);
  el.innerHTML = `<svg viewBox="0 0 ${w} ${h}" role="img">
    ${grid}
    <polyline points="${pts}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round"/>
    <circle cx="${x(values.length - 1)}" cy="${y(last)}" r="4" fill="var(--accent)"/>
    <text x="${pad.l}" y="${h - 3}" font-size="11" fill="var(--muted)">oldest</text>
    <text x="${w - pad.r}" y="${h - 3}" font-size="11" fill="var(--muted)" text-anchor="end">latest</text>
  </svg>`;
}

export function createStats(ctx) {
  let tab = "overview";

  function showTab(name) {
    tab = name;
    for (const b of $$("#stats-tabs [data-stab]")) b.classList.toggle("on", b.dataset.stab === name);
    for (const d of $$("[data-stats]")) d.hidden = d.dataset.stats !== name;
    ({ overview: renderOverview, report: renderReport, games: renderGames, data: renderData })[name]();
  }

  // ---------------------------------------------------------------- overview

  function renderOverview() {
    const games = listGames();
    const p = getProgress();
    const pz = p.puzzle;
    const vsCpu = games.filter((g) => g.you);
    const r = strengthReport(games, pz.history, pz.rating);
    const week = Date.now() - 7 * DAY;

    const weekAgo = [...pz.history].reverse().find((h) => h.at && h.at < week);
    const pzDelta = weekAgo ? pz.rating - weekAgo.rating : null;
    const results = { win: 0, draw: 0, loss: 0 };
    for (const g of vsCpu) results[outcomeOf(g)] = (results[outcomeOf(g)] ?? 0) + 1;
    const reviewed = vsCpu.filter((g) => g.summary);
    const recentAcc = reviewed.slice(0, 5).map((g) => g.summary.acc);
    const olderAcc = reviewed.slice(5, 10).map((g) => g.summary.acc);
    const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
    const accDelta = recentAcc.length && olderAcc.length ? Math.round(avg(recentAcc) - avg(olderAcc)) : null;
    const delta = (d, unit = "") => (d == null || d === 0 ? "" : `<span class="delta ${d > 0 ? "up" : "down"}">${d > 0 ? "▲" : "▼"} ${Math.abs(d)}${unit}</span>`);
    const egDone = ENDGAMES.filter((e) => p.endgames[e.id]?.done).length;

    const kpis = [
      [pz.rating, `Puzzle rating${pzDelta != null ? " · vs a week ago" : ""}`, delta(pzDelta)],
      [r.estRating ? `~${r.estRating}` : "–", "Estimated playing strength"],
      [r.acc != null ? `${r.acc}%` : "–", "Average game accuracy", delta(accDelta, "%")],
      [`${results.win}/${results.draw}/${results.loss}`, "Won / drawn / lost vs computer"],
      [`${pz.solved}`, `Puzzles solved · best streak ${pz.bestStreak}`],
      [`${egDone}/${ENDGAMES.length}`, "Endgames mastered"],
      [`${p.mistakes.fixed}`, "Own mistakes fixed in practice"],
      [`${Math.max(p.coords.best.w, p.coords.best.b)}`, "Best coordinates score"],
      [`${p.challenge.best}`, `Best-move challenge record · ${p.challenge.runs} runs`],
      [p.coach.moves ? `${Math.round((p.coach.good / p.coach.moves) * 100)}%` : "–", `Good moves in coach games${p.coach.brilliant ? ` · ${p.coach.brilliant} brilliant` : ""}`],
    ];
    $("#st-kpis").innerHTML = kpis.map(([v, label, d = ""]) => `<div class="kpi"><b>${v}${d}</b><span>${label}</span></div>`).join("");

    const hist = pz.history.slice(-150);
    lineChart($("#st-pz-chart"), [1200, ...hist.map((h) => h.rating)].slice(-150), {
      emptyText: "Solve a few puzzles to see your rating line.",
    });
    $("#st-pz-range").textContent = hist.length ? `last ${hist.length} puzzles` : "";
    lineChart($("#st-acc-chart"), reviewed.slice(0, 40).reverse().map((g) => g.summary.acc), {
      min: 0, max: 100, fmt: (v) => `${v}%`,
      emptyText: "Finish two games against the computer (with review on) to see your accuracy trend.",
    });

    // activity: puzzles + games per day for the last 28 days
    const counts = new Map();
    const bump = (t) => t && counts.set(dayKey(t), (counts.get(dayKey(t)) ?? 0) + 1);
    pz.history.forEach((h) => bump(h.at));
    games.forEach((g) => bump(gameTime(g)));
    const days = Array.from({ length: 28 }, (_, i) => new Date(Date.now() - (27 - i) * DAY));
    $("#st-activity").innerHTML = days
      .map((d) => {
        const n = counts.get(d.toDateString()) ?? 0;
        const lvl = n === 0 ? "" : n < 4 ? "l1" : n < 10 ? "l2" : "l3";
        return `<i class="${lvl}" title="${d.toLocaleDateString()}: ${n} puzzle${n === 1 ? "" : "s"}/games"></i>`;
      })
      .join("");

    // results by level
    const byLevel = new Map();
    for (const g of vsCpu) {
      if (g.level == null) continue;
      const s = byLevel.get(g.level) ?? { win: 0, draw: 0, loss: 0, unfinished: 0, acc: [] };
      s[outcomeOf(g)]++;
      if (g.summary) s.acc.push(g.summary.acc);
      byLevel.set(g.level, s);
    }
    $("#st-levels").innerHTML = byLevel.size
      ? `<table class="table"><thead><tr><th>Level</th><th class="num">Won</th><th class="num">Drawn</th><th class="num">Lost</th><th class="num">Avg accuracy</th></tr></thead><tbody>${[...byLevel]
          .sort((a, b) => a[0] - b[0])
          .map(([lv, s]) => `<tr><td>${lv}</td><td class="num">${s.win}</td><td class="num">${s.draw}</td><td class="num">${s.loss}</td><td class="num">${s.acc.length ? Math.round(avg(s.acc)) + "%" : "–"}</td></tr>`)
          .join("")}</tbody></table>
        <p class="muted small">Aim for a level where you win about half your games, then move up.</p>`
      : `<p class="muted">No games against the computer yet.</p>`;
  }

  // ---------------------------------------------------------------- strength report

  function renderReport() {
    const p = getProgress();
    const r = strengthReport(listGames(), p.puzzle.history, p.puzzle.rating);
    const el = $("#st-report");
    const tips = r.tips.map((t, i) => `<li><button class="btn small primary" data-tip="${i}">${t.mode === "puzzles" ? "Start puzzles" : t.mode === "analysis" ? "Play a game" : "Practise"}</button> ${t.text}</li>`);
    const themeRows = [...r.themes].sort((a, b) => a.pct - b.pct);

    if (!r.games) {
      el.innerHTML = `<article class="card"><h3>Your strength report</h3>
        <p>This report reads your <b>reviewed games</b> (against the computer and imported from Lichess or Chess.com) and your puzzle results, then tells you what you do well and what costs you points.</p>
        <p class="muted">You don't have a reviewed game yet. Play one — with "Review my game automatically" on (Settings → Playing) it's reviewed as soon as it ends.</p>
        <div class="row"><button class="btn primary" id="rp-play">Play the computer</button></div>
        ${themeRows.length ? `<h4>Puzzle themes so far</h4>${themeTable(themeRows)}` : ""}
      </article>`;
      $("#rp-play").onclick = () => ctx.switchMode("home");
      return;
    }

    el.innerHTML = `
      <div class="report-head">
        <div class="kpi"><b>~${r.estRating}</b><span>Estimated strength</span></div>
        <div class="kpi"><b>${r.acc}%</b><span>Average accuracy</span></div>
        <div class="kpi"><b>${r.rates.blunders.toFixed(1)}</b><span>Blunders per game</span></div>
        <div class="kpi"><b>${r.games}</b><span>Reviewed games${r.games < 5 ? " (more = better report)" : ""}</span></div>
      </div>
      <div class="report-cols">
        <article class="card"><h3>Strengths</h3>
          <ul class="points">${r.good.map((x) => `<li class="good">${x}</li>`).join("") || `<li>Nothing stands out yet — that comes with more games.</li>`}</ul></article>
        <article class="card"><h3>Weaknesses</h3>
          <ul class="points">${r.bad.map((x) => `<li class="bad">${x}</li>`).join("") || `<li>${r.games < 3 ? "Too early to tell — play a few more games." : "No clear weak spot. Try a stronger level."}</li>`}</ul></article>
        <article class="card"><h3>By phase of the game</h3>
          <div class="bars">${PHASES.map((ph) =>
            r.phases[ph] ? `<div class="bar"><span>${PHASE_NAME[ph]}</span><span class="fill"><i style="width:${r.phases[ph].acc}%"></i></span><b>${r.phases[ph].acc}%</b></div>` : "",
          ).join("")}</div>
          <table class="table"><tbody>
            <tr><td>Mistakes per game</td><td class="num">${r.rates.mistakes.toFixed(1)}</td></tr>
            <tr><td>Pieces left hanging per game</td><td class="num">${r.rates.hung.toFixed(1)}</td></tr>
            <tr><td>Missed wins per game</td><td class="num">${r.rates.missedWin.toFixed(1)}</td></tr>
            ${r.time ? `<tr><td>Mistakes with under 30 seconds left</td><td class="num">${r.time.lowTime} of ${r.time.errors}</td></tr>` : ""}
            <tr><td>Best level beaten</td><td class="num">${r.bestWinLevel ?? "–"}</td></tr>
          </tbody></table></article>
        <article class="card"><h3>What to practise next</h3><ul class="points">${tips.join("")}</ul></article>
      </div>
      ${r.openings.length ? `<article class="card"><h3>Your openings</h3>
        <table class="table"><thead><tr><th>Opening</th><th class="num">Games</th><th class="num">Won–drawn–lost</th><th class="num">Score</th><th class="num">Opening accuracy</th></tr></thead><tbody>${r.openings
          .map((o) => `<tr><td>${escapeHtml(o.name)}</td><td class="num">${o.n}</td><td class="num">${o.win}–${o.draw}–${o.loss}</td><td class="num">${o.score}%</td><td class="num">${o.acc != null ? o.acc + "%" : "–"}</td></tr>`)
          .join("")}</tbody></table>
        <p class="muted small">Openings you've played at least twice. A low score in one you play often is the first one to learn properly.</p></article>` : ""}
      ${themeRows.length ? `<article class="card"><h3>Puzzle themes</h3>${themeTable(themeRows)}</article>` : ""}
      <p class="muted small">Based on your last ${r.games} reviewed games and ${p.puzzle.history.length} puzzles. "Estimated strength" is a rough guide from how many points your moves lose on average — not an official rating.</p>`;
    el.querySelectorAll("[data-tip]").forEach((b) => {
      const t = r.tips[Number(b.dataset.tip)];
      b.onclick = () => (t.mode === "analysis" ? ctx.switchMode("home") : ctx.switchMode(t.mode, t.args));
    });
  }

  const themeTable = (rows) => `<table class="table"><thead><tr><th>Theme</th><th class="num">Tried</th><th class="num">Solved</th></tr></thead><tbody>${rows
    .map((t) => `<tr><td>${nice(t.theme)}</td><td class="num">${t.n}</td><td class="num">${t.pct}%</td></tr>`)
    .join("")}</tbody></table>`;

  // ---------------------------------------------------------------- games

  function renderGames() {
    const f = $("#st-filter").value;
    const games = listGames().filter((g) =>
      f === "all" ? true : f === "cpu" ? g.you && !g.site : f === "imported" ? !!g.site : f === "unreviewed" ? g.you && !g.summary : outcomeOf(g) === f,
    );
    $("#st-games").innerHTML = games.map((g) => gameRow(g, { remove: true })).join("") || `<p class="muted">No games here.</p>`;
  }
  $("#st-filter").onchange = renderGames;

  // ---------------------------------------------------------------- import from Lichess / Chess.com

  const last = load("importFrom", null);
  if (last) {
    $("#imp-site").value = last.site;
    $("#imp-user").value = last.user;
  }
  let batch = null;
  const impStatus = (t) => ($("#imp-status").textContent = t);

  // Automatic import: checks for new games now and then, reviews them while the engine is free
  const IDLE = new Set(["home", "stats", "settings"]); // pages that don't use the engine
  const CHECK_EVERY = 30 * 60 * 1000;
  let auto = { on: false, last: 0, added: 0, ...load("autoImport", {}) };
  const saveAuto = () => saveKey("autoImport", auto);
  const clock = (t) => new Date(t).toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit", hour12: false });
  function renderAuto() {
    $("#imp-auto").checked = auto.on;
    const from = load("importFrom", null);
    $("#imp-auto-status").textContent = !auto.on
      ? "When this is on, the app checks for new games when it opens and every 30 minutes while it's open, then reviews them while you're on Home, Stats or Settings."
      : `On for ${from?.user} on ${SITES[from?.site] ?? ""}. ` +
        (auto.last ? `Last checked at ${clock(auto.last)}${auto.added ? `, ${auto.added} new game${auto.added === 1 ? "" : "s"}` : ", nothing new"}.` : "Checking soon.") +
        " Checks when the app opens and every 30 minutes.";
  }
  $("#imp-auto").onchange = () => {
    const site = $("#imp-site").value;
    const user = $("#imp-user").value.trim();
    if ($("#imp-auto").checked && !user) {
      $("#imp-auto").checked = false;
      return impStatus("Enter your username first, then switch this on.");
    }
    if ($("#imp-auto").checked) saveKey("importFrom", { site, user });
    auto = { ...auto, on: $("#imp-auto").checked, last: 0 };
    saveAuto();
    renderAuto();
    if (auto.on) autoCheck();
  };

  /** Fetches new games if automatic import is on and it's time. Quiet unless it finds something. */
  async function autoCheck({ force = false } = {}) {
    const from = load("importFrom", null);
    if (!auto.on || !from || autoCheck.busy || !navigator.onLine) return;
    if (!force && Date.now() - auto.last < CHECK_EVERY - 60000) return;
    autoCheck.busy = true;
    try {
      const items = await fetchGames(from.site, from.user, 25);
      const r = saveImported(from.site, from.user, items);
      auto = { ...auto, last: Date.now(), added: r.added };
      saveAuto();
      if (r.added) {
        toast(`${r.added} new ${SITES[from.site]} game${r.added === 1 ? "" : "s"} imported. Reviewing ${r.added === 1 ? "it" : "them"} now.`, 3500);
        if (document.body.dataset.mode === "stats" && tab === "games") renderGames();
      }
    } catch {
      // try again at the next check; nothing to tell the user unless they look
      auto = { ...auto, last: Date.now(), added: 0 };
      saveAuto();
    } finally {
      autoCheck.busy = false;
      renderAuto();
      renderImport();
    }
    if (IDLE.has(document.body.dataset.mode)) reviewImported({ quiet: true });
  }

  /** Called on every page change: pause the background review on pages that use the engine, resume on the others. */
  function onPageChange(name) {
    if (!auto.on) return;
    if (!IDLE.has(name) && batch) {
      batch.stop = true;
      batch.paused = true;
      ctx.engine.stop();
    } else if (IDLE.has(name) && !batch && unreviewedImports().length) setTimeout(() => IDLE.has(document.body.dataset.mode) && reviewImported({ quiet: true }), 800);
  }
  function renderImport() {
    const n = unreviewedImports().length;
    $("#imp-review").hidden = !n || !!batch;
    $("#imp-review").textContent = `Review ${n} imported game${n === 1 ? "" : "s"}`;
    $("#imp-stop").hidden = !batch;
    $("#imp-go").disabled = !!batch;
  }
  const ERRORS = {
    "bad-user": () => "Usernames only use letters, numbers, - and _.",
    "not-found": (site, user) => `There's no ${SITES[site]} player called ${user}.`,
    busy: (site) => `${SITES[site]} is busy. Try again in a minute.`,
    failed: (site) => `${SITES[site]} didn't send the games. Try again later.`,
    network: (site) => `Couldn't reach ${SITES[site]}. Check your connection.`,
  };
  $("#imp-form").onsubmit = (e) => {
    e.preventDefault();
    $("#imp-go").click();
  };
  $("#imp-go").onclick = async () => {
    const site = $("#imp-site").value;
    const user = $("#imp-user").value.trim();
    if (!user) return impStatus("Enter your username first.");
    impStatus(`Fetching your games from ${SITES[site]}…`);
    $("#imp-go").disabled = true;
    try {
      const items = await fetchGames(site, user, Number($("#imp-max").value));
      saveKey("importFrom", { site, user });
      const r = saveImported(site, user, items);
      renderGames();
      if (!items.length) impStatus(`No standard games found for ${user} on ${SITES[site]}.`);
      else {
        const extra = [r.skipped && `${r.skipped} already here`, r.bad && `${r.bad} skipped (too short or unreadable)`].filter(Boolean).join(", ");
        impStatus(`Imported ${r.added} game${r.added === 1 ? "" : "s"}${extra ? ` (${extra})` : ""}.`);
        if (unreviewedImports().length) return reviewImported();
      }
    } catch (err) {
      impStatus((ERRORS[err.message] ?? ERRORS.network)(site, user));
    } finally {
      $("#imp-go").disabled = !!batch;
    }
    renderImport();
  };

  async function reviewImported({ quiet = false } = {}) {
    const games = unreviewedImports();
    if (!games.length || batch) return renderImport();
    batch = { stop: false, paused: false };
    renderImport();
    const depth = Math.min(ctx.settings.reviewDepth, 12);
    let done = 0, mistakes = 0, paused = false;
    for (const g of games) {
      if (batch.stop) break;
      const r = await reviewGame(ctx.engine, g.id, depth, (i, n) =>
        impStatus(`Reviewing game ${done + 1} of ${games.length} (move ${Math.ceil(i / 2)} of ${Math.ceil(n / 2)}). You can keep using the app.`),
      );
      if (!r) {
        paused = true;
        break;
      }
      done++;
      mistakes += r.added;
      if (document.body.dataset.mode === "stats" && tab === "games") renderGames();
    }
    const left = unreviewedImports().length;
    const stopped = batch.stop;
    const autoPaused = batch.paused;
    batch = null;
    if (stopped) paused = false;
    const msg =
      `Reviewed ${done} game${done === 1 ? "" : "s"}` +
      (mistakes ? `. ${mistakes} mistake${mistakes === 1 ? "" : "s"} added to Learn → Mistakes` : "") +
      (!left
        ? ". Your strength report now includes them."
        : autoPaused
          ? `. ${left} still to review: paused while the engine is in use. It carries on when you're back on Home, Stats or Settings.`
          : `. ${left} still to review${paused ? ": the engine was needed elsewhere" : ""}. Press Review to carry on.`);
    impStatus(msg);
    if (quiet && !left && done && !(document.body.dataset.mode === "stats" && tab === "games")) toast(msg.replace(". Your strength report now includes them.", "."), 4000);
    renderImport();
  }
  $("#imp-review").onclick = reviewImported;
  $("#imp-stop").onclick = () => {
    if (!batch) return;
    batch.stop = true;
    ctx.engine.stop();
  };
  $("#st-games").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-act]");
    const id = e.target.closest(".game-row")?.dataset.id;
    if (!b || !id) return;
    if (b.dataset.act === "open") return ctx.switchMode("analysis", { gameId: id });
    if (b.dataset.act === "guided") return ctx.switchMode("analysis", { gameId: id, guided: true });
    if (b.dataset.act === "replay") return ctx.switchMode("analysis", { gameId: id, replay: true });
    if (await ask({ title: "Delete this game?", text: "This can't be undone.", ok: "Delete", danger: true })) {
      deleteGame(id);
      renderGames();
    }
  });

  // ---------------------------------------------------------------- data

  function renderData() {
    let bytes = 0;
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k.startsWith("chess-analyzer:")) bytes += k.length + (localStorage.getItem(k)?.length ?? 0);
    }
    $("#dt-storage").textContent = `${listGames().length} game${listGames().length === 1 ? "" : "s"} and your progress use about ${Math.max(1, Math.round((bytes * 2) / 1024))} KB of this browser's storage (browsers allow about 5 MB). ${syncStatus().signedIn ? "A copy is kept in your account." : "Everything stays on this device unless you sign in."}`;
    renderAccount();
  }

  // ---------------------------------------------------------------- account
  const ago = (iso) => {
    const s = Math.round((Date.now() - Date.parse(iso)) / 1000);
    return s < 60 ? "just now" : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : new Date(iso).toLocaleDateString("en-ZA", { day: "numeric", month: "long" });
  };
  const acctMsg = (text, bad = false) => {
    const el = $("#acct-msg");
    el.textContent = text;
    el.className = `small${bad ? " tag-mistake" : ""}`;
  };
  function renderAccount() {
    const s = syncStatus();
    $("#acct-out").hidden = s.signedIn;
    $("#acct-in").hidden = !s.signedIn;
    if (!s.signedIn) return;
    $("#acct-who").textContent = s.email ?? "your account";
    $("#acct-state").textContent = s.syncing ? "Syncing…" : s.error ? `The last sync didn't finish: ${s.error}` : s.lastSync ? `Last synced ${ago(s.lastSync)}. Changes are sent a few seconds after you make them.` : "Not synced yet.";
    $("#acct-sync").disabled = s.syncing;
  }
  onSyncChange(() => document.body.dataset.mode === "stats" && tab === "data" && renderAccount());

  const chooseSide = () =>
    ask({
      title: "Which progress should this device use?",
      text: "Your account already has progress from another device, and this device has its own. Your games are merged either way. For your puzzle rating, training, mistake bank and Rival, pick one to keep.",
      ok: "Use my account's",
      cancel: "Keep this device's",
    }).then((yes) => (yes ? "account" : "device"));

  /** Syncs, and reloads the page when data in this browser was replaced, so every screen shows it. */
  async function syncNow(opts = {}) {
    const { changed } = await sync({ choose: chooseSide, ...opts });
    const s = syncStatus();
    if (s.error) acctMsg(s.error, true);
    if (changed) {
      sessionStorage.setItem("atlas-synced", "1");
      location.reload();
    }
    return s;
  }
  $("#acct-form").onsubmit = async (e) => {
    e.preventDefault();
    const email = $("#acct-email").value.trim();
    if (!email) return;
    $("#acct-send").disabled = true;
    acctMsg("Sending…");
    try {
      await sendLink(email);
      acctMsg(`Check ${email} for an email from Supabase Auth and tap the link in it on this device. It can take a minute; look in spam too.`);
    } catch (err) {
      acctMsg(/rate|too many|security purposes/i.test(err.message) ? "Too many sign-in emails were sent recently. Wait a few minutes and try again." : `Couldn't send the email: ${err.message}`, true);
    } finally {
      $("#acct-send").disabled = false;
    }
  };
  $("#acct-sync").onclick = async () => {
    acctMsg("");
    const s = await syncNow();
    if (!s.error) acctMsg("Up to date.");
  };
  $("#acct-signout").onclick = async () => {
    if (!(await ask({ title: "Sign out?", text: "Everything stays on this device. Changes you make here won't reach your account until you sign in again.", ok: "Sign out" }))) return;
    await signOut();
    acctMsg("Signed out.");
    renderData();
  };
  $("#acct-delete").onclick = async () => {
    if (!(await ask({ title: "Delete your account?", text: "Your account, your email address and every game and bit of progress stored with it are deleted from the server. This device keeps its own copy. This can't be undone.", ok: "Delete my account", danger: true }))) return;
    try {
      await deleteAccount();
      acctMsg("Your account and everything stored with it are deleted.");
    } catch (err) {
      acctMsg(`Couldn't delete it: ${err.message}`, true);
    }
    renderData();
  };

  // back from the emailed link, or after a sync reloaded the page
  {
    const r = takeLinkResult();
    if (r === "signed-in") syncNow().then((s) => !s.error && acctMsg("You're signed in. This device is now synced with your account."));
    else if (r) acctMsg(r, true);
    if (sessionStorage.getItem("atlas-synced")) {
      sessionStorage.removeItem("atlas-synced");
      acctMsg("Synced with your account.");
    }
  }
  /** On opening the app and coming back to it: fetch what other devices changed. */
  let lastPull = 0;
  function pullIfStale() {
    if (!syncStatus().signedIn || Date.now() - lastPull < 2 * 60 * 1000) return;
    lastPull = Date.now();
    // replace the page's data only where nothing is in progress: on Home and Stats
    sync({ choose: chooseSide }).then(({ changed }) => {
      if (!changed) return;
      if (["home", "stats"].includes(document.body.dataset.mode)) {
        sessionStorage.setItem("atlas-synced", "1");
        location.reload();
      } else toast("Synced with your account. Some pages update next time you open them.", 3500);
    });
  }

  $("#pr-export").onclick = () => {
    const games = listGames();
    if (!games.length) return toast("No games to download yet.");
    download(`my-games-${new Date().toISOString().slice(0, 10)}.pgn`, games.map((g) => g.pgn).join("\n\n"), "application/x-chess-pgn");
  };
  $("#pr-backup").onclick = () =>
    download(`atlas-chess-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(exportAll(), null, 1), "application/json");
  $("#pr-restore").onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!(await ask({ title: "Restore this backup?", text: "It replaces your current games, progress and settings.", ok: "Restore", danger: true }))) return;
      importAll(data);
      location.reload();
    } catch {
      toast("That file isn't an Atlas Chess Analyzer backup.");
    }
    e.target.value = "";
  };
  $("#dt-reset-puzzles").onclick = async () => {
    if (!(await ask({ title: "Reset your puzzle rating?", text: "Your rating goes back to 1200 and your puzzle history is cleared. This can't be undone.", ok: "Reset", danger: true }))) return;
    updateProgress((p) => (p.puzzle = { rating: 1200, history: [], solved: 0, failed: 0, streak: 0, bestStreak: 0, seen: [] }));
    toast("Puzzle progress reset");
    renderData();
  };
  $("#dt-reset-training").onclick = async () => {
    if (!(await ask({ title: "Clear your training progress?", text: "Openings, endgames, coordinates and mistake practice start again. Your favourite openings and your repertoire are kept. This can't be undone.", ok: "Clear it", danger: true }))) return;
    updateProgress((p) => {
      p.endgames = {};
      p.openings = { favourites: p.openings.favourites, repertoire: p.openings.repertoire, drills: {}, courses: {} };
      p.coords = { best: { w: 0, b: 0 }, runs: 0 };
      p.mistakes = { fixed: 0 };
    });
    toast("Training progress reset (favourite openings and repertoire kept)");
  };
  $("#dt-delete-games").onclick = async () => {
    const n = listGames().length;
    if (!n) return toast("There are no saved games.");
    if (!(await ask({ title: `Delete all ${n} saved games?`, text: "Download a backup first if you might want them. This can't be undone.", ok: "Delete all", danger: true }))) return;
    save("games", []);
    toast("All games deleted");
    renderData();
  };

  $("#stats-tabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-stab]");
    if (b && b.dataset.stab !== tab) ctx.switchMode("stats", { tab: b.dataset.stab });
  });
  let resizeTimer;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => document.body.dataset.mode === "stats" && tab === "overview" && renderOverview(), 150);
  });

  return {
    dests: () => [],
    onMove() {},
    enter(args = {}) {
      showTab(args.tab ?? "overview");
      renderImport();
      renderAuto();
    },
    autoCheck,
    pullIfStale,
    onPageChange,
    exit() {},
  };
}
