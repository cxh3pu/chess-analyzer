// Play a friend online: create a game, send the link, play with clocks and chat.
// The connection is browser to browser (see net.js). The host's browser is the
// referee for set-up and rematches; both browsers check every move.

import { Chess } from "../vendor/chess.js";
import { Peer, netSupported, rand } from "./net.js";

const HOST = "host";
const guestId = () => "g" + rand(8);
import { saveGame, updateProgress, getProgress } from "./library.js";
import { load, save } from "./store.js";
import { play, playMove } from "./sound.js";
import { $, colorName, uciToMove, moveToUci, checkSquare, resolveMove, isPromoOpen, toast, escapeHtml, ask } from "./util.js";

const CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => CODE_CHARS[b % CODE_CHARS.length]).join("");
const cleanCode = (s) => String(s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
const SESSION = "chess-analyzer:online-session"; // survives a reload of this tab only

export function createOnline(ctx) {
  const { board } = ctx;
  let active = false;

  // ------------------------------------------------------------ state
  let phase = "lobby"; // lobby | waiting | joining | playing | over
  let role = null; // "host" | "guest"
  let code = null;
  let peer = null;
  let conn = null;
  let secret = null; // guest: proves a reconnect is the same person; host: the guest's
  let myColor = "w";
  let tc = "5+3";
  let hostPick = "random";
  let moves = []; // uci
  let chess = new Chess();
  let oppName = "Friend";
  let result = null; // { result: "1-0", text }
  let clock = null; // { w, b, inc, running, last }
  let clockTimer = null;
  let drawFromThem = false;
  let drawSent = false;
  let rematch = { me: false, them: false };
  let retryTimer = null;
  let chat = [];
  let saved = false;
  let gameNo = 0;

  const myName = () => load("onlineName", "") || "Player";
  function keepName() {
    const typed = $("#ol-name").value.trim().slice(0, 24);
    if (typed) save("onlineName", typed);
  }
  const oppColor = () => (myColor === "w" ? "b" : "w");
  const connected = () => !!conn?.open;
  const myTurn = () => phase === "playing" && chess.turn() === myColor;

  // ------------------------------------------------------------ persistence (reload-safe)
  function persist() {
    if (phase !== "playing" && phase !== "over" && phase !== "waiting") return sessionStorage.removeItem(SESSION);
    sessionStorage.setItem(SESSION, JSON.stringify({ phase, role, code, secret, myColor, tc, moves, oppName, result, clock: clock && { ...clock, running: null }, chat: chat.slice(-30), saved, gameNo, lastGameId }));
  }
  function restore() {
    try {
      const s = JSON.parse(sessionStorage.getItem(SESSION) ?? "null");
      if (!s) return false;
      ({ phase, role, code, secret, myColor, tc, oppName, result, chat, saved, gameNo, lastGameId } = s);
      clock = s.clock;
      rebuild(s.moves);
      return true;
    } catch {
      return false;
    }
  }

  // ------------------------------------------------------------ game
  function rebuild(list) {
    chess = new Chess();
    moves = [];
    for (const u of list) {
      try {
        chess.move(uciToMove(u));
        moves.push(u);
      } catch {
        break;
      }
    }
  }

  function startGame({ color, timeControl, list = [], clocks = null, opp }) {
    myColor = color;
    tc = timeControl;
    if (opp) oppName = opp;
    rebuild(list);
    result = null;
    drawFromThem = drawSent = false;
    rematch = { me: false, them: false };
    saved = false;
    if (tc && tc !== "none") {
      const [min, inc] = tc.split("+").map(Number);
      clock = clocks ? { ...clocks } : { w: min * 60000, b: min * 60000, inc: inc * 1000 };
      clock.running = null;
    } else clock = null;
    phase = "playing";
    checkEnd();
    resumeClock();
    board.setOrientation(myColor);
    show();
    persist();
  }

  function applyMove(uci, { mine, left } = {}) {
    let mv;
    try {
      mv = chess.move(uciToMove(uci));
    } catch {
      return null;
    }
    moves.push(uci);
    const mover = mv.color;
    drawSent = false;
    drawFromThem = false;
    if (clock) {
      tick();
      if (mine) clock[mover] += moves.length > 2 ? clock.inc : 0;
      else if (typeof left === "number") clock[mover] = left;
      resumeClock();
    }
    playMove(mv, chess.inCheck());
    checkEnd();
    return mv;
  }

  function checkEnd() {
    if (result) return;
    const c = chess;
    let r = null;
    if (c.isCheckmate()) {
      const w = c.turn() === "w" ? "b" : "w";
      r = { result: w === "w" ? "1-0" : "0-1", text: `Checkmate. ${w === myColor ? "You win" : `${oppName} wins`}.` };
    } else if (c.isStalemate()) r = { result: "1/2-1/2", text: "Draw by stalemate" };
    else if (c.isInsufficientMaterial()) r = { result: "1/2-1/2", text: "Draw: not enough pieces to checkmate" };
    else if (c.isThreefoldRepetition()) r = { result: "1/2-1/2", text: "Draw by repetition" };
    else if (c.isDrawByFiftyMoves()) r = { result: "1/2-1/2", text: "Draw by the 50-move rule" };
    if (r) finish(r);
  }

  const winnerName = (color) => (color === myColor ? "you" : oppName);

  function finish(r, { tell = null } = {}) {
    if (result) return;
    result = r;
    phase = "over";
    stopClock();
    if (tell) conn?.send(tell);
    const score = r.result === "1/2-1/2" ? 0.5 : (r.result === "1-0") === (myColor === "w") ? 1 : 0;
    play(score === 1 ? "great" : score === 0 ? "bad" : "end");
    record(score);
    show();
    persist();
  }

  function record(score) {
    if (saved || moves.length < 2) return;
    saved = true;
    const c = new Chess();
    for (const u of moves) c.move(uciToMove(u));
    const date = new Date().toISOString().slice(0, 10).replaceAll("-", ".");
    const white = myColor === "w" ? myName() : oppName;
    const black = myColor === "b" ? myName() : oppName;
    for (const [k, v] of Object.entries({ Event: "Online game", Site: "Atlas Chess Analyzer", Date: date, White: white, Black: black, Result: result.result }))
      c.setHeader(k, v);
    if (tc !== "none") c.setHeader("TimeControl", tc);
    lastGameId = saveGame({ date, white, black, result: result.result, you: myColor, online: true, moves: moves.length, opening: "", pgn: c.pgn() });
    updateProgress((p) => {
      p.online ??= { games: 0, w: 0, d: 0, l: 0 };
      p.online.games++;
      p.online[score === 1 ? "w" : score === 0 ? "l" : "d"]++;
    });
  }
  let lastGameId = null;

  // ------------------------------------------------------------ clocks
  function resumeClock() {
    stopClock();
    if (!clock || phase !== "playing" || moves.length < 1) return renderClocks();
    clock.running = chess.turn();
    clock.last = performance.now();
    clockTimer = setInterval(tick, 100);
    renderClocks();
  }
  function stopClock() {
    clearInterval(clockTimer);
    clockTimer = null;
    if (clock) {
      tick();
      clock.running = null;
    }
    renderClocks();
  }
  function tick() {
    if (!clock?.running) return;
    const now = performance.now();
    clock[clock.running] -= now - clock.last;
    clock.last = now;
    const who = clock.running;
    if (who === myColor && clock[who] <= 0) {
      clock[who] = 0;
      clock.running = null;
      return finish({ result: myColor === "w" ? "0-1" : "1-0", text: `You ran out of time. ${oppName} wins.` }, { tell: { t: "flag" } });
    }
    // their clock: they announce it themselves; if they vanished, claim after a grace period
    if (who !== myColor && clock[who] < -4000) {
      clock[who] = 0;
      clock.running = null;
      return finish({ result: myColor === "w" ? "1-0" : "0-1", text: `${oppName} ran out of time. You win.` }, { tell: { t: "flagged" } });
    }
    renderClocks();
  }
  function renderClocks() {
    const top = $("#clock-top");
    const bottom = $("#clock-bottom");
    const show = active && !!clock && (phase === "playing" || phase === "over");
    top.hidden = bottom.hidden = !show;
    if (!show) return;
    const fmt = (ms) => {
      ms = Math.max(0, ms);
      const s = Math.ceil(ms / 1000);
      return ms < 10000 ? (ms / 1000).toFixed(1) : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
    };
    const low = board.orientation; // the clock nearest each side of the board
    for (const [el, c] of [[top, low === "w" ? "b" : "w"], [bottom, low]]) {
      el.textContent = `${c === myColor ? "You" : oppName} · ${fmt(clock[c])}`;
      el.classList.toggle("running", clock.running === c);
      el.classList.toggle("low", clock[c] < 20000);
    }
  }

  // ------------------------------------------------------------ connection
  function attach(c) {
    if (conn && conn !== c) conn.close();
    conn = c;
    c.onmessage = onMessage;
    c.onclose = () => {
      if (conn !== c) return;
      conn = null;
      if (phase === "playing") {
        toast(`Lost the connection to ${oppName}. ${role === "guest" ? "Reconnecting…" : "Waiting for them to come back…"}`, 3500);
        if (role === "guest") scheduleRetry();
      }
      show();
    };
    show();
  }

  function onMessage(m) {
    switch (m.t) {
      case "hello": {
        // host only
        if (role !== "host") return;
        if (phase === "playing" || phase === "over") {
          if (m.secret !== secret) return conn.send({ t: "full" });
          // the same friend came back: merge moves if they're ahead
          if (Array.isArray(m.moves) && m.moves.length > moves.length && moves.every((u, i) => m.moves[i] === u)) {
            for (const u of m.moves.slice(moves.length)) applyMove(u, {});
          }
          if (typeof m.name === "string") oppName = m.name.slice(0, 24) || oppName;
          return sendSetup();
        }
        secret = m.secret;
        oppName = (typeof m.name === "string" && m.name.slice(0, 24)) || "Friend";
        const hostColor = hostPick === "random" ? (Math.random() < 0.5 ? "w" : "b") : hostPick;
        gameNo = 1;
        startGame({ color: hostColor, timeControl: tc, opp: oppName });
        sendSetup();
        play("end");
        toast(`${oppName} joined. You play ${colorName(myColor)}.`);
        return;
      }
      case "setup": {
        // guest only: the host decides colours, clock and (after a reconnect) the moves so far
        if (role !== "guest") return;
        const fresh = m.gameNo !== gameNo;
        gameNo = m.gameNo;
        if (fresh || phase !== "playing" && phase !== "over") {
          if (fresh && m.gameNo > 1) chat.push({ from: "sys", text: "Rematch: colours swapped" });
          startGame({ color: m.color, timeControl: m.tc, list: m.moves ?? [], clocks: m.clocks, opp: m.name });
          if (fresh && !m.moves?.length) {
            play("end");
            toast(`Game started. You play ${colorName(myColor)}.`);
          }
        } else {
          // reconnect: catch up on moves we missed
          if (m.moves?.length > moves.length) for (const u of m.moves.slice(moves.length)) applyMove(u, {});
          if (m.clocks && clock) Object.assign(clock, { w: m.clocks.w, b: m.clocks.b });
          if (m.result && !result) finish(m.result);
          resumeClock();
        }
        show();
        persist();
        return;
      }
      case "full":
        stopRetry();
        phase = "lobby";
        show();
        return status("That game already has two players.", true);
      case "move": {
        if (phase !== "playing" || m.n !== moves.length || chess.turn() === myColor) return;
        const mv = applyMove(m.uci, { left: m.left });
        if (!mv) return;
        if (!active) toast(`${oppName} played ${mv.san}. Your move (Online).`, 3000);
        show(mv);
        persist();
        return;
      }
      case "resign":
        return finish({ result: myColor === "w" ? "1-0" : "0-1", text: `${oppName} resigned. You win.` });
      case "flag":
        return finish({ result: myColor === "w" ? "1-0" : "0-1", text: `${oppName} ran out of time. You win.` });
      case "flagged":
        return finish({ result: myColor === "w" ? "0-1" : "1-0", text: `You ran out of time. ${oppName} wins.` });
      case "draw":
        if (phase !== "playing") return;
        if (m.a === "offer") {
          drawFromThem = true;
          play("good");
          if (!active) toast(`${oppName} offers a draw`, 3000);
        } else if (m.a === "accept" && drawSent) finish({ result: "1/2-1/2", text: "Draw agreed" });
        else if (m.a === "decline") {
          drawSent = false;
          toast(`${oppName} declined the draw`);
        }
        return show();
      case "rematch":
        rematch.them = true;
        if (role === "host" && rematch.me) newRematch();
        else show();
        return;
      case "chat":
        if (typeof m.text !== "string") return;
        chat.push({ from: "them", text: m.text.slice(0, 200) });
        if (!active) toast(`${oppName}: ${m.text.slice(0, 60)}`, 3000);
        play("good");
        renderChat();
        persist();
        return;
    }
  }

  function sendSetup() {
    conn?.send({
      t: "setup", gameNo, color: oppColor(), tc, moves, name: myName(),
      clocks: clock && { w: clock.w, b: clock.b, inc: clock.inc }, result,
    });
  }

  function newRematch() {
    gameNo++;
    chat.push({ from: "sys", text: "Rematch: colours swapped" });
    startGame({ color: oppColor(), timeControl: tc });
    sendSetup();
    play("end");
  }

  // host: wait on the signalling server for the friend
  async function host() {
    keepName();
    hostPick = $("#ol-color").value;
    tc = $("#ol-tc").value;
    role = "host";
    secret = null;
    chat = [];
    gameNo = 0;
    status("Opening a game…");
    code = newCode();
    try {
      await openPeer(HOST);
      phase = "waiting";
      show();
      persist();
    } catch (e) {
      status(netError(e), true);
    }
  }

  async function openPeer(id) {
    peer?.destroy();
    peer = new Peer(code, id);
    peer.onconnection = (c) => {
      if (role !== "host") return c.close();
      // nothing is trusted until they say hello: mid-game only the same friend (same secret) gets back in
      c.onmessage = (m) => {
        if (m?.t !== "hello") return;
        if ((phase === "playing" || phase === "over") && m.secret !== secret) {
          c.send({ t: "full" });
          return setTimeout(() => c.close(), 500);
        }
        attach(c);
        onMessage(m);
      };
    };
    peer.onstate = () => show();
    await peer.start();
  }

  // guest: connect to the host's code
  async function join(raw) {
    const c = cleanCode(raw);
    if (c.length < 4) return status("Type the game code your friend sent you.", true);
    keepName();
    role = "guest";
    code = c;
    secret = rand(12);
    chat = [];
    gameNo = 0;
    phase = "joining";
    show();
    try {
      await openPeer(guestId());
      try {
        await tryConnect();
      } catch {
        await tryConnect(); // the host may have been reconnecting
      }
    } catch (e) {
      phase = "lobby";
      show();
      status(e.message === "timeout" ? "Couldn't reach that game. Check the code and that your friend still has it open. On mobile data you need a relay: see Settings → Online play." : netError(e), true);
    }
  }

  async function tryConnect() {
    const c = await peer.connect(HOST);
    attach(c);
    stopRetry();
    c.send({ t: "hello", name: myName(), secret, moves });
  }

  function scheduleRetry() {
    stopRetry();
    let tries = 0;
    const go = async () => {
      if (role !== "guest" || connected() || phase !== "playing") return;
      tries++;
      try {
        if (!peer?.online) await openPeer(guestId());
        await tryConnect();
        toast(`Reconnected to ${oppName}`);
      } catch {
        if (tries < 40) retryTimer = setTimeout(go, 3000);
        else show();
      }
    };
    retryTimer = setTimeout(go, 1500);
  }
  function stopRetry() {
    clearTimeout(retryTimer);
    retryTimer = null;
  }

  function netError(e) {
    if (!navigator.onLine) return "You're offline. Online games need an internet connection.";
    if (e.message === "unreachable" || e.message === "closed") return "Couldn't reach the connection server. Check your internet and try again.";
    return `Couldn't connect (${e.message}).`;
  }

  function leave() {
    stopRetry();
    stopClock();
    conn?.close();
    conn = null;
    peer?.destroy();
    peer = null;
    phase = "lobby";
    role = null;
    code = null;
    moves = [];
    chess = new Chess();
    result = null;
    clock = null;
    chat = [];
    sessionStorage.removeItem(SESSION);
    show();
  }

  // ------------------------------------------------------------ UI
  const status = (text, bad = false) => {
    const el = $("#ol-msg");
    el.textContent = text;
    el.classList.toggle("bad", bad);
    el.hidden = !text;
  };

  const inviteLink = () => `${location.origin}${location.pathname}?join=${code}#online`;

  function show(lastMv = null) {
    if (!active) return;
    for (const el of document.querySelectorAll("[data-ol]")) el.hidden = !el.dataset.ol.split(" ").includes(phase);
    if (phase === "lobby" || phase === "joining") {
      $("#ol-name").value = load("onlineName", "");
    }
    if (phase === "waiting") {
      $("#ol-code").textContent = code;
      $("#ol-link").value = inviteLink();
      $("#ol-share").hidden = !navigator.share;
      $("#ol-wait-state").textContent = peer?.online ? "Waiting for your friend to open the link…" : "Reconnecting to the server…";
    }
    if (phase === "playing" || phase === "over") renderGame(lastMv);
    renderClocks();
    if (phase !== "lobby") status("");
  }

  function renderGame(lastMv) {
    const last = lastMv ?? (moves.length ? uciToMove(moves.at(-1)) : null);
    board.setPosition(chess.fen(), { lastMove: last && { from: last.from, to: last.to }, check: checkSquare(chess), animate: !!lastMv });
    $("#ol-vs").innerHTML = `<b>${escapeHtml(myName())}</b> <span class="muted">(${colorName(myColor)})</span> vs <b>${escapeHtml(oppName)}</b> <span class="muted">(${colorName(oppColor())})</span>`;
    const link = connected() ? `<span class="dot on"></span>Connected` : `<span class="dot"></span>${role === "guest" && retryTimer ? "Reconnecting…" : "Not connected"}`;
    $("#ol-conn").innerHTML = link;
    const st = $("#ol-status");
    if (result) st.textContent = result.text;
    else if (!connected()) st.textContent = role === "host" ? `Waiting for ${oppName} to reconnect (they can reopen the link)…` : "Connection lost. Reconnecting…";
    else st.textContent = myTurn() ? "Your move" : `${oppName} is thinking…`;
    st.classList.toggle("your-turn", !result && myTurn());
    $("#ol-draw-offer").hidden = !(drawFromThem && phase === "playing");
    $("#ol-play-actions").hidden = phase !== "playing";
    $("#ol-over-actions").hidden = phase !== "over";
    $("#ol-leave").hidden = phase !== "playing";
    $("#ol-draw-name").textContent = oppName;
    $("#ol-draw").disabled = drawSent || phase !== "playing" || !connected();
    $("#ol-draw").textContent = drawSent ? "Draw offered…" : "Offer draw";
    $("#ol-resign").disabled = phase !== "playing";
    $("#ol-rematch").textContent = rematch.me ? "Waiting for them…" : rematch.them ? `${oppName} wants a rematch. Accept` : "Rematch";
    $("#ol-rematch").disabled = rematch.me || !connected();
    renderMoves();
    renderChat();
  }

  function renderMoves() {
    const c = new Chess();
    let html = "";
    moves.forEach((u, i) => {
      const san = c.move(uciToMove(u)).san;
      if (i % 2 === 0) html += `<span class="num">${i / 2 + 1}.</span>`;
      html += `<span class="mv${i === moves.length - 1 ? " current" : ""}">${san}</span> `;
    });
    const el = $("#ol-moves");
    el.innerHTML = html || `<span class="muted small">No moves yet. White starts${myColor === "w" ? " (you)" : ""}.</span>`;
    el.scrollTop = el.scrollHeight;
  }

  function renderChat() {
    const el = $("#ol-chat-log");
    if (!el) return;
    el.innerHTML = chat.map((m) => (m.from === "sys" ? `<div class="sys">${escapeHtml(m.text)}</div>` : `<div class="${m.from}"><b>${m.from === "me" ? "You" : escapeHtml(oppName)}:</b> ${escapeHtml(m.text)}</div>`)).join("") || `<div class="muted small">No messages yet</div>`;
    el.scrollTop = el.scrollHeight;
  }

  function sendChat(text) {
    text = text.trim().slice(0, 200);
    if (!text || !connected()) return;
    conn.send({ t: "chat", text });
    chat.push({ from: "me", text });
    renderChat();
    persist();
  }

  // ------------------------------------------------------------ events
  $("#ol-create").onclick = host;
  $("#ol-join-form").addEventListener("submit", (e) => {
    e.preventDefault();
    join($("#ol-join-code").value);
  });
  $("#ol-copy").onclick = async () => {
    try {
      await navigator.clipboard.writeText(inviteLink());
      toast("Link copied. Send it to your friend.");
    } catch {
      $("#ol-link").select();
      toast("Select the link and copy it");
    }
  };
  $("#ol-share").onclick = () => navigator.share?.({ title: "Play chess with me", text: `Play chess with me. Game code: ${code}`, url: inviteLink() }).catch(() => {});
  $("#ol-cancel").onclick = leave;
  $("#ol-resign").onclick = async () => {
    if (phase !== "playing" || !(await ask({ title: "Resign this game?", text: `${oppName} wins.`, ok: "Resign", cancel: "Keep playing", danger: true })) || phase !== "playing") return;
    finish({ result: myColor === "w" ? "0-1" : "1-0", text: `You resigned. ${oppName} wins.` }, { tell: { t: "resign" } });
  };
  $("#ol-draw").onclick = () => {
    if (!connected() || phase !== "playing") return;
    drawSent = true;
    conn.send({ t: "draw", a: "offer" });
    renderGame();
  };
  $("#ol-draw-yes").onclick = () => {
    conn?.send({ t: "draw", a: "accept" });
    drawSent = true; // so our own finish below is accepted
    finish({ result: "1/2-1/2", text: "Draw agreed" });
  };
  $("#ol-draw-no").onclick = () => {
    drawFromThem = false;
    conn?.send({ t: "draw", a: "decline" });
    renderGame();
  };
  $("#ol-rematch").onclick = () => {
    rematch.me = true;
    conn?.send({ t: "rematch" });
    if (role === "host" && rematch.them) newRematch();
    else renderGame();
  };
  $("#ol-analyse").onclick = () => lastGameId && ctx.switchMode("analysis", { gameId: lastGameId });
  $("#ol-leave2").onclick = () => leave();
  $("#ol-leave").onclick = async () => {
    if (phase === "playing" && !(await ask({ title: "Leave this game?", text: `Leaving resigns it, so ${oppName} wins.`, ok: "Leave and resign", cancel: "Keep playing", danger: true }))) return;
    if (phase === "playing") finish({ result: myColor === "w" ? "0-1" : "1-0", text: "You left the game" }, { tell: { t: "resign" } });
    leave();
  };
  $("#ol-chat-form").addEventListener("submit", (e) => {
    e.preventDefault();
    sendChat($("#ol-chat-in").value);
    $("#ol-chat-in").value = "";
  });
  $("#ol-quick").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (b) sendChat(b.textContent);
  });

  // ------------------------------------------------------------ mode hooks
  function dests(sq) {
    if (!myTurn() || !connected() || isPromoOpen()) return [];
    return chess.moves({ square: sq, verbose: true }).map((m) => m.to);
  }

  async function onMove(from, to) {
    if (!myTurn() || !connected()) return board.render();
    const move = await resolveMove(chess.fen(), from, to);
    if (!move || !myTurn()) return renderGame();
    const uci = moveToUci(move);
    const n = moves.length;
    const mv = applyMove(uci, { mine: true });
    if (!mv) return renderGame();
    conn?.send({ t: "move", uci, n, left: clock ? Math.round(clock[myColor]) : undefined });
    renderGame(mv);
    persist();
  }

  return {
    dests,
    onMove,
    onFlip: () => renderClocks(),
    enter(args = {}) {
      active = true;
      if (!netSupported) {
        show();
        return status("This browser can't play online (no WebRTC). Try a recent Chrome, Edge, Firefox or Safari.", true);
      }
      // came back after a reload in the middle of a game
      if (!peer && phase === "lobby" && restore()) {
        if (role === "host") openPeer(HOST).catch(() => setTimeout(() => openPeer(HOST).catch(() => {}), 4000));
        else if (phase === "playing") openPeer(guestId()).then(tryConnect).catch(scheduleRetry);
        resumeClock();
      }
      if (args.join && phase === "lobby") {
        $("#ol-join-code").value = args.join;
        $("#ol-name").value = load("onlineName", "");
        join(args.join);
      } else if (args.join && cleanCode(args.join) !== code) toast("Finish or leave this game before joining another.");
      board.setOrientation(myColor);
      if (phase !== "playing" && phase !== "over") board.setPosition(new Chess().fen());
      show();
    },
    exit() {
      active = false;
      $("#clock-top").hidden = $("#clock-bottom").hidden = true;
    },
    inGame: () => phase === "playing",
  };
}
