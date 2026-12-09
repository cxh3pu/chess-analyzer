// The Play and Learn pages: one place that lists everything in each section.

import { $, escapeHtml, ask } from "./util.js";
import { bankStats } from "./bank.js";
import { COURSES, dueLines } from "./courses.js";

export function createHubs(ctx, analysis) {
  const settings = () => ctx.settings;

  function renderPlay() {
    const inGame = analysis.inProgress();
    $("#play-resume-row").hidden = !inGame;
    const tc = settings().timeControl;
    $("#play-quick-sub").textContent = `Strength ${settings().computerLevel} of 20, ${tc && tc !== "none" ? `${tc.replace("+", " + ")} clock` : "no clock"}. Change them in Settings.`;
  }

  function renderLearn() {
    const b = bankStats();
    $("#learn-mistakes-sub").textContent = b.total
      ? `${b.due} due now, ${b.total} in your bank. Positions from your own games.`
      : "Positions from your own games, back until you fix them.";
    $("#learn-courses-sub").textContent = `${COURSES.length} openings for White and Black, every move explained.`;
    const due = dueLines();
    const box = $("#learn-due");
    box.hidden = !due.length && !b.due;
    if (box.hidden) return;
    box.innerHTML = `<div class="card-head"><h3>Due today</h3></div>
      <div class="guide-list">
        ${b.due ? `<div class="guide-row"><div><b>${b.due} mistake${b.due === 1 ? "" : "s"}</b><span class="muted small">from your games</span></div><button class="btn small primary" data-go="mistakes">Review</button></div>` : ""}
        ${due.map((d) => `<div class="guide-row"><div><b>${escapeHtml(d.line.name)}</b><span class="muted small">${escapeHtml(d.course.name)}</span></div><button class="btn small" data-go="openings" data-tab="courses">Practise</button></div>`).join("")}
      </div>`;
  }

  const startIn = (fn) => {
    ctx.switchMode("analysis");
    fn();
  };
  $("#play-quick").onclick = async () => {
    if (analysis.inProgress() && !(await ask({ title: "Start a new game?", text: "The one in progress will be left unfinished.", ok: "Start a new game", cancel: "Keep playing" }))) return;
    startIn(analysis.quickGame);
  };
  $("#play-custom").onclick = () => startIn(analysis.openNewGameDialog);
  $("#play-blind").onclick = () => startIn(analysis.openBlindGameDialog);
  $("#play-resume").onclick = () => ctx.switchMode("analysis");

  const page = (render) => ({ dests: () => [], onMove() {}, enter: render, exit() {} });
  return { play: page(renderPlay), learn: page(renderLearn) };
}
