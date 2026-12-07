// A direct browser-to-browser connection for online games (WebRTC data channel).
//
// To find each other, the two browsers pass a few set-up messages through free
// public MQTT brokers (HiveMQ, EMQX, Eclipse Mosquitto — all three at once, so
// one being down doesn't matter). Those messages are encrypted with a key made
// from the game code, so the broker can't read them. After set-up, moves and
// chat go straight from one browser to the other.
// A Google STUN server tells each browser its public address. On networks that
// block direct connections (most mobile data), a relay (TURN) server passes the
// game along — still end-to-end encrypted (DTLS), so the relay can't read it.

const BROKERS = ["wss://broker.hivemq.com:8884/mqtt", "wss://broker.emqx.io:8084/mqtt", "wss://test.mosquitto.org:8081/mqtt"];
const STUN = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }];

// ------------------------------------------------------------------ relay (TURN)
// The app asks an address for short-lived relay credentials (see turn-worker/).
// Accepts Cloudflare's { iceServers: [...] | {...} } and Metered's plain array.
let relaySource = () => "";
let relayCache = null; // { url, servers, until }
export const setRelaySource = (fn) => (relaySource = fn);

async function relayServers() {
  const url = (relaySource() ?? "").trim();
  if (!url) return [];
  if (relayCache?.url === url && relayCache.until > Date.now()) return relayCache.servers;
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`relay address answered ${res.status}`);
  const data = await res.json();
  let list = Array.isArray(data) ? data : data.iceServers;
  if (list && !Array.isArray(list)) list = [list];
  const servers = (list ?? []).filter((s) => s?.urls);
  if (!servers.length) throw new Error("relay address returned no servers");
  relayCache = { url, servers, until: Date.now() + 50 * 60000 };
  return servers;
}

/** STUN plus relay servers when one is set up. Never fails: no relay just means direct only. */
async function iceServers() {
  try {
    return [...STUN, ...(await relayServers())];
  } catch (e) {
    console.warn("No relay:", e.message);
    return STUN;
  }
}

/** Checks the relay really hands out relay addresses. { ok, via } or { ok: false, reason }. */
export async function testRelay() {
  if (!(relaySource() ?? "").trim()) return { ok: false, reason: "none" };
  let servers;
  try {
    relayCache = null;
    servers = await relayServers();
  } catch (e) {
    return { ok: false, reason: `Couldn't get relay credentials: ${e.message}` };
  }
  const pc = new RTCPeerConnection({ iceServers: servers, iceTransportPolicy: "relay" });
  pc.createDataChannel("t");
  const found = new Promise((resolve) => {
    pc.onicecandidate = (e) => e.candidate?.type === "relay" && resolve(e.candidate.protocol);
    setTimeout(() => resolve(null), 7000);
  });
  await pc.setLocalDescription(await pc.createOffer());
  const via = await found;
  pc.close();
  return via ? { ok: true, via: via.toUpperCase() } : { ok: false, reason: "The relay didn't answer. Check the address, or the relay's dashboard." };
}
const APP = "chess-analyzer";
const ALPHA = "abcdefghijkmnpqrstuvwxyz23456789";
export const rand = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => ALPHA[b % 32]).join("");
export const netSupported = typeof RTCPeerConnection !== "undefined" && typeof WebSocket !== "undefined" && !!crypto?.subtle;

const enc = new TextEncoder();
const dec = new TextDecoder();

// ------------------------------------------------------------------ a tiny MQTT 3.1.1 client (QoS 0 only)

const mqStr = (s) => {
  const b = enc.encode(s);
  return [b.length >> 8, b.length & 255, ...b];
};
const mqLen = (n) => {
  const out = [];
  do {
    let d = n % 128;
    n = Math.floor(n / 128);
    if (n) d |= 128;
    out.push(d);
  } while (n);
  return out;
};
const mqPacket = (head, body) => {
  const out = new Uint8Array(1 + mqLen(body.length).length + body.length);
  const l = mqLen(body.length);
  out[0] = head;
  out.set(l, 1);
  out.set(body, 1 + l.length);
  return out;
};

class Broker {
  constructor(url, topic, onPayload, onState) {
    Object.assign(this, { url, topic, onPayload, onState });
    this.ws = null;
    this.ready = false;
    this.closed = false;
    this.buf = new Uint8Array(0);
  }

  /** Connects and subscribes. Resolves when subscribed; rejects on failure. */
  open() {
    return new Promise((resolve, reject) => {
      let ws;
      try {
        ws = new WebSocket(this.url, "mqtt");
      } catch (e) {
        return reject(e);
      }
      this.ws = ws;
      ws.binaryType = "arraybuffer";
      const timer = setTimeout(() => {
        reject(new Error("timeout"));
        ws.close();
      }, 10000);
      ws.onopen = () => ws.send(mqPacket(0x10, [...mqStr("MQTT"), 4, 0x02, 0, 60, ...mqStr("ca" + rand(14))]));
      ws.onerror = () => reject(new Error("unreachable"));
      ws.onclose = () => {
        clearTimeout(timer);
        clearInterval(this.ping);
        const was = this.ready;
        this.ready = false;
        reject(new Error("closed"));
        if (was) this.onState();
        if (!this.closed && this.ws === ws && was) setTimeout(() => !this.closed && this.open().catch(() => {}), 3000);
      };
      ws.onmessage = (e) => {
        const add = new Uint8Array(e.data);
        const all = new Uint8Array(this.buf.length + add.length);
        all.set(this.buf);
        all.set(add, this.buf.length);
        this.buf = all;
        for (;;) {
          // one whole packet at a time
          let len = 0, mul = 1, i = 1;
          for (; i < this.buf.length; i++) {
            len += (this.buf[i] & 127) * mul;
            mul *= 128;
            if (!(this.buf[i] & 128)) break;
          }
          if (i >= this.buf.length || this.buf.length < i + 1 + len) break;
          const type = this.buf[0] >> 4;
          const body = this.buf.subarray(i + 1, i + 1 + len);
          this.buf = this.buf.slice(i + 1 + len);
          if (type === 2) {
            if (body[1] !== 0) return reject(new Error("refused"));
            ws.send(mqPacket(0x82, [0, 1, ...mqStr(this.topic), 0]));
          } else if (type === 9) {
            clearTimeout(timer);
            this.ready = true;
            clearInterval(this.ping);
            this.ping = setInterval(() => ws.readyState === 1 && ws.send(new Uint8Array([0xc0, 0])), 30000);
            this.onState();
            resolve(this);
          } else if (type === 3) {
            const tlen = (body[0] << 8) | body[1]; // QoS 0: no packet id
            this.onPayload(body.slice(2 + tlen));
          }
        }
      };
    });
  }

  publish(bytes) {
    if (this.ready) this.ws.send(mqPacket(0x30, [...mqStr(this.topic), ...bytes]));
  }

  close() {
    this.closed = true;
    clearInterval(this.ping);
    try {
      if (this.ws?.readyState === 1) this.ws.send(new Uint8Array([0xe0, 0]));
      this.ws?.close();
    } catch {
      /* already closed */
    }
  }
}

// ------------------------------------------------------------------ the game room

async function roomKeys(code) {
  const hash = await crypto.subtle.digest("SHA-256", enc.encode(`${APP}:topic:${code}`));
  const topic = `chessan/v1/` + Array.from(new Uint8Array(hash).slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
  const base = await crypto.subtle.importKey("raw", enc.encode(code), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: enc.encode(`${APP}:salt`), iterations: 60000, hash: "SHA-256" },
    base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"],
  );
  return { topic, key };
}

/** One open channel to the other player. send(obj) / onmessage(obj) / onclose(). */
class Conn {
  constructor(pc, channel, remote) {
    this.pc = pc;
    this.channel = channel;
    this.remote = remote;
    this.onmessage = () => {};
    this.onclose = () => {};
    this.closed = false;
    channel.onmessage = (e) => {
      let m;
      try {
        m = JSON.parse(e.data);
      } catch {
        return;
      }
      this.onmessage(m);
    };
    const closed = () => {
      if (this.closed) return;
      this.closed = true;
      this.onclose();
    };
    channel.onclose = closed;
    pc.addEventListener("connectionstatechange", () => {
      if (["failed", "closed"].includes(pc.connectionState)) closed();
    });
  }
  get open() {
    return !this.closed && this.channel.readyState === "open";
  }
  send(obj) {
    if (this.open) this.channel.send(JSON.stringify(obj));
  }
  close() {
    this.closed = true;
    try {
      this.channel.close();
      this.pc.close();
    } catch {
      /* already closed */
    }
  }
}

/**
 * You, in the room for game `code`, under `id` ("host" for the one who made it).
 * The host waits for onconnection(conn); a guest calls connect("host").
 */
export class Peer {
  constructor(code, id) {
    this.code = code;
    this.id = id;
    this.brokers = [];
    this.pending = new Map(); // connectionId → { pc, queue, remoteSet, timer }
    this.seen = new Set();
    this.early = new Map(); // candidates that arrived before their offer
    this.onconnection = () => {};
    this.onstate = () => {};
    this.destroyed = false;
  }

  /** Joins the room on every broker that answers. Rejects if none does. */
  async start() {
    const [{ topic, key }, ice] = await Promise.all([roomKeys(this.code), iceServers()]);
    this.key = key;
    this.ice = ice;
    this.brokers = BROKERS.map((url) => new Broker(url, topic, (b) => this.#receive(b), () => this.onstate(this.online ? "online" : "offline")));
    await new Promise((resolve, reject) => {
      let failed = 0;
      for (const b of this.brokers)
        b.open().then(resolve, () => ++failed === this.brokers.length && reject(new Error("unreachable")));
    });
    return this;
  }

  get online() {
    return this.brokers.some((b) => b.ready);
  }

  async #send(type, dst, payload) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const plain = enc.encode(JSON.stringify({ app: APP, type, src: this.id, dst, payload, mid: rand(10) }));
    const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, this.key, plain));
    const bytes = new Uint8Array(12 + sealed.length);
    bytes.set(iv);
    bytes.set(sealed, 12);
    for (const b of this.brokers) b.publish(bytes);
  }

  async #receive(bytes) {
    let m;
    try {
      const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, 12) }, this.key, bytes.slice(12));
      m = JSON.parse(dec.decode(plain));
    } catch {
      return; // not for this game, or tampered with
    }
    if (m.app !== APP || m.src === this.id || m.dst !== this.id || this.seen.has(m.mid)) return;
    this.seen.add(m.mid);
    if (this.seen.size > 500) this.seen = new Set([...this.seen].slice(-200));
    this.#signal(m);
  }

  /** Guest: opens a channel to `dst`. Resolves with a Conn, or rejects after `ms`. */
  connect(dst, ms = 15000) {
    const connectionId = "c" + rand(10);
    const pc = new RTCPeerConnection({ iceServers: this.ice });
    const channel = pc.createDataChannel("chess", { ordered: true });
    return new Promise((resolve, reject) => {
      const p = { pc, queue: [], remoteSet: false };
      p.timer = setTimeout(() => {
        this.pending.delete(connectionId);
        pc.close();
        reject(new Error("timeout"));
      }, ms);
      this.pending.set(connectionId, p);
      pc.onicecandidate = (e) => e.candidate && this.#send("CANDIDATE", dst, { connectionId, candidate: e.candidate.toJSON() });
      channel.onopen = () => {
        clearTimeout(p.timer);
        this.pending.delete(connectionId);
        resolve(new Conn(pc, channel, dst));
      };
      pc.createOffer()
        .then((offer) => pc.setLocalDescription(offer))
        .then(() => this.#send("OFFER", dst, { connectionId, sdp: pc.localDescription.toJSON() }))
        .catch(reject);
    });
  }

  async #signal({ type, src, payload }) {
    const id = payload?.connectionId;
    if (!id) return;
    if (type === "OFFER" && !this.pending.has(id)) {
      // Host: someone wants to join
      const pc = new RTCPeerConnection({ iceServers: this.ice });
      const p = { pc, queue: this.early.get(id) ?? [], remoteSet: false };
      this.early.delete(id);
      p.timer = setTimeout(() => {
        this.pending.delete(id);
        if (pc.connectionState !== "connected") pc.close();
      }, 20000);
      this.pending.set(id, p);
      pc.onicecandidate = (e) => e.candidate && this.#send("CANDIDATE", src, { connectionId: id, candidate: e.candidate.toJSON() });
      pc.ondatachannel = (e) => {
        const ch = e.channel;
        const ready = () => {
          clearTimeout(p.timer);
          this.pending.delete(id);
          this.onconnection(new Conn(pc, ch, src));
        };
        if (ch.readyState === "open") ready();
        else ch.onopen = ready;
      };
      try {
        await pc.setRemoteDescription(payload.sdp);
        p.remoteSet = true;
        for (const c of p.queue) await pc.addIceCandidate(c).catch(() => {});
        await pc.setLocalDescription(await pc.createAnswer());
        this.#send("ANSWER", src, { connectionId: id, sdp: pc.localDescription.toJSON() });
      } catch {
        pc.close();
      }
    } else if (type === "ANSWER" && this.pending.has(id)) {
      const p = this.pending.get(id);
      if (p.remoteSet) return;
      try {
        await p.pc.setRemoteDescription(payload.sdp);
        p.remoteSet = true;
        for (const c of p.queue) await p.pc.addIceCandidate(c).catch(() => {});
      } catch {
        /* stale answer */
      }
    } else if (type === "CANDIDATE") {
      const p = this.pending.get(id);
      if (!p) {
        if (this.early.size < 20) this.early.set(id, [...(this.early.get(id) ?? []), payload.candidate]);
      } else if (p.remoteSet) p.pc.addIceCandidate(payload.candidate).catch(() => {});
      else p.queue.push(payload.candidate);
    }
  }

  destroy() {
    this.destroyed = true;
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.pc.close();
    }
    this.pending.clear();
    for (const b of this.brokers) b.close();
  }
}
