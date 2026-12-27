import { analyzeGame, Cancelled } from '../core/analyze'
import type { Config } from '../core/config'
import type { Engine } from '../core/engine'
import { parsePgn } from '../core/pgn'
import type { Game } from '../core/types'
import { saveAnalysis, type AppDb } from './db'

export interface JobProgress { game: number; games: number; done: number; total: number }

export async function pendingGames(db: AppDb, timeClasses: string[]): Promise<Game[]> {
  const games = await db.games.where('timeClass').anyOf(timeClasses).filter((g) => !g.analyzedAt).toArray()
  return games.sort((a, b) => b.playedAt - a.playedAt)
}

/** 未解析の対局を新しい順に解析する。途中で止めても、済んだ局面から再開できる */
export async function runAnalysis(
  db: AppDb, engine: Engine, cfg: Config, onProgress: (p: JobProgress) => void, isCancelled: () => boolean,
): Promise<{ analyzed: number; failed: number }> {
  const games = await pendingGames(db, cfg.timeClasses)
  let analyzed = 0
  let failed = 0
  for (const [n, g] of games.entries()) {
    try {
      parsePgn(g.pgn)
    } catch {
      failed++ // 棋譜が壊れている1局のために、残りの解析を止めない
      continue
    }
    const saved = await db.partialEvals.where('gameId').equals(g.id!).toArray()
    try {
      const a = await analyzeGame(g.pgn, g.color, engine, cfg, {
        cached: new Map(saved.map((s) => [s.index, s.eval])),
        onEval: async (index, e) => { await db.partialEvals.put({ gameId: g.id!, index, eval: e }) },
        onProgress: (done, total) => onProgress({ game: n + 1, games: games.length, done, total }),
        isCancelled,
      })
      await saveAnalysis(db, g.id!, a, Date.now())
      analyzed++
    } catch (e) {
      if (e instanceof Cancelled) break
      throw e
    }
  }
  return { analyzed, failed }
}
