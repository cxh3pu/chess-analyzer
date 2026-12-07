// Starts the app: settings and looks, the shared board and engine, and the
// tabs (Play & analyse, Puzzles, Openings, Endgames, Coordinates, My games).

import { THEMES, BOARDS, PIECE_SETS, PIECE_COLORS, DEFAULTS } from "../config.js";
import { Engine } from "./engine.js";
import { Board } from "./board.js";
import { setPieceSet, previewHtml, pieceHtml } from "./pieces.js";
import { sound } from "./sound.js";
import { load, save } from "./store.js";
import { $, $$ } from "./util.js";
import { createAnalysis } from "./analysis.js";
import { createEditor } from "./editor.js";
import { createPuzzles } from "./puzzles.js";
import { createOpenings } from "./openings.js";
import { createEndgames } from "./endgames.js";
import { createCoords } from "./coords.js";
import { createProgress } from "./progress.js";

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
  document.body.classList.toggle("hide-evalbar", !s.showEvalBar);
  boardEl.classList.toggle("show-coords", s.showCoords);
  board.animate = s.animate;
  sound.enabled = s.sound;
  setPieceSet(s.pieces);
  board.render();
}

// ------------------------------------------------------------------ board, engine, modes

const boardEl = $("#board");
let active = null;
const board = new Board(boardEl, {
  dests: (sq) => active?.dests(sq) ?? [],
  onMove: (from, to) => active?.onMove(from, to),
  onSquare: (sq) => active?.onSquare?.(sq),
});
ctx.board = board;
ctx.engine = new Engine("vendor/stockfish/stockfish-19-lite-single.js");

const modes = {};
let activeName = null;

ctx.switchMode = (name, args) => {
  active?.exit();
  activeName = name;
  active = modes[name];
  document.body.dataset.mode = name;
  for (const p of $$("[data-panel]")) p.hidden = p.dataset.panel !== name;
  const tabName = name === "editor" ? "analysis" : name;
  for (const t of $$("#tabs .tab")) t.classList.toggle("active", t.dataset.mode === tabName);
  board.setArrows([]);
  active.enter(args);
};

modes.analysis = createAnalysis(ctx);
modes.editor = createEditor(ctx);
modes.puzzles = createPuzzles(ctx);
modes.openings = createOpenings(ctx);
modes.endgames = createEndgames(ctx);
modes.coords = createCoords(ctx);
modes.progress = createProgress(ctx);

$("#tabs").addEventListener("click", (e) => {
  const mode = e.target.closest(".tab")?.dataset.mode;
  if (mode && mode !== activeName) ctx.switchMode(mode);
});

document.addEventListener("keydown", (e) => {
  if (document.querySelector("dialog[open]") || e.target.matches("input, textarea, select")) return;
  if (active?.onKey?.(e)) e.preventDefault();
});

// ------------------------------------------------------------------ settings window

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
  for (const el of form.elements) {
    if (!el.name || !(el.name in ctx.settings)) continue;
    if (el.type === "checkbox") el.checked = ctx.settings[el.name];
    else el.value = ctx.settings[el.name];
  }
  $$("[data-out]", form).forEach((o) => (o.textContent = ctx.settings[o.dataset.out]));
  renderGalleries();
  renderPickers();
}

function setupSettings() {
  const dlg = $("#dlg-settings");
  const form = $("#settings-form");
  $("#btn-settings").onclick = () => {
    fillForm();
    dlg.showModal();
  };

  form.addEventListener("click", (e) => {
    const tile = e.target.closest(".tile");
    if (!tile) return;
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

  // Engine-related settings take effect once a slider is released
  form.addEventListener("change", (e) => active?.onSettingsChanged?.(e.target.name));

  $("#btn-reset-settings").onclick = () => {
    ctx.settings = { ...DEFAULTS, custom: {} };
    ctx.saveSettings();
    applyLook();
    fillForm();
    active?.onSettingsChanged?.("depth");
  };
}

// ------------------------------------------------------------------ start

setupSettings();
applyLook();
ctx.switchMode("analysis");
