// Small wrapper around the browser's localStorage. Everything the app
// remembers (settings, games, puzzle rating…) stays on this computer.

const PREFIX = "chess-analyzer:";

export function load(key, fallback) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw == null ? structuredClone(fallback) : JSON.parse(raw);
  } catch {
    return structuredClone(fallback);
  }
}

// Told about every save, so account sync (cloud.js) can send the change on.
let saveHook = null;
export const setSaveHook = (fn) => (saveHook = fn);

export function save(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch (err) {
    console.warn("Couldn't save", key, err);
    return;
  }
  saveHook?.(key, value);
}

export function remove(key) {
  localStorage.removeItem(PREFIX + key);
}

/** Everything the app stores, for backup. */
export function exportAll() {
  const out = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k.startsWith(PREFIX)) out[k.slice(PREFIX.length)] = JSON.parse(localStorage.getItem(k));
  }
  return out;
}

export function importAll(data) {
  for (const [k, v] of Object.entries(data)) save(k, v);
}
