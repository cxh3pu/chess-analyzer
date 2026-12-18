// Opening courses: learn a line move by move with the reason for each move,
// then play your side of it from memory. Lines come back on a schedule.

import { Chess } from "../vendor/chess.js";
import { openVideo } from "./video.js";

// course traps that share a clip with Learn's opening traps (videos/<id>.mp4)
const TRAP_CLIP = { "Elephant": "trap-elephant", "Noah's Ark": "trap-noahs-ark", "smothered mate": "trap-caro-smother", "Legal's mate": "trap-legal" };
import { COURSES, GROUPS } from "./courses-data.js";
import { getProgress, updateProgress, listGames } from "./library.js";
import { play, playMove } from "./sound.js";
import { $, colorName, checkSquare, resolveMove, isPromoOpen, legalDests, escapeHtml, toast } from "./util.js";

const DAY = 86400000;
const AGAIN = [1, 3, 7, 14, 30]; // days until a line comes back, by clean runs

/** Each line as plies: { san, why, fen (before), from, to }. Bare moves borrow their reason. */
function buildCourse(c) {
  const texts = new Map();
  const build = (l) => {
    const chess = new Chess();
    const plies = l.moves.map((m) => {
      const [san, why] = Array.isArray(m) ? m : [m, null];
      const fen = chess.fen();
      const mv = chess.move(san);
      const key = `${fen}|${mv.san}`;
      if (why) texts.set(key, why);
      return { san: mv.san, why: why ?? texts.get(key) ?? "", fen, from: mv.from, to: mv.to, color: mv.color, captured: mv.captured };
    });
    return { ...l, plies, end: chess.fen() };
  };
  return { ...c, built: c.lines.map(build), builtTraps: c.traps.map(build) };
}

const BUILT = new Map();
const course = (id) => {
  if (!BUILT.has(id)) BUILT.set(id, buildCourse(COURSES.find((c) => c.id === id)));
  return BUILT.get(id);
};

function lineRec(id, i) {
  return getProgress().openings.courses?.[id]?.[i] ?? null;
}

/** "new", "learned", "practised", "mastered", plus whether it's due again. */
function lineState(id, i) {
  const r = lineRec(id, i);
  if (!r) return { state: "new", due: false };
  const state = r.clean >= 3 ? "mastered" : r.clean >= 1 ? "practised" : "learned";
  const due = r.clean >= 1 && r.next && r.next <= Date.now();
  return { state, due, r };
}

const STATE_LABEL = { new: "Not started", learned: "Learned", practised: "Practised", mastered: "Mastered" };

/** Lines due for practice today, across all courses. */
export function dueLines() {
  const out = [];
  for (const c of COURSES) c.lines.forEach((l, i) => lineState(c.id, i).due && out.push({ course: c, i, line: l }));
  return out;
}

export function courseProgress(id) {
  const c = COURSES.find((x) => x.id === id);
  const states = c.lines.map((_, i) => lineState(id, i).state);
  return { total: c.lines.length, started: states.filter((s) => s !== "new").length, practised: states.filter((s) => s === "practised" || s === "mastered").length };
}

// ------------------------------------------------------------------ my repertoire
// One course per slot: what you play as White, and your answer to each first move as Black.
// Slots are the course groups (white, e4, d4, flank).

export function getRepertoire() {
  return getProgress().openings.repertoire ?? {};
}

function setRepertoire(slot, id) {
  updateProgress((p) => {
    p.openings.repertoire ??= {};
    if (id) p.openings.repertoire[slot] = id;
    else delete p.openings.repertoire[slot];
  });
}

const inRepertoire = (id) => Object.values(getRepertoire()).includes(id);

/** Your repertoire course for a game: as White, or as Black against White's first move. */
export function repertoireCourse(you, firstSan) {
  const rep = getRepertoire();
  const slot = you === "w" ? "white" : firstSan === "e4" ? "e4" : firstSan === "d4" ? "d4" : "flank";
  const c = COURSES.find((x) => x.id === rep[slot]);
  return c ?? null;
}

/** Every position in a course's lines → the moves the course plays there (traps left out). */
function bookOf(id) {
  const c = course(id);
  const map = new Map();
  for (const l of c.built)
    for (const p of l.plies) {
      const key = p.fen.split(" ").slice(0, 4).join(" ");
      if (!map.has(key)) map.set(key, new Set());
      map.get(key).add(p.san);
    }
  return map;
}

/**
 * Where a game left your repertoire. moves: the game's moves in SAN from the start.
 * Returns null without a repertoire course for it, else { course, ply, label, by: "you" | "them" | null,
 * played, expected }; by is null when the game followed the course to the end of its line.
 */
export function leftRepertoire(moves, you) {
  if (!moves.length) return null;
  const c = repertoireCourse(you, moves[0]);
  if (!c) return null;
  const book = bookOf(c.id);
  const chess = new Chess();
  const label = (i) => `${Math.floor(i / 2) + 1}${i % 2 ? "…" : "."}`;
  for (const [i, san] of moves.entries()) {
    const there = book.get(chess.fen().split(" ").slice(0, 4).join(" "));
    if (!there) return { course: c, ply: i, label: label(i - 1), by: null };
    if (!there.has(san)) return { course: c, ply: i, label: label(i), by: (i % 2 ? "b" : "w") === you ? "you" : "them", played: san, expected: [...there] };
    chess.move(san);
  }
  return { course: c, ply: moves.length, label: label(moves.length - 1), by: null };
}

/** What your saved games say about your openings: by family and colour. */
function gameGuidance() {
  const games = listGames().filter((g) => g.you && g.opening);
  const fam = new Map();
  const firstVsBlack = new Map();
  for (const g of games) {
    const family = g.opening.split(":")[0].trim();
    const key = `${g.you}|${family}`;
    const s = fam.get(key) ?? { family, side: g.you, n: 0, pts: 0, name: g.opening };
    s.n++;
    const r = g.result;
    s.pts += r === "1/2-1/2" ? 0.5 : (r === "1-0") === (g.you === "w") && r !== "*" ? 1 : 0;
    fam.set(key, s);
    if (g.you === "b") {
      const m = /(?:^|\s)1\.\s*([^\s.]+)/.exec(g.pgn.replace(/\{[^}]*\}/g, ""));
      if (m) firstVsBlack.set(m[1], (firstVsBlack.get(m[1]) ?? 0) + 1);
    }
  }
  const rows = [...fam.values()].filter((s) => s.n >= 2).sort((a, b) => b.n - a.n).slice(0, 5);
  const blackGames = [...firstVsBlack.values()].reduce((a, b) => a + b, 0);
  const topFirst = [...firstVsBlack.entries()].sort((a, b) => b[1] - a[1])[0];
  return { games: games.length, rows, blackGames, topFirst };
}

export function createCourses(ctx, { root, onLines }) {
  const { board } = ctx;
  let view = { name: "list" }; // list | course | lesson
  let lesson = null; // { c, line, i, kind: learn|practise|trap, step, chess, slips, wrong, busy }
  let active = false;

  const el = () => $(root);

  // ------------------------------------------------------------ list
  function renderList() {
    document.body.classList.remove("in-lesson");
    const g = gameGuidance();
    const due = dueLines();
    const match = (name, side) => COURSES.find((c) => c.side === side && c.match.some((m) => name.includes(m)));
    const yourRows = g.rows
      .map((r) => {
        const c = match(r.name, r.side) ?? match(r.family, r.side);
        const score = Math.round((r.pts / r.n) * 100);
        const act = c
          ? `<button class="btn small" data-course="${c.id}">Open the course</button>`
          : `<button class="btn small" data-lines="${escapeHtml(r.family)}" data-side="${r.side}">Practise its lines</button>`;
        return `<div class="guide-row"><div><b>${escapeHtml(r.family)}</b><span class="muted small">as ${colorName(r.side)} · ${r.n} games · scored ${score}%</span></div>${act}</div>`;
      })
      .join("");
    const facing = g.topFirst && g.blackGames >= 3
      ? `<p class="small">As Black you mostly face <b>1.${escapeHtml(g.topFirst[0])}</b> (${g.topFirst[1]} of ${g.blackGames} games). ${g.topFirst[0] === "e4" ? "Start with the Caro-Kann." : g.topFirst[0] === "d4" ? "Start with the Queen's Gambit Declined." : "Start with the course against 1.c4, 1.Nf3 and 1.g3."}</p>`
      : "";
    const rep = getRepertoire();
    const repRows = GROUPS.map((gr) => {
      const opts = COURSES.filter((c) => c.group === gr.id)
        .map((c) => `<option value="${c.id}"${rep[gr.id] === c.id ? " selected" : ""}>${escapeHtml(c.name)}</option>`)
        .join("");
      const c = COURSES.find((x) => x.id === rep[gr.id]);
      let next = "";
      if (c) {
        const states = c.lines.map((_, i) => lineState(c.id, i));
        const dueAt = states.findIndex((s) => s.due);
        const newAt = states.findIndex((s) => s.state === "new");
        const learnt = states.findIndex((s) => s.state === "learned");
        next = dueAt >= 0 ? `<button class="btn small primary" data-practise="${c.id}:${dueAt}">Practise: ${escapeHtml(c.lines[dueAt].name)}</button>`
          : learnt >= 0 ? `<button class="btn small" data-practise="${c.id}:${learnt}">Practise: ${escapeHtml(c.lines[learnt].name)}</button>`
          : newAt >= 0 ? `<button class="btn small" data-learnc="${c.id}:${newAt}">Learn next: ${escapeHtml(c.lines[newAt].name)}</button>`
          : `<span class="muted small">Every line practised. They come back when they're due.</span>`;
      }
      return `<div class="rep-row"><label class="stack">${gr.name}<select data-rep="${gr.id}"><option value="">Not chosen</option>${opts}</select></label><div class="rep-next">${next}</div></div>`;
    }).join("");
    const repBox = `<article class="card"><div class="card-head"><h3>My repertoire</h3></div>
      <p class="muted small">Pick one opening as White and one answer to each first move as Black. Their lines come first in your practice, and each game review says where you left them.</p>
      <div class="rep-list">${repRows}</div></article>`;
    due.sort((a, b) => inRepertoire(b.course.id) - inRepertoire(a.course.id));
    const guide = g.rows.length
      ? `<p class="muted small">From your ${g.games} saved games. A low score in an opening you play often is the best place to start.</p>${facing}<div class="guide-list">${yourRows}</div>`
      : `<p class="small">New to openings? Learn one opening for each colour, not ten. A good start: the <b>Italian Game</b> as White, the <b>Caro-Kann</b> against 1.e4 and the <b>Queen's Gambit Declined</b> against 1.d4.</p>
         <p class="muted small">Import your games (Stats → My games) and this box will point at the openings that cost you the most.</p>`;
    const dueBox = due.length
      ? `<article class="card"><div class="card-head"><h3>Due today</h3><span class="muted small">${due.length} line${due.length === 1 ? "" : "s"}</span></div>
          <div class="guide-list">${due.map((d) => `<div class="guide-row"><div><b>${escapeHtml(d.line.name)}</b><span class="muted small">${escapeHtml(d.course.name)}${inRepertoire(d.course.id) ? " · in your repertoire" : ""}</span></div><button class="btn small primary" data-practise="${d.course.id}:${d.i}">Practise</button></div>`).join("")}</div></article>`
      : "";
    const groups = GROUPS.map(
      (gr) => `<h4 class="group-title">${gr.name}</h4><div class="course-grid">${COURSES.filter((c) => c.group === gr.id)
        .map((c) => {
          const p = courseProgress(c.id);
          return `<button class="course-card" data-course="${c.id}">
            <span class="course-top"><b>${escapeHtml(c.name)}</b><span class="chip">${inRepertoire(c.id) ? "In your repertoire" : c.level}</span></span>
            <span class="muted small">${escapeHtml(c.tagline)}</span>
            <span class="course-meter"><i style="width:${(p.practised / p.total) * 100}%"></i></span>
            <span class="muted small">${p.practised} of ${p.total} lines practised</span>
          </button>`;
        })
        .join("")}</div>`,
    ).join("");
    el().innerHTML = `
      <article class="card"><div class="card-head"><h3>Where to start</h3></div>${guide}</article>
      ${repBox}
      ${dueBox}
      <article class="card">
        <div class="card-head"><h3>Courses</h3><span class="muted small">${COURSES.length} openings, each move explained</span></div>
        ${groups}
      </article>`;
  }

  // ------------------------------------------------------------ course page
  function renderCourse(id) {
    document.body.classList.remove("in-lesson");
    const c = course(id);
    const rows = c.built
      .map((l, i) => {
        const s = lineState(id, i);
        return `<div class="line-row">
          <div class="line-info"><b>${escapeHtml(l.name)}</b><span class="muted small">${escapeHtml(l.idea)}</span>
            <span class="line-state st-${s.state}">${STATE_LABEL[s.state]}${s.r?.clean ? ` · ${s.r.clean} clean` : ""}${s.due ? " · due today" : ""}</span></div>
          <div class="line-acts"><button class="btn small" data-watch="${i}" title="GM Papi plays through this line">Watch</button><button class="btn small${s.state === "new" ? " primary" : ""}" data-learn="${i}">Learn</button><button class="btn small${s.state !== "new" ? " primary" : ""}" data-practise="${id}:${i}">Practise</button></div>
        </div>`;
      })
      .join("");
    const traps = c.builtTraps
      .map((t, i) => `<div class="line-row"><div class="line-info"><b>${escapeHtml(t.name)}</b></div><div class="line-acts"><button class="btn small" data-watchtrap="${i}" title="GM Papi plays through this trap">Video</button><button class="btn small" data-trap="${i}">Step through</button></div></div>`)
      .join("");
    el().innerHTML = `
      <button class="link-back" data-act="list">← All courses</button>
      <article class="card">
        <div class="card-head"><h3>${escapeHtml(c.name)}</h3><span class="chip">${c.level} · you play ${colorName(c.side)}</span></div>
        <p class="small">${escapeHtml(c.tagline)}</p>
        <p class="muted small">${escapeHtml(c.suits)}</p>
        <div class="row">${getRepertoire()[c.group] === c.id
          ? `<span class="chip">In your repertoire</span><button class="btn small" data-repset="${c.group}:">Remove it</button>`
          : `<button class="btn small primary" data-repset="${c.group}:${c.id}">Add to my repertoire</button>`}</div>
      </article>
      <article class="card lesson-video"><div class="card-head"><h3><span class="title-chip gm">GM</span> Papi's video lesson</h3><span class="muted small">About 3 minutes</span></div>
        <video controls preload="none" playsinline poster="videos/${c.id}.jpg" src="videos/${c.id}.mp4"></video>
        <p class="muted small">Papi plays through the main line and says why each move is played. Then learn it below.</p></article>
      <article class="card"><div class="card-head"><h3>The ideas</h3></div><ul class="ideas">${c.ideas.map((x) => `<li>${escapeHtml(x)}</li>`).join("")}</ul>
        <div class="card-head"><h3>Avoid</h3></div><ul class="ideas avoid">${c.avoid.map((x) => `<li>${escapeHtml(x)}</li>`).join("")}</ul></article>
      <article class="card"><div class="card-head"><h3>Lines</h3><span class="muted small">Learn each one, then practise it from memory</span></div>${rows}</article>
      ${traps ? `<article class="card"><div class="card-head"><h3>Traps</h3></div>${traps}</article>` : ""}`;
    board.setOrientation(c.side);
    board.setArrows([]);
    board.setMarks({});
    board.setPosition(new Chess().fen());
  }

  // ------------------------------------------------------------ lessons
  function startLesson(id, i, kind) {
    const c = course(id);
    const line = kind === "trap" ? c.builtTraps[i] : c.built[i];
    lesson = { c, line, i, kind, step: 0, chess: new Chess(), slips: 0, wrong: 0, busy: false, msg: "" };
    view = { name: "lesson" };
    board.setOrientation(c.side);
    board.setMarks({});
    if (kind !== "practise") lesson.msg = `<p class="muted">Press <b>Next</b> or play the arrow's move on the board. Each move comes with the reason for it.</p>`;
    else lesson.msg = `<p>Play ${colorName(c.side)}'s moves from memory. The other side's moves are played for you.</p>`;
    showPosition();
    renderLesson();
    if (kind === "practise") autoPlay();
  }

  const ply = () => lesson.line.plies[lesson.step];
  const prev = () => lesson.line.plies[lesson.step - 1];

  function showPosition(animate = false) {
    const last = prev();
    board.setPosition(lesson.chess.fen(), { lastMove: last ? { from: last.from, to: last.to } : null, check: checkSquare(lesson.chess), animate });
    const next = ply();
    board.setArrows(lesson.kind !== "practise" && next ? [{ from: next.from, to: next.to }] : []);
  }

  function moveNum(p) {
    const [, t, , , , full] = p.fen.split(" ");
    return `${full}${t === "w" ? "." : "…"}`;
  }

  function explain(p) {
    const who = p.color === lesson.c.side ? "You" : colorName(p.color);
    return `<p class="why"><b>${moveNum(p)} ${p.san}</b> <span class="muted small">${who}</span><br>${escapeHtml(p.why)}</p>`;
  }

  function renderLesson() {
    document.body.classList.add("in-lesson");
    const { c, line, kind, step } = lesson;
    const total = line.plies.length;
    const done = step >= total;
    const label = { learn: "Learn", practise: "Practise", trap: "Trap" }[kind];
    const moves = line.plies
      .map((p, i) => {
        const hide = kind === "practise" && i >= step && p.color === c.side;
        const num = p.color === "w" ? `<span class="num">${p.fen.split(" ")[5]}.</span>` : "";
        return `${num}<span class="${i < step ? "done" : i === step ? "now" : "later"}">${hide ? "?" : i < step || kind !== "practise" ? p.san : "…"}</span>`;
      })
      .join(" ");
    const btns = [];
    if (kind !== "practise") {
      btns.push(`<button class="btn small" data-l="back" ${step ? "" : "disabled"}>◀ Back</button>`);
      btns.push(done ? "" : `<button class="btn small primary" data-l="next">Next ▶</button>`);
    } else if (!done) {
      btns.push(`<button class="btn small" data-l="hint">Hint</button>`);
      btns.push(`<button class="btn small" data-l="restart">Restart</button>`);
    }
    if (done) {
      if (kind === "learn") btns.push(`<button class="btn small primary" data-practise="${c.id}:${lesson.i}">Practise it now</button>`);
      if (kind === "practise") {
        btns.push(`<button class="btn small" data-l="restart">Again</button>`);
        const nextLine = lesson.i + 1 < c.built.length ? lesson.i + 1 : null;
        if (nextLine != null) btns.push(`<button class="btn small primary" data-learn="${nextLine}">Next line</button>`);
        btns.push(`<button class="btn small" data-l="playon">Play on vs computer</button>`);
      }
      btns.push(`<button class="btn small" data-l="board">Analyse</button>`);
    }
    el().innerHTML = `
      <button class="link-back" data-act="course">← ${escapeHtml(c.name)}</button>
      <article class="card lesson">
        <div class="card-head"><h3>${label}: ${escapeHtml(line.name)}</h3><span class="muted small">${Math.min(step, total)} / ${total}</span></div>
        <div class="lesson-msg" aria-live="polite">${lesson.msg}</div>
        <div class="row">${btns.filter(Boolean).join("")}</div>
        <div class="op-line">${moves}</div>
      </article>
      ${kind === "learn" && line.idea ? `<p class="muted small">The idea: ${escapeHtml(line.idea)}</p>` : ""}`;
  }

  function stepForward() {
    const p = ply();
    if (!p) return;
    lesson.chess.move(p.san);
    lesson.step++;
    playMove(p, lesson.chess.inCheck());
    lesson.msg = explain(p);
    if (lesson.step >= lesson.line.plies.length) lesson.msg += endText();
    showPosition(true);
    renderLesson();
  }

  function stepBack() {
    if (!lesson.step) return;
    lesson.chess.undo();
    lesson.step--;
    lesson.msg = prev() ? explain(prev()) : `<p class="muted">The starting position.</p>`;
    showPosition();
    renderLesson();
  }

  function endText() {
    const { kind, line } = lesson;
    if (kind === "trap") return `<p class="drill-point">${escapeHtml(line.note ?? "")}</p>`;
    if (kind === "learn") return `<p class="drill-point">End of the line. ${escapeHtml(line.idea)}</p>`;
    return "";
  }

  /** Practise: the other side's moves play themselves. */
  function autoPlay() {
    const p = ply();
    if (!p) return finishPractice();
    if (p.color === lesson.c.side) return;
    lesson.busy = true;
    const at = lesson;
    setTimeout(() => {
      if (!active || lesson !== at) return;
      lesson.chess.move(p.san);
      lesson.step++;
      lesson.busy = false;
      playMove(p, lesson.chess.inCheck());
      lesson.msg = explain(p) + (ply() ? `<p class="muted small">Your move.</p>` : "");
      showPosition(true);
      renderLesson();
      autoPlay();
    }, 450);
  }

  function finishPractice() {
    const { c, i, slips } = lesson;
    let rec;
    updateProgress((pr) => {
      const all = (pr.openings.courses ??= {});
      const byLine = (all[c.id] ??= {});
      const r = (byLine[i] ??= { learned: true, done: 0, clean: 0 });
      r.done++;
      if (!slips) r.clean++;
      else r.clean = Math.max(0, r.clean - 1);
      r.last = Date.now();
      r.next = Date.now() + AGAIN[Math.min(AGAIN.length - 1, Math.max(0, r.clean - 1))] * DAY;
      rec = r;
    });
    play(slips ? "end" : "good");
    const days = Math.round((rec.next - Date.now()) / DAY);
    lesson.msg += slips
      ? `<p class="drill-point">Line done with ${slips} slip${slips === 1 ? "" : "s"}. It comes back tomorrow. Practise it again until it's clean.</p>`
      : `<p><span class="tag-best">Clean run.</span> ${rec.clean >= 3 ? "Mastered. " : ""}It comes back in ${days} day${days === 1 ? "" : "s"}.</p>`;
    renderLesson();
  }

  async function onMove(from, to) {
    if (!lesson || lesson.busy) return board.render();
    const p = ply();
    if (!p) return board.render();
    const move = await resolveMove(lesson.chess.fen(), from, to);
    if (!move) return board.render();
    const trial = new Chess(lesson.chess.fen());
    const m = trial.move(move);
    if (m.san === p.san) {
      board.setMarks({});
      lesson.wrong = 0;
      if (lesson.kind !== "practise") return stepForward();
      lesson.chess.move(p.san);
      lesson.step++;
      playMove(m, lesson.chess.inCheck());
      lesson.msg = explain(p);
      showPosition(true);
      renderLesson();
      return autoPlay();
    }
    play("bad");
    board.shake();
    showPosition();
    if (lesson.kind !== "practise") {
      lesson.msg = `<p>In this line ${colorName(p.color)} plays <b>${p.san}</b> here. Follow the arrow or press Next.</p>`;
      return renderLesson();
    }
    lesson.slips++;
    lesson.wrong++;
    const clue = lesson.wrong === 1 ? `<p class="muted small">Think about it: ${escapeHtml(p.why)}</p>` : "";
    if (lesson.wrong >= 2) board.setMarks({ [p.from]: "hint" });
    lesson.msg = `<p><span class="tag-mistake">${m.san} isn't the move in this line.</span> Try again${lesson.wrong >= 2 ? ". The piece to move is highlighted." : "."}</p>${clue}`;
    renderLesson();
  }

  // ------------------------------------------------------------ events
  function render() {
    if (view.name === "course") return renderCourse(view.id);
    if (view.name === "lesson" && lesson) return renderLesson();
    view = { name: "list" };
    board.setArrows([]);
    board.setMarks({});
    board.setPosition(new Chess().fen());
    renderList();
  }

  function openCourse(id) {
    lesson = null;
    view = { name: "course", id };
    renderCourse(id);
    scrollTo({ top: 0, behavior: "smooth" });
  }

  $(root).addEventListener("click", (e) => {
    const t = e.target.closest("button");
    if (!t) return;
    if (t.dataset.course) return openCourse(t.dataset.course);
    if (t.dataset.repset != null) {
      const [slot, cid] = t.dataset.repset.split(":");
      const was = COURSES.find((x) => x.id === getRepertoire()[slot]);
      setRepertoire(slot, cid);
      if (cid && was && was.id !== cid) toast(`${course(cid).name} replaces ${was.name} in your repertoire.`);
      return openCourse(view.id);
    }
    if (t.dataset.learnc) {
      const [cid, i] = t.dataset.learnc.split(":");
      return startLesson(cid, Number(i), "learn");
    }
    if (t.dataset.lines) return onLines(t.dataset.lines, t.dataset.side);
    if (t.dataset.practise) {
      const [id, i] = t.dataset.practise.split(":");
      return startLesson(id, Number(i), "practise");
    }
    const id = lesson?.c.id ?? view.id;
    if (t.dataset.learn) return startLesson(id, Number(t.dataset.learn), "learn");
    if (t.dataset.watch) {
      const i = Number(t.dataset.watch);
      const c = course(id);
      return openVideo(i ? `${id}-${i + 1}` : id, `${c.name}: ${c.lines[i].name}`, { label: "Learn this line", practise: () => startLesson(id, i, "learn") });
    }
    if (t.dataset.trap) return startLesson(id, Number(t.dataset.trap), "trap");
    if (t.dataset.watchtrap) {
      const i = Number(t.dataset.watchtrap);
      const trap = course(id).traps[i];
      const own = Object.entries(TRAP_CLIP).find(([k]) => trap.name.includes(k))?.[1];
      return openVideo(own ?? `${id}-trap-${i + 1}`, trap.name, { label: "Step through it", practise: () => startLesson(id, i, "trap") });
    }
    if (t.dataset.act === "list") {
      lesson = null;
      view = { name: "list" };
      board.setArrows([]);
      board.setMarks({});
      board.setPosition(new Chess().fen());
      return renderList();
    }
    if (t.dataset.act === "course") return openCourse(id);
    const l = t.dataset.l;
    if (!l || !lesson) return;
    if (l === "next") return stepForward();
    if (l === "back") return stepBack();
    if (l === "restart") return startLesson(id, lesson.i, lesson.kind);
    if (l === "hint") {
      const p = ply();
      if (!p || p.color !== lesson.c.side) return;
      lesson.slips++;
      board.setMarks({ [p.from]: "hint" });
      lesson.msg = `<p class="muted small">Move the highlighted piece. ${escapeHtml(p.why)}</p>`;
      return renderLesson();
    }
    if (l === "playon") return ctx.switchMode("analysis", { fen: lesson.chess.fen(), play: true, color: lesson.c.side });
    if (l === "board") return ctx.switchMode("analysis", { pgn: lesson.chess.pgn(), orientation: lesson.c.side });
  });

  $(root).addEventListener("change", (e) => {
    const s = e.target.closest("[data-rep]");
    if (!s) return;
    setRepertoire(s.dataset.rep, s.value);
    renderList();
  });

  return {
    open: openCourse,
    render,
    dests(sq) {
      if (!lesson || lesson.busy || isPromoOpen() || lesson.step >= lesson.line.plies.length) return [];
      const p = ply();
      if (lesson.kind === "practise" && p.color !== lesson.c.side) return [];
      return legalDests(lesson.chess.fen(), sq);
    },
    onMove,
    enter() {
      active = true;
      if (view.name === "lesson" && lesson) {
        board.setOrientation(lesson.c.side);
        showPosition();
        renderLesson();
        if (lesson.kind === "practise") autoPlay();
      } else render();
    },
    exit() {
      active = false;
      document.body.classList.remove("in-lesson");
      if (lesson) lesson.busy = false;
      board.setArrows([]);
      board.setMarks({});
    },
  };
}

export { COURSES };
