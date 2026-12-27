import { Chess } from 'chess.js'
import type { Config } from './config'
import type { Mistake, MistakeType } from './types'
import { fenAfter, freeCaptures, legalMoves, mateInOne, PIECE_VALUE, toMove } from './see'

export interface ClassifyInput {
  fenBefore: string
  played: string
  /** エンジンの最善手 */
  best: string | null
  /** 指した後の、相手の最善の読み筋 */
  replyPv: string[]
  winprobDrop: number
}
export type FoundMistake = Omit<Mistake, 'id' | 'moveId'>

/**
 * 1手に複数の種類が当てはまるときの優先順(先頭がカードの問題文になる)。
 * 詰みは正解手が詰みに限られるため、駒の損得より先に置く。
 */
export const PRIORITY: MistakeType[] = ['MISSED_MATE1', 'ALLOWED_MATE1', 'HANGING', 'MISSED_FREE']

/** 1手をミスの種類に分類する純粋関数。該当なしなら空配列 */
export function classify(i: ClassifyInput, cfg: Config['classify']): FoundMistake[] {
  const out: FoundMistake[] = []
  const after = fenAfter(i.fenBefore, i.played)
  const mateSeverity = Math.max(i.winprobDrop, cfg.mateSeverityFloor)

  const myMates = mateInOne(i.fenBefore)
  if (myMates.length && !myMates.includes(i.played)) {
    out.push({
      type: 'MISSED_MATE1', severity: mateSeverity,
      detail: { squares: myMates.map((m) => m.slice(2, 4)), keyMoves: myMates },
    })
  }

  const theirMates = mateInOne(after)
  // どう指しても1手詰みになる局面は「許した」とは言えない
  if (theirMates.length && legalMoves(i.fenBefore).some((m) => !mateInOne(fenAfter(i.fenBefore, m)).length)) {
    out.push({
      type: 'ALLOWED_MATE1', severity: mateSeverity,
      detail: { squares: theirMates.map((m) => m.slice(2, 4)), keyMoves: theirMates },
    })
  }

  if (i.winprobDrop >= cfg.minWinprobDrop) {
    const captured = new Chess(i.fenBefore).move(toMove(i.played)).captured
    const won = captured ? PIECE_VALUE[captured]! : 0
    // 相手の読み筋の最初の2手で実際に取られるものだけを採用する(エンジンによる裏付け)
    const taken = [i.replyPv[0], i.replyPv[2]].filter(Boolean).map((m) => m!.slice(2, 4))
    const hung = freeCaptures(after, 1)
      .map((c) => ({ ...c, gain: c.gain - won }))
      .filter((c) => c.gain >= cfg.minGain && taken.includes(c.uci.slice(2, 4)))
    if (hung.length) {
      out.push({
        type: 'HANGING', severity: i.winprobDrop,
        detail: {
          squares: [...new Set(hung.map((c) => c.square))],
          keyMoves: hung.map((c) => c.uci), gain: hung[0]!.gain,
        },
      })
    }

    const free = freeCaptures(i.fenBefore, cfg.minGain)
    const missed = free.find((c) => c.uci === i.best)
    const playedGain = free.find((c) => c.uci === i.played)?.gain ?? 0
    if (missed && playedGain < missed.gain) {
      out.push({
        type: 'MISSED_FREE', severity: i.winprobDrop,
        detail: { squares: [missed.square], keyMoves: [missed.uci], gain: missed.gain },
      })
    }
  }
  return out.sort((a, b) => PRIORITY.indexOf(a.type) - PRIORITY.indexOf(b.type))
}
