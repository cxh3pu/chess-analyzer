// Move sounds made on the fly with the Web Audio API (no sound files).

let ctx = null;
export const sound = { enabled: true };

function tone(freq, start, dur, { type = "sine", gain = 0.18, slide = 0 } = {}) {
  ctx ??= new AudioContext();
  const t = ctx.currentTime + start;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slide) osc.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + dur);
}

const SOUNDS = {
  move: () => tone(520, 0, 0.07, { type: "triangle", gain: 0.25, slide: 0.6 }),
  capture: () => {
    tone(300, 0, 0.1, { type: "square", gain: 0.12, slide: 0.5 });
    tone(180, 0.02, 0.12, { type: "triangle", gain: 0.2, slide: 0.6 });
  },
  check: () => {
    tone(880, 0, 0.09, { type: "triangle", gain: 0.18 });
    tone(660, 0.1, 0.12, { type: "triangle", gain: 0.18 });
  },
  good: () => {
    tone(660, 0, 0.1, { gain: 0.15 });
    tone(880, 0.09, 0.1, { gain: 0.15 });
    tone(1320, 0.18, 0.18, { gain: 0.13 });
  },
  bad: () => tone(200, 0, 0.25, { type: "sawtooth", gain: 0.08, slide: 0.7 }),
  brilliant: () => [784, 988, 1175, 1568, 1976].forEach((f, i) => tone(f, i * 0.06, 0.22, { gain: 0.12 })),
  great: () => {
    tone(740, 0, 0.12, { gain: 0.14 });
    tone(1110, 0.1, 0.2, { gain: 0.13 });
  },
  blunder: () => {
    tone(330, 0, 0.18, { type: "sawtooth", gain: 0.07, slide: 0.8 });
    tone(220, 0.16, 0.35, { type: "sawtooth", gain: 0.08, slide: 0.6 });
  },
  end: () => {
    tone(523, 0, 0.15, { gain: 0.15 });
    tone(659, 0.15, 0.15, { gain: 0.15 });
    tone(784, 0.3, 0.3, { gain: 0.15 });
  },
};

export function play(name) {
  if (!sound.enabled) return;
  try {
    SOUNDS[name]?.();
  } catch {
    /* audio not available */
  }
}

/** Picks the right sound for a chess.js move object. */
export function playMove(move, givesCheck) {
  if (!move) return;
  play(givesCheck ? "check" : move.captured ? "capture" : "move");
}
