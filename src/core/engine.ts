import type { Line, Score } from './types'

export class EngineError extends Error {}

/** UCIの1行ずつの入出力。ブラウザ(Worker)とNode(テスト)で実装が違う */
export interface Transport {
  send(cmd: string): void
  onLine(cb: (line: string) => void): void
  onError(cb: (e: Error) => void): void
  close(): void
}
export interface SearchOptions { movetimeMs?: number; depth?: number; multipv?: number }

const HELP = '解析エンジン(Stockfish)を読み込めませんでした。通信状況を確認して、ページを再読み込みしてください。'

export function parseInfo(line: string): { depth: number; multipv: number; score: Score; pv: string[] } | null {
  if (!line.startsWith('info ') || /\b(lowerbound|upperbound)\b/.test(line)) return null
  const score = /\bscore (cp|mate) (-?\d+)/.exec(line)
  const pv = / pv (.+)$/.exec(line)
  if (!score || !pv) return null
  return {
    depth: Number(/\bdepth (\d+)/.exec(line)?.[1] ?? 0),
    multipv: Number(/\bmultipv (\d+)/.exec(line)?.[1] ?? 1),
    score: score[1] === 'cp' ? { cp: Number(score[2]) } : { mate: Number(score[2]) },
    pv: pv[1]!.trim().split(/\s+/),
  }
}

export class Engine {
  private listener: ((l: string) => void) | null = null
  private fail: ((e: Error) => void) | null = null
  private dead: Error | null = null
  private queue: Promise<unknown> = Promise.resolve()

  private constructor(private t: Transport) {
    t.onLine((l) => this.listener?.(l))
    t.onError((e) => {
      this.dead = new EngineError(`${HELP}(${e.message})`)
      this.fail?.(this.dead)
    })
  }

  static async start(create: () => Transport, timeoutMs = 60_000): Promise<Engine> {
    let t: Transport
    try {
      t = create()
    } catch (e) {
      throw new EngineError(`${HELP}(${(e as Error).message})`)
    }
    const engine = new Engine(t)
    try {
      await engine.run(['uci'], (l) => l === 'uciok', timeoutMs)
      await engine.run(['isready'], (l) => l === 'readyok', timeoutMs)
    } catch (e) {
      t.close()
      throw e
    }
    return engine
  }

  private run(cmds: string[], done: (line: string) => boolean, timeoutMs: number): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.dead) return reject(this.dead)
      const finish = (f: () => void) => {
        clearTimeout(timer)
        this.listener = this.fail = null
        f()
      }
      const timer = setTimeout(
        () => finish(() => reject(new EngineError(`${HELP}(応答がありません)`))), timeoutMs)
      this.fail = (e) => finish(() => reject(e))
      this.listener = (l) => { if (done(l)) finish(resolve) }
      cmds.forEach((c) => this.t.send(c))
    })
  }

  /** 良い手から順に並んだ読み筋を返す。詰み・ステイルメイトの局面は渡さないこと */
  search(fen: string, o: SearchOptions): Promise<Line[]> {
    const job = this.queue.then(async () => {
      const want = o.multipv ?? 1
      const byDepth = new Map<number, Map<number, Line>>()
      const go = o.depth ? `go depth ${o.depth}` : `go movetime ${o.movetimeMs ?? 300}`
      await this.run(
        [`setoption name MultiPV value ${want}`, `position fen ${fen}`, go],
        (l) => {
          const i = parseInfo(l)
          if (i) {
            if (!byDepth.has(i.depth)) byDepth.set(i.depth, new Map())
            byDepth.get(i.depth)!.set(i.multipv, { score: i.score, pv: i.pv })
          }
          return l.startsWith('bestmove')
        }, (o.movetimeMs ?? 0) + 60_000)
      // 全候補がそろった一番深い反復を使う(途中で打ち切られた深さを混ぜない)
      const best = [...byDepth.entries()]
        .sort((a, b) => b[1].size - a[1].size || b[0] - a[0])[0]
      if (!best) throw new EngineError('エンジンが評価を返しませんでした。')
      return [...best[1].entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1])
    })
    this.queue = job.catch(() => undefined)
    return job
  }

  close() { this.t.close() }
}
