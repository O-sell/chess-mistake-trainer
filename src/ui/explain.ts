import { Chess, type Square } from 'chess.js'
import { fenAfter, san } from '../core/see'
import type { Mistake, MistakeType } from '../core/types'

export const LABEL: Record<MistakeType, string> = {
  HANGING: 'タダ取られ', MISSED_FREE: '取り逃し', ALLOWED_MATE1: '1手詰みを許した', MISSED_MATE1: '1手詰みの見逃し',
}
export const PROMPT: Record<MistakeType, string> = {
  HANGING: '相手の狙いは何ですか？ 駒を損しない手を指してください。',
  MISSED_FREE: 'タダで取れる駒はありますか？ 一番得をする手を指してください。',
  ALLOWED_MATE1: '相手の狙いは何ですか？ 詰まされない手を指してください。',
  MISSED_MATE1: '1手で詰ませる手があります。指してください。',
}
const PIECE: Record<string, string> = { p: 'ポーン', n: 'ナイト', b: 'ビショップ', r: 'ルーク', q: 'クイーン', k: 'キング' }

/** 実戦の手がなぜミスだったかの説明 */
export function explain(fen: string, played: string, m: Mistake): string {
  const after = fenAfter(fen, played)
  const key = m.detail.keyMoves[0]!
  const square = m.detail.squares[0]!
  const name = (f: string) => PIECE[new Chess(f).get(square as Square)?.type ?? 'p']
  switch (m.type) {
    case 'HANGING': return `実戦の手のあと、${san(after, key)} で ${square} の${name(after)}を取られ、駒を損します。`
    case 'MISSED_FREE': return `${square} の${name(fen)}を ${san(fen, key)} で得に取れました。`
    case 'ALLOWED_MATE1': return `実戦の手のあと、${san(after, key)} で詰まされます。`
    case 'MISSED_MATE1': return `${san(fen, key)} で詰みでした。`
  }
}
