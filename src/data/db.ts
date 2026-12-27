import Dexie, { type EntityTable, type Table } from 'dexie'
import type { GameAnalysis } from '../core/analyze'
import type { Card, Game, Mistake, MoveRow, PositionEval, Review } from '../core/types'
import { newState, schedule, startOfDay, type RatingValue } from '../core/srs'
import type { SyncStore } from './chesscom'

interface Drill {
  id?: number; fen: string; answerSquares: string[]; userSquares: string[]
  correct: boolean; responseMs: number; doneAt: number
}
export class AppDb extends Dexie {
  games!: EntityTable<Game, 'id'>
  moves!: EntityTable<MoveRow, 'id'>
  mistakes!: EntityTable<Mistake, 'id'>
  cards!: EntityTable<Card, 'id'>
  reviews!: EntityTable<Review, 'id'>
  drills!: EntityTable<Drill, 'id'>
  settings!: EntityTable<{ key: string; value: unknown }, 'key'>
  /** 解析途中の評価。対局の解析が終わったら消す */
  partialEvals!: Table<{ gameId: number; index: number; eval: PositionEval }, [number, number]>

  constructor(name = 'chess-mistake-trainer') {
    super(name)
    this.version(1).stores({
      games: '++id, &[site+siteGameId], playedAt, timeClass',
      moves: '++id, &[gameId+ply]',
      mistakes: '++id, moveId, type',
      cards: '++id, fen, dueAt, mistakeId',
      reviews: '++id, cardId, reviewedAt',
      drills: '++id, doneAt',
      settings: 'key',
      partialEvals: '[gameId+index], gameId',
    })
  }
}

export async function getSetting<T>(db: AppDb, key: string): Promise<T | undefined> {
  return (await db.settings.get(key))?.value as T | undefined
}
export const setSetting = (db: AppDb, key: string, value: unknown) => db.settings.put({ key, value })

export const syncStore = (db: AppDb): SyncStore => ({
  addGames: (games) => db.transaction('rw', db.games, async () => {
    let n = 0
    for (const g of games) {
      if (await db.games.get({ site: g.site, siteGameId: g.siteGameId })) continue
      await db.games.add(g)
      n++
    }
    return n
  }),
  getFetchedAt: async (m) => (await getSetting<number>(db, `fetched:${m}`)) ?? null,
  setFetchedAt: async (m, at) => { await setSetting(db, `fetched:${m}`, at) },
})

/** 手数カウンタを除いた局面の同一性 */
export const positionKey = (fen: string) => fen.split(' ').slice(0, 4).join(' ')

export async function saveAnalysis(db: AppDb, gameId: number, a: GameAnalysis, now: number): Promise<void> {
  await db.transaction('rw', [db.games, db.moves, db.mistakes, db.cards, db.partialEvals], async () => {
    if ((await db.games.get(gameId))?.analyzedAt) return
    const existing = new Set((await db.cards.toArray()).map((c) => positionKey(c.fen)))
    const moveIds = new Map<number, number>()
    for (const m of a.moves) moveIds.set(m.ply, (await db.moves.add({ ...m, gameId })) as number)
    const mistakeIds = new Map<string, number>()
    for (const { ply, ...m } of a.mistakes) {
      mistakeIds.set(`${ply}:${m.type}`, (await db.mistakes.add({ ...m, moveId: moveIds.get(ply)! })) as number)
    }
    for (const c of a.cards) {
      // 同じ序盤で同じミスをしたときに、同じ問題を増やさない
      if (existing.has(positionKey(c.fen))) continue
      existing.add(positionKey(c.fen))
      await db.cards.add({
        source: 'own', mistakeId: mistakeIds.get(`${c.ply}:${c.theme}`)!, puzzleId: null, fen: c.fen,
        solutionUciList: c.solutions, theme: c.theme, fsrsState: newState(now), dueAt: now, introducedAt: null,
      })
    }
    await db.games.update(gameId, { analyzedAt: now })
    await db.partialEvals.where('gameId').equals(gameId).delete()
  })
}

export async function recordReview(
  db: AppDb, card: Card, r: { answeredUci: string | null; correct: boolean; responseMs: number; rating: RatingValue }, now: number,
): Promise<void> {
  await db.transaction('rw', db.cards, db.reviews, async () => {
    await db.reviews.add({ ...r, cardId: card.id!, reviewedAt: now })
    await db.cards.update(card.id!, { ...schedule(card.fsrsState, r.rating, now), introducedAt: card.introducedAt ?? now })
  })
}

export async function seenToday(db: AppDb, now: number): Promise<Set<number>> {
  return new Set((await db.reviews.where('reviewedAt').aboveOrEqual(startOfDay(now)).toArray()).map((r) => r.cardId))
}

const TABLES = ['games', 'moves', 'mistakes', 'cards', 'reviews', 'drills', 'settings'] as const
interface Backup { app: 'chess-mistake-trainer'; version: 1; exportedAt: number; tables: Record<string, unknown[]> }

export async function exportBackup(db: AppDb, now: number): Promise<string> {
  const tables: Record<string, unknown[]> = {}
  await db.transaction('r', TABLES.map((t) => db.table(t)), async () => {
    for (const t of TABLES) tables[t] = await db.table(t).toArray()
  })
  return JSON.stringify({ app: 'chess-mistake-trainer', version: 1, exportedAt: now, tables } satisfies Backup)
}

/** 今のデータをすべてバックアップの内容に置き換える。失敗したら元のまま残る */
export async function importBackup(db: AppDb, json: string): Promise<void> {
  let b: Backup
  try { b = JSON.parse(json) } catch { throw new Error('バックアップファイルを読み取れませんでした。') }
  if (b?.app !== 'chess-mistake-trainer' || b.version !== 1 || !TABLES.every((t) => Array.isArray(b.tables?.[t]))) {
    throw new Error('このアプリのバックアップファイルではありません。')
  }
  await db.transaction('rw', db.tables, async () => {
    for (const t of db.tables) await t.clear()
    for (const t of TABLES) await db.table(t).bulkAdd(b.tables[t]!)
  })
}
