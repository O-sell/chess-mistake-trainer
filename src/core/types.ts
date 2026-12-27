export type Color = 'w' | 'b'
export type MistakeType = 'HANGING' | 'MISSED_FREE' | 'ALLOWED_MATE1' | 'MISSED_MATE1'

/** 手番側から見た評価。mate は正なら手番側が詰ます、0以下なら詰まされる */
export interface Score { cp?: number; mate?: number }
export interface Line { score: Score; pv: string[] }
export interface PositionEval { score: Score; best: string | null; pv: string[] }

export interface Game {
  id?: number
  site: 'chess.com' | 'lichess'
  siteGameId: string
  timeClass: string
  timeControl: string
  color: Color
  result: 'win' | 'loss' | 'draw'
  myRating: number
  oppRating: number
  pgn: string
  playedAt: number
  analyzedAt: number | null
}
export interface MoveRow {
  id?: number
  gameId: number
  ply: number
  fenBefore: string
  moveUci: string
  /** 指した側から見た評価 */
  evalBefore: Score
  evalAfter: Score
  bestMoveUci: string | null
  winprobBefore: number
  winprobAfter: number
  winprobDrop: number
  clockMs: number | null
}
export interface MistakeDetail {
  /** 関係する駒のマス */
  squares: string[]
  /** 相手の応手(HANGING/ALLOWED_MATE1)、または逃した手 */
  keyMoves: string[]
  gain?: number
}
export interface Mistake {
  id?: number
  moveId: number
  type: MistakeType
  severity: number
  detail: MistakeDetail
}
export interface Card {
  id?: number
  source: 'own' | 'lichess'
  mistakeId: number | null
  puzzleId: string | null
  fen: string
  solutionUciList: string[]
  theme: MistakeType
  fsrsState: string
  dueAt: number
  introducedAt: number | null
}
export interface Review {
  id?: number
  cardId: number
  answeredUci: string | null
  correct: boolean
  responseMs: number
  rating: 1 | 2 | 3 | 4
  reviewedAt: number
}
