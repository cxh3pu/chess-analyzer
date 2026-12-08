// Saved games and practice records, kept in this browser.

import { load, save } from "./store.js";
import { logActivity } from "./bank.js";

const MAX_GAMES = 300;

export function listGames() {
  return load("games", []);
}

/** Adds or updates a game (matched by id). Returns the id. */
export function saveGame(game) {
  const games = listGames();
  const id = game.id ?? `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  if (!game.id) logActivity("games");
  const entry = { ...games.find((g) => g.id === id), ...game, id, saved: new Date().toISOString() };
  const rest = games.filter((g) => g.id !== id);
  save("games", [entry, ...rest].slice(0, MAX_GAMES));
  return id;
}

export function getGame(id) {
  return listGames().find((g) => g.id === id) ?? null;
}

export function deleteGame(id) {
  save(
    "games",
    listGames().filter((g) => g.id !== id),
  );
}

// ------------------------------------------------------------------ practice records

const DEFAULT_PROGRESS = {
  puzzle: { rating: 1200, history: [], solved: 0, failed: 0, streak: 0, bestStreak: 0, seen: [] },
  endgames: {}, // id → { done: true, tries: n }
  openings: { favourites: [], drills: {}, courses: {} }, // drills: key → { done, clean }; courses: id → line → { done, clean, last, next }
  coords: { best: { w: 0, b: 0 }, runs: 0 },
  mistakes: { fixed: 0 },
  coach: { games: 0, moves: 0, good: 0, bad: 0, brilliant: 0, scenarios: 0 },
  challenge: { best: 0, runs: 0, total: 0, history: [] }, // history: [{ streak, at }]
};

export function getProgress() {
  const p = load("progress", DEFAULT_PROGRESS);
  // fill in anything added in a later version
  for (const [k, v] of Object.entries(DEFAULT_PROGRESS)) p[k] = { ...structuredClone(v), ...p[k] };
  return p;
}

export function updateProgress(fn) {
  const p = getProgress();
  const before = Object.fromEntries(Object.entries(p).map(([k, v]) => [k, JSON.stringify(v)]));
  fn(p);
  save("progress", p);
  // whatever changed counts as training today (puzzle, coach, openings, endgames…)
  for (const [k, v] of Object.entries(p)) if (JSON.stringify(v) !== before[k]) logActivity(k);
  return p;
}
