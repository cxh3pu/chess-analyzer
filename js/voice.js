// Moves by voice (and by typing) for blindfold play, and reading moves aloud.
//
// Speech recognition uses the browser's built-in service. In Chrome and Edge
// the audio is sent to Google / Microsoft to be turned into text; Safari uses
// Apple's. Only what you say while the mic is on is sent, and only to turn it
// into text. Firefox has no speech recognition: typing a move still works.

const PIECE_WORDS = {
  knight: "N", night: "N", nite: "N", knights: "N", horse: "N",
  bishop: "B", bishops: "B",
  rook: "R", rock: "R", rook_: "R", roque: "R", rooks: "R", brook: "R",
  queen: "Q", queens: "Q",
  king: "K", kings: "K",
  pawn: "P", pawns: "P", porn: "P", pond: "P", palm: "P", pan: "P",
};
const FILE_WORDS = {
  alpha: "a", ay: "a", eh: "a",
  bravo: "b", be: "b", bee: "b",
  charlie: "c", see: "c", sea: "c", cee: "c",
  delta: "d", dee: "d",
  echo: "e",
  foxtrot: "f", ef: "f", eff: "f",
  golf: "g", gee: "g", jee: "g",
  hotel: "h", aitch: "h", age: "h",
};
const RANK_WORDS = {
  one: "1", won: "1", first: "1",
  two: "2", second: "2",
  three: "3", tree: "3", third: "3",
  four: "4", fourth: "4",
  five: "5", fifth: "5",
  six: "6", sicks: "6", sixth: "6",
  seven: "7", seventh: "7",
  eight: "8", ate: "8", eighth: "8",
};
const PROMO = { queen: "q", rook: "r", bishop: "b", knight: "n", night: "n" };
const NAME = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };

/**
 * Turns one heard (or typed) phrase into tokens:
 * { t: "piece", v: "n" } { t: "file", v: "e" } { t: "rank", v: "4" } { t: "castle", v: "k"|"q" } { t: "promo", v: "q" }
 */
function tokens(text) {
  const raw = text.trim();
  const out = [];
  // castling first: "castle short", "castles kingside", "O-O-O", "long castle"
  const low = raw.toLowerCase();
  if (/\b(o-o-o|0-0-0|ooo)\b/i.test(raw) || (/castl/.test(low) && /(long|queen)/.test(low))) return [{ t: "castle", v: "q" }];
  if (/\b(o-o|0-0|oo)\b/i.test(raw) || /castl/.test(low)) return [{ t: "castle", v: "k" }];

  const words = raw.replace(/[.,!?;:+#()]/g, " ").split(/[\s\-]+/).filter(Boolean);
  let promoNext = false;
  for (const word of words) {
    const w = word.toLowerCase();
    if (/^(promote|promotes|promoting|promotion|equals|=)$/.test(w)) {
      promoNext = true;
      continue;
    }
    if (promoNext && PROMO[w]) {
      out.push({ t: "promo", v: PROMO[w] });
      promoNext = false;
      continue;
    }
    // "to" / "for" are numbers only straight after a file ("e for" = e4); otherwise filler ("knight to f3")
    if (/^(to|too|for|fore)$/.test(w)) {
      if (out.at(-1)?.t === "file") out.push({ t: "rank", v: w.startsWith("f") ? "4" : "2" });
      continue;
    }
    if (PIECE_WORDS[w]) {
      out.push({ t: "piece", v: PIECE_WORDS[w].toLowerCase() });
      continue;
    }
    if (FILE_WORDS[w]) {
      out.push({ t: "file", v: FILE_WORDS[w] });
      continue;
    }
    if (RANK_WORDS[w]) {
      out.push({ t: "rank", v: RANK_WORDS[w] });
      continue;
    }
    if (/^(takes|take|captures|capture|x|by|on|from|moves|move|goes|then|square|and|the|pawn's)$/.test(w)) continue;
    // compact forms: "e4", "Nf3", "exd5", "b1c3", "e8=Q"
    if (/^[a-hkqrnpx1-8=]+$/i.test(word)) {
      const chars = [...word];
      for (const [i, ch] of chars.entries()) {
        const next = chars[i + 1];
        if (/[1-8]/.test(ch)) out.push({ t: "rank", v: ch });
        else if (ch === "=") promoNext = true;
        else if (/x/i.test(ch)) continue;
        else if (promoNext && /[qrbn]/i.test(ch)) {
          out.push({ t: "promo", v: ch.toLowerCase() });
          promoNext = false;
        } else if (/[KQRNP]/.test(ch) || /[kqrnp]/.test(ch)) out.push({ t: "piece", v: ch.toLowerCase() });
        // "B" is a bishop; "b" is the b-file unless another file follows (bf3 = bishop f3)
        else if (ch === "B" || (ch === "b" && next && /[a-h]/.test(next) && i === 0 && chars.length >= 3)) out.push({ t: "piece", v: "b" });
        else if (/[a-h]/i.test(ch)) out.push({ t: "file", v: ch.toLowerCase() });
      }
      continue;
    }
    if (w === "a") out.push({ t: "file", v: "a" }); // "a four"
  }
  return out;
}

/**
 * Picks the one legal move that matches what was said.
 * cands: [{ from, to, type, promo }] — every move you could make now.
 * Returns { move } | { ambiguous: cands[] } | { none: true }.
 */
export function matchMove(text, cands) {
  const tk = tokens(text);
  if (!tk.length) return { none: true };
  if (tk[0].t === "castle") {
    const m = cands.filter((c) => c.type === "k" && Math.abs(c.from.charCodeAt(0) - c.to.charCodeAt(0)) === 2 && (tk[0].v === "k") === (c.to[0] === "g"));
    return m.length === 1 ? { move: m[0] } : { none: true };
  }
  // squares = file followed by rank
  const squares = [];
  const loose = []; // files / ranks not part of a square (disambiguation, e.g. "knight b d2", "e takes d5")
  for (let i = 0; i < tk.length; i++) {
    if (tk[i].t === "file" && tk[i + 1]?.t === "rank") {
      squares.push({ sq: tk[i].v + tk[i + 1].v, at: i });
      i++;
    } else if (tk[i].t === "file" || tk[i].t === "rank") loose.push({ ...tk[i], at: i });
  }
  if (!squares.length) return { none: true };
  const firstPieceIdx = tk.findIndex((t) => t.t === "piece");
  // a piece word after the target ("e8 queen") is a promotion
  const lastSq = squares.at(-1);
  const promoTok = tk.find((t) => t.t === "promo") ?? (firstPieceIdx > lastSq.at ? { v: tk[firstPieceIdx].v } : null);
  const movingPiece = firstPieceIdx !== -1 && firstPieceIdx < lastSq.at ? tk[firstPieceIdx].v : null;

  let list = cands;
  if (squares.length >= 2) {
    const from = squares.at(-2).sq;
    list = list.filter((c) => c.from === from && c.to === lastSq.sq);
  } else {
    list = list.filter((c) => c.to === lastSq.sq);
    if (movingPiece) list = list.filter((c) => c.type === movingPiece);
    for (const l of loose.filter((l) => l.at < lastSq.at)) list = list.filter((c) => (l.t === "file" ? c.from[0] === l.v : c.from[1] === l.v));
    if (!movingPiece && list.length > 1 && list.some((c) => c.type === "p")) list = list.filter((c) => c.type === "p");
  }
  // promotions come as one candidate per square pair; the piece is chosen separately
  const uniq = [...new Map(list.map((c) => [c.from + c.to, c])).values()];
  if (uniq.length === 1) return { move: { ...uniq[0], promotion: uniq[0].promo ? promoTok?.v ?? "q" : undefined } };
  if (uniq.length > 1) return { ambiguous: uniq };
  return { none: true };
}

/** Tries each alternative the recogniser heard, best first. */
export function matchAny(alternatives, cands) {
  let firstAmbiguous = null;
  for (const text of alternatives) {
    const r = matchMove(text, cands);
    if (r.move) return { ...r, heard: text };
    if (r.ambiguous && !firstAmbiguous) firstAmbiguous = { ...r, heard: text };
  }
  return firstAmbiguous ?? { none: true, heard: alternatives[0] ?? "" };
}

/** "knight from b1 or d2" — for asking which one. */
export const describe = (c) => `${NAME[c.type]} on ${c.from}`;

// ------------------------------------------------------------------ listening

const Recognition = globalThis.SpeechRecognition ?? globalThis.webkitSpeechRecognition;
export const canListen = !!Recognition;

/**
 * Keeps listening until stop() is called. onHeard(alternatives[]) gets each phrase.
 * onState("listening" | "off" | "error:<reason>").
 */
export function createListener({ onHeard, onState, isBusy = () => false }) {
  let rec = null;
  let wanted = false;

  function start() {
    if (!Recognition) return onState("error:unsupported");
    wanted = true;
    if (rec) return;
    rec = new Recognition();
    rec.lang = "en-US";
    rec.interimResults = false;
    rec.maxAlternatives = 5;
    rec.continuous = false;
    rec.onresult = (e) => {
      if (isBusy()) return; // ignore our own voice reading a move out
      const r = e.results[e.results.length - 1];
      onHeard([...r].map((a) => a.transcript));
    };
    rec.onerror = (e) => {
      if (e.error === "no-speech" || e.error === "aborted") return;
      wanted = false;
      onState(`error:${e.error}`);
    };
    rec.onend = () => {
      rec = null;
      if (wanted) setTimeout(() => wanted && start(), 150);
      else onState("off");
    };
    try {
      rec.start();
      onState("listening");
    } catch {
      rec = null;
    }
  }

  function stop() {
    wanted = false;
    rec?.abort();
    rec = null;
    onState("off");
  }

  return { start, stop, get on() { return wanted; } };
}

// ------------------------------------------------------------------ speaking

export const canSpeak = "speechSynthesis" in globalThis;
let speakingUntil = 0;
export const isSpeaking = () => (canSpeak && speechSynthesis.speaking) || performance.now() < speakingUntil;

/** Reads a move aloud: "Knight takes e5, check". info from Board.setPosition. */
export function speakMove({ type, to, capture, castle, promo, check, mate }) {
  if (!canSpeak) return;
  const sq = `${to[0].toUpperCase()} ${to[1]}`;
  let text = castle ? (castle === "k" ? "Castles kingside" : "Castles queenside") : `${NAME[type]} ${capture ? "takes " : ""}${sq}`;
  if (promo) text += `, promotes to ${NAME[promo]}`;
  if (mate) text += ", checkmate";
  else if (check) text += ", check";
  const u = new SpeechSynthesisUtterance(text.charAt(0).toUpperCase() + text.slice(1));
  u.rate = 1.05;
  u.lang = "en-US";
  u.onend = () => (speakingUntil = performance.now() + 400);
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
}
