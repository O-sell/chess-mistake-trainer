import { Chess } from 'chess.js'
import { classify, type FoundMistake } from './classify'
import type { Config } from './config'
import type { Engine } from './engine'
import { parsePgn } from './pgn'
import { fenAfter, legalMoves, mateInOne } from './see'
import type { Color, Line, MistakeType, MoveRow, PositionEval } from './types'
import { flip, winprob } from './winprob'

export async function evaluate(engine: Engine, fen: string, cfg: Config['engine']): Promise<PositionEval> {
  const c = new Chess(fen)
  if (c.isCheckmate()) return { score: { mate: 0 }, best: null, pv: [] }
  if (c.isStalemate() || c.isInsufficientMaterial()) return { score: { cp: 0 }, best: null, pv: [] }
  const [l] = await engine.search(fen, { movetimeMs: cfg.movetimeMs, depth: cfg.depth })
  return { score: l!.score, best: l!.pv[0]!, pv: l!.pv.slice(0, 6) }
}

/**
 * 全合法手の評価から、正解として認める手を選ぶ。
 * 実戦で指した手まで許容差に入る場合はミスとは言えないので null(カードにしない)。
 */
export function pickSolutions(
  fen: string, theme: MistakeType, played: string, lines: Line[], tolerance: number,
): string[] | null {
  if (theme === 'MISSED_MATE1') return mateInOne(fen)
  let ok = lines
  if (theme === 'ALLOWED_MATE1') ok = lines.filter((l) => !mateInOne(fenAfter(fen, l.pv[0]!)).length)
  if (!ok.length) return null
  const top = winprob(ok[0]!.score)
  const moves = ok.filter((l) => top - winprob(l.score) <= tolerance).map((l) => l.pv[0]!)
  return moves.includes(played) ? null : moves
}

export interface CardDraft { ply: number; fen: string; theme: MistakeType; solutions: string[] }
export interface GameAnalysis {
  moves: Omit<MoveRow, 'id' | 'gameId'>[]
  mistakes: (FoundMistake & { ply: number })[]
  cards: CardDraft[]
}
export interface AnalyzeHooks {
  /** 中断した解析の続きに使う、保存済みの評価 */
  cached?: Map<number, PositionEval>
  onEval?: (index: number, e: PositionEval) => Promise<void> | void
  onProgress?: (done: number, total: number) => void
  isCancelled?: () => boolean
}
export class Cancelled extends Error {}

export async function analyzeGame(
  pgn: string, myColor: Color, engine: Engine, cfg: Config, hooks: AnalyzeHooks = {},
): Promise<GameAnalysis> {
  const plies = parsePgn(pgn)
  const fens = plies.length ? [...plies.map((p) => p.fenBefore), plies.at(-1)!.fenAfter] : []
  const evals: PositionEval[] = []
  for (const [i, fen] of fens.entries()) {
    if (hooks.isCancelled?.()) throw new Cancelled()
    let e = hooks.cached?.get(i)
    if (!e) {
      e = await evaluate(engine, fen, cfg.engine)
      await hooks.onEval?.(i, e)
    }
    evals.push(e)
    hooks.onProgress?.(i + 1, fens.length)
  }

  const out: GameAnalysis = { moves: [], mistakes: [], cards: [] }
  const primary: { ply: number; fen: string; played: string; found: FoundMistake }[] = []
  plies.forEach((p, i) => {
    const before = evals[i]!
    const evalAfter = flip(evals[i + 1]!.score)
    const wpBefore = winprob(before.score)
    const wpAfter = winprob(evalAfter)
    // 最善手を指したのに下がるのは探索の揺れなので 0 とする
    const drop = p.uci === before.best ? 0 : Math.max(0, wpBefore - wpAfter)
    out.moves.push({
      ply: p.ply, fenBefore: p.fenBefore, moveUci: p.uci, evalBefore: before.score, evalAfter,
      bestMoveUci: before.best, winprobBefore: wpBefore, winprobAfter: wpAfter, winprobDrop: drop,
      clockMs: p.clockMs,
    })
    if (p.fenBefore.split(' ')[1] !== myColor) return
    const found = classify({
      fenBefore: p.fenBefore, played: p.uci, best: before.best, replyPv: evals[i + 1]!.pv, winprobDrop: drop,
    }, cfg.classify)
    found.forEach((f) => out.mistakes.push({ ...f, ply: p.ply }))
    if (found[0]) primary.push({ ply: p.ply, fen: p.fenBefore, played: p.uci, found: found[0] })
  })

  primary.sort((a, b) => b.found.severity - a.found.severity)
  for (const m of primary) {
    if (out.cards.length >= cfg.cards.maxPerGame) break
    if (hooks.isCancelled?.()) throw new Cancelled()
    const lines = m.found.type === 'MISSED_MATE1' ? [] : await engine.search(m.fen, {
      movetimeMs: cfg.engine.cardMovetimeMs, depth: cfg.engine.depth, multipv: legalMoves(m.fen).length,
    })
    const solutions = pickSolutions(m.fen, m.found.type, m.played, lines, cfg.cards.toleranceWinprob)
    if (solutions) out.cards.push({ ply: m.ply, fen: m.fen, theme: m.found.type, solutions })
  }
  return out
}
