// Coordinate trainer: a square is named, click it. 30 seconds.

import { getProgress, updateProgress } from "./library.js";
import { play } from "./sound.js";
import { $ } from "./util.js";

const FILES = "abcdefgh";
const LENGTH = 30;

export function createCoords(ctx) {
  const { board } = ctx;
  let running = false;
  let target = null;
  let score = 0;
  let endAt = 0;
  let timer = null;
  let side = "w";

  const randomSquare = () => FILES[Math.floor(Math.random() * 8)] + (1 + Math.floor(Math.random() * 8));

  function newTarget() {
    let t;
    do t = randomSquare();
    while (t === target);
    target = t;
    const el = $("#coord-target");
    el.textContent = target;
    el.hidden = false;
  }

  function startRun() {
    side = $("#co-side").value === "random" ? (Math.random() < 0.5 ? "w" : "b") : $("#co-side").value;
    board.setOrientation(side);
    board.setPosition("8/8/8/8/8/8/8/8 w - - 0 1");
    applyCoordVisibility(true);
    running = true;
    score = 0;
    endAt = performance.now() + LENGTH * 1000;
    $("#co-start").textContent = "Restart";
    newTarget();
    clearInterval(timer);
    timer = setInterval(tick, 100);
    tick();
  }

  function tick() {
    const left = Math.max(0, (endAt - performance.now()) / 1000);
    $("#co-time").textContent = Math.ceil(left);
    $("#co-score").textContent = score;
    if (left <= 0) finish();
  }

  function finish() {
    running = false;
    clearInterval(timer);
    $("#coord-target").hidden = true;
    applyCoordVisibility(false);
    const p = updateProgress((pr) => {
      pr.coords.runs++;
      pr.coords.best[side] = Math.max(pr.coords.best[side], score);
    });
    play("end");
    $("#co-status").textContent = `Time! You found ${score} squares${score >= p.coords.best[side] && score > 0 ? " — a new best!" : "."}`;
    renderBest();
  }

  function applyCoordVisibility(training) {
    // While training, coordinates follow the "Show coordinates" box; afterwards, your normal setting
    board.el.classList.toggle("show-coords", training ? $("#co-show").checked : ctx.settings.showCoords);
  }

  function renderBest() {
    const best = getProgress().coords.best;
    $("#co-best").textContent = Math.max(best.w, best.b);
  }

  $("#co-start").onclick = startRun;

  return {
    dests: () => [],
    onMove() {},
    onSquare(sq) {
      if (!running) return;
      if (sq === target) {
        score++;
        board.setMarks({ [sq]: "good" });
        play("move");
        newTarget();
      } else {
        board.setMarks({ [sq]: "bad" });
        play("bad");
      }
      setTimeout(() => running && board.setMarks({}), 250);
      tick();
    },
    enter() {
      renderBest();
      board.setOrientation($("#co-side").value === "b" ? "b" : "w");
      board.setPosition("8/8/8/8/8/8/8/8 w - - 0 1");
      $("#co-status").textContent = "Click the square that's named. 30 seconds.";
    },
    exit() {
      if (running) {
        running = false;
        clearInterval(timer);
      }
      $("#coord-target").hidden = true;
      applyCoordVisibility(false);
      board.setMarks({});
    },
  };
}
