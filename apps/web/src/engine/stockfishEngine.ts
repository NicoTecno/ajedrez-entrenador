import type { EngineLine, EngineProvider, PositionAnalysis, Score } from '@ajedrez/core';

type AnalyzeOpts = Parameters<EngineProvider['analyze']>[1];

interface Job {
  fen: string;
  depth: number;
  lines: Map<number, EngineLine>;
  bestMove?: string;
  onInfo?: (a: PositionAnalysis) => void;
  resolve: (a: PositionAnalysis) => void;
}

const ENGINE_URL = `${import.meta.env.BASE_URL}engine/stockfish-19-lite-single.js`;

/** Motor Stockfish (WASM) en un Web Worker, hablando UCI. Un trabajo a la vez; uno nuevo cancela el anterior. */
export class StockfishEngine implements EngineProvider {
  readonly name = 'Stockfish 19 (lite, WASM)';
  private worker: Worker;
  private ready: Promise<void>;
  private job: Job | null = null;
  private waiters: Array<(line: string) => void> = [];
  private cache = new Map<string, PositionAnalysis>();

  constructor() {
    this.worker = new Worker(ENGINE_URL);
    this.worker.onmessage = (e: MessageEvent) => this.onLine(String(e.data));
    this.ready = this.init();
  }

  private send(cmd: string) {
    this.worker.postMessage(cmd);
  }

  private waitFor(pred: (line: string) => boolean): Promise<void> {
    return new Promise((resolve) => {
      const w = (line: string) => {
        if (pred(line)) {
          this.waiters = this.waiters.filter((x) => x !== w);
          resolve();
        }
      };
      this.waiters.push(w);
    });
  }

  private async init() {
    const uciok = this.waitFor((l) => l === 'uciok');
    this.send('uci');
    await uciok;
    this.send('setoption name Hash value 64');
    const ok = this.waitFor((l) => l === 'readyok');
    this.send('isready');
    await ok;
  }

  private onLine(line: string) {
    for (const w of [...this.waiters]) w(line);
    const job = this.job;
    if (!job) return;
    if (line.startsWith('info ') && line.includes(' pv ')) {
      const parsed = parseInfo(line);
      if (parsed) {
        job.lines.set(parsed.multipv, parsed);
        job.onInfo?.(this.snapshot(job));
      }
    } else if (line.startsWith('bestmove')) {
      job.bestMove = line.split(/\s+/)[1];
      const result = this.snapshot(job);
      this.job = null;
      job.resolve(result);
    }
  }

  private snapshot(job: Job): PositionAnalysis {
    const lines = [...job.lines.values()].sort((a, b) => a.multipv - b.multipv);
    return { fen: job.fen, depth: lines[0]?.depth ?? 0, lines, bestMove: job.bestMove };
  }

  async analyze(fen: string, opts: AnalyzeOpts = {}): Promise<PositionAnalysis> {
    const depth = opts.depth ?? 16;
    const multipv = opts.multipv ?? 1;
    const key = `${fen}|${depth}|${multipv}`;
    const hit = this.cache.get(key);
    if (hit) {
      opts.onInfo?.(hit);
      return hit;
    }
    await this.ready;
    await this.cancelCurrent();
    const result = await new Promise<PositionAnalysis>((resolve) => {
      const job: Job = { fen, depth, lines: new Map(), onInfo: opts.onInfo, resolve };
      this.job = job;
      opts.signal?.addEventListener('abort', () => { if (this.job === job) this.send('stop'); }, { once: true });
      this.send(`setoption name MultiPV value ${multipv}`);
      this.send(`position fen ${fen}`);
      this.send(`go depth ${depth}`);
    });
    // Solo se cachea si llegó a la profundidad pedida (no si fue detenido).
    if (result.depth >= depth && !opts.signal?.aborted) this.cache.set(key, result);
    return result;
  }

  /**
   * Jugada del motor con opciones UCI propias (fuerza limitada). Pensado para un motor dedicado al bot:
   * deja configuradas las opciones que se le pasan. Devuelve la jugada en UCI, o undefined si no hay.
   */
  async play(fen: string, opts: { options: Record<string, string | number | boolean>; go: string; signal?: AbortSignal }): Promise<string | undefined> {
    await this.ready;
    await this.cancelCurrent();
    const result = await new Promise<PositionAnalysis>((resolve) => {
      const job: Job = { fen, depth: 0, lines: new Map(), resolve };
      this.job = job;
      opts.signal?.addEventListener('abort', () => { if (this.job === job) this.send('stop'); }, { once: true });
      for (const [k, v] of Object.entries(opts.options)) this.send(`setoption name ${k} value ${v}`);
      this.send(`position fen ${fen}`);
      this.send(`go ${opts.go}`);
    });
    return result.bestMove && result.bestMove !== '(none)' ? result.bestMove : undefined;
  }

  private async cancelCurrent() {
    if (!this.job) return;
    const old = this.job;
    const done = new Promise<void>((res) => {
      const prev = old.resolve;
      old.resolve = (a) => {
        prev(a);
        res();
      };
    });
    this.send('stop');
    await done;
  }

  stop() {
    if (this.job) this.send('stop');
  }

  dispose() {
    this.send('quit');
    this.worker.terminate();
  }
}

export function parseInfo(line: string): EngineLine | null {
  const t = line.split(/\s+/);
  const get = (k: string) => {
    const i = t.indexOf(k);
    return i >= 0 ? t[i + 1] : undefined;
  };
  const depth = Number(get('depth'));
  const multipv = Number(get('multipv') ?? 1);
  const si = t.indexOf('score');
  if (si < 0 || Number.isNaN(depth)) return null;
  const kind = t[si + 1];
  const val = Number(t[si + 2]);
  const score: Score = kind === 'mate' ? { mate: val } : { cp: val };
  const pv = t.slice(t.indexOf('pv') + 1);
  return { multipv, depth, score, pv };
}
