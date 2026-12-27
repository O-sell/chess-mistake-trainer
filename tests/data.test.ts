import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { config } from '../src/core/config'
import { buildQueue, newState, schedule, suggestRating } from '../src/core/srs'
import type { Card } from '../src/core/types'
import { getJson, isFinished, syncChessCom, toGame, type ApiGame } from '../src/data/chesscom'
import { gamesFromPgn, monthlyPgnLinks, timeClassOf } from '../src/data/pgnImport'
import { AppDb, exportBackup, importBackup, recordReview, saveAnalysis, seenToday, syncStore } from '../src/data/db'

const NOW = new Date(2026, 11, 27, 12).getTime()
const apiGame = (id: string, over: Partial<ApiGame> = {}): ApiGame => ({
  uuid: id, url: `https://www.chess.com/game/live/${id}`, pgn: '[Result "1-0"]\n\n1. e4 e5 1-0', time_class: 'rapid',
  time_control: '600', end_time: NOW / 1000, rules: 'chess',
  white: { username: 'Student', rating: 200, result: 'win' }, black: { username: 'opp', rating: 210, result: 'resigned' }, ...over,
})
const json = (b: unknown, status = 200, headers = {}) => new Response(JSON.stringify(b), { status, headers })
let db: AppDb
let n = 0
beforeEach(() => { db = new AppDb(`t${n++}`) })
const sleep = () => vi.fn<(ms: number) => Promise<void>>(async () => undefined)

describe('chess.com の取得', () => {
  const months = ['2026/08', '2026/09', '2026/10', '2026/11', '2026/12']
  const server = () => {
    let active = 0
    const calls: string[] = []
    const f = vi.fn(async (input: unknown) => {
      expect(++active).toBe(1) // 直列であること
      await new Promise((r) => setTimeout(r, 1))
      active--
      const url = String(input)
      calls.push(url)
      if (url.endsWith('/archives')) return json({ archives: months.map((m) => `https://api.chess.com/pub/player/student/games/${m}`) })
      const m = url.slice(-7)
      return json({ games: [apiGame(`${m}-a`), apiGame(`${m}-b`, { time_class: 'blitz' })] })
    })
    return { f: f as unknown as typeof fetch, calls }
  }
  it('直近3か月だけを取得し、再実行しても重複しない', async () => {
    const s = server()
    expect(await syncChessCom('Student', 3, NOW, syncStore(db), { fetch: s.f, sleep: sleep() })).toBe(6)
    expect(s.calls.map((c) => c.slice(-7))).toEqual(['rchives', '2026/10', '2026/11', '2026/12'])
    expect(await syncChessCom('student', 3, NOW, syncStore(db), { fetch: s.f, sleep: sleep() })).toBe(0)
    expect(await db.games.count()).toBe(6)
    // 確定した過去の月は再取得しない
    expect(s.calls.slice(4).map((c) => c.slice(-7))).toEqual(['rchives', '2026/12'])
    expect((await db.games.toArray()).map((g) => g.timeClass)).toContain('blitz')
  })
  it('429のとき指数バックオフし、Retry-Afterにも従う', async () => {
    const replies = [json({}, 429), json({}, 429), json({}, 429, { 'retry-after': '30' }), json({ ok: 1 })]
    const s = sleep()
    expect(await getJson('u', { fetch: async () => replies.shift()!, sleep: s })).toEqual({ ok: 1 })
    expect(s.mock.calls.map((c) => c[0])).toEqual([1000, 2000, 30000])
  })
  it('429が続くと、分かりやすいエラーで止まる', async () => {
    await expect(getJson('u', { fetch: async () => json({}, 429), sleep: sleep() })).rejects.toThrow(/回数制限/)
  })
  it('応答を読めない通信エラーは早めに諦め、ファイル取り込みを案内する', async () => {
    const s = sleep()
    await expect(getJson('u', { fetch: async () => { throw new TypeError('Failed to fetch') }, sleep: s })).rejects.toThrow(/ファイルから取り込む/)
    expect(s).toHaveBeenCalledTimes(3)
  })
  it('存在しないユーザーは再試行しない', async () => {
    const s = sleep()
    await expect(getJson('u', { fetch: async () => json({}, 404), sleep: s })).rejects.toThrow(/見つかりません/)
    expect(s).not.toHaveBeenCalled()
  })
})

describe('フェアプレー: 終了した対局だけを取り込む', () => {
  it.each<[string, Partial<ApiGame>]>([
    ['終了時刻がない', { end_time: undefined }],
    ['結果が * (進行中)', { pgn: '[Result "*"]\n\n1. e4 e5 *' }],
    ['棋譜がない', { pgn: undefined }],
    ['勝敗が未確定', { white: { username: 'Student', rating: 200, result: '' } }],
  ])('%s', async (_n, over) => {
    const g = apiGame('x', over)
    expect(isFinished(g)).toBe(false)
    const f = async (u: unknown) => String(u).endsWith('archives')
      ? json({ archives: ['https://api.chess.com/pub/player/student/games/2026/12'] }) : json({ games: [g] })
    expect(await syncChessCom('student', 3, NOW, syncStore(db), { fetch: f as typeof fetch, sleep: sleep() })).toBe(0)
    expect(await db.games.count()).toBe(0)
  })
  it('変則チェスは対象外。自分の色と結果を正しく読む', () => {
    expect(toGame(apiGame('x', { rules: 'chess960' }), 'student')).toBeNull()
    expect(toGame(apiGame('x'), 'student')).toMatchObject({ color: 'w', result: 'win', myRating: 200, oppRating: 210 })
    expect(toGame(apiGame('x'), 'opp')).toMatchObject({ color: 'b', result: 'loss' })
  })
})

describe('公式PGNファイルからの取り込み', () => {
  const pgn = (id: string, result: string, extra = '') => `[Event "Live Chess"]
[White "Student"]
[Black "opp"]
[Result "${result}"]
[WhiteElo "323"]
[BlackElo "343"]
[TimeControl "600"]
[EndDate "2026.12.27"]
[EndTime "08:00:49"]
[Link "https://www.chess.com/game/live/${id}"]
${extra}
1. e4 {[%clk 0:09:58.5]} 1... e5 {[%clk 0:09:54.7]} ${result}
`
  it('終了した対局だけを読み、API経由の同じ対局と重複しない', async () => {
    const games = gamesFromPgn([pgn('a', '1-0'), pgn('b', '1/2-1/2'), pgn('live', '*'), pgn('v', '1-0', '[Variant "Chess960"]\n')].join('\n\n'), 'student')
    expect(games.map((g) => [g.siteGameId, g.result, g.timeClass, g.myRating])).toEqual([['a', 'win', 'rapid', 323], ['b', 'draw', 'rapid', 323]])
    expect(games[0]!.playedAt).toBe(Date.UTC(2026, 11, 27, 8, 0, 49))
    await syncStore(db).addGames([toGame(apiGame('a'), 'student')!])
    expect(await syncStore(db).addGames(games)).toBe(1)
  })
  it('時間区分', () => {
    expect(['60', '180', '180+2', '300', '600', '900+10', '1/86400', ''].map(timeClassOf)).toEqual(['bullet', 'blitz', 'blitz', 'blitz', 'rapid', 'rapid', 'daily', 'unknown'])
  })
  it('ダウンロード先(年をまたぐ)', () => {
    expect(monthlyPgnLinks('Student', 3, Date.UTC(2027, 0, 15)).map((l) => l.month)).toEqual(['2027/01', '2026/12', '2026/11'])
  })
})

const card = (id: number, over: Partial<Card> = {}): Card => ({
  id, source: 'own', mistakeId: 1, puzzleId: null, fen: `f${id}`, solutionUciList: ['e2e4'], theme: 'HANGING',
  fsrsState: newState(NOW), dueAt: NOW, introducedAt: null, ...over,
})

describe('FSRS', () => {
  it('評価に応じて次の期日が変わる(時刻固定で再現できる)', () => {
    const due = ([1, 2, 3, 4] as const).map((r) => schedule(newState(NOW), r, NOW).dueAt - NOW)
    expect(due).toEqual([...due].sort((a, b) => a - b))
    expect(due[0]).toBe(60_000)
    expect(due[3]).toBeGreaterThan(86_400_000)
    expect(schedule(newState(NOW), 3, NOW)).toEqual(schedule(newState(NOW), 3, NOW))
  })
  it('復習を重ねると間隔が伸びる', () => {
    let s = schedule(newState(NOW), 4, NOW)
    const first = s.dueAt - NOW
    const t = s.dueAt
    s = schedule(s.fsrsState, 3, t)
    expect(s.dueAt - t).toBeGreaterThan(first)
  })
  it('評価の自動提案', () => {
    expect([[false, 1000], [true, 5000], [true, 20_000], [true, 60_000]].map(([c, t]) => suggestRating(c as boolean, t as number, config.review))).toEqual([1, 4, 3, 2])
  })
  it('1日20枚・新規5枚の上限を守る', () => {
    const old = Array.from({ length: 30 }, (_, i) => card(i + 1, { introducedAt: NOW - 1e9 }))
    const fresh = Array.from({ length: 10 }, (_, i) => card(i + 101))
    expect(buildQueue([...old, ...fresh], new Set(), NOW, config.review)).toHaveLength(20)
    expect(buildQueue(fresh, new Set(), NOW, config.review)).toHaveLength(5)
    const done = fresh.map((c, i) => (i < 5 ? { ...c, introducedAt: NOW, dueAt: NOW + 1e9 } : c))
    expect(buildQueue(done, new Set([101, 102, 103, 104, 105]), NOW, config.review)).toHaveLength(0)
  })
  it('今日間違えたカードは、上限に達していても再出題する', () => {
    const seen = new Set(Array.from({ length: 20 }, (_, i) => i + 1))
    expect(buildQueue([card(1, { introducedAt: NOW })], seen, NOW, config.review)).toHaveLength(1)
  })
})

describe('保存', () => {
  const analysis = {
    moves: [{ ply: 1, fenBefore: 'a w - - 0 1', moveUci: 'e2e4', evalBefore: { cp: 0 }, evalAfter: { cp: 0 }, bestMoveUci: 'e2e4', winprobBefore: 50, winprobAfter: 50, winprobDrop: 0, clockMs: null }],
    mistakes: [{ ply: 1, type: 'HANGING' as const, severity: 20, detail: { squares: ['e4'], keyMoves: [] } }],
    cards: [{ ply: 1, fen: 'a w - - 0 1', theme: 'HANGING' as const, solutions: ['d2d4'] }],
  }
  const seed = async () => {
    for (const id of ['a', 'b']) await db.games.add(toGame(apiGame(id), 'student')!)
    await saveAnalysis(db, 1, analysis, NOW)
  }
  it('同じ局面のカードは増やさず、二重に保存もしない', async () => {
    await seed()
    await saveAnalysis(db, 1, analysis, NOW)
    await saveAnalysis(db, 2, analysis, NOW)
    expect([await db.cards.count(), await db.mistakes.count(), await db.moves.count()]).toEqual([1, 2, 2])
  })
  it('復習の記録で期日が更新される', async () => {
    await seed()
    const c = (await db.cards.toArray())[0]!
    await recordReview(db, c, { answeredUci: 'd2d4', correct: true, responseMs: 5000, rating: 4 }, NOW)
    expect((await db.cards.get(c.id!))!.dueAt).toBeGreaterThan(NOW)
    expect(await seenToday(db, NOW)).toEqual(new Set([c.id]))
  })
  it('バックアップから復元できる。壊れたファイルでは何も変えない', async () => {
    await seed()
    const dump = await exportBackup(db, NOW)
    const other = new AppDb(`t${n++}`)
    await importBackup(other, dump)
    expect(JSON.parse(await exportBackup(other, NOW))).toEqual(JSON.parse(dump))
    await expect(importBackup(other, '{"app":"x"}')).rejects.toThrow(/バックアップ/)
    const bad = JSON.parse(dump)
    bad.tables.games.push(bad.tables.games[0])
    await expect(importBackup(other, JSON.stringify(bad))).rejects.toThrow()
    expect(await other.games.count()).toBe(2)
  })
})
