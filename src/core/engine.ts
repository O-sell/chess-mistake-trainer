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

const HELP = '解析エンジン(Stockfish)が動きませんでした。通信状況を確認して、もう一度お試しください。'
const MAX_ATTEMPTS = 3
const RETRY_WAIT_MS = 1000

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

/** 起動した1つのエンジン。壊れたら捨てて、Engine が新しく作り直す */
class Session {
  private listener: ((l: string) => void) | null = null
  private fail: ((e: Error) => void) | null = null
  private dead: Error | null = null

  constructor(private t: Transport) {
    t.onLine((l) => this.listener?.(l))
    t.onError((e) => {
      this.dead = e
      this.fail?.(e)
    })
  }

  run(cmds: string[], done: (line: string) => boolean, timeoutMs: number): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.dead) return reject(this.dead)
      const finish = (f: () => void) => {
        clearInterval(timer)
        this.listener = this.fail = null
        f()
      }
      // スマホは画面を消すとページごと止まる。その間の時間を「応答なし」に数えないよう、
      // 1回の刻みで足す時間に上限を付け、実際に動いていた時間だけを測る
      let active = 0
      let last = Date.now()
      const timer = setInterval(() => {
        const now = Date.now()
        active += Math.min(now - last, 2000)
        last = now
        if (active >= timeoutMs) finish(() => reject(new Error(`${Math.round(timeoutMs / 1000)}秒間応答がありません`)))
      }, Math.min(1000, timeoutMs))
      this.fail = (e) => finish(() => reject(e))
      this.listener = (l) => { if (done(l)) finish(resolve) }
      cmds.forEach((c) => this.t.send(c))
    })
  }

  close() { this.t.close() }
}

export class Engine {
  private session: Session | null = null
  private queue: Promise<unknown> = Promise.resolve()

  private constructor(private create: () => Transport, private timeoutMs: number, private retryWaitMs: number) {}

  static async start(create: () => Transport, timeoutMs = 60_000, retryWaitMs = RETRY_WAIT_MS): Promise<Engine> {
    const engine = new Engine(create, timeoutMs, retryWaitMs)
    await engine.attempt('起動', async () => undefined)
    return engine
  }

  /** エンジンが落ちたり止まったりしたら、作り直してやり直す */
  private async attempt<T>(what: string, f: (s: Session) => Promise<T>): Promise<T> {
    for (let n = 1; ; n++) {
      try {
        if (!this.session) {
          this.session = new Session(this.create())
          await this.session.run(['uci'], (l) => l === 'uciok', this.timeoutMs)
          await this.session.run(['isready'], (l) => l === 'readyok', this.timeoutMs)
        }
        return await f(this.session)
      } catch (e) {
        this.close()
        if (n >= MAX_ATTEMPTS) throw new EngineError(`${HELP}(${what}中: ${(e as Error).message})`)
        await new Promise((r) => setTimeout(r, this.retryWaitMs * n))
      }
    }
  }

  /** 良い手から順に並んだ読み筋を返す。詰み・ステイルメイトの局面は渡さないこと */
  search(fen: string, o: SearchOptions): Promise<Line[]> {
    const job = this.queue.then(() => this.attempt('解析', async (session) => {
      const want = o.multipv ?? 1
      const byDepth = new Map<number, Map<number, Line>>()
      const go = o.depth ? `go depth ${o.depth}` : `go movetime ${o.movetimeMs ?? 300}`
      await session.run(
        [`setoption name MultiPV value ${want}`, `position fen ${fen}`, go],
        (l) => {
          const i = parseInfo(l)
          if (i) {
            if (!byDepth.has(i.depth)) byDepth.set(i.depth, new Map())
            byDepth.get(i.depth)!.set(i.multipv, { score: i.score, pv: i.pv })
          }
          return l.startsWith('bestmove')
        }, (o.movetimeMs ?? 0) + this.timeoutMs)
      // 全候補がそろった一番深い反復を使う(途中で打ち切られた深さを混ぜない)
      const best = [...byDepth.entries()]
        .sort((a, b) => b[1].size - a[1].size || b[0] - a[0])[0]
      if (!best) throw new Error('評価が返りませんでした')
      return [...best[1].entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1])
    }))
    this.queue = job.catch(() => undefined)
    return job
  }

  close() {
    this.session?.close()
    this.session = null
  }
}
