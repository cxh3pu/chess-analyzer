// =====================================================================
//  EDIT ME — looks, palettes and default settings
// =====================================================================
//  This is the one file you should need to touch to change the look and
//  the defaults. Save it and refresh the browser to see changes.
//
//  Colours can be any CSS colour: "#f0d9b5", "rgb(240 217 181)",
//  "rgba(255, 214, 0, 0.45)" (the last number is transparency), or names
//  like "white".
//
//  To add an option to any list below: copy one block, give it a new key
//  (the word before the colon, no spaces) and a new name. It appears in
//  Settings automatically.
//
//  Anything picked in Settings is saved in the browser and sits on top of
//  these values. Settings → "Reset to defaults" clears it.
// =====================================================================

// ---------------------------------------------------------------------
// App themes: the colours around the board
// ---------------------------------------------------------------------
export const THEMES = {
  espresso: { name: "Espresso", page: "#1f1d1a", panel: "#2a2723", text: "#ece6dc", muted: "#a59d90", accent: "#c8a165" },
  slate: { name: "Slate", page: "#141b22", panel: "#1c2630", text: "#e4ecf2", muted: "#93a4b3", accent: "#5fa8d3" },
  moss: { name: "Moss", page: "#1b1f18", panel: "#262b22", text: "#e9eee2", muted: "#a3ab98", accent: "#8fbf5a" },
  midnight: { name: "Midnight", page: "#0d0e16", panel: "#171927", text: "#e6e8f5", muted: "#9095b3", accent: "#8c9eff" },
  graphite: { name: "Graphite", page: "#161616", panel: "#222222", text: "#ededed", muted: "#9a9a9a", accent: "#f0a030" },
  paper: { name: "Paper (light)", page: "#f4f2ee", panel: "#ffffff", text: "#1f1f1f", muted: "#6d6d6d", accent: "#2f6fdf" },
  sand: { name: "Sand (light)", page: "#efe6d6", panel: "#fbf6ec", text: "#2b2418", muted: "#7c6f5b", accent: "#a0522d" },
};

// ---------------------------------------------------------------------
// Board palettes: square colours and highlights
// ---------------------------------------------------------------------
const HL = {
  lastMove: "rgba(205, 210, 106, 0.7)",
  selected: "rgba(20, 85, 30, 0.5)",
  check: "rgba(220, 40, 40, 0.8)",
  arrow: "rgba(21, 120, 27, 0.85)",
};
export const BOARDS = {
  wood: { name: "Wood", light: "#f0d9b5", dark: "#b58863", ...HL },
  green: { name: "Tournament green", light: "#eeeed2", dark: "#769656", ...HL, lastMove: "rgba(246, 246, 105, 0.6)", arrow: "rgba(230, 120, 0, 0.85)" },
  blue: { name: "Blue", light: "#dee3e6", dark: "#8ca2ad", ...HL, lastMove: "rgba(155, 199, 0, 0.5)", arrow: "rgba(0, 90, 200, 0.8)" },
  walnut: { name: "Walnut", light: "#d9b48a", dark: "#7a4e2d", ...HL, lastMove: "rgba(255, 215, 90, 0.55)" },
  marble: { name: "Marble", light: "#e8e6e1", dark: "#9b9a97", ...HL, lastMove: "rgba(120, 170, 255, 0.45)", arrow: "rgba(30, 90, 200, 0.8)" },
  coral: { name: "Coral", light: "#f4e1d2", dark: "#d47a6a", ...HL, selected: "rgba(120, 30, 30, 0.4)", arrow: "rgba(40, 90, 160, 0.85)" },
  purple: { name: "Purple", light: "#e6dcf0", dark: "#8b6fae", ...HL, lastMove: "rgba(255, 210, 90, 0.55)", arrow: "rgba(255, 150, 0, 0.85)" },
  dusk: { name: "Dusk", light: "#8b8fa8", dark: "#4a4e6b", ...HL, lastMove: "rgba(120, 170, 255, 0.45)", selected: "rgba(255, 255, 255, 0.25)", arrow: "rgba(255, 190, 60, 0.85)" },
  ice: { name: "Ice", light: "#f2f8fc", dark: "#a8c6dc", ...HL, lastMove: "rgba(255, 200, 60, 0.5)", arrow: "rgba(220, 80, 40, 0.8)" },
  newspaper: { name: "Newspaper", light: "#ffffff", dark: "#c9c9c9", ...HL, lastMove: "rgba(255, 200, 0, 0.45)", selected: "rgba(0, 0, 0, 0.18)" },
  candy: { name: "Candy", light: "#fde7f0", dark: "#f39ac2", ...HL, lastMove: "rgba(120, 210, 255, 0.5)", arrow: "rgba(110, 60, 200, 0.8)" },
  forest: { name: "Deep forest", light: "#c8d5b9", dark: "#4a6b3a", ...HL, lastMove: "rgba(255, 220, 100, 0.55)", arrow: "rgba(255, 140, 0, 0.85)" },
};

// ---------------------------------------------------------------------
// Piece sets. "recolor: true" sets follow the Piece colours below; the
// others are pictures with their own colours. Files live in
// vendor/pieces/<key>/ (wK.svg, bQ.svg, …). Licences: see README.
// ---------------------------------------------------------------------
export const PIECE_SETS = {
  classic: { name: "Classic", recolor: true },
  merida: { name: "Merida" },
  chessnut: { name: "Chessnut" },
  fantasy: { name: "Fantasy" },
  celtic: { name: "Celtic" },
  spatial: { name: "Spatial" },
  rhosgfx: { name: "RhosGFX" },
  papercut: { name: "Papercut" },
  totoy: { name: "Totoy" },
  shapes: { name: "Shapes" },
  unicode: { name: "Simple (font)", recolor: true },
};

// ---------------------------------------------------------------------
// Piece colour palettes (for the Classic and Simple sets)
//   wFill = white body   wEdge = white outline
//   bFill = black body   bEdge = black outline   bDetail = black inner lines
// ---------------------------------------------------------------------
export const PIECE_COLORS = {
  standard: { name: "Black & white", wFill: "#ffffff", wEdge: "#000000", bFill: "#000000", bEdge: "#000000", bDetail: "#ececec" },
  ivory: { name: "Ivory & ebony", wFill: "#fff4dc", wEdge: "#3b2a17", bFill: "#2b1d12", bEdge: "#120b05", bDetail: "#d9b98c" },
  goldSilver: { name: "Gold & silver", wFill: "#f5c542", wEdge: "#5a3d00", bFill: "#c9ced6", bEdge: "#2d333b", bDetail: "#2d333b" },
  redBlue: { name: "Red & blue", wFill: "#ff6b6b", wEdge: "#4a0d0d", bFill: "#2f5fd0", bEdge: "#0b1a40", bDetail: "#cfe0ff" },
  wood: { name: "Maple & walnut", wFill: "#f0d29b", wEdge: "#5b3a1a", bFill: "#6b3f1e", bEdge: "#2a1608", bDetail: "#e8c48f" },
  mint: { name: "Mint & plum", wFill: "#c9f5e1", wEdge: "#114433", bFill: "#5b2a6b", bEdge: "#22082b", bDetail: "#f0c9ff" },
  neon: { name: "Neon", wFill: "#e6ff3b", wEdge: "#1b1b1b", bFill: "#ff3bd4", bEdge: "#1b1b1b", bDetail: "#ffffff" },
  mono: { name: "Soft greys", wFill: "#f2f2f2", wEdge: "#555555", bFill: "#5a5a5a", bEdge: "#222222", bDetail: "#dddddd" },
};

// ---------------------------------------------------------------------
// Settings a first-time visitor starts with. All of these can be changed
// in the Settings window; those choices are saved per browser.
// ---------------------------------------------------------------------
export const DEFAULTS = {
  theme: "espresso",
  board: "wood",
  pieces: "classic",
  pieceColors: "standard",
  pieceSize: 90,            // % of the square the pieces fill (50–100)
  showCoords: true,         // a–h / 1–8 around the board
  showArrows: true,         // engine best-move arrow
  showEvalBar: true,        // the white/black bar beside the board
  animate: true,            // slide pieces when moving
  sound: true,              // move sounds
  showDests: true,          // dots on the squares a picked-up piece can go to
  blindfold: "off",         // "off", "all" (hide every piece) or "theirs" (hide the opponent's pieces)
  speakMoves: true,         // in blindfold, read the opponent's moves aloud

  // Analysis
  depth: 18,                // how deep the engine thinks per position (10–30). Higher = stronger, slower.
  lines: 3,                 // how many best moves to show (1–5)
  reviewDepth: 14,          // depth used for "Review game" (lower = faster review)

  // Playing against the computer
  helpDuringPlay: false,    // false = engine hidden until the game ends; true = engine helps while you play
  computerLevel: 6,         // 0 (weakest) – 20 (full strength)
  computerThinkMs: 700,     // how long the computer thinks per move, in milliseconds
  timeControl: "none",      // "none", or "minutes+increment" like "5+0", "10+5"
  autoReview: true,         // review a game against the computer as soon as it ends
  allowHints: true,         // show the Hint button during games
  allowTakeback: true,      // show the Take back button during games

  // Puzzles
  puzzleAutoNext: true,     // go to the next puzzle by itself after you solve one
  puzzleDelay: 1200,        // how long to wait first, in milliseconds
  showRatingToast: true,    // pop up "+12" style rating changes

  // Coach and move grades
  showBadges: true,         // brilliant / best / blunder badges on the board
  premoves: true,           // queue your next move while the computer is thinking
  coachDepth: 14,           // how deep the coach checks each move (10–20)
  scenarioMs: 900,          // how fast "show what happens" plays the moves
};
