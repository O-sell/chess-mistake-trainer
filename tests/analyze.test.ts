import { readdirSync, readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { analyzeGame, Cancelled, pickSolutions, type GameAnalysis } from '../src/core/analyze'
import { config } from '../src/core/config'
import { Engine, EngineError, parseInfo } from '../src/core/engine'
import { parseClock, parsePgn } from '../src/core/pgn'
import { legalMoves, mateInOne } from '../src/core/see'
import type { PositionEval } from '../src/core/types'
import { flip, winprob } from '../src/core/winprob'
import { startNodeEngine } from './nodeEngine'

const dir = new URL('./fixtures/', import.meta.url)
const files = readdirSync(dir).filter((f) => f.endsWith('.pgn'))
const pgnOf = (f: string) => readFileSync(new URL(f, dir), 'utf8')
const cfg = { ...config, engine: { ...config.engine, depth: 7 } }

describe('対局の解析', () => {
  let engine: Engine
  const cards: GameAnalysis['cards'] = []
  beforeAll(async () => { engine = await startNodeEngine() })
  afterAll(() => engine.close())

  it('フィクスチャは10局ある', () => expect(files).toHaveLength(10))
  it.each(files)('%s: 全手に評価が付き、カードの正解手が正しい', async (f) => {
    const a = await analyzeGame(pgnOf(f), 'w', engine, cfg)
    expect(a.moves).toHaveLength(parsePgn(pgnOf(f)).length)
    for (const m of a.moves) {
      expect(m.evalBefore.cp ?? m.evalBefore.mate).toBeTypeOf('number')
      expect(m.evalAfter.cp ?? m.evalAfter.mate).toBeTypeOf('number')
      expect(m.bestMoveUci).toBeTruthy()
      expect(m.clockMs).toBeGreaterThan(0)
      expect(m.winprobDrop).toBeGreaterThanOrEqual(0)
    }
    // 白(自分)のミスだけを記録する
    expect(a.mistakes.every((m) => m.ply % 2 === 1)).toBe(true)
    expect(a.cards.length).toBeLessThanOrEqual(3)
    for (const c of a.cards) {
      expect(c.solutions.length).toBeGreaterThan(0)
      expect(legalMoves(c.fen)).toEqual(expect.arrayContaining(c.solutions))
      expect(c.solutions).not.toContain(a.moves[c.ply - 1]!.moveUci)
      if (c.theme === 'MISSED_MATE1') expect(c.solutions).toEqual(mateInOne(c.fen))
    }
    cards.push(...a.cards)
  }, 60_000)

  it('正解手は、独立した探索でも最善手に近い', async () => {
    expect(cards.length).toBeGreaterThan(5)
    for (const c of cards.filter((c) => c.theme === 'HANGING' || c.theme === 'MISSED_FREE').slice(0, 8)) {
      const lines = await engine.search(c.fen, { depth: 7, multipv: legalMoves(c.fen).length })
      const chosen = lines.find((l) => l.pv[0] === c.solutions[0])!
      // 許容差3 + 探索ごとの揺れ
      expect(winprob(lines[0]!.score) - winprob(chosen.score)).toBeLessThanOrEqual(8)
    }
  }, 60_000)

  it('中断しても、保存済みの評価から再開できる', async () => {
    const saved = new Map<number, PositionEval>()
    const save = (i: number, e: PositionEval) => { saved.set(i, e) }
    await expect(analyzeGame(pgnOf(files[0]!), 'w', engine, cfg, { onEval: save, isCancelled: () => saved.size >= 10 }))
      .rejects.toBeInstanceOf(Cancelled)
    let fresh = 0
    const a = await analyzeGame(pgnOf(files[0]!), 'w', engine, cfg, { cached: saved, onEval: () => { fresh++ } })
    expect(fresh).toBe(a.moves.length + 1 - 10)
  }, 60_000)
})

describe('正解手の選び方', () => {
  const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
  const line = (m: string, cp: number) => ({ score: { cp }, pv: [m] })
  it('許容差内の手だけを正解にする', () => {
    expect(pickSolutions(start, 'HANGING', 'a2a3', [line('e2e4', 40), line('d2d4', 30), line('a2a3', -100)], 3)).toEqual(['e2e4', 'd2d4'])
  })
  it('指した手も許容差内ならカードにしない', () => {
    expect(pickSolutions(start, 'HANGING', 'a2a3', [line('e2e4', 40), line('a2a3', 30)], 3)).toBeNull()
  })
  it('1手詰みを許す手は、敗勢で差が小さくても正解にしない', () => {
    const fen = 'rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2'
    expect(pickSolutions(fen, 'ALLOWED_MATE1', 'h2h3', [line('g2g4', 40), line('e2e4', 40)], 3)).toEqual(['e2e4'])
  })
})

describe('エンジン', () => {
  /** uci に答え、go には behave の指示どおりに振る舞う偽エンジン */
  const fake = (behave: (n: number) => 'ok' | 'crash' | 'silent') => {
    const count = { started: 0 }
    const create = () => {
      const n = ++count.started
      let line = (() => undefined) as (l: string) => void
      let error = (() => undefined) as (e: Error) => void
      return {
        send: (c: string) => queueMicrotask(() => {
          if (c === 'uci') line('uciok')
          if (c === 'isready') line('readyok')
          if (!c.startsWith('go')) return
          if (behave(n) === 'crash') error(new Error('unreachable'))
          if (behave(n) === 'ok') { line('info depth 1 multipv 1 score cp 10 pv e2e4'); line('bestmove e2e4') }
        }),
        onLine: (f: typeof line) => { line = f }, onError: (f: typeof error) => { error = f }, close: () => undefined,
      }
    }
    return { create, count }
  }
  it('起動できないと、やり直したうえで分かりやすいエラーになる', async () => {
    const create = vi.fn(() => { throw new Error('404') })
    await expect(Engine.start(create, 20, 1)).rejects.toThrow(/Stockfish.*起動中: 404/)
    expect(create).toHaveBeenCalledTimes(3)
    const silent = { send: () => undefined, onLine: () => undefined, onError: () => undefined, close: () => undefined }
    await expect(Engine.start(() => silent, 20, 1)).rejects.toBeInstanceOf(EngineError)
  })
  it('解析中に落ちても、作り直して続ける', async () => {
    const f = fake((n) => (n === 1 ? 'crash' : 'ok'))
    const e = await Engine.start(f.create, 1000, 1)
    expect((await e.search('x', {}))[0]!.pv).toEqual(['e2e4'])
    expect(f.count.started).toBe(2)
  })
  it('画面を消していた時間は「応答なし」に数えない', async () => {
    vi.useFakeTimers()
    try {
      const f = fake((n) => (n === 1 ? 'silent' : 'ok'))
      const e = await Engine.start(f.create, 60_000, 1)
      const p = e.search('x', { movetimeMs: 0, depth: 1 })
      await vi.advanceTimersByTimeAsync(5000)
      vi.setSystemTime(Date.now() + 600_000) // 10分間ページが止まっていた
      await vi.advanceTimersByTimeAsync(5000)
      expect(f.count.started).toBe(1)
      await vi.advanceTimersByTimeAsync(60_000) // 本当に応答がなければ作り直す
      expect((await p)[0]!.pv).toEqual(['e2e4'])
      expect(f.count.started).toBe(2)
    } finally { vi.useRealTimers() }
  })
  it('info行を読み取る(途中の上下限値は使わない)', () => {
    expect(parseInfo('info depth 9 seldepth 12 multipv 2 score mate -3 nodes 1 pv e2e4 e7e5')).toEqual({ depth: 9, multipv: 2, score: { mate: -3 }, pv: ['e2e4', 'e7e5'] })
    expect(parseInfo('info depth 9 score cp 20 lowerbound pv e2e4')).toBeNull()
  })
})

describe('換算', () => {
  it('勝率', () => {
    expect(winprob({ cp: 0 })).toBe(50)
    expect(winprob({ cp: 100 })).toBeCloseTo(59.1, 1)
    expect(winprob({ mate: 3 })).toBe(100)
    expect(winprob({ mate: 0 })).toBe(0)
    expect(winprob(flip({ mate: 0 }))).toBe(100)
  })
  it('時計', () => {
    expect(parseClock('[%clk 0:09:58.3]')).toBe(598300)
    expect(parseClock(undefined)).toBeNull()
  })
})
