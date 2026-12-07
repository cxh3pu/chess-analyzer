// Your mistake bank and training log.
//
// Every mistake or blunder you make (in reviewed games and coach games) becomes
// a card: the position before it, and the move you should have played. Cards
// come back on a spaced-repetition schedule (Leitner boxes): get one right and
// you see it again later and later; get it wrong and it starts over. Fixing
// your own mistakes again and again is the fastest way to stop repeating them.

import { load, save } from "./store.js";

const DAY = 86400000;
export const INTERVALS = [0, 1, 3, 7, 16, 35]; // days, by box
export const MASTERED = INTERVALS.length - 1;
const MAX_CARDS = 600;

export const dayKey = (t = Date.now()) => new Date(t).toLocaleDateString("en-CA"); // YYYY-MM-DD, local time

export function listCards() {
  return load("mistakeBank", []);
}
const store = (cards) => save("mistakeBank", cards.slice(-MAX_CARDS));

/**
 * Adds mistakes: [{ fen, best, played, san, tag, source, gameId }].
 * The same position + move is only stored once. Returns how many were new.
 */
export function addMistakes(list) {
  const cards = listCards();
  const have = new Set(cards.map((c) => c.fen.split(" ").slice(0, 4).join(" ") + c.best));
  let added = 0;
  for (const m of list) {
    if (!m.fen || !m.best || m.best === m.played) continue;
    const key = m.fen.split(" ").slice(0, 4).join(" ") + m.best;
    if (have.has(key)) continue;
    have.add(key);
    cards.push({ id: `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, ...m, box: 0, due: Date.now(), added: Date.now(), right: 0, wrong: 0 });
    added++;
  }
  if (added) store(cards);
  return added;
}

export const dueCards = (now = Date.now()) => listCards().filter((c) => c.due <= now).sort((a, b) => a.box - b.box || a.due - b.due);

/** Records an answer. right=false sends the card back to the start (seen again in 10 minutes). */
export function answer(id, right) {
  const cards = listCards();
  const c = cards.find((x) => x.id === id);
  if (!c) return null;
  if (right) {
    c.box = Math.min(MASTERED, c.box + 1);
    c.right++;
    c.due = Date.now() + INTERVALS[c.box] * DAY - 3600000; // an hour's slack so "tomorrow" means tomorrow
  } else {
    c.box = 0;
    c.wrong++;
    c.due = Date.now() + 10 * 60000;
  }
  c.last = Date.now();
  store(cards);
  logActivity("mistakes");
  return c;
}

export function removeCard(id) {
  store(listCards().filter((c) => c.id !== id));
}

export function bankStats() {
  const cards = listCards();
  const now = Date.now();
  return {
    total: cards.length,
    due: cards.filter((c) => c.due <= now).length,
    mastered: cards.filter((c) => c.box >= MASTERED).length,
    learning: cards.filter((c) => c.box > 0 && c.box < MASTERED).length,
    reviewedToday: cards.filter((c) => c.last && dayKey(c.last) === dayKey()).length,
  };
}

// ------------------------------------------------------------------ training log (for the daily plan and streak)

/** Counts one bit of training today under `kind` (puzzle, coach, openings…). */
export function logActivity(kind, n = 1) {
  const log = load("activity", {});
  const d = (log[dayKey()] ??= {});
  d[kind] = (d[kind] ?? 0) + n;
  // keep a year
  const keys = Object.keys(log).sort();
  for (const k of keys.slice(0, Math.max(0, keys.length - 370))) delete log[k];
  save("activity", log);
}

export function activityOn(day = dayKey()) {
  return load("activity", {})[day] ?? {};
}

/**
 * Days in a row with some training, ending today (or yesterday, if today hasn't started yet).
 * `extra` is a Set of extra training days (YYYY-MM-DD) known from elsewhere, e.g. from before the log existed.
 */
export function streak(extra = new Set()) {
  const log = load("activity", {});
  const has = (t) => Object.keys(log[dayKey(t)] ?? {}).length > 0 || extra.has(dayKey(t));
  let t = Date.now();
  if (!has(t)) t -= DAY;
  let n = 0;
  while (has(t)) {
    n++;
    t -= DAY;
  }
  const best = Math.max(n, load("bestStreak", 0));
  if (best > load("bestStreak", 0)) save("bestStreak", best);
  return { days: n, best, today: has(Date.now()) };
}

/** Days trained in the last `n` days, oldest first: [{ day, count }]. */
export function recentDays(n = 28, extra = new Map()) {
  const log = load("activity", {});
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const day = dayKey(Date.now() - i * DAY);
    out.push({ day, count: Math.max(Object.values(log[day] ?? {}).reduce((a, b) => a + b, 0), extra.get(day) ?? 0) });
  }
  return out;
}
