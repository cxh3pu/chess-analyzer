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
  navy: { name: "Navy club", page: "#0f1720", panel: "#17222e", text: "#e6edf3", muted: "#8ea0b2", accent: "#4c9ee8" },
  brass: { name: "Graphite and brass", page: "#17181a", panel: "#202226", text: "#e8e6e3", muted: "#9a9ea6", accent: "#c9a227" },
  club: { name: "Tournament green", page: "#161a17", panel: "#1f2420", text: "#e8ece6", muted: "#9aa597", accent: "#7fb069" },
  oxblood: { name: "Oxblood", page: "#1a1616", panel: "#241e1e", text: "#efe8e6", muted: "#a89c99", accent: "#b5523b" },
  mono: { name: "Monochrome", page: "#121212", panel: "#1c1c1c", text: "#f2f2f2", muted: "#9b9b9b", accent: "#e0e0e0" },
  ink: { name: "Ink and paper (light)", page: "#f5f4f1", panel: "#ffffff", text: "#1c1e21", muted: "#666b73", accent: "#1f5fbf" },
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
  steel: { name: "Steel blue", light: "#dfe6ec", dark: "#7f98ad", ...HL, lastMove: "rgba(76, 158, 232, 0.45)", selected: "rgba(20, 70, 130, 0.45)", arrow: "rgba(230, 120, 30, 0.85)" },
  brasswood: { name: "Light oak", light: "#e9dcc4", dark: "#a47e5b", ...HL, lastMove: "rgba(214, 180, 60, 0.5)", selected: "rgba(150, 110, 20, 0.45)" },
  clubgreen: { name: "Club green", light: "#ebecd0", dark: "#739552", ...HL, lastMove: "rgba(245, 240, 110, 0.55)", arrow: "rgba(230, 120, 0, 0.85)" },
  mahogany: { name: "Mahogany", light: "#ecdcc8", dark: "#9a6b4f", ...HL, lastMove: "rgba(220, 170, 80, 0.5)", selected: "rgba(120, 30, 20, 0.4)", arrow: "rgba(40, 100, 60, 0.85)" },
  grey: { name: "Grey", light: "#d9d9d9", dark: "#7d7d7d", ...HL, lastMove: "rgba(0, 0, 0, 0.18)", selected: "rgba(0, 0, 0, 0.3)", arrow: "rgba(30, 30, 30, 0.75)" },
  inkboard: { name: "Ink", light: "#f0f0ee", dark: "#8f9aa6", ...HL, lastMove: "rgba(31, 95, 191, 0.3)", selected: "rgba(31, 95, 191, 0.4)", arrow: "rgba(31, 95, 191, 0.8)" },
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
// Palettes: an app theme and a board that belong together. Picking one in
// Settings sets both.
// ---------------------------------------------------------------------
export const PALETTES = {
  navy: { name: "Navy club", theme: "navy", board: "steel" },
  brass: { name: "Graphite and brass", theme: "brass", board: "brasswood" },
  club: { name: "Tournament green", theme: "club", board: "clubgreen" },
  oxblood: { name: "Oxblood", theme: "oxblood", board: "mahogany" },
  mono: { name: "Monochrome", theme: "mono", board: "grey" },
  ink: { name: "Ink and paper", theme: "ink", board: "inkboard" },
};

// ---------------------------------------------------------------------
// Fonts. Roboto is stored in vendor/fonts (SIL Open Font Licence).
// ---------------------------------------------------------------------
export const FONTS = {
  roboto: { name: "Roboto", ui: '"Roboto", system-ui, "Segoe UI", sans-serif', mono: '"Roboto Mono", ui-monospace, Consolas, monospace' },
  system: { name: "System font", ui: 'system-ui, "Segoe UI", Roboto, sans-serif', mono: "ui-monospace, Consolas, monospace" },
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
// Bots to play. Copy a line to add your own.
//   rating   roughly how strong it plays (a guide, not an official rating)
//   elo      Stockfish's own strength limit (1320–3190). Used when set.
//   skill    Stockfish skill level 0–20, depth = how far it looks,
//   blunder  chance (0–1) it picks a worse move on purpose — this is what
//            makes the weak bots play like real beginners
//   think    milliseconds per move
// ---------------------------------------------------------------------
export const BOTS = [
  { id: "pip", name: "Pip", rating: 400, skill: 0, depth: 1, blunder: 0.4, think: 300, style: "Just learned how the pieces move. Leaves things hanging.", hello: "Hi. Is the horse the one that jumps?" },
  { id: "rosa", name: "Rosa", rating: 600, skill: 0, depth: 2, blunder: 0.28, think: 300, style: "Knows the rules, still misses simple captures.", hello: "Let's have fun." },
  { id: "max", name: "Max", rating: 800, skill: 1, depth: 3, blunder: 0.18, think: 400, style: "Club newcomer. Attacks, but forgets to defend.", hello: "I've been practising my openings." },
  { id: "nadia", name: "Nadia", rating: 1000, skill: 3, depth: 5, blunder: 0.11, think: 500, style: "Solid basics, the odd blunder under pressure.", hello: "Good luck. You'll need it." },
  { id: "leo", name: "Leo", rating: 1200, skill: 5, depth: 7, blunder: 0.06, think: 600, style: "Aggressive club player. Punishes loose pieces.", hello: "I'm coming for your king." },
  { id: "ivy", name: "Ivy", rating: 1400, elo: 1400, think: 600, style: "Patient and positional. Hard to trick.", hello: "Take your time." },
  { id: "tariq", name: "Tariq", rating: 1600, elo: 1600, think: 700, style: "Tactical. Sees two-move combinations.", hello: "Watch your back rank." },
  { id: "mila", name: "Mila", rating: 1800, elo: 1800, think: 800, style: "Strong club player. Rarely gives anything away.", hello: "Let's see what you've got." },
  { id: "viktor", name: "Viktor", rating: 2000, elo: 2000, think: 900, style: "Expert. Converts small advantages.", hello: "Expert level. No free gifts." },
  { id: "sasha", name: "Sasha (IM)", rating: 2300, elo: 2300, think: 1000, style: "International Master strength.", hello: "An honour. Let's play." },
  { id: "gwen", name: "Gwen (GM)", rating: 2600, elo: 2600, think: 1200, style: "Grandmaster strength. Beat her and you're on the way.", hello: "Show me a grandmaster's patience." },
  { id: "fish", name: "Stockfish", rating: 3200, skill: 20, think: 2000, style: "Full strength. The final boss.", hello: "…" },
];

// ---------------------------------------------------------------------
// Settings a first-time visitor starts with. All of these can be changed
// in the Settings window; those choices are saved per browser.
// ---------------------------------------------------------------------
export const DEFAULTS = {
  theme: "navy",
  board: "steel",
  font: "roboto",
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
  engine: "lite",           // which engine: a key of ENGINES below
  depth: 18,                // how deep the engine thinks per position (10–30). Higher = stronger, slower.
  lines: 3,                 // how many best moves to show (1–5)
  reviewDepth: 14,          // depth used for "Review game" (lower = faster review)
  grading: "atlas",         // "atlas" (flags moves that lose 10/20/30% winning chances) or "chesscom" (5/10/20)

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

  // Online play
  turnUrl: "",              // your own relay-credentials address (overrides TURN_URL below for this browser)
};

// The engines you can choose in Settings → Analysis. Stockfish 19 is GPL-3.0 (vendor/stockfish/Copying.txt);
// Lozza is free to use (vendor/lozza/LICENCE.txt). limits: false = can't play weaker on purpose, so bots,
// the Rival and computer levels below 20 always use Stockfish Lite.
export const ENGINES = {
  lite: { name: "Stockfish 19 Lite", file: "vendor/stockfish/stockfish-19-lite-single.js", size: "2 MB",
    about: "Fast to load, strong (well above grandmaster level). Best for phones." },
  full: { name: "Stockfish 19 Full", file: "vendor/stockfish/stockfish-19-single.js", size: "99 MB",
    about: "The full-size network: the strongest engine there is. A one-time 99 MB download, so use Wi-Fi. Needs a recent computer or phone." },
  lozza: { name: "Lozza 11", file: "vendor/lozza/lozza-11.0.js", size: "0.7 MB", limits: false,
    about: "A different engine, written from scratch in JavaScript with its own self-taught network, so it judges positions its own way. Grandmaster strength, a little slower than Stockfish. Bots and your Rival still use Stockfish." },
};

// Relay (TURN) for online games on mobile data. An address that returns ICE servers as JSON —
// see turn-worker/README.md to set up a free Cloudflare one. Empty = no relay (direct connections only).
export const TURN_URL = "";
