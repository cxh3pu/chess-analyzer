// Accounts and sync across devices (optional).
//
// Sign in with an emailed link and your games, progress, mistake bank and
// activity are kept in a Supabase database (EU, Ireland) as well as in this
// browser, so every device you sign in on has the same. Without signing in
// nothing leaves this browser.
//
// The key below is Supabase's publishable key: it is public by design. What
// protects the data is the database's row-level security (supabase/schema.sql):
// a signed-in user can read and change only their own rows.
//
// How sync decides:
//  - progress, mistake bank, activity, best streak: one value each; the one
//    changed most recently (on any device) wins.
//  - games: merged game by game; the most recently saved copy of each game
//    wins, and a game deleted on one device is deleted on the others.

import { load, save, setSaveHook } from "./store.js";

const API = "https://wqmygsxomokbpnywizqw.supabase.co";
const KEY = "sb_publishable__Iz7l06tJmf91wM69fWAKA_fw9SnLlo";
const ITEMS = ["progress", "mistakeBank", "activity", "bestStreak"];
const MAX_GAMES = 300;

// Kept outside the app's own storage keys, so backups never include the sign-in.
const SESSION_KEY = "atlas-auth:session";
const META_KEY = "atlas-auth:sync";

const readJson = (k, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(k)) ?? fallback;
  } catch {
    return fallback;
  }
};
const writeJson = (k, v) => (v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)));

let session = readJson(SESSION_KEY, null); // { access_token, refresh_token, expires_at, user: { id, email } }
let meta = freshMeta(readJson(META_KEY, null));
let applying = false; // true while sync writes pulled data, so those saves aren't sent back
let pushTimer = null;
let busy = null;
const listeners = new Set();

function freshMeta(m) {
  return {
    user: m?.user ?? null, // whose data this device last synced
    items: m?.items ?? {}, // key → when it last changed here (ISO)
    games: m?.games ?? {}, // game id → the saved time last synced
    dirtyItems: m?.dirtyItems ?? [],
    dirtyGames: m?.dirtyGames ?? [],
    deleted: m?.deleted ?? {}, // game id → when it was deleted here
    cursor: m?.cursor ?? null, // newest server updated_at of the games pulled so far
    lastSync: m?.lastSync ?? null,
    error: null,
  };
}
// the server writes times as 2026-12-09T10:21:00.123456+00:00, browsers as …00.123Z: compare as numbers
const ms = (iso) => (iso ? Date.parse(iso) : 0);
const saveMeta = () => writeJson(META_KEY, meta);
const notify = () => listeners.forEach((fn) => fn(status()));

export const onSyncChange = (fn) => (listeners.add(fn), () => listeners.delete(fn));
export function status() {
  return { signedIn: !!session, email: session?.user?.email ?? null, lastSync: meta.lastSync, syncing: !!busy, error: meta.error };
}

// ------------------------------------------------------------------ the emailed link
// Supabase sends the user back to the app with the session in the address:
// #access_token=…&refresh_token=…&expires_in=3600&type=magiclink, or #error=….
// Read it before the app routes on the address, then tidy the address.
let linkResult = null; // "signed-in" | an error message
(() => {
  const hash = location.hash.slice(1);
  if (!/(^|&)(access_token|error)=/.test(hash)) return;
  const q = new URLSearchParams(hash);
  history.replaceState(null, "", location.pathname + location.search + "#stats/data");
  if (q.get("access_token")) {
    session = {
      access_token: q.get("access_token"),
      refresh_token: q.get("refresh_token"),
      expires_at: Date.now() / 1000 + Number(q.get("expires_in") || 3600),
      user: null,
    };
    writeJson(SESSION_KEY, session);
    linkResult = "signed-in";
  } else {
    const code = q.get("error_code");
    linkResult = code === "otp_expired" ? "That sign-in link has expired or was already used. Send yourself a new one." : q.get("error_description")?.replace(/\+/g, " ") || "Signing in didn't work. Send yourself a new link.";
  }
})();
export const takeLinkResult = () => {
  const r = linkResult;
  linkResult = null;
  return r;
};

// ------------------------------------------------------------------ requests
async function call(path, { method = "GET", body, auth = true, prefer } = {}) {
  const headers = { apikey: KEY, "Content-Type": "application/json" };
  if (auth) headers.Authorization = `Bearer ${await accessToken()}`;
  if (prefer) headers.Prefer = prefer;
  const res = await fetch(API + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    if (res.status === 401 && auth) dropSession();
    const err = new Error(data?.msg ?? data?.message ?? data?.error_description ?? `The server answered ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

async function accessToken() {
  if (!session) throw new Error("Not signed in");
  if (session.expires_at - 60 > Date.now() / 1000) return session.access_token;
  const res = await fetch(`${API}/auth/v1/token?grant_type=refresh_token`, {
    method: "POST",
    headers: { apikey: KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ refresh_token: session.refresh_token }),
  });
  if (!res.ok) {
    if (res.status >= 400 && res.status < 500) dropSession();
    throw new Error("Your sign-in has expired. Sign in again.");
  }
  const d = await res.json();
  session = { access_token: d.access_token, refresh_token: d.refresh_token, expires_at: d.expires_at ?? Date.now() / 1000 + d.expires_in, user: d.user ? { id: d.user.id, email: d.user.email } : session.user };
  writeJson(SESSION_KEY, session);
  return session.access_token;
}

function dropSession() {
  session = null;
  writeJson(SESSION_KEY, null);
  notify();
}

// ------------------------------------------------------------------ account
/** Emails a one-time sign-in link that brings the user back to this page. */
export async function sendLink(email) {
  const back = location.origin + location.pathname;
  await call(`/auth/v1/otp?redirect_to=${encodeURIComponent(back)}`, { method: "POST", auth: false, body: { email, create_user: true } });
}

export async function signOut() {
  try {
    await call("/auth/v1/logout", { method: "POST" });
  } catch {
    /* signed out here either way */
  }
  dropSession();
  meta = freshMeta(null);
  saveMeta();
  notify();
}

/** Deletes the account and everything stored with it. This browser keeps its own copy. */
export async function deleteAccount() {
  await call("/rest/v1/rpc/delete_my_account", { method: "POST", body: {} });
  dropSession();
  meta = freshMeta(null);
  saveMeta();
  notify();
}

async function whoAmI() {
  if (session?.user?.id) return session.user;
  const u = await call("/auth/v1/user");
  session.user = { id: u.id, email: u.email };
  writeJson(SESSION_KEY, session);
  return session.user;
}

// ------------------------------------------------------------------ noticing changes
setSaveHook((key, value) => {
  if (applying || !session) return;
  if (ITEMS.includes(key)) {
    meta.items[key] = new Date().toISOString();
    if (!meta.dirtyItems.includes(key)) meta.dirtyItems.push(key);
  } else if (key === "games") {
    const now = new Date().toISOString();
    const ids = new Set();
    for (const g of value) {
      ids.add(g.id);
      if (meta.games[g.id] !== g.saved && !meta.dirtyGames.includes(g.id)) meta.dirtyGames.push(g.id);
    }
    for (const id of Object.keys(meta.games)) if (!ids.has(id)) meta.deleted[id] = now;
  } else return;
  saveMeta();
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => sync({ pull: false }), 4000);
});

// ------------------------------------------------------------------ sync
/**
 * Pulls what other devices changed, then sends this device's changes.
 * `choose(kind)` is asked once, the first time this device joins an account
 * that already has progress: it resolves "account" or "device".
 * Resolves { changed } — true when data in this browser was replaced.
 */
export function sync({ pull = true, choose } = {}) {
  if (!session) return Promise.resolve({ changed: false });
  if (busy) return busy.then(() => sync({ pull, choose }));
  busy = (async () => {
    notify();
    let changed = false;
    try {
      const me = await whoAmI();
      if (meta.user !== me.id) {
        // a first sync for this account on this device: everything here counts as unsent
        meta = freshMeta({ user: me.id });
        meta.joining = true;
      }
      if (pull || meta.joining) changed = await pullAll(choose);
      await pushAll();
      meta.joining = false;
      meta.lastSync = new Date().toISOString();
      meta.error = null;
    } catch (err) {
      meta.error = err.message;
    } finally {
      saveMeta();
      busy = null;
      notify();
    }
    return { changed };
  })();
  return busy;
}

async function pullAll(choose) {
  let changed = false;
  const rows = await call("/rest/v1/synced_items?select=item_key,value,changed_at");
  const hasLocal = (k) => localStorage.getItem(`chess-analyzer:${k}`) != null;
  let keep = "newest";
  if (meta.joining && rows.length && ITEMS.some(hasLocal)) keep = (await choose?.()) === "device" ? "device" : "account";
  for (const r of rows) {
    const mine = meta.items[r.item_key];
    const takeRemote = keep === "account" || (keep === "newest" && ms(r.changed_at) > ms(mine));
    if (takeRemote) {
      apply(() => save(r.item_key, r.value));
      meta.items[r.item_key] = r.changed_at;
      meta.dirtyItems = meta.dirtyItems.filter((k) => k !== r.item_key);
      changed = true;
    }
  }
  // what's here and newer (or not on the account yet) goes up
  for (const k of ITEMS) {
    if (!hasLocal(k)) continue;
    const r = rows.find((x) => x.item_key === k);
    const mine = meta.items[k] ?? (meta.joining ? new Date().toISOString() : null);
    if (mine && (!r || keep === "device" || ms(mine) > ms(r.changed_at))) {
      meta.items[k] = mine;
      if (!meta.dirtyItems.includes(k)) meta.dirtyItems.push(k);
    }
  }

  // games: only what changed on the server since the last pull
  const since = meta.cursor ? `&updated_at=gt.${encodeURIComponent(meta.cursor)}` : "";
  const remote = await call(`/rest/v1/games?select=id,game,is_deleted,changed_at,updated_at&order=updated_at.asc${since}`);
  let games = load("games", []);
  const byId = new Map(games.map((g) => [g.id, g]));
  for (const r of remote) {
    const here = byId.get(r.id);
    if (r.is_deleted) {
      if (here && ms(here.saved) <= ms(r.changed_at)) {
        byId.delete(r.id);
        changed = true;
      }
      delete meta.games[r.id];
    } else if (!here || ms(here.saved) < ms(r.changed_at)) {
      byId.set(r.id, r.game);
      meta.games[r.id] = r.game.saved;
      changed = true;
    }
    if (ms(r.updated_at) >= ms(meta.cursor)) meta.cursor = r.updated_at;
  }
  if (changed) {
    games = [...byId.values()].sort((a, b) => (b.saved ?? "").localeCompare(a.saved ?? "")).slice(0, MAX_GAMES);
    apply(() => save("games", games));
  }
  // anything here the server doesn't have yet, or has an older copy of
  for (const g of games) if (meta.games[g.id] !== g.saved && !meta.dirtyGames.includes(g.id)) meta.dirtyGames.push(g.id);
  return changed;
}

async function pushAll() {
  const items = meta.dirtyItems.slice();
  if (items.length) {
    const body = items.map((k) => ({ user_id: meta.user, item_key: k, value: load(k, null), changed_at: meta.items[k] })).filter((r) => r.value != null);
    if (body.length) await call("/rest/v1/synced_items?on_conflict=user_id,item_key", { method: "POST", body, prefer: "resolution=merge-duplicates,return=minimal" });
    meta.dirtyItems = meta.dirtyItems.filter((k) => !items.includes(k));
  }

  const games = load("games", []);
  const byId = new Map(games.map((g) => [g.id, g]));
  const rows = [];
  for (const id of meta.dirtyGames) {
    const g = byId.get(id);
    if (g) rows.push({ user_id: meta.user, id, game: g, is_deleted: false, changed_at: g.saved ?? new Date().toISOString() });
  }
  for (const [id, at] of Object.entries(meta.deleted)) if (!byId.has(id)) rows.push({ user_id: meta.user, id, game: null, is_deleted: true, changed_at: at });
  for (let i = 0; i < rows.length; i += 20) {
    const chunk = rows.slice(i, i + 20);
    await call("/rest/v1/games?on_conflict=user_id,id", { method: "POST", body: chunk, prefer: "resolution=merge-duplicates,return=minimal" });
    for (const r of chunk) {
      if (r.is_deleted) {
        delete meta.deleted[r.id];
        delete meta.games[r.id];
      } else meta.games[r.id] = r.changed_at;
      meta.dirtyGames = meta.dirtyGames.filter((x) => x !== r.id);
    }
    saveMeta();
  }
}

function apply(fn) {
  applying = true;
  try {
    fn();
  } finally {
    applying = false;
  }
}

export const isSignedIn = () => !!session;
