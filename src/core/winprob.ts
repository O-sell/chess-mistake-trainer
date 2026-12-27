import type { Score } from './types'

/**
 * センチポーン → 勝率(0〜100)。lichess が公開している変換式:
 *   Win% = 50 + 50 * (2 / (1 + exp(-0.00368208 * centipawns)) - 1)
 * https://lichess.org/page/accuracy
 * 詰みがある局面は 100 / 0 とする。
 */
export function winprob(s: Score): number {
  if (s.mate !== undefined) return s.mate > 0 ? 100 : 0
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * (s.cp ?? 0))) - 1)
}

/** 相手から見た評価に反転する */
export function flip(s: Score): Score {
  // mate 0 は「手番側が詰まされている」なので、相手から見れば詰まし済み(正)
  if (s.mate !== undefined) return { mate: s.mate === 0 ? 1 : -s.mate }
  return { cp: s.cp === 0 ? 0 : -(s.cp ?? 0) }
}
