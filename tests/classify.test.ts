import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { evaluate } from '../src/core/analyze'
import { classify } from '../src/core/classify'
import { config } from '../src/core/config'
import type { Engine } from '../src/core/engine'
import { fenAfter, freeCaptures, legalMoves, mateInOne } from '../src/core/see'
import { flip, winprob } from '../src/core/winprob'
import { negatives, positives } from './positions'

describe('SEE', () => {
  it('ピンされた守り駒は守りに数えない', () => {
    // d7のナイトはe8の王にピンされていて、f6を守れない
    expect(freeCaptures('4k3/3n4/5r2/1B4N1/4N3/8/8/4K3 w - - 0 1').some((c) => c.square === 'f6' && c.gain === 5)).toBe(true)
  })
  it('後ろに控えた駒(X線)も数える', () => {
    // Rxd5 Rxd5 Rxd5: ポーンとルークを得てルークを失う
    expect(freeCaptures('3r2k1/8/8/3p4/8/8/3R4/3R2K1 w - - 0 1')).toMatchObject([{ square: 'd5', gain: 1 }])
  })
  it('守りが足りている駒はタダではない', () => {
    expect(freeCaptures('3r2k1/8/4p3/3p4/8/8/3R4/3R2K1 w - - 0 1')).toEqual([])
  })
  it('アンパッサンの対象のマスを正しく返す', () => {
    expect(freeCaptures('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1')).toMatchObject([{ uci: 'e5d6', square: 'd5', gain: 1 }])
  })
})

describe('分類(判定ルール単体)', () => {
  it.each(positives)('%s', (_n, fen, played, best, reply, type) => {
    expect(legalMoves(fen)).toEqual(expect.arrayContaining([played, best]))
    const found = classify({ fenBefore: fen, played, best, replyPv: [reply], winprobDrop: 30 }, config.classify)
    expect(found.map((f) => f.type)).toContain(type)
  })
  it.each(negatives)('誤検出しない: %s', (_n, fen, played, best, reply) => {
    expect(classify({ fenBefore: fen, played, best, replyPv: reply ? [reply] : [], winprobDrop: 30 }, config.classify)).toEqual([])
  })
  it('勝率低下が閾値未満なら駒損系は出さない', () => {
    const [, fen, played, best, reply] = positives[0]!
    expect(classify({ fenBefore: fen, played, best, replyPv: [reply], winprobDrop: 9.9 }, config.classify)).toEqual([])
  })
  it('エンジンの読み筋で取られない駒は HANGING にしない', () => {
    const [, fen, played, best] = positives[0]!
    expect(classify({ fenBefore: fen, played, best, replyPv: ['a7a6'], winprobDrop: 30 }, config.classify)).toEqual([])
  })
  it('どう指しても1手詰みなら ALLOWED_MATE1 にしない', () => {
    const fen = 'k7/8/1K6/8/8/8/8/7R b - - 0 1'
    expect(legalMoves(fen)).toEqual(['a8b8'])
    expect(mateInOne(fenAfter(fen, 'a8b8'))).toEqual(['h1h8'])
    expect(classify({ fenBefore: fen, played: 'a8b8', best: 'a8b8', replyPv: ['h1h8'], winprobDrop: 0 }, config.classify)).toEqual([])
  })
})

describe('分類(本物のStockfishの評価を使う)', () => {
  let engine: Engine
  beforeAll(async () => { engine = await (await import('./nodeEngine')).startNodeEngine() })
  afterAll(() => engine.close())
  const run = async (fen: string, played: string) => {
    const b = await evaluate(engine, fen, { ...config.engine, depth: 12 })
    const a = await evaluate(engine, fenAfter(fen, played), { ...config.engine, depth: 12 })
    const winprobDrop = played === b.best ? 0 : Math.max(0, winprob(b.score) - winprob(flip(a.score)))
    return classify({ fenBefore: fen, played, best: b.best, replyPv: a.pv, winprobDrop }, config.classify).map((f) => f.type)
  }
  it.each(positives)('%s', async (_n, fen, played, _b, _r, type) => {
    expect(await run(fen, played)).toContain(type)
  })
  it.each(negatives)('誤検出しない: %s', async (_n, fen, played) => { expect(await run(fen, played)).toEqual([]) })
})
