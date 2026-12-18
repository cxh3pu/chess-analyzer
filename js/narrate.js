// Papi's voice for live replays: the device's own speech, nothing sent anywhere.

import { canSpeak } from "./voice.js";

let voice = null;
function pickVoice() {
  if (voice || !canSpeak) return voice;
  const all = speechSynthesis.getVoices();
  voice = all.find((v) => v.lang === "en-GB") ?? all.find((v) => v.lang === "en-ZA") ?? all.find((v) => v.lang?.startsWith("en")) ?? null;
  return voice;
}

/** Says `text` and resolves when done (or after a reading pause when there's no speech, or `quiet`). */
export function narrate(text, { quiet = false } = {}) {
  const plain = String(text).replace(/\s+/g, " ").trim();
  if (!plain) return Promise.resolve();
  const reading = Math.min(12000, 900 + plain.length * 55);
  if (!canSpeak || quiet) return new Promise((r) => setTimeout(r, reading));
  return new Promise((resolve) => {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(plain);
    const v = pickVoice();
    if (v) u.voice = v;
    u.rate = 1;
    const done = () => {
      clearTimeout(guard);
      resolve();
    };
    // some browsers never fire onend: don't hang
    const guard = setTimeout(done, reading * 2 + 4000);
    u.onend = done;
    u.onerror = done;
    speechSynthesis.speak(u);
  });
}

export function hush() {
  if (canSpeak) speechSynthesis.cancel();
}

/** Papi's card HTML as plain words to say (without the question buttons). */
export function cardWords(html) {
  const d = document.createElement("div");
  d.innerHTML = html;
  d.querySelectorAll(".papi-ask, .papi-name, .papi-face").forEach((x) => x.remove());
  return d.textContent.replace(/Stockfish:[^.]*\./g, "").replace(/\s+/g, " ").trim();
}
