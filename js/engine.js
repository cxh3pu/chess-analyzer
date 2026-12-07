// Talks to Stockfish (running in a Web Worker) using the UCI protocol.
// One search runs at a time; asking for a new one stops the old one.

export class Engine {
  constructor(url) {
    this.job = null;
    this.pending = null;
    this.onfail = null; // called if an engine can't load (e.g. out of memory)
    this.canLimit = true; // engine understands Skill Level / UCI_Elo
    this.helper = null; // a Stockfish for weakened play when this engine can't do it
    this.helperUrl = url;
    this.#start(url);
  }

  #start(url) {
    this.url = url;
    this.loaded = false;
    this.worker = new Worker(url);
    const worker = this.worker;
    this.worker.onmessage = (e) => worker === this.worker && this.#onLine(String(e.data).trim());
    this.worker.onerror = (e) => {
      console.error("Engine failed to load", e);
      if (worker === this.worker) this.onfail?.(url);
    };
    this.ready = new Promise((resolve) => (this.#resolveReady = resolve));
    this.#send("uci");
  }

  /**
   * Swaps to another engine (a UCI worker script). Any search in progress is cancelled.
   * canLimit: false = it can't play weaker on purpose; such searches go to a Stockfish helper.
   */
  switchTo(url, { canLimit = true } = {}) {
    this.canLimit = canLimit;
    if (canLimit && this.helper) {
      this.helper.worker.terminate();
      this.helper = null;
    }
    if (url === this.url) return this.ready;
    this.stop();
    if (this.job) {
      this.job.resolve({ cancelled: true, lines: [], best: null });
      this.job = null;
    }
    this.worker.terminate();
    this.#start(url);
    return this.ready;
  }

  #resolveReady;

  #send(cmd) {
    this.worker.postMessage(cmd);
  }

  /**
   * Search a position.
   * opts: { depth, movetime, multipv = 1, skill = 20 }
   * onUpdate(lines, depth) is called as the search deepens.
   * Resolves to { best, lines, cancelled }. Scores are from White's point of view.
   */
  run(fen, opts, onUpdate) {
    if (!this.canLimit && (opts.elo || (opts.skill ?? 20) < 20)) {
      this.helper ??= new Engine(this.helperUrl);
      return this.helper.run(fen, opts, onUpdate);
    }
    return new Promise((resolve) => {
      if (this.pending) this.pending.resolve({ cancelled: true, lines: [], best: null });
      this.pending = { fen, opts, onUpdate, resolve, lines: [], cancelled: false };
      if (this.job) this.#stopJob();
      else this.#next();
    });
  }

  stop() {
    this.helper?.stop();
    if (this.pending) {
      this.pending.resolve({ cancelled: true, lines: [], best: null });
      this.pending = null;
    }
    if (this.job) this.#stopJob();
  }

  #stopJob() {
    if (this.job.stopping) return;
    this.job.stopping = true;
    this.job.cancelled = true;
    this.#send("stop");
  }

  async #next() {
    if (this.job || !this.pending) return;
    const job = this.pending;
    this.pending = null;
    this.job = job;
    await this.ready;
    const { depth, movetime, multipv = 1, skill = 20, elo = null } = job.opts;
    job.whiteToMove = job.fen.split(" ")[1] === "w";
    this.#send(`setoption name MultiPV value ${multipv}`);
    this.#send(`setoption name Skill Level value ${skill}`);
    this.#send(`setoption name UCI_LimitStrength value ${elo ? "true" : "false"}`);
    if (elo) this.#send(`setoption name UCI_Elo value ${Math.max(1320, Math.min(3190, elo))}`);
    this.#send(`position fen ${job.fen}`);
    this.#send(movetime && depth ? `go depth ${depth} movetime ${movetime}` : movetime ? `go movetime ${movetime}` : `go depth ${depth}`);
  }

  #onLine(line) {
    if (line === "uciok") return this.#send("isready");
    if (line === "readyok") {
      this.loaded = true;
      return this.#resolveReady();
    }

    const job = this.job;
    if (!job) return;

    if (line.startsWith("info ") && line.includes(" pv ")) {
      if (line.includes(" lowerbound") || line.includes(" upperbound")) return;
      const parsed = parseInfo(line, job.whiteToMove);
      if (!parsed) return;
      job.lines[parsed.multipv - 1] = parsed;
      if (!job.cancelled) job.onUpdate?.(job.lines.filter(Boolean), parsed.depth);
    } else if (line.startsWith("bestmove")) {
      const best = line.split(" ")[1];
      this.job = null;
      job.resolve({
        best: best && best !== "(none)" ? best : null,
        lines: job.lines.filter(Boolean),
        cancelled: job.cancelled,
      });
      this.#next();
    }
  }
}

function parseInfo(line, whiteToMove) {
  const t = line.split(" ");
  const get = (key) => {
    const i = t.indexOf(key);
    return i === -1 ? null : t[i + 1];
  };
  const scoreAt = t.indexOf("score");
  if (scoreAt === -1) return null;
  const kind = t[scoreAt + 1];
  let value = Number(t[scoreAt + 2]);
  if (!whiteToMove) value = -value;
  const pvAt = t.indexOf("pv");
  return {
    multipv: Number(get("multipv") ?? 1),
    depth: Number(get("depth") ?? 0),
    cp: kind === "cp" ? value : null,
    mate: kind === "mate" ? value : null,
    pv: t.slice(pvAt + 1),
  };
}
