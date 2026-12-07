// =====================================================================
//  EDIT ME — themes and default settings
// =====================================================================
//  This is the one file you should need to touch to change the look
//  and the defaults. Save it and refresh the browser to see changes.
//
//  Colours can be any CSS colour: "#f0d9b5", "rgb(240 217 181)",
//  "rgba(255, 214, 0, 0.45)" (the last number is transparency), or names
//  like "white".
//
//  To add a theme: copy one block below, give it a new key (the word
//  before the colon, no spaces) and a new name. It shows up in
//  Settings → Theme automatically.
//
//  Colours picked in Settings → "Custom colours" are saved in the
//  browser and sit on top of the theme. "Reset" in Settings clears them.
// =====================================================================

export const THEMES = {
  classic: {
    name: "Classic wood",
    light: "#f0d9b5",          // light squares
    dark: "#b58863",           // dark squares
    lastMove: "rgba(205, 210, 106, 0.75)",
    selected: "rgba(20, 85, 30, 0.5)",
    check: "rgba(220, 40, 40, 0.75)",
    arrow: "rgba(21, 120, 27, 0.85)",  // engine's best-move arrow
    whitePiece: "#ffffff",
    blackPiece: "#1b1b1b",
    page: "#1f1d1a",           // page background
    panel: "#2a2723",          // side panel background
    text: "#ece6dc",
    muted: "#a59d90",
    accent: "#c8a165",         // buttons, highlights
  },
  ocean: {
    name: "Ocean",
    light: "#dee3e6",
    dark: "#8ca2ad",
    lastMove: "rgba(155, 199, 0, 0.55)",
    selected: "rgba(20, 85, 160, 0.45)",
    check: "rgba(220, 40, 40, 0.75)",
    arrow: "rgba(0, 90, 200, 0.8)",
    whitePiece: "#ffffff",
    blackPiece: "#14202b",
    page: "#141b22",
    panel: "#1c2630",
    text: "#e4ecf2",
    muted: "#93a4b3",
    accent: "#5fa8d3",
  },
  forest: {
    name: "Forest",
    light: "#eeeed2",
    dark: "#769656",
    lastMove: "rgba(246, 246, 105, 0.6)",
    selected: "rgba(20, 70, 20, 0.5)",
    check: "rgba(220, 40, 40, 0.75)",
    arrow: "rgba(230, 120, 0, 0.85)",
    whitePiece: "#ffffff",
    blackPiece: "#1a1a1a",
    page: "#1b1f18",
    panel: "#262b22",
    text: "#e9eee2",
    muted: "#a3ab98",
    accent: "#8fbf5a",
  },
  midnight: {
    name: "Midnight",
    light: "#8b8fa8",
    dark: "#4a4e6b",
    lastMove: "rgba(120, 170, 255, 0.45)",
    selected: "rgba(255, 255, 255, 0.25)",
    check: "rgba(255, 70, 90, 0.8)",
    arrow: "rgba(255, 190, 60, 0.85)",
    whitePiece: "#f5f5ff",
    blackPiece: "#0e0f1a",
    page: "#0d0e16",
    panel: "#171927",
    text: "#e6e8f5",
    muted: "#9095b3",
    accent: "#8c9eff",
  },
  paper: {
    name: "Paper (light mode)",
    light: "#ffffff",
    dark: "#c9c9c9",
    lastMove: "rgba(255, 200, 0, 0.45)",
    selected: "rgba(0, 0, 0, 0.18)",
    check: "rgba(220, 40, 40, 0.7)",
    arrow: "rgba(0, 120, 60, 0.8)",
    whitePiece: "#ffffff",
    blackPiece: "#222222",
    page: "#f4f2ee",
    panel: "#ffffff",
    text: "#1f1f1f",
    muted: "#6d6d6d",
    accent: "#2f6fdf",
  },
};

// Settings a first-time visitor starts with. Everything here can also be
// changed in the Settings window; those choices are saved per browser.
export const DEFAULTS = {
  theme: "classic",
  pieceSize: 85,            // % of the square the pieces fill (50–100)
  showCoords: true,         // a–h / 1–8 around the board
  showArrows: true,         // engine best-move arrow
  showEvalBar: true,        // the white/black bar beside the board

  // Analysis
  depth: 18,                // how deep the engine thinks per position (10–30). Higher = stronger, slower.
  lines: 3,                 // how many best moves to show (1–5)
  reviewDepth: 14,          // depth used for "Review game" (lower = faster review)

  // Playing against the computer
  helpDuringPlay: false,    // false = engine hidden until the game ends; true = engine helps while you play
  computerLevel: 6,         // 0 (weakest) – 20 (full strength)
  computerThinkMs: 700,     // how long the computer thinks per move, in milliseconds
};
