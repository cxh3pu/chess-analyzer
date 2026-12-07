// Bots of different strengths: how they pick moves, your record against
// each, and your "bot rating" (Elo against the bots' ratings).

import { BOTS } from "../config.js";
import { getProgress, updateProgress } from "./library.js";
import { $, escapeHtml } from "./util.js";
import { botFace } from "./faces.js";

/**
 * A bot's move. Strong bots use Stockfish's own rating limit; weak bots look
 * only a few moves ahead and sometimes pick a worse move on purpose.
 */
export async function botMove(engine, fen, bot) {
  if (bot.elo) return engine.run(fen, { movetime: bot.think, elo: bot.elo });
  if (!bot.blunder) return engine.run(fen, { movetime: bot.think, skill: bot.skill ?? 20 });
  const started = performance.now();
  const res = await engine.run(fen, { depth: bot.depth ?? 4, multipv: 5, skill: bot.skill ?? 0 });
  if (res.cancelled) return res;
  // feel human: don't answer instantly
  const wait = bot.think - (performance.now() - started);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  const lines = res.lines.filter((l) => l.pv?.[0]);
  if (lines.length > 1 && Math.random() < bot.blunder) {
    const pick = lines[1 + Math.floor(Math.random() * (lines.length - 1))];
    return { ...res, best: pick.pv[0] };
  }
  return res;
}

/** Updates your record and bot rating after a finished game. Returns { rating, diff } or null. */
export function recordBotResult(bot, result, you) {
  if (result === "*") return null;
  const score = result === "1/2-1/2" ? 0.5 : (result === "1-0") === (you === "w") ? 1 : 0;
  let out = null;
  updateProgress((p) => {
    p.bots ??= { rating: 800, games: 0, vs: {} };
    const b = p.bots;
    const rec = (b.vs[bot.id] ??= { w: 0, d: 0, l: 0 });
    rec[score === 1 ? "w" : score === 0 ? "l" : "d"]++;
    const k = b.games < 15 ? 48 : 24;
    const expected = 1 / (1 + 10 ** ((bot.rating - b.rating) / 400));
    const before = b.rating;
    b.rating = Math.max(100, Math.round(b.rating + k * (score - expected)));
    b.games++;
    out = { rating: b.rating, diff: b.rating - before };
  });
  return out;
}

/** The next bot on your ladder: the weakest one you haven't beaten that's within reach. */
export function suggestedBot(rating = getProgress().bots?.rating ?? 800) {
  const vs = getProgress().bots?.vs ?? {};
  return BOTS.find((b) => !vs[b.id]?.w && b.rating >= rating - 200) ?? BOTS.find((b) => b.rating > rating) ?? BOTS.at(-1);
}

export function createBots(ctx) {
  const suggested = suggestedBot;

  function render() {
    const pb = getProgress().bots ?? { rating: 800, games: 0, vs: {} };
    const next = suggested(pb.rating);
    $("#bot-my-rating").textContent = pb.games ? pb.rating : "–";
    $("#bot-my-games").textContent = pb.games;
    $("#bot-next").textContent = next ? next.name.split(" ")[0] : "–";
    $("#bot-tc").value = ctx.settings.timeControl ?? "none";
    $("#bot-grid").innerHTML = BOTS.map((b) => {
      const r = pb.vs[b.id];
      const rec = r ? `${r.w} won · ${r.d} drawn · ${r.l} lost` : "Not played yet";
      return `<button class="bot-card${b === next ? " suggested" : ""}" data-bot="${b.id}">
        <span class="bot-av">${botFace(b.id, b.name)}</span>
        <span class="bot-top"><b>${escapeHtml(b.name)}</b><span class="rt">${b.rating}</span>${r?.w ? `<span class="beaten">✓ beaten</span>` : ""}${b === next ? `<span class="badge">Next</span>` : ""}</span>
        <span class="muted small">${escapeHtml(b.style)}</span>
        <span class="rec">${rec}</span>
      </button>`;
    }).join("");
  }

  $("#bot-grid").addEventListener("click", (e) => {
    const id = e.target.closest("[data-bot]")?.dataset.bot;
    if (!id) return;
    let color = $("#bot-color").value;
    if (color === "random") color = Math.random() < 0.5 ? "w" : "b";
    ctx.switchMode("analysis", { botId: id, color, tc: $("#bot-tc").value, blind: $("#bot-blind").value });
  });

  return { dests: () => [], onMove() {}, enter: render, exit() {} };
}
