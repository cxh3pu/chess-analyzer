// Brings in your games from Lichess or Chess.com by username, and reviews
// them in a batch so the strength report, your Rival and the mistake bank
// learn from how you really play.
//
// Privacy: the username goes to the site you pick (lichess.org is run from
// France, chess.com from the USA) along with your IP address, the same as
// visiting the site. Nothing else is sent, and the games stay in this browser.

import { Chess } from "../vendor/chess.js";
import { GameTree } from "./tree.js";
import { listGames, saveGame, getGame } from "./library.js";
import { moveRecords, gameSummary, classifyLine, moveAccuracy, clocksFromPgn, encodeEvals } from "./report.js";
import { addMistakes } from "./bank.js";
import { loadOpenings, openingAt } from "./util.js";

export const SITES = { lichess: "Lichess", chesscom: "Chess.com" };
const USER_RE = /^[A-Za-z0-9_-]{2,30}$/;

export class ImportError extends Error {}

/** The newest `max` standard games of `user` on `site`, as [{ pgn, sourceId }], newest first. */
export async function fetchGames(site, user, max) {
  if (!USER_RE.test(user)) throw new ImportError("bad-user");
  try {
    return site === "lichess" ? await fetchLichess(user, max) : await fetchChessCom(user, max);
  } catch (e) {
    throw e instanceof ImportError ? e : new ImportError("network");
  }
}

function fail(res) {
  throw new ImportError(res.status === 404 ? "not-found" : res.status === 429 ? "busy" : "failed");
}

async function fetchLichess(user, max) {
  const q = new URLSearchParams({
    max: String(max), moves: "true", tags: "true", clocks: "true", evals: "false", opening: "true",
    perfType: "ultraBullet,bullet,blitz,rapid,classical,correspondence",
  });
  const res = await fetch(`https://lichess.org/api/games/user/${encodeURIComponent(user)}?${q}`, { headers: { Accept: "application/x-chess-pgn" } });
  if (!res.ok) fail(res);
  return splitPgns(await res.text()).map((pgn) => ({ pgn, sourceId: header(pgn, "Site") }));
}

async function fetchChessCom(user, max) {
  const base = `https://api.chess.com/pub/player/${encodeURIComponent(user.toLowerCase())}`;
  const res = await fetch(`${base}/games/archives`);
  if (!res.ok) fail(res);
  const { archives = [] } = await res.json();
  const out = [];
  // one archive per month, oldest first; walk back from the newest
  for (const url of [...archives].reverse()) {
    if (out.length >= max) break;
    if (typeof url !== "string" || !url.startsWith(base + "/games/")) continue;
    const r = await fetch(url);
    if (!r.ok) {
      if (r.status === 429) fail(r);
      continue;
    }
    const { games = [] } = await r.json();
    for (const g of [...games].reverse()) {
      if (g.rules !== "chess" || !g.pgn) continue;
      out.push({ pgn: g.pgn, sourceId: g.url ?? header(g.pgn, "Link") });
      if (out.length >= max) break;
    }
  }
  return out;
}

function splitPgns(text) {
  return text
    .split(/\n\s*\n(?=\[Event )/)
    .map((s) => s.trim())
    .filter((s) => s.startsWith("["));
}

function header(pgn, name) {
  return pgn.match(new RegExp(`\\[${name} "([^"]*)"\\]`))?.[1] ?? null;
}

/** Saves the games that aren't here yet. Returns { added, skipped, bad }. */
export function saveImported(site, user, items) {
  const have = new Set(listGames().map((g) => g.sourceId).filter(Boolean));
  const me = user.toLowerCase();
  let added = 0, skipped = 0, bad = 0;
  // oldest first, so the newest game ends up at the top of the list
  for (const it of [...items].reverse()) {
    if (it.sourceId && have.has(it.sourceId)) {
      // games imported before clock times were kept: add them now
      const old = listGames().find((g) => g.sourceId === it.sourceId);
      const clocks = clocksFromPgn(it.pgn);
      // (its review runs again in the background so the time-trouble numbers include it)
      if (old && !old.clocks && clocks) saveGame({ id: old.id, clocks, summary: undefined, evals: undefined });
      skipped++;
      continue;
    }
    const tree = new GameTree();
    try {
      tree.loadPgn(it.pgn.replace(/\{[^}]*\}/g, "")); // drop clock and other comments
    } catch {
      bad++;
      continue;
    }
    const h = tree.headers;
    const moves = tree.mainline().length - 1;
    const you = h.White?.toLowerCase() === me ? "w" : h.Black?.toLowerCase() === me ? "b" : null;
    if (moves < 2 || !you) {
      bad++;
      continue;
    }
    const opening = h.Opening || (h.ECOUrl ? decodeURIComponent(h.ECOUrl.split("/").pop()).replaceAll("-", " ") : "");
    saveGame({
      id: `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, // an id here keeps imports out of today's activity
      date: h.Date ?? h.UTCDate ?? "",
      white: h.White,
      black: h.Black,
      result: h.Result ?? "*",
      you,
      moves,
      opening,
      pgn: tree.toPgn(),
      site,
      sourceId: it.sourceId ?? undefined,
      ratings: { w: h.WhiteElo, b: h.BlackElo },
      timeControl: h.TimeControl,
      clocks: clocksFromPgn(it.pgn) ?? undefined,
    });
    if (it.sourceId) have.add(it.sourceId);
    added++;
  }
  return { added, skipped, bad };
}

/** Imported games that haven't been reviewed yet, newest first. */
export function unreviewedImports() {
  return listGames().filter((g) => g.site && g.you && !g.summary);
}

/**
 * Reviews one saved game with the engine, the same way a game against the
 * computer is reviewed, and banks your mistakes. Returns null if the engine
 * was needed elsewhere (another page started using it).
 */
export async function reviewGame(engine, id, depth, onMove) {
  const g = getGame(id);
  if (!g) return { added: 0 };
  await loadOpenings();
  const tree = new GameTree();
  tree.loadPgn(g.pgn);
  const line = tree.mainline();
  for (const [i, node] of line.entries()) {
    onMove?.(i, line.length - 1);
    const pos = new Chess(node.fen);
    if (pos.isCheckmate()) {
      node.eval = { mate: 0, winner: pos.turn() === "w" ? "b" : "w" };
      node.best = null;
      continue;
    }
    if (pos.isStalemate() || pos.isInsufficientMaterial()) {
      node.eval = { cp: 0 };
      node.best = null;
      continue;
    }
    const res = await engine.run(node.fen, { depth, multipv: 1 });
    if (res.cancelled) return null;
    node.eval = res.lines[0] ?? { cp: 0 };
    node.best = res.best;
  }
  classifyLine(line, (fen) => !!openingAt(fen));
  const accuracy = (c) => {
    const ns = line.slice(1).filter((n) => n.move.color === c);
    return ns.length ? Math.round(ns.reduce((a, n) => a + moveAccuracy(n.drop ?? 0), 0) / ns.length) : null;
  };
  saveGame({ id, summary: gameSummary(moveRecords(line, g.clocks), g.you), accuracy: { w: accuracy("w"), b: accuracy("b") }, evals: encodeEvals(line) });
  const added = addMistakes(
    line
      .slice(1)
      .filter((n) => (n.tag === "mistake" || n.tag === "blunder" || n.tag === "miss") && n.parent.best && n.move.color === g.you)
      .map((n) => ({ fen: n.parent.fen, best: n.parent.best, played: n.uci, san: n.move.san, tag: n.tag, source: "game", gameId: id, date: g.date })),
  );
  return { added };
}
