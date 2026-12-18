// Portraits for the bots: small flat illustrations drawn as SVG, so they
// stay sharp at any size and need no image files. Each bot is described by
// a few traits (skin, hair, clothes); a bot without an entry gets a face
// worked out from its id, so new bots in config.js still have one.

const INK = "#1b1d22";

const FACES = {
  pip: { bg: "#21405e", skin: "#f1c7a5", hair: "#c4622d", style: "spiky", shirt: "#4c9ee8" },
  rosa: { bg: "#4a2a33", skin: "#e0ac8a", hair: "#3b2219", style: "long", shirt: "#c0504d", earrings: true },
  max: { bg: "#26402f", skin: "#f3d2b8", hair: "#d9b26b", style: "short", shirt: "#5a8f5a" },
  nadia: { bg: "#33294a", skin: "#8d5a3b", hair: "#1d1412", style: "afro", shirt: "#8e6bbf", glasses: true },
  leo: { bg: "#4a3322", skin: "#c68a62", hair: "#1c1410", style: "side", shirt: "#e07b39", beard: "stubble" },
  ivy: { bg: "#1f3d3b", skin: "#f5d6c6", hair: "#8a3b22", style: "bob", shirt: "#3f8f8a" },
  tariq: { bg: "#1d3048", skin: "#a8714f", hair: "#20160f", style: "short", shirt: "#2f5d8a", beard: "full" },
  mila: { bg: "#2a3347", skin: "#f0c8a8", hair: "#e2c27a", style: "bun", shirt: "#556b8f", earrings: true },
  viktor: { bg: "#33302c", skin: "#e8c0a0", hair: "#9a9a9a", style: "receding", shirt: "#3a3a3a", glasses: true, beard: "moustache" },
  sasha: { bg: "#3d2229", skin: "#d9a37e", hair: "#2a1d18", style: "ponytail", shirt: "#7a2e3a" },
  papi: { bg: "#3a2d14", skin: "#9a6646", hair: "#16100c", style: "short", shirt: "#1f2a3a", glasses: true, beard: "stubble" },
  gwen: { bg: "#1e2f40", skin: "#f2d0bc", hair: "#cfcfcf", style: "bob", shirt: "#2a4d6e", glasses: true, earrings: true },
};

const HAIR_BACK = {
  long: "M18 30c0-12 6-18 14-18s14 6 14 18v19c-3 2-6 2-8 0V31H26v18c-2 2-5 2-8 0z",
  bob: "M18 30c0-11 6-17 14-17s14 6 14 17v11c-2 2-5 2-7 0V29H25v12c-2 2-5 2-7 0z",
  afro: "M32 7c10 0 17 7 17 16 0 6-2 9-4 11H19c-2-2-4-5-4-11 0-9 7-16 17-16z",
  ponytail: "M41 19c7 2 10 11 6 21-1-7-4-11-8-13z",
  bun: "M32 6a6 6 0 1 1 0 12 6 6 0 0 1 0-12z",
};
const HAIR_FRONT = {
  short: "M20 28c0-10 5-15 12-15s12 5 12 15c-2-5-5-7-12-7s-10 2-12 7z",
  spiky: "M20 27l1-8 3 3 2-7 3 5 3-7 3 6 3-5 2 7 3-3 1 9c-3-4-7-6-12-6s-9 2-12 6z",
  side: "M20 29c-1-11 5-16 12-16 8 0 13 5 12 16-1-6-4-9-9-9-1 2-4 3-8 3-3 0-6 2-7 6z",
  long: "M20 28c0-10 5-15 12-15s12 5 12 15c-3-5-7-8-12-8s-9 3-12 8z",
  bob: "M20 28c0-10 5-15 12-15s12 5 12 15c-4-4-6-7-6-7-4 3-10 4-18 7z",
  afro: "M20 28c1-8 6-12 12-12s11 4 12 12c-3-3-7-5-12-5s-9 2-12 5z",
  ponytail: "M20 28c0-10 5-15 12-15s12 5 12 15c-3-5-7-7-12-7s-9 2-12 7z",
  bun: "M20 28c0-10 5-15 12-15s12 5 12 15c-3-5-7-7-12-7s-9 2-12 7z",
  receding: "M20 31c-1-7 1-11 4-13l1 10zM44 31c1-7-1-11-4-13l-1 10z",
};
const BEARD = {
  full: "M20 31c0 10 5 16 12 16s12-6 12-16c-2 4-4 6-6 6-2-2-4-2-6-2s-4 0-6 2c-2 0-4-2-6-6z",
  stubble: "M20 31c0 10 5 16 12 16s12-6 12-16c-2 4-4 6-6 6-2-2-4-2-6-2s-4 0-6 2c-2 0-4-2-6-6z",
  moustache: "M27 35.2q5-2.6 10 0q-5 1.8-10 0z",
};

function shade(hex, amount) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => Math.max(0, Math.min(255, Math.round(v * (1 + amount))));
  return "#" + [f(n >> 16), f((n >> 8) & 255), f(n & 255)].map((v) => v.toString(16).padStart(2, "0")).join("");
}

function person(t) {
  const skinShade = shade(t.skin, -0.14);
  const back = HAIR_BACK[t.style] ? `<path d="${HAIR_BACK[t.style]}" fill="${t.hair}"/>` : "";
  const beard = t.beard ? `<path d="${BEARD[t.beard]}" fill="${t.beard === "moustache" ? shade(t.hair, -0.3) : t.hair}"${t.beard === "stubble" ? ' opacity=".35"' : ""}/>` : "";
  const glasses = t.glasses
    ? `<g fill="rgb(255 255 255 / .12)" stroke="${INK}" stroke-width="1.2"><rect x="22.5" y="26.8" width="8.5" height="6.4" rx="2.2"/><rect x="33" y="26.8" width="8.5" height="6.4" rx="2.2"/></g><path d="M31 29.6h2" stroke="${INK}" stroke-width="1.2"/>`
    : "";
  const earrings = t.earrings ? `<circle cx="20" cy="35.5" r="1.3" fill="#e3b341"/><circle cx="44" cy="35.5" r="1.3" fill="#e3b341"/>` : "";
  return `<rect width="64" height="64" fill="${t.bg}"/>${back}
    <path d="M7 64c0-10 11-16 25-16s25 6 25 16z" fill="${t.shirt}"/>
    <path d="M26 48.5c2 3 10 3 12 0" fill="none" stroke="${shade(t.shirt, -0.25)}" stroke-width="1.4"/>
    <rect x="27" y="39" width="10" height="10" rx="3" fill="${skinShade}"/>
    <circle cx="20" cy="31" r="3" fill="${skinShade}"/><circle cx="44" cy="31" r="3" fill="${skinShade}"/>
    <ellipse cx="32" cy="29.5" rx="12" ry="14" fill="${t.skin}"/>${beard}
    <path d="${HAIR_FRONT[t.style] ?? HAIR_FRONT.short}" fill="${t.hair}"/>
    <path d="M24.8 25.6h5M34.2 25.6h5" stroke="${shade(t.hair, -0.25)}" stroke-width="1.5" stroke-linecap="round"/>
    <circle cx="27.4" cy="30" r="1.4" fill="${INK}"/><circle cx="36.6" cy="30" r="1.4" fill="${INK}"/>
    <path d="M32 31.5v2.6" stroke="${skinShade}" stroke-width="1.3" stroke-linecap="round"/>
    <path d="M28.6 37.2q3.4 2.4 6.8 0" fill="none" stroke="#7a3b2e" stroke-width="1.4" stroke-linecap="round"/>${glasses}${earrings}`;
}

const STOCKFISH = `<rect width="64" height="64" fill="#103b44"/>
  <path d="M12 32c7-10 18-14 28-10l9-7v34l-9-7c-10 4-21 0-28-10z" fill="#7fd1c7"/>
  <path d="M30 24c2 5 2 11 0 16" fill="none" stroke="#103b44" stroke-width="1.6" stroke-linecap="round"/>
  <circle cx="20" cy="30" r="2.4" fill="#103b44"/>`;

const RIVAL = `<rect width="64" height="64" fill="#1a2433"/>
  <path d="M7 64c0-10 11-16 25-16s25 6 25 16z" fill="#0d131b"/>
  <path d="M17 34c0-13 7-21 15-21s15 8 15 21c0 8-6 13-15 13s-15-5-15-13z" fill="#0d131b"/>
  <path d="M19 27h26v7H19z" fill="#4c9ee8"/>
  <circle cx="27" cy="30.5" r="1.8" fill="#e6edf3"/><circle cx="37" cy="30.5" r="1.8" fill="#e6edf3"/>`;

const BGS = ["#21405e", "#26402f", "#4a2a33", "#33294a", "#1f3d3b", "#4a3322"];
const SKINS = ["#f1c7a5", "#e0ac8a", "#c68a62", "#a8714f", "#8d5a3b", "#f5d6c6"];
const HAIRS = ["#1c1410", "#3b2219", "#8a3b22", "#d9b26b", "#9a9a9a"];
const STYLES = ["short", "side", "long", "bob", "bun", "ponytail"];
const SHIRTS = ["#4c9ee8", "#5a8f5a", "#c0504d", "#8e6bbf", "#3f8f8a", "#e07b39"];

function fromId(id) {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const pick = (list, k) => list[(h >>> k) % list.length];
  return { bg: pick(BGS, 0), skin: pick(SKINS, 3), hair: pick(HAIRS, 6), style: pick(STYLES, 9), shirt: pick(SHIRTS, 12) };
}

/** The bot's portrait as an SVG string (fills its container). */
export function botFace(id, label = "") {
  const art = id === "fish" ? STOCKFISH : id === "rival" ? RIVAL : person(FACES[id] ?? fromId(id));
  return `<svg viewBox="0 0 64 64" role="img" aria-label="${label}" preserveAspectRatio="xMidYMid slice">${art}</svg>`;
}
