// Starts the app: settings and looks, the shared board and engine, and the
// pages (Home, Play, Analyse, Learn, Puzzles, Stats, Settings).

import { setPapiEngine } from "./papi.js";
import { openVideo } from "./video.js";
import { THEMES, BOARDS, PALETTES, FONTS, PIECE_SETS, PIECE_COLORS, DEFAULTS, ENGINES, TURN_URL } from "../config.js";
import { setGrading, GRADING } from "./judge.js";
import { setRelaySource, testRelay } from "./net.js";
import { Engine } from "./engine.js";
import { Board } from "./board.js";
import { setPieceSet, previewHtml, pieceHtml } from "./pieces.js";
import { sound, play } from "./sound.js";
import { load, save } from "./store.js";
import { $, $$, toast, setNextPromotion } from "./util.js";
import { matchAny, describe, createListener, canListen, canSpeak, speakMove, isSpeaking } from "./voice.js";
import { createAnalysis } from "./analysis.js";
import { createEditor } from "./editor.js";
import { createPuzzles } from "./puzzles.js";
import { createOpenings } from "./openings.js";
import { createEndgames } from "./endgames.js";
import { createCoords } from "./coords.js";
import { createHome } from "./home.js";
import { createStats } from "./stats.js";
import { createCoach } from "./coach.js";
import { createBots } from "./bots.js";
import { createOnline } from "./online.js";
import { createReview } from "./review.js";
import { createRival } from "./rival.js";
import { createHubs } from "./hubs.js";
import { status as syncStatus, onSyncChange, sendLink } from "./cloud.js";

// Every colour you can fine-tune, grouped by where it comes from
const COLOR_GROUPS = {
  theme: { page: "Page background", panel: "Panel background", text: "Text", muted: "Secondary text", accent: "Accent (buttons)" },
  board: {
    light: "Light squares", dark: "Dark squares", lastMove: "Last move", selected: "Selected piece / legal moves",
    check: "King in check", arrow: "Engine arrows",
  },
  pieces: { wFill: "White pieces", wEdge: "White outline", bFill: "Black pieces", bEdge: "Black outline", bDetail: "Black inner lines" },
};
const PIECE_VAR = { wFill: "--pw-fill", wEdge: "--pw-edge", bFill: "--pb-fill", bEdge: "--pb-edge", bDetail: "--pb-detail" };

// ------------------------------------------------------------------ settings

const ctx = {
  settings: { ...DEFAULTS, custom: {}, ...load("settings", {}) },
  saveSettings: () => save("settings", ctx.settings),
};
// Settings saved by an older version may point at options that no longer exist
if (!THEMES[ctx.settings.theme]) ctx.settings.theme = DEFAULTS.theme;
if (!BOARDS[ctx.settings.board]) ctx.settings.board = DEFAULTS.board;
if (!PIECE_SETS[ctx.settings.pieces]) ctx.settings.pieces = DEFAULTS.pieces;
if (!PIECE_COLORS[ctx.settings.pieceColors]) ctx.settings.pieceColors = DEFAULTS.pieceColors;
if (!FONTS[ctx.settings.font]) ctx.settings.font = DEFAULTS.font;
// December 2026 restyle: move everyone onto the Navy club palette and Roboto once
if (ctx.settings.lookVersion !== 1) {
  Object.assign(ctx.settings, { theme: "navy", board: "steel", font: "roboto", lookVersion: 1 });
  for (const k of [...Object.keys(COLOR_GROUPS.theme), ...Object.keys(COLOR_GROUPS.board)]) delete ctx.settings.custom[k];
  ctx.saveSettings();
}

function colors() {
  const s = ctx.settings;
  return { ...THEMES[s.theme], ...BOARDS[s.board], ...PIECE_COLORS[s.pieceColors], ...s.custom };
}

function applyLook() {
  const s = ctx.settings;
  const root = document.documentElement;
  const c = colors();
  for (const group of Object.values(COLOR_GROUPS))
    for (const key of Object.keys(group)) root.style.setProperty(PIECE_VAR[key] ?? `--${key}`, c[key]);
  root.style.setProperty("--piece-size", s.pieceSize / 100);
  root.style.setProperty("--font-ui", FONTS[s.font].ui);
  root.style.setProperty("--font-mono", FONTS[s.font].mono);
  document.body.classList.toggle("hide-evalbar", !s.showEvalBar);
  boardEl.classList.toggle("show-coords", s.showCoords);
  boardEl.classList.toggle("show-dests", s.showDests);
  const blind = blindValue();
  boardEl.classList.toggle("blind-all", blind === "all");
  boardEl.classList.toggle("blind-theirs", blind === "theirs");
  $("#peek-bar").hidden = blind === "off";
  if (blind === "off" && typeof listener !== "undefined" && listener.on) listener.stop();
  $("#blind-label").textContent = blind === "all" ? "Blindfold: all hidden" : "Blindfold: opponent hidden";
  renderBlindBtn();
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", c.page);
  renderSoundBtn();
  board.animate = s.animate;
  board.showBadges = s.showBadges;
  sound.enabled = s.sound;
  setPieceSet(s.pieces);
  board.render();
}

// ------------------------------------------------------------------ board, engine, pages

const boardEl = $("#board");
let active = null;
const board = new Board(boardEl, {
  dests: (sq) => active?.dests(sq) ?? [],
  onMove: (from, to) => active?.onMove(from, to),
  onSquare: (sq) => active?.onSquare?.(sq),
});
ctx.board = board;
if (!ENGINES[ctx.settings.engine]) ctx.settings.engine = DEFAULTS.engine;
if (!GRADING[ctx.settings.grading]) ctx.settings.grading = DEFAULTS.grading;
setGrading(ctx.settings.grading);

/** The line under Move grading in Settings. */
function renderGradingNote() {
  const [i, m, b] = GRADING[ctx.settings.grading];
  $("#grading-note").textContent = `A move is an inaccuracy if it loses ${i}% of your winning chances, a mistake at ${m}% and a blunder at ${b}%. Saved games use the new grades when you open them. Accuracy doesn't change.`;
}
ctx.engine = new Engine(ENGINES.lite.file);
if (ctx.settings.engine !== "lite") ctx.engine.switchTo(ENGINES[ctx.settings.engine].file, { canLimit: ENGINES[ctx.settings.engine].limits !== false });
ctx.engine.onfail = () => {
  if (ctx.settings.engine === "lite") return;
  toast(`${ENGINES[ctx.settings.engine].name} couldn't start on this device. Switched back to ${ENGINES.lite.name}.`, 4000);
  ctx.settings.engine = "lite";
  ctx.saveSettings();
  ctx.engine.switchTo(ENGINES.lite.file, { canLimit: true });
  const f = document.querySelector("#settings-form [name=engine]");
  if (f) f.value = "lite";
  renderEngineNote();
};
function renderEngineNote() {
  const e = ENGINES[ctx.settings.engine];
  const el = document.querySelector("#engine-note");
  if (el) el.textContent = `${e.about} (${e.size})`;
}
async function useEngine(key) {
  const e = ENGINES[key];
  renderEngineNote();
  if (ctx.engine.url === e.file) return ctx.engine.switchTo(e.file, { canLimit: e.limits !== false });
  const loading = setTimeout(() => toast(`Loading ${e.name} (${e.size})…`, 60000), 300);
  await ctx.engine.switchTo(e.file, { canLimit: e.limits !== false });
  clearTimeout(loading);
  toast(`${e.name} ready`);
  for (const m of Object.values(modes)) m.onSettingsChanged?.("depth");
}
setRelaySource(() => ctx.settings.turnUrl || TURN_URL);

const modes = {};
let activeName = null;
// which top-bar button lights up for each page
const NAV_OF = { editor: "analysis", coach: "play", bots: "play", online: "play", rival: "play", openings: "learn", endgames: "learn", coords: "learn", mistakes: "learn" };
const NO_BOARD = ["home", "stats", "settings", "bots", "play", "learn"];

// Every page change is a browser-history step, so the phone's back button,
// the browser's back button and the ← in the top bar all go back to where you were.
let depth = history.state?.depth ?? 0; // survives a reload
function remember(name, args, replace) {
  const keep = args?.tab ? { tab: args.tab } : null; // only light args survive history (a tab), not game data
  const hash = "#" + name + (keep?.tab ? "/" + keep.tab : "");
  if (replace) history.replaceState({ name, args: keep, depth }, "", hash);
  else if (history.state?.name !== name || history.state?.args?.tab !== keep?.tab) {
    depth++;
    history.pushState({ name, args: keep, depth }, "", hash);
  }
  $("#app-back").hidden = depth === 0;
}
// Full screen adds its own history step, so Android's back gesture leaves full screen
// (and stays on the same page). Registered first so the page switch below doesn't run.
window.addEventListener("popstate", (e) => {
  if (!document.body.classList.contains("full")) return;
  e.stopImmediatePropagation();
  setFull(false, { fromHistory: true });
});
window.addEventListener("popstate", (e) => {
  const st = e.state;
  if (!st?.name || !modes[st.name]) return;
  depth = st.depth ?? 0;
  ctx.switchMode(st.name, st.args ?? undefined, { fromHistory: true });
  $("#app-back").hidden = depth === 0;
});
$("#app-back").onclick = () => history.back();

ctx.switchMode = (name, args, { fromHistory = false, replace = false } = {}) => {
  if (name === "train") name = "learn"; // old links
  if (!modes[name]) return;
  modes.stats?.onPageChange(name);
  active?.exit();
  activeName = name;
  active = modes[name];
  document.body.dataset.mode = name;
  for (const p of $$("[data-panel]")) p.hidden = p.dataset.panel !== name;
  document.body.classList.toggle("no-board", NO_BOARD.includes(name));
  if (NO_BOARD.includes(name)) setFull(false, { leavingPage: true }); // pages without a board need the menus
  ctx.refreshNav();
  $(".top-actions [data-go=settings]").classList.toggle("active", name === "settings");
  board.setArrows([]);
  board.setMarks?.({});
  active.enter(args ?? {});
  window.scrollTo({ top: 0 });
  if (!fromHistory) remember(name, args, replace);
};

/** Lights the top-bar button for the page (the analysis page says Play while you're in a game). */
ctx.refreshNav = () => {
  const navName = active?.navName?.() ?? NAV_OF[activeName] ?? activeName;
  for (const b of $$("#nav [data-go]")) {
    b.classList.toggle("active", b.dataset.go === navName);
    if (b.dataset.go === navName) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  }
};

// Full screen: hides the top bar (and the bottom bar on phones) so the board is as big as it
// can be. Where the browser allows it, the page goes properly full screen too. iPhones only
// allow that for videos, so there it just hides the menus.
const EXPAND_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h6v2H6v4H4zM14 4h6v6h-2V6h-4zM4 14h2v4h4v2H4zM18 14h2v6h-6v-2h4z"/></svg>`;
const SHRINK_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4h2v6H4V8h4zM14 4h2v4h4v2h-6zM4 14h6v6H8v-4H4zM14 14h6v2h-4v4h-2z"/></svg>`;
function setFull(on, { fromHistory = false, leavingPage = false } = {}) {
  if (document.body.classList.contains("full") === on) return;
  document.body.classList.toggle("full", on);
  if (on) history.pushState({ ...history.state, full: true }, "", location.href);
  else if (!fromHistory && !leavingPage && history.state?.full) history.back(); // drop the step full screen added
  syncFullStatus();
  const b = $("#btn-full");
  b.innerHTML = `${on ? SHRINK_ICON : EXPAND_ICON}<span>${on ? "Exit full screen" : "Full screen"}</span>`;
  b.setAttribute("aria-pressed", String(on));
  b.setAttribute("aria-label", on ? "Exit full screen" : "Full screen");
  b.title = on ? "Exit full screen (Esc)" : "Full screen: hide the menus so the board is as big as it can be";
  if (on) {
    window.scrollTo({ top: 0 }); // the top bar just went, so start with the whole board in view
    enterBrowserFull();
  }
  else if (fullElement()) (document.exitFullscreen ?? document.webkitExitFullscreen)?.call(document)?.catch?.(() => {});
}
const fullElement = () => document.fullscreenElement ?? document.webkitFullscreenElement ?? null;
let told = false;
const tellOnce = (msg) => {
  if (told) return;
  told = true;
  toast(msg, 6000);
};
/** Asks the browser for real full screen. Says why when it can't, instead of doing nothing. */
function enterBrowserFull() {
  if (fullElement()) return;
  const el = document.documentElement;
  const ask = el.requestFullscreen ?? el.webkitRequestFullscreen;
  const why = () =>
    standalone() // declared with the install card below
      ? "Menus hidden. Tap the button again to bring them back."
      : isIos
        ? "iPhone only lets videos go full screen, so Atlas hid its own menus. To hide Safari's bars too, tap Share, then Add to Home Screen, and open Atlas from there."
        : "This browser didn't allow full screen, so Atlas hid its own menus. Open Atlas in Chrome, or add it to your home screen, for real full screen.";
  if (!ask) return tellOnce(why());
  try {
    const p = ask.call(el, { navigationUI: "hide" });
    if (p?.catch) p.catch((e) => tellOnce(`${why()}${e?.message ? ` (The browser said: ${e.message}.)` : ""}`));
    // some browsers neither refuse nor go full screen: check after a moment
    setTimeout(() => {
      if (!fullElement() && document.body.classList.contains("full")) tellOnce(why());
    }, 1200);
  } catch {
    tellOnce(why());
  }
}
$("#btn-full").onclick = () => setFull(!document.body.classList.contains("full"));
$("#btn-full-exit").onclick = () => setFull(false);

// In full screen on a phone the side panel is hidden, so its status line (whose move it is,
// the result, the coach's word) is copied under the board.
function syncFullStatus() {
  const out = $("#full-status");
  const src = document.body.classList.contains("full") ? $(`[data-panel="${activeName}"] .status`) : null;
  const html = src && !src.hidden ? src.innerHTML.trim() : "";
  if (out.innerHTML !== html) out.innerHTML = html;
  out.hidden = !html;
}
const statusWatch = new MutationObserver(syncFullStatus);
for (const s of $$("[data-panel] .status")) statusWatch.observe(s, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["hidden"] });
// leaving the browser's full screen (Esc, a swipe) also brings the menus back
const onFullChange = () => {
  if (!fullElement()) setFull(false);
};
document.addEventListener("fullscreenchange", onFullChange);
document.addEventListener("webkitfullscreenchange", onFullChange);

// One flip button under the board for every page; F does the same
$("#btn-flip").onclick = () => {
  board.flip();
  active?.onFlip?.();
};

// Pages without a board
const page = (render) => ({ dests: () => [], onMove() {}, enter: render, exit() {} });

modes.analysis = createAnalysis(ctx);
setPapiEngine(ctx.engine, () => modes.analysis.reanalyse());
modes.editor = createEditor(ctx);
modes.puzzles = createPuzzles(ctx);
modes.openings = createOpenings(ctx);

// Papi's middlegame videos on Learn: watch, then try the position on the analysis board
$("#learn-strategy").addEventListener("click", (e) => {
  const b = e.target.closest("[data-clip]");
  if (!b) return;
  const { fen, pgn, side, play } = b.dataset;
  openVideo(b.dataset.clip, b.textContent.trim(), {
    label: play ? "Play it against the computer" : "Try it on the board",
    practise: () => ctx.switchMode("analysis", play ? { fen, play: true, color: side } : pgn ? { pgn, orientation: side } : { fen, orientation: side }),
  });
});
modes.endgames = createEndgames(ctx);
modes.coords = createCoords(ctx);
modes.coach = createCoach(ctx);
modes.bots = createBots(ctx);
modes.online = createOnline(ctx);
modes.mistakes = createReview(ctx);
modes.rival = createRival(ctx);
modes.home = createHome(ctx, modes.analysis);
ctx.currentFen = () => modes.analysis.currentFen();
modes.stats = createStats(ctx);
modes.settings = page(() => fillForm());
Object.assign(modes, createHubs(ctx, modes.analysis));

// Any element with data-go="page" (and optional data-tab) moves there
document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-go]");
  if (!el) return;
  e.preventDefault();
  const name = el.dataset.go;
  if (name === activeName && !el.dataset.tab) return;
  ctx.switchMode(name, el.dataset.tab ? { tab: el.dataset.tab } : undefined);
});

document.addEventListener("keydown", (e) => {
  if (document.querySelector("dialog[open]") || e.target.matches("input, textarea, select")) return;
  if (e.key === "Escape" && document.body.classList.contains("full")) return setFull(false);
  if (active?.onKey?.(e)) e.preventDefault();
  else if ((e.key === "f" || e.key === "F") && !e.ctrlKey && !e.metaKey && !NO_BOARD.includes(activeName)) $("#btn-flip").click();
});

// Sound on/off in the top bar
const ICON_ON = `<svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
const ICON_OFF = `<svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 9l6 6M22 9l-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
function renderSoundBtn() {
  const b = $("#quick-sound");
  b.innerHTML = ctx.settings.sound ? ICON_ON : ICON_OFF;
  b.title = ctx.settings.sound ? "Sound on. Tap to mute." : "Sound off. Tap to turn on.";
}
// ------------------------------------------------------------------ install and offline

let installPrompt = null;
const standalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
function renderInstall() {
  const can = !!installPrompt && !standalone();
  $("#btn-install").hidden = !can;
  $("#home-install").hidden = !can;
  const steps = $("#install-steps");
  if (standalone()) {
    $("#install-text").textContent = "Installed. You're using the app version.";
    steps.hidden = true;
  } else if (!can) {
    steps.hidden = false;
    steps.textContent = isIos
      ? "On iPhone or iPad: open this page in Safari, tap the Share button, then Add to Home Screen."
      : "Open your browser's menu and choose Install app or Add to Home screen. In Chrome on a computer, use the install icon at the right of the address bar.";
  } else steps.hidden = true;
}
async function install() {
  if (!installPrompt) return;
  installPrompt.prompt();
  const { outcome } = await installPrompt.userChoice;
  installPrompt = null;
  renderInstall();
  if (outcome === "accepted") toast("Installing. Look for Atlas Chess on your home screen.");
}
addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  installPrompt = e;
  renderInstall();
});
addEventListener("appinstalled", () => {
  installPrompt = null;
  renderInstall();
});
$("#btn-install").onclick = install;
$("#home-install").onclick = install;
renderInstall();

function renderOffline(text) {
  $("#offline-status").textContent = text;
}
if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
  navigator.serviceWorker
    .register("sw.js")
    .then(() => navigator.serviceWorker.ready)
    .then(() => renderOffline("Saved for offline use."))
    .catch(() => renderOffline("Offline copy unavailable in this browser."));
} else renderOffline("This browser can't keep an offline copy.");
addEventListener("offline", () => toast("You're offline. Everything except online games still works."));

// Automatic import of your online games (Stats → Games): on start, every 30 minutes, and when the connection or the app comes back
setTimeout(() => modes.stats.autoCheck(), 4000);
// signed in: fetch what other devices changed on opening and on coming back to the app
setTimeout(() => modes.stats.pullIfStale(), 1500);
addEventListener("online", () => modes.stats.pullIfStale());
document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && modes.stats.pullIfStale());
setInterval(() => modes.stats.autoCheck(), 5 * 60 * 1000);
addEventListener("online", () => modes.stats.autoCheck());
document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && modes.stats.autoCheck());

// Blindfold on/off in the top bar, and hold-to-peek
const ICON_EYE = `<svg viewBox="0 0 24 24"><path d="M12 5C6.5 5 2.7 9.4 1.5 12c1.2 2.6 5 7 10.5 7s9.3-4.4 10.5-7C21.3 9.4 17.5 5 12 5zm0 11a4 4 0 1 1 0-8 4 4 0 0 1 0 8z"/></svg>`;
const ICON_BLIND = `<svg viewBox="0 0 24 24"><path d="M3 9c2 3 5.2 5 9 5s7-2 9-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M6 13.5L4.5 16M12 14v3M18 13.5l1.5 2.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
function renderBlindBtn() {
  const b = $("#quick-blind");
  const on = blindValue() !== "off";
  b.innerHTML = on ? ICON_BLIND : ICON_EYE;
  b.classList.toggle("active", on);
  b.title = on ? "Blindfold on. Tap to show the pieces." : "Blindfold. Tap to hide the pieces.";
}
// A blindfold game hides the pieces for that game only, without changing the saved setting.
ctx.gameBlind = null; // what the blindfold game started with: "all" | "theirs" | null
ctx.blindOverride = null; // what's in force for it now ("off" once you reveal the board)
let heldOverride = null;
function blindValue() {
  const v = ctx.blindOverride ?? ctx.settings.blindfold;
  return ["all", "theirs"].includes(v) ? v : "off";
}
ctx.setGameBlind = (v) => {
  ctx.gameBlind = v && v !== "off" ? v : null;
  ctx.blindOverride = ctx.gameBlind;
  heldOverride = null;
  applyLook();
};
// leaving the game page puts the saved setting back; coming back restores the game's
ctx.pauseGameBlind = (paused) => {
  if (!ctx.gameBlind) return;
  if (paused) {
    heldOverride = ctx.blindOverride;
    ctx.blindOverride = null;
  } else ctx.blindOverride = heldOverride ?? ctx.gameBlind;
  applyLook();
};
function setBlindfold(value) {
  if (value !== "off") ctx.settings.lastBlindfold = value;
  ctx.settings.blindfold = value;
  ctx.saveSettings();
  applyLook();
  const f = $("#settings-form [name=blindfold]");
  if (f) f.value = value;
}
$("#quick-blind").onclick = () => {
  if (ctx.gameBlind && ctx.blindOverride !== null) {
    ctx.blindOverride = blindValue() === "off" ? ctx.gameBlind : "off";
    applyLook();
    return toast(ctx.blindOverride === "off" ? "Pieces shown for the rest of this game" : "Blindfold back on");
  }
  const on = ctx.settings.blindfold !== "off";
  setBlindfold(on ? "off" : ctx.settings.lastBlindfold ?? "all");
  toast(on ? "Blindfold off" : ctx.settings.blindfold === "all" ? "Blindfold on. Tap a square to pick up its piece." : "Blindfold on. The opponent's pieces are hidden.");
};
$("#btn-blind-off").onclick = () => {
  if (ctx.gameBlind && ctx.blindOverride !== null) {
    ctx.blindOverride = "off";
    applyLook();
  } else setBlindfold("off");
};
const peek = (on) => boardEl.classList.toggle("peek", on);
const peekBtn = $("#btn-peek");
peekBtn.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  peek(true);
});
for (const ev of ["pointerup", "pointerleave", "pointercancel"]) peekBtn.addEventListener(ev, () => peek(false));
peekBtn.addEventListener("contextmenu", (e) => e.preventDefault());
document.addEventListener("keydown", (e) => {
  if (e.code === "Space" && ctx.settings.blindfold !== "off" && !e.target.matches("input, textarea, select, button")) {
    e.preventDefault();
    peek(true);
  }
});
document.addEventListener("keyup", (e) => e.code === "Space" && peek(false));

// ------------------------------------------------------------------ voice and typed moves (blindfold)

const blindOn = () => ctx.settings.blindfold && ctx.settings.blindfold !== "off";
const heard = (html) => ($("#voice-heard").innerHTML = html);

function playSpoken(alternatives) {
  if (!alternatives.length || !alternatives[0].trim()) return;
  const cands = board.candidates();
  if (!cands.length) return heard(`Heard “${alternatives[0]}”, but it isn't your move.`);
  const r = matchAny(alternatives, cands);
  if (r.move) {
    heard(`✓ ${r.heard}`);
    if (r.move.promotion) setNextPromotion(r.move.promotion);
    board.userMove(r.move.from, r.move.to);
    return true;
  }
  if (r.ambiguous) {
    heard(`“${r.heard}”: which piece? ${r.ambiguous.map(describe).join(" or ")}. Say the starting square too, e.g. “knight b1 c3”.`);
    return false;
  }
  heard(`Didn't find a legal move in “${r.heard}”. Try “e4”, “knight f3”, “castle”.`);
  play("bad");
  return false;
}

const listener = createListener({
  onHeard: playSpoken,
  isBusy: isSpeaking,
  onState(state) {
    const b = $("#btn-voice");
    b.classList.toggle("listening", state === "listening");
    b.textContent = state === "listening" ? "Listening… tap to stop" : "Speak moves";
    if (state === "error:not-allowed" || state === "error:service-not-allowed") heard("The browser blocked the microphone. Allow it in the site settings (the icon beside the address) and try again.");
    else if (state === "error:network") heard("Speech recognition needs an internet connection.");
    else if (state.startsWith("error:")) heard(`Speech recognition stopped (${state.slice(6)}).`);
  },
});
$("#btn-voice").hidden = !canListen;
$("#btn-voice").onclick = () => {
  if (listener.on) return listener.stop();
  heard("Say a move: “e4”, “knight f3”, “bishop takes c6”, “castle”…");
  listener.start();
};
$("#type-move-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const input = $("#type-move");
  if (playSpoken([input.value])) input.value = "";
});
board.onMovePlayed = (info) => {
  if (!blindOn() || !ctx.settings.speakMoves || !canSpeak || !ctx.settings.sound) return;
  if (info.color === board.orientation) return; // your own move: you know it
  speakMove(info);
};

$("#quick-sound").onclick = () => {
  ctx.settings.sound = !ctx.settings.sound;
  ctx.saveSettings();
  applyLook();
  toast(ctx.settings.sound ? "Sound on" : "Sound off");
};

// ------------------------------------------------------------------ settings page

/** Turns any CSS colour into { hex, alpha } so it fits an <input type="color">. */
function splitColor(css) {
  const c = document.createElement("canvas").getContext("2d");
  c.fillStyle = css;
  const v = c.fillStyle;
  if (v.startsWith("#")) return { hex: v, alpha: 1 };
  const [r, g, b, a] = v.match(/[\d.]+/g).map(Number);
  return { hex: "#" + [r, g, b].map((n) => n.toString(16).padStart(2, "0")).join(""), alpha: a ?? 1 };
}

function clearCustom(group) {
  for (const k of Object.keys(COLOR_GROUPS[group])) delete ctx.settings.custom[k];
}

function renderGalleries() {
  const s = ctx.settings;
  $("#gallery-palettes").innerHTML = Object.entries(PALETTES)
    .map(([k, p]) => {
      const t = THEMES[p.theme];
      const b = BOARDS[p.board];
      const on = s.theme === p.theme && s.board === p.board;
      return `<button type="button" class="tile ${on ? "active" : ""}" data-set="palette" data-key="${k}">
        <span class="palette-preview" style="background:${t.page}"><span class="mini-board" style="--l:${b.light};--d:${b.dark}">${"<i></i>".repeat(16)}</span>
        <span class="pp-side"><i style="background:${t.text}"></i><i style="background:${t.muted}"></i><i style="background:${t.accent}"></i></span></span>
        <span class="tile-name">${p.name}</span></button>`;
    })
    .join("");
  $("#gallery-boards").innerHTML = Object.entries(BOARDS)
    .map(
      ([k, b]) => `<button type="button" class="tile ${s.board === k ? "active" : ""}" data-set="board" data-key="${k}">
        <span class="mini-board" style="--l:${b.light};--d:${b.dark}">${"<i></i>".repeat(16)}</span>
        <span class="tile-name">${b.name}</span></button>`,
    )
    .join("");
  $("#gallery-pieces").innerHTML = Object.entries(PIECE_SETS)
    .map(
      ([k, p]) => `<button type="button" class="tile ${s.pieces === k ? "active" : ""}" data-set="pieces" data-key="${k}">
        <span class="piece-preview">${previewHtml(k)}</span>
        <span class="tile-name">${p.name}</span></button>`,
    )
    .join("");
  const set = s.pieces;
  setPieceSet("classic");
  $("#gallery-piece-colors").innerHTML = Object.entries(PIECE_COLORS)
    .map(([k, p]) => {
      const vars = Object.entries(PIECE_VAR).map(([key, v]) => `${v}:${p[key]}`).join(";");
      return `<button type="button" class="tile ${s.pieceColors === k ? "active" : ""}" data-set="pieceColors" data-key="${k}">
        <span class="piece-preview" style="${vars}">${pieceHtml("w", "k")}${pieceHtml("b", "k")}</span>
        <span class="tile-name">${p.name}</span></button>`;
    })
    .join("");
  setPieceSet(set);
  $("#gallery-piece-colors").classList.toggle("dim", !PIECE_SETS[s.pieces]?.recolor);
  $("#gallery-themes").innerHTML = Object.entries(THEMES)
    .map(
      ([k, t]) => `<button type="button" class="tile ${s.theme === k ? "active" : ""}" data-set="theme" data-key="${k}">
        <span class="theme-preview" style="background:${t.page}"><i style="background:${t.panel}"></i><i style="background:${t.accent}"></i><i style="background:${t.text}"></i></span>
        <span class="tile-name">${t.name}</span></button>`,
    )
    .join("");
}

function renderPickers() {
  const c = colors();
  $("#color-pickers").innerHTML = Object.entries(COLOR_GROUPS)
    .flatMap(([, group]) =>
      Object.entries(group).map(([k, label]) => `<span>${label}</span><input type="color" data-color="${k}" value="${splitColor(c[k]).hex}">`),
    )
    .join("");
}

function fillForm() {
  const form = $("#settings-form");
  if (!$("#set-font").options.length) $("#set-font").innerHTML = Object.entries(FONTS).map(([k, f]) => `<option value="${k}">${f.name}</option>`).join("");
  for (const el of form.elements) {
    if (!el.name || !(el.name in ctx.settings)) continue;
    if (el.type === "checkbox") el.checked = ctx.settings[el.name];
    else el.value = ctx.settings[el.name];
  }
  $$("[data-out]", form).forEach((o) => (o.textContent = ctx.settings[o.dataset.out]));
  renderEngineNote();
  renderGradingNote();
  renderGalleries();
  renderPickers();
}

function setupSettings() {
  const form = $("#settings-form");
  form.addEventListener("submit", (e) => e.preventDefault());

  form.addEventListener("click", (e) => {
    const tile = e.target.closest(".tile");
    if (!tile) return;
    if (tile.dataset.set === "palette") {
      const p = PALETTES[tile.dataset.key];
      clearCustom("theme");
      clearCustom("board");
      Object.assign(ctx.settings, { theme: p.theme, board: p.board });
      ctx.saveSettings();
      applyLook();
      renderGalleries();
      renderPickers();
      return;
    }
    const group = { board: "board", pieceColors: "pieces", theme: "theme" }[tile.dataset.set];
    if (group) clearCustom(group);
    ctx.settings[tile.dataset.set] = tile.dataset.key;
    ctx.saveSettings();
    applyLook();
    renderGalleries();
    renderPickers();
  });

  form.addEventListener("input", (e) => {
    const el = e.target;
    if (el.dataset.color) {
      const { alpha } = splitColor(colors()[el.dataset.color]);
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(el.value.slice(i, i + 2), 16));
      ctx.settings.custom[el.dataset.color] = alpha < 1 ? `rgba(${r}, ${g}, ${b}, ${alpha})` : el.value;
    } else if (el.name in ctx.settings) {
      ctx.settings[el.name] = el.type === "checkbox" ? el.checked : el.type === "range" ? Number(el.value) : el.value;
      $$(`[data-out="${el.name}"]`, form).forEach((o) => (o.textContent = ctx.settings[el.name]));
    }
    ctx.saveSettings();
    applyLook();
  });

  // Pages read the new values when you go back to them; this also tells any
  // that keep running in the background (e.g. a game in progress)
  form.addEventListener("change", (e) => {
    if (e.target.name === "engine") useEngine(ctx.settings.engine);
    if (e.target.name === "grading") {
      setGrading(ctx.settings.grading);
      renderGradingNote();
    }
    for (const m of Object.values(modes)) m.onSettingsChanged?.(e.target.name);
    if (e.target.type === "checkbox")
      toast(`${e.target.closest(".switch-row")?.firstElementChild?.textContent ?? "Setting"}: ${e.target.checked ? "on" : "off"}`);
  });

  $("#btn-relay-test").onclick = async () => {
    const out = $("#relay-result");
    out.textContent = "Testing…";
    const r = await testRelay();
    out.textContent = r.ok
      ? `✓ Relay works (${r.via}). Online games can connect on mobile data.`
      : r.reason === "none"
        ? "No relay set up. Online games only work where a direct connection is possible (most Wi-Fi)."
        : `✗ ${r.reason}`;
  };

  $("#btn-reset-settings").onclick = () => {
    ctx.settings = { ...DEFAULTS, custom: {} };
    useEngine(DEFAULTS.engine);
    setGrading(DEFAULTS.grading);
    ctx.saveSettings();
    applyLook();
    fillForm();
    for (const m of Object.values(modes)) m.onSettingsChanged?.("depth");
    toast("Settings reset to the defaults");
  };
}

// ------------------------------------------------------------------ start

setupSettings();
applyLook();
const [startPage, startTab] = location.hash.slice(1).split("/");
const joinCode = new URLSearchParams(location.search).get("join");
if (joinCode) {
  // an invite link: open the game and drop ?join= so a reload doesn't join again
  history.replaceState(null, "", location.pathname + "#online");
  ctx.switchMode("online", { join: joinCode }, { replace: true });
} else ctx.switchMode(modes[startPage] && startPage !== "editor" ? startPage : "home", startTab ? { tab: startTab } : undefined, { replace: true });
window.appReady = true;

// Top bar: "Sign in" when signed out (opens a small dialog); once signed in, a person icon
// with a dot (green synced, amber last sync failed) that opens Stats → Data → Your account.
function showAccount() {
  const s = syncStatus();
  const b = $("#quick-account");
  $("#quick-signin").hidden = s.signedIn;
  b.hidden = !s.signedIn;
  b.title = b.ariaLabel = s.error ? `Signed in as ${s.email ?? "you"}. The last sync didn't finish.` : `Signed in as ${s.email ?? "you"}. Synced across your devices.`;
  b.dataset.state = s.error ? "error" : "ok";
}
$("#quick-account").onclick = () => ctx.switchMode("stats", { tab: "data" });
{
  const d = $("#dlg-signin");
  const msg = (text, bad = false) => {
    $("#signin-msg").textContent = text;
    $("#signin-msg").classList.toggle("bad", bad);
  };
  $("#quick-signin").onclick = () => {
    msg("");
    $("#signin-send").hidden = false;
    $("#signin-cancel").textContent = "Cancel";
    d.showModal();
    $("#signin-email").focus();
  };
  $("#signin-cancel").onclick = () => d.close();
  // a tap on the dimmed area outside the box closes it
  d.addEventListener("click", (e) => {
    const r = d.getBoundingClientRect();
    if (e.target === d && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) d.close();
  });
  $("#signin-form").onsubmit = async (e) => {
    e.preventDefault();
    const email = $("#signin-email").value.trim();
    if (!email) return;
    $("#signin-send").disabled = true;
    msg("Sending…");
    try {
      await sendLink(email);
      msg(`Sent. Open the email from Supabase Auth and tap the link on this device. It can take a minute; check spam too.`);
      $("#signin-send").hidden = true;
      $("#signin-cancel").textContent = "Done";
    } catch (err) {
      msg(/rate|too many|security purposes/i.test(err.message) ? "Too many sign-in emails were sent recently. Wait a few minutes and try again." : `Couldn't send the email: ${err.message}`, true);
    } finally {
      $("#signin-send").disabled = false;
    }
  };
}
onSyncChange(showAccount);
showAccount();
